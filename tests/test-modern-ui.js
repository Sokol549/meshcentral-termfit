/**
 * Проверка на Modern UI (style-bootstrap.css): там другая сетка и свои
 * правила для #termTable. Плагин не должен ломать раскладку.
 *
 * Запуск: node tests/test-modern-ui.js
 */
"use strict";
const fs = require('fs');
const path = require('path');

function loadPlaywright() {
    const c = [process.env.PLAYWRIGHT_PATH, '/usr/lib/node_modules/@playwright/cli/node_modules/playwright', 'playwright'].filter(Boolean);
    for (const x of c) { try { return require(x); } catch (e) { } }
    throw new Error('Не найден playwright');
}
const { chromium } = loadPlaywright();

const MC = process.env.MESHCENTRAL_DIR || '/tmp/opencode/mc/MeshCentral-master';
const CHROME = process.env.CHROME_PATH || '/opt/google/chrome/chrome';
const PLUGIN = path.join(__dirname, '../mctermfit.js');
const OUT = path.join(__dirname, 'tmp');
fs.mkdirSync(OUT, { recursive: true });

const obj = require(PLUGIN).mctermfit({ parent: { datapath: '/tmp' } });
let bundle = 'function mctfBundle(){var obj={};obj.mctermfit={};\n';
for (const n of obj.exports) { bundle += 'obj.mctermfit.' + n + ' = ' + obj[n].toString() + '\n'; }
bundle += `obj.callHook=function(h){var a=Array.prototype.slice.call(arguments,1);if(typeof obj.mctermfit[h]==='function')obj.mctermfit[h].apply(this,a)};return obj;}`;

// Разметка Modern UI: .btn-классы, d-flex, структура как в default3.handlebars
const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="file://${MC}/public/styles/bootstrap.min.css">
<link rel="stylesheet" href="file://${MC}/public/styles/style-bootstrap.css">
<style>html,body{height:100%;margin:0} img{display:none}</style>
</head>
<body id="body" class="fullscreen">
<div id="container">
  <div id="masthead"><div style="padding:10px;color:#fff">MeshCentral</div></div>
  <div id="topbar"><div style="padding:6px">Терминал</div></div>
  <div id="page_leftbar"></div>
  <div id="column_l">
    <div id="p12" style="display:block">
      <div id="p12title"><div style="padding:8px"><h1 style="margin:0;font-size:20px">Терминал - устройство</h1></div></div>
      <div id="termTable">
        <table style="width:100%" cellpadding=0 cellspacing=0>
          <tr><td class="areaHead"><div class="d-flex align-items-center">
            <span id="termstatus">Подключено</span>
            <div class="d-flex align-items-center ms-auto">
              <div id="terminalCustomUiButtons" style="float:left"></div>
            </div>
          </div></td></tr>
          <tr><td id="termarea3x"><div id="termarea3xdiv" style="width:100%;height:100%;text-align:left"></div><pre id="Term"></pre></td></tr>
          <tr><td class="areaFoot d-flex flex-wrap"><span>Latency 12ms</span></td></tr>
        </table>
      </div>
    </div>
    <br id="column_l_bottomgap" />
  </div>
  <div id="footer"><div style="padding:8px">Условия</div></div>
</div>
<script>
function Q(x){return document.getElementById(x)}
function QS(x){try{return Q(x).style}catch(e){}}
function QV(x,y){try{QS(x).display=(y?'':'none')}catch(e){}}
function QH(x,y){try{Q(x).innerHTML=y}catch(e){}}
function QC(x){try{return Q(x).classList}catch(e){}}
var xterm=null,xtermfit=null,pluginHandler=null;
function meshcentralAdjust(){
  var xh=66+24+45+60;
  QS('termarea3x')['height']='calc(100vh - '+(74+xh)+'px)';
  QS('termarea3xdiv')['height']='calc(100vh - '+(74+xh)+'px)';
  QS('termarea3x')['max-width']='calc(1px)';
}
${bundle}
</script>
</body></html>`;

fs.writeFileSync(path.join(OUT, 'page-modern.html'), html);

(async () => {
    const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
    let failed = false;

    for (const vp of [{ width: 1920, height: 968 }, { width: 1366, height: 657 }]) {
        const ctx = await browser.newContext({ viewport: vp });
        console.log(`\n=== Modern UI ${vp.width}x${vp.height} ===`);
        const p = await ctx.newPage();
        await p.setContent(html);
        await p.evaluate(() => {
            pluginHandler = new mctfBundle();
            meshcentralAdjust();
            pluginHandler.callHook('onWebUIStartupEnd');
            pluginHandler.callHook('goPageEnd', 12);
        });
        await p.waitForTimeout(900);

        const r = await p.evaluate(() => {
            const area = document.getElementById('termarea3x').getBoundingClientRect();
            const col = document.getElementById('column_l').getBoundingClientRect();
            const winH = document.documentElement.clientHeight;
            return {
                h: Math.round(area.height),
                clipped: Math.round(Math.max(0, area.bottom - Math.min(col.bottom, winH))),
                cssVar: document.documentElement.style.getPropertyValue('--mctf-h'),
                buttons: document.querySelectorAll('#mctfButtons input').length,
                compact: document.body.classList.contains('mctf-compact')
            };
        });
        console.log(JSON.stringify(r));
        if (r.clipped > 1) { failed = true; console.log('  FAIL: обрезано'); }
        if (r.h < 120) { failed = true; console.log('  FAIL: слишком мало места'); }
        if (r.buttons !== 2) { failed = true; console.log('  FAIL: кнопки не появились'); }
        await ctx.close();
    }

    await browser.close();
    console.log('\n' + (failed ? 'ИТОГ: есть ошибки' : 'ИТОГ: ok'));
    process.exit(failed ? 1 : 0);
})();
