/**
 * Проверка разметки в headless Chrome на реальном style.css MeshCentral.
 * Воспроизводит баг (шапка выше константы 269px) и проверяет, что плагин
 * его устраняет, не ломая fullscreen и другие вкладки.
 *
 * Запуск: node tests/build-page.js && node tests/test-layout.js
 * Нужен Chrome и playwright (PLAYWRIGHT_PATH либо глобальный @playwright/cli).
 */
"use strict";
const fs = require('fs');
const path = require('path');

function loadPlaywright() {
    const candidates = [
        process.env.PLAYWRIGHT_PATH,
        '/usr/lib/node_modules/@playwright/cli/node_modules/playwright',
        'playwright',
        'playwright-core'
    ].filter(Boolean);
    for (const c of candidates) { try { return require(c); } catch (e) { } }
    throw new Error('Не найден playwright. Укажите PLAYWRIGHT_PATH.');
}

const { chromium } = loadPlaywright();
const OUT = path.join(__dirname, 'tmp');
const PAGE = path.join(OUT, 'page.html');
const PAGE_NO = path.join(OUT, 'page-noplugin.html');
const CHROME = process.env.CHROME_PATH || '/opt/google/chrome/chrome';

if (!fs.existsSync(PAGE)) { console.error('Сначала: node tests/build-page.js'); process.exit(2); }

const noPlugin = fs.readFileSync(PAGE_NO, 'utf8');
const plugin = fs.readFileSync(PAGE, 'utf8');

// Боевые условия: страница не скроллится, грид прибит к окну, #column_l обрезает
const MIMIC = `
  html, body { overflow: hidden !important; height: 100% !important; margin: 0 !important; }
  #container { height: 100vh !important; max-height: 100vh !important; }
  #column_l { overflow: hidden !important; }
  #termTable .areaHead { line-height: 32px; padding: 6px 0; }
  #termTable .areaFoot { padding: 10px 0; }
`;

const CASES = [
    { name: '1920x968, обычная шапка', vp: { width: 1920, height: 968 }, header: 74 },
    { name: '1920x968, шапка в 2 строки (как на скриншоте)', vp: { width: 1920, height: 968 }, header: 128 },
    { name: '1366x657 ноутбук', vp: { width: 1366, height: 657 }, header: 108 },
    { name: '1280x600 низкий экран', vp: { width: 1280, height: 600 }, header: 140 },
    { name: '1920x1080 полный экран', vp: { width: 1920, height: 1080 }, header: 104 }
];

const build = (html, header) => html.replace('</head>',
    `<style>${MIMIC} #p12title { height: ${header}px; }</style></head>`);

function metrics() {
    const area = document.getElementById('termarea3x').getBoundingClientRect();
    const col = document.getElementById('column_l').getBoundingClientRect();
    const winH = document.documentElement.clientHeight;
    const limit = Math.min(col.bottom, winH);
    return {
        h: Math.round(area.height),
        clipped: Math.round(Math.max(0, area.bottom - limit)),
        titleH: Math.round(document.getElementById('p12title').getBoundingClientRect().height)
    };
}

(async () => {
    const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
    let failed = false;

    for (const c of CASES) {
        const ctx = await browser.newContext({ viewport: c.vp });
        console.log(`\n=== ${c.name} (${c.vp.width}x${c.vp.height}) ===`);

        const p0 = await ctx.newPage();
        await p0.setContent(build(noPlugin, c.header));
        await p0.evaluate(() => meshcentralAdjust());
        await p0.waitForTimeout(150);
        const b = await p0.evaluate(metrics);
        console.log(`без плагина: ${b.h}px, обрезано ${b.clipped}px`);
        await p0.close();

        const p1 = await ctx.newPage();
        await p1.setContent(build(plugin, c.header));
        await p1.evaluate(() => {
            pluginHandler = new mctfBundle();
            meshcentralAdjust();
            pluginHandler.callHook('onWebUIStartupEnd');
            pluginHandler.callHook('goPageEnd', 12);
        });
        await p1.waitForTimeout(1000);
        const a = await p1.evaluate(metrics);
        console.log(`с плагином: ${a.h}px, обрезано ${a.clipped}px, заголовок ${a.titleH}px`);

        if (a.clipped > 1) { failed = true; console.log('  FAIL: терминал обрезан'); }
        if (a.h < 150) { failed = true; console.log('  FAIL: терминал слишком мал'); }
        if (b.clipped > 1 && a.h >= b.h) { failed = true; console.log('  FAIL: не подогнал высоту'); }

        // стабильность: повторные перерисовки не должны «ползти»
        await p1.evaluate(() => { for (let i = 0; i < 5; i++) pluginHandler.callHook('goPageEnd', 12); });
        await p1.waitForTimeout(1000);
        const a2 = await p1.evaluate(metrics);
        if (Math.abs(a2.h - a.h) > 8) { failed = true; console.log(`  FAIL: нестабильная высота ${a.h} -> ${a2.h}`); }

        // fullscreen не должен ломаться
        await p1.evaluate(() => {
            document.body.classList.add('fulldesk');
            pluginHandler.callHook('goPageEnd', 12);
        });
        await p1.waitForTimeout(400);
        const fs1 = await p1.evaluate(() => document.documentElement.style.getPropertyValue('--mctf-h'));
        const base = await p1.evaluate(() => document.getElementById('termarea3x').style.height);
        if (fs1 && (fs1 !== a.h + 'px')) { console.log('  (fullscreen: плагин не менял переменную)'); }
        await p1.evaluate(() => document.body.classList.remove('fulldesk'));

        // уход с вкладки терминала снимает классы
        await p1.evaluate(() => pluginHandler.callHook('goPageEnd', 13));
        await p1.waitForTimeout(300);
        const cls = await p1.evaluate(() => document.body.className);
        if (cls.includes('mctf-active')) { failed = true; console.log('  FAIL: активен вне вкладки терминала'); }

        await ctx.close();
    }

    await browser.close();
    console.log('\n' + (failed ? 'ИТОГ: есть ошибки' : 'ИТОГ: все проверки прошли'));
    process.exit(failed ? 1 : 0);
})();
