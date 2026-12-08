/**
 * Проверка динамики: изменение размера окна должно пересчитывать высоту
 * без накопления ошибки и без «ползущей» деградации.
 *
 * Запуск: node tests/build-page.js && node tests/test-resize.js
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

const html = fs.readFileSync(PAGE, "utf8").replace("</head>", `<style>
  html, body { overflow: hidden !important; height: 100% !important; margin: 0 !important; }
  #container { height: 100vh !important; max-height: 100vh !important; }
  #column_l { overflow: hidden !important; }
  #termTable .areaHead { line-height: 30px; padding: 5px 0; }
  #termTable .areaFoot { padding: 9px 0; }
  #p12title { height: 110px; }
</style></head>`);

function metrics() {
    const area = document.getElementById("termarea3x").getBoundingClientRect();
    const col = document.getElementById("column_l").getBoundingClientRect();
    const winH = document.documentElement.clientHeight;
    return {
        h: Math.round(area.height),
        clipped: Math.round(Math.max(0, area.bottom - Math.min(col.bottom, winH)))
    };
}

(async () => {
    const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 968 } });
    const p = await ctx.newPage();
    await p.setContent(html);
    await p.evaluate(() => {
        pluginHandler = new mctfBundle();
        meshcentralAdjust();
        pluginHandler.callHook("onWebUIStartupEnd");
        pluginHandler.callHook("goPageEnd", 12);
    });
    await p.waitForTimeout(900);

    let failed = false;
    const seq = [[1920, 968], [1366, 657], [1280, 500], [1920, 1080], [1366, 657], [1920, 968]];
    console.log("последовательность изменения окна:");
    for (const [w, h] of seq) {
        await p.setViewportSize({ width: w, height: h });
        await p.waitForTimeout(800);
        const m = await p.evaluate(metrics);
        console.log(`  ${w}x${h} -> терминал ${m.h}px, обрезано ${m.clipped}px`);
        if (m.clipped > 1) { failed = true; console.log("    FAIL: обрезано"); }
        if (m.h < 80) { failed = true; console.log("    FAIL: схлопнулось"); }
    }

    // возврат к исходному размеру должен дать ту же высоту
    await p.setViewportSize({ width: 1920, height: 968 });
    await p.waitForTimeout(800);
    const back = await p.evaluate(metrics);
    console.log(`  возврат 1920x968 -> ${back.h}px`);

    // многократный resize не должен «уплывать»
    for (let i = 0; i < 12; i++) {
        await p.setViewportSize({ width: 1600 + (i % 3) * 60, height: 800 + (i % 4) * 30 });
        await p.waitForTimeout(120);
    }
    await p.setViewportSize({ width: 1920, height: 968 });
    await p.waitForTimeout(900);
    const stable = await p.evaluate(metrics);
    console.log(`  после 12 быстрых resize -> ${stable.h}px (эталон ${back.h}px)`);
    if (Math.abs(stable.h - back.h) > 10) { failed = true; console.log("    FAIL: высота не вернулась к эталону"); }

    await browser.close();
    console.log("\n" + (failed ? "ИТОГ: есть ошибки" : "ИТОГ: resize ok"));
    process.exit(failed ? 1 : 0);
})();
