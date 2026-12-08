/**
 * Проверка режимов: обычный, фокус, без футера, fullscreen (fulldesk)
 * и их комбинации. Сетка #container не должна разваливаться.
 *
 * Запуск: node tests/build-page.js && node tests/test-modes.js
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
  #p12title { height: 74px; }
</style></head>`);

// setContent() на about:blank запрещает localStorage, поэтому пишем файл
const TMP = path.join(__dirname, "tmp/page-modes.html");
fs.writeFileSync(TMP, html);
const FILE_URL = "file://" + TMP;

(async () => {
    const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 968 } });
    const p = await ctx.newPage();
    await p.goto(FILE_URL);
    await p.evaluate(() => {
        pluginHandler = new mctfBundle();
        meshcentralAdjust();
        pluginHandler.callHook("onWebUIStartupEnd");
        pluginHandler.callHook("goPageEnd", 12);
    });
    await p.waitForTimeout(900);

    let failed = false;

    async function setSettings(patch) {
        await p.evaluate((pt) => {
            const s = JSON.parse(localStorage.getItem("mctfSettings") || "{}");
            Object.assign(s, pt);
            localStorage.setItem("mctfSettings", JSON.stringify(s));
            pluginHandler.mctermfit._settings = null;
            pluginHandler.mctermfit._lastH = null;
            pluginHandler.mctermfit.mctermfit("page", 12);
        }, patch);
        await p.waitForTimeout(900);
    }

    async function geom() {
        return p.evaluate(() => {
            const area = document.getElementById("termarea3x").getBoundingClientRect();
            const col = document.getElementById("column_l").getBoundingClientRect();
            const winH = document.documentElement.clientHeight;
            const vis = (id) => {
                const el = document.getElementById(id);
                if (!el) return null;
                const cs = getComputedStyle(el);
                return (cs.display !== "none") ? Math.round(el.getBoundingClientRect().height) : 0;
            };
            return {
                h: Math.round(area.height),
                clipped: Math.round(Math.max(0, area.bottom - Math.min(col.bottom, winH))),
                footer: vis("footer"),
                masthead: vis("masthead"),
                topbar: vis("topbar"),
                leftbar: vis("page_leftbar"),
                overflowScroll: document.documentElement.scrollHeight - winH
            };
        });
    }

    console.log("обычный режим:");
    let g = await geom();
    console.log("  " + JSON.stringify(g));
    if (g.clipped > 1) { failed = true; console.log("  FAIL: обрезано"); }
    if (g.footer === 0) { failed = true; console.log("  FAIL: футер пропал"); }

    console.log("\nфокус-режим:");
    await setSettings({ focus: true });
    g = await geom();
    console.log("  " + JSON.stringify(g));
    if (g.clipped > 1) { failed = true; console.log("  FAIL: обрезано"); }
    if (g.footer !== 0 || g.masthead !== 0 || g.topbar !== 0 || g.leftbar !== 0) {
        failed = true; console.log("  FAIL: элементы интерфейса не скрылись");
    }

    console.log("\nбез футера (фокус выключен):");
    await setSettings({ focus: false, hideFooter: true });
    g = await geom();
    console.log("  " + JSON.stringify(g));
    if (g.clipped > 1) { failed = true; console.log("  FAIL: обрезано"); }
    if (g.footer !== 0) { failed = true; console.log("  FAIL: футер не скрыт"); }
    if (g.masthead === 0) { failed = true; console.log("  FAIL: шапка пропала зря"); }

    console.log("\nfullscreen (fulldesk) — плагин не должен вмешиваться:");
    await setSettings({ focus: false, hideFooter: false });
    await p.evaluate(() => {
        document.body.classList.add("fulldesk");
        const t = document.getElementById("termTable");
        t.style.position = "absolute";
        t.style.inset = "0";
        document.getElementById("termarea3x").style.height = "calc(100vh - 55px)";
        pluginHandler.callHook("goPageEnd", 12);
    });
    await p.waitForTimeout(600);
    g = await geom();
    const fsH = await p.evaluate(() => Math.round(document.getElementById("termarea3x").getBoundingClientRect().height));
    console.log("  " + JSON.stringify(g) + " | высота в fullscreen: " + fsH + "px");
    if (Math.abs(fsH - (968 - 55)) > 20) {
        failed = true; console.log("  FAIL: плагин перебил высоту fullscreen");
    }

    console.log("\nfokус + fullscreen (не должны конфликтовать):");
    await p.evaluate(() => { pluginHandler.mctermfit._settings.focus = true; pluginHandler.mctermfit.mctermfit("page", 12); });
    await p.waitForTimeout(600);
    const both = await p.evaluate(() => ({
        fulldesk: document.body.classList.contains("fulldesk"),
        focus: document.body.classList.contains("mctf-focus"),
        grid: getComputedStyle(document.getElementById("container")).gridTemplateRows
    }));
    console.log("  " + JSON.stringify(both));
    if (!both.fulldesk) { failed = true; console.log("  FAIL: класс fulldesk потерян"); }

    await browser.close();
    console.log("\n" + (failed ? "ИТОГ: есть ошибки" : "ИТОГ: режимы ok"));
    process.exit(failed ? 1 : 0);
})();
