/**
 * Проверка устойчивости кнопок: MeshCentral периодически перезаписывает
 * innerHTML у #terminalCustomUiButtons (QH('terminalCustomUiButtons', x))
 * при обновлении custom UI. Кнопки плагина должны это переживать.
 *
 * Запуск: node tests/build-page.js && node tests/test-buttons.js
 */
"use strict";
const fs = require("fs");
const path = require("path");

function loadPlaywright() {
    const c = [process.env.PLAYWRIGHT_PATH, "/usr/lib/node_modules/@playwright/cli/node_modules/playwright", "playwright"].filter(Boolean);
    for (const x of c) { try { return require(x); } catch (e) { } }
    throw new Error("Не найден playwright");
}
const { chromium } = loadPlaywright();
const CHROME = process.env.CHROME_PATH || "/opt/google/chrome/chrome";
const PAGE = path.join(__dirname, "tmp/page.html");
if (!fs.existsSync(PAGE)) { console.error("Сначала: node tests/build-page.js"); process.exit(2); }

const TMP = path.join(__dirname, "tmp/page-buttons.html");
fs.writeFileSync(TMP, fs.readFileSync(PAGE, "utf8"));

(async () => {
    const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const p = await ctx.newPage();
    await p.goto("file://" + TMP);
    await p.evaluate(() => {
        pluginHandler = new mctfBundle();
        meshcentralAdjust();
        pluginHandler.callHook("onWebUIStartupEnd");
        pluginHandler.callHook("goPageEnd", 12);
    });
    await p.waitForTimeout(800);

    let failed = false;
    const count = () => p.evaluate(() => ({
        fit: !!document.getElementById("mctfBtn"),
        focus: !!document.getElementById("mctfFocusBtn"),
        inOwnHost: !!document.getElementById("mctfButtons")
    }));

    let r = await count();
    console.log("после старта:", JSON.stringify(r));
    if (!r.fit || !r.focus) { failed = true; console.log("  FAIL: кнопки не созданы"); }

    // Имитируем поведение MeshCentral: перезапись хоста custom UI
    await p.evaluate(() => {
        const host = document.getElementById("terminalCustomUiButtons");
        host.innerHTML = '<input id="cui:0" type="button" value="Своя кнопка">';
        pluginHandler.callHook("onDeviceRefreshEnd");
    });
    await p.waitForTimeout(1200);
    r = await count();
    console.log("после перезаписи хоста custom UI:", JSON.stringify(r));
    if (!r.fit || !r.focus) { failed = true; console.log("  FAIL: кнопки потерялись"); }

    // Пользовательская кнопка должна остаться нетронутой
    const custom = await p.evaluate(() => !!document.getElementById("cui:0"));
    console.log("кнопка custom UI сохранилась:", custom);
    if (!custom) { failed = true; console.log("  FAIL: плагин снёс чужую кнопку"); }

    // Многократная перезапись + перерисовки
    for (let i = 0; i < 5; i++) {
        await p.evaluate(() => {
            document.getElementById("terminalCustomUiButtons").innerHTML = "";
            pluginHandler.callHook("goPageEnd", 12);
        });
        await p.waitForTimeout(300);
    }
    await p.waitForTimeout(800);
    r = await count();
    console.log("после 5 циклов перезаписи:", JSON.stringify(r));
    if (!r.fit || !r.focus) { failed = true; console.log("  FAIL: кнопки не восстановились"); }

    const dupes = await p.evaluate(() => document.querySelectorAll("#mctfButtons").length);
    console.log("контейнеров кнопок (должен быть 1):", dupes);
    if (dupes !== 1) { failed = true; console.log("  FAIL: дублирование контейнера"); }

    // Отключение кнопок в настройках убирает их, но не ломает страницу
    await p.evaluate(() => {
        const s = JSON.parse(localStorage.getItem("mctfSettings") || "{}");
        s.showButton = false;
        localStorage.setItem("mctfSettings", JSON.stringify(s));
        pluginHandler.mctermfit._settings = null;
        pluginHandler.mctermfit.mctermfit("page", 12);
    });
    await p.waitForTimeout(900);
    r = await count();
    console.log("после отключения кнопок:", JSON.stringify(r));
    if (r.fit || r.focus) { failed = true; console.log("  FAIL: кнопки не убраны"); }

    await browser.close();
    console.log("\n" + (failed ? "ИТОГ: есть ошибки" : "ИТОГ: кнопки ok"));
    process.exit(failed ? 1 : 0);
})();
