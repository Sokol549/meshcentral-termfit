/**
 * Проверка через настоящий pluginHandler.prepExports() из MeshCentral:
 * плагин загружается так же, как его грузит сервер, и результат должен
 * быть валидным JS, который исполняется в браузере.
 *
 * Запуск: MESHCENTRAL_DIR=/path/to/meshcentral node tests/test-prepExports.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const MC = process.env.MESHCENTRAL_DIR || "/tmp/opencode/mc/MeshCentral-master";
if (!fs.existsSync(path.join(MC, "pluginHandler.js"))) {
    console.error("Не найден MeshCentral: задайте MESHCENTRAL_DIR");
    process.exit(2);
}

const PLUGIN_DIR = path.join(__dirname, "..");
const shortName = "mctermfit";

// Минимальный mock сервера — ровно то, что читает pluginHandler на старте
const pluginHandlerParent = {
    path,
    datapath: "/tmp/mc-data",
    config: { settings: { plugins: { list: [shortName] } } }, // «ручной» режим загрузки
    db: {
        getPlugins: (cb) => cb(null, []),
        updatePlugin: () => { },
        setPluginStatus: () => { },
        addPlugin: () => { },
        getPlugin: (id, cb) => cb(null, []),
        getPluginPermissions: (name, cb) => cb(null, [])
    },
    updateMeshCore: () => { }
};

const handler = require(path.join(MC, "pluginHandler.js")).pluginHandler(pluginHandlerParent);

// Грузим плагин так же, как это делает pluginHandler: require(dir).shortName(handler)
const factory = require(path.join(PLUGIN_DIR, shortName + ".js"))[shortName];
if (typeof factory !== "function") {
    console.error("FAIL: модуль не экспортирует функцию " + shortName);
    process.exit(1);
}
handler.plugins[shortName] = factory(handler);
handler.exports[shortName] = handler.plugins[shortName].exports;

// Настоящий prepExports
const bundleSrc = handler.prepExports();

// 1) bundle должен парситься
let bundleFn;
try {
    bundleFn = new Function("return (" + bundleSrc + ")()");
} catch (e) {
    console.error("FAIL: prepExports выдал невалидный JS:\n" + e.message);
    process.exit(1);
}
console.log("prepExports: валидный JS, " + bundleSrc.length + " байт");

// 2) изолированный «браузерный» контекст
const sandbox = {
    console,
    localStorage: (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; })(),
    document: undefined, // намеренно: плагин обязан пережить ранний вызов
    setTimeout, clearTimeout, setInterval, clearInterval,
    window: {}
};
sandbox.window = sandbox;
const ctx = vm.createContext(sandbox);
vm.runInContext("var pluginHandler = null;", ctx);

const obj = vm.runInContext("(" + bundleSrc + ")()", ctx);

// 3) Проверяем, что экспортировались ровно нужные хуки
const expected = ["onWebUIStartupEnd", "goPageEnd", "onDeviceRefreshEnd", "defaults", "mctermfit"];
for (const name of expected) {
    if (typeof obj.mctermfit[name] !== "function") {
        console.error("FAIL: хук " + name + " не попал в браузерный бандл");
        process.exit(1);
    }
}
console.log("экспортированы хуки: " + Object.keys(obj.mctermfit).join(", "));

// 4) callHook (реальный, из prepExports) не должен падать, если DOM ещё нет
ctx.pluginHandler = obj;
try {
    obj.callHook("onWebUIStartupEnd");
    obj.callHook("goPageEnd", 12);
} catch (e) {
    console.error("FAIL: хуки падают без DOM: " + e.message);
    process.exit(1);
}
console.log("хуки переживают отсутствие DOM (ранний запуск)");

console.log("\nИТОГ: prepExports ok");
