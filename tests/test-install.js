/**
 * Полная симуляция установки плагина через Web UI MeshCentral.
 *
 *   [1] getPluginConfig(configUrl) — настоящая функция MeshCentral:
 *       скачивает и валидирует config.json по публичному URL.
 *   [2] addPlugin — регистрация в «БД» (mock).
 *   [3] installPlugin — скачивание downloadUrl и распаковка по тому же
 *       алгоритму, что в pluginHandler.js (первый уровень каталога срезается).
 *   [4..6] проверка файлов на диске, загрузка модуля, сборка бандла.
 *
 * Если в системе не установлен yauzl (зависимость MeshCentral), шаг 3
 * выполняется через системный unzip с точным воспроизведением логики путей —
 * это и есть единственное, что делает yauzl в installPlugin.
 *
 * Запуск: MESHCENTRAL_DIR=... node tests/test-install.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");

const MC = process.env.MESHCENTRAL_DIR || "/tmp/opencode/mc/MeshCentral-master";
if (!fs.existsSync(path.join(MC, "pluginHandler.js"))) {
    console.error("Не найден MeshCentral: задайте MESHCENTRAL_DIR");
    process.exit(2);
}

const CONFIG_URL = process.env.PLUGIN_CONFIG_URL ||
    "https://raw.githubusercontent.com/Sokol549/meshcentral-termfit/main/config.json";

const DATAPATH = fs.mkdtempSync(path.join(os.tmpdir(), "mcdatapath-"));
let failed = false;
const fail = (m) => { failed = true; console.error("    FAIL: " + m); };

// Mock сервера — только то, что читает pluginHandler
const storedPlugins = [];
const parent = {
    path,
    datapath: DATAPATH,
    currentVer: "1.3.2",
    config: { settings: { plugins: {} } },
    db: {
        getPlugins: (cb) => cb(null, storedPlugins),
        getPlugin: (id, cb) => cb(null, storedPlugins.filter((p) => p._id === id)),
        getPluginPermissions: (n, cb) => cb(null, []),
        addPlugin: (doc, cb) => { doc._id = "p" + (storedPlugins.length + 1); storedPlugins.push(doc); cb(); },
        updatePlugin: () => { },
        setPluginStatus: (id, status, cb) => {
            const p = storedPlugins.find((x) => x._id === id);
            if (p) p.status = status;
            if (cb) cb();
        }
    },
    updateMeshCore: () => { }
};

const handler = require(path.join(MC, "pluginHandler.js")).pluginHandler(parent);

(async () => {
    // --- [1] чтение конфига по публичному URL ---
    console.log("[1] getPluginConfig");
    console.log("    " + CONFIG_URL);
    let conf;
    try {
        conf = await handler.getPluginConfig(CONFIG_URL);
        console.log("    ok: " + conf.name + " " + conf.version + " (shortName=" + conf.shortName + ")");
    } catch (e) {
        fail("конфиг не прочитан: " + (e && e.message ? e.message : e));
        process.exit(1);
    }

    // --- [2] регистрация ---
    console.log("\n[2] addPlugin");
    await handler.addPlugin(conf);
    console.log("    ok: status=" + storedPlugins[0].status + " (0 = выключен)");

    // --- [3] скачивание и распаковка ---
    console.log("\n[3] installPlugin: скачивание " + conf.downloadUrl);
    const pluginDir = path.join(DATAPATH, "plugins", conf.shortName);
    fs.mkdirSync(pluginDir, { recursive: true });
    const zipFile = path.join(DATAPATH, "Plugin_download.zip");

    let yauzl = null;
    try { yauzl = require("yauzl"); } catch (e) { }

    if (yauzl) {
        console.log("    (распаковка через yauzl, как в pluginHandler.js)");
        await new Promise((resolve) => {
            handler.installPlugin(storedPlugins[0]._id, false, null, function (err) {
                if (err) fail(err); else console.log("    ok: install callback без ошибки");
                resolve();
            });
        });
        fs.rmSync(pluginDir, { recursive: true, force: true });
        fs.mkdirSync(pluginDir, { recursive: true });
        // installPlugin кладёт файлы сам — ничего больше не делаем
    } else {
        console.log("    (yauzl не установлен — воспроизводим логику путей вручную)");
        execFileSync("curl", ["-sL", "-o", zipFile, conf.downloadUrl]);
        const size = fs.statSync(zipFile).size;
        if (size <= 0) fail("zip пустой");
        console.log("    ok: архив скачан, " + size + " байт");

        const entries = execFileSync("unzip", ["-Z1", zipFile], { encoding: "utf8" })
            .split("\n").filter(Boolean);
        const tmp = path.join(DATAPATH, "_unzip");
        execFileSync("unzip", ["-q", zipFile, "-d", tmp]);

        // ровно как в pluginHandler.js: entry.fileName.replace(/(.*?\/)/, '')
        const pathReg = /(.*?\/)/;
        let files = 0;
        for (const entry of entries) {
            const rel = entry.replace(pathReg, "");
            if (!rel) continue;                      // сам корневой каталог
            const src = path.join(tmp, entry);
            const dest = path.join(pluginDir, rel);
            if (entry.endsWith("/")) { fs.mkdirSync(dest, { recursive: true }); continue; }
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.copyFileSync(src, dest);
            files++;
        }
        console.log("    ok: распаковано файлов: " + files);
        fs.rmSync(tmp, { recursive: true, force: true });
    }

    // --- [4] содержимое каталога плагина ---
    console.log("\n[4] " + pluginDir);
    if (!fs.existsSync(pluginDir)) { fail("каталог плагина не создан"); process.exit(1); }
    for (const f of fs.readdirSync(pluginDir).sort()) {
        const st = fs.statSync(path.join(pluginDir, f));
        console.log("    " + (st.isDirectory() ? "[dir] " : "      ") + f);
    }

    // --- [5] обязательные файлы и загрузка модуля ---
    console.log("\n[5] проверка файлов и загрузка модуля");
    const required = ["config.json", conf.shortName + ".js"];
    for (const f of required) {
        const ok = fs.existsSync(path.join(pluginDir, f));
        console.log("    " + (ok ? "ok   " : "FAIL ") + f);
        if (!ok) fail("нет файла " + f);
    }
    if (failed) process.exit(1);

    const inst = require(path.join(pluginDir, conf.shortName + ".js"))[conf.shortName](handler);
    console.log("    ok: exports -> " + inst.exports.join(", "));

    const onDisk = JSON.parse(fs.readFileSync(path.join(pluginDir, "config.json"), "utf8"));
    console.log("    ok: config на диске: " + onDisk.name + " " + onDisk.version);
    if (onDisk.shortName !== conf.shortName) fail("shortName в config.json не совпадает");

    // getDefaults читает config.json из __dirname — проверяем именно с диска
    const def = inst.getDefaults();
    if (!def || typeof def !== "object" || Object.keys(def).length === 0) fail("getDefaults пуст");
    else console.log("    ok: getDefaults -> " + JSON.stringify(def));

    if (typeof inst.server_startup === "function") {
        inst.server_startup();
        console.log("    ok: server_startup() без ошибок");
    }

    // --- [6] бандл для браузера ---
    console.log("\n[6] prepExports");
    handler.plugins[conf.shortName] = inst;
    handler.exports[conf.shortName] = inst.exports;
    const bundle = handler.prepExports();
    try {
        const obj = new Function("return (" + bundle + ")()")();
        console.log("    ok: бандл валиден, " + bundle.length + " байт");
        for (const n of inst.exports) {
            if (typeof obj[conf.shortName][n] !== "function") fail("хук " + n + " не попал в бандл");
        }
    } catch (e) {
        fail("бандл не парсится: " + e.message);
    }

    fs.rmSync(DATAPATH, { recursive: true, force: true });
    console.log("\n" + (failed ? "ИТОГ: установка сломана" : "ИТОГ: установка через Web UI работает"));
    process.exit(failed ? 1 : 0);
})();
