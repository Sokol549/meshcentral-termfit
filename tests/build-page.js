/**
 * Проверка разметки: собирает page.html c реальным style.css MeshCentral
 * и кодом плагина (как это делает pluginHandler.prepExports()).
 *
 * Требует локальную копию MeshCentral (см. MESHcentral_DIR) и playwright.
 * Запуск: node tests/build-page.js && node tests/test-layout.js
 */
"use strict";
const fs = require('fs');
const path = require('path');

const MC = process.env.MESHCENTRAL_DIR || '/tmp/opencode/mc/MeshCentral-master';
const OUT = path.join(__dirname, 'tmp');
const PLUGIN = path.join(__dirname, '../mctermfit.js');

if (!fs.existsSync(MC)) {
    console.error('Не найден MeshCentral: задайте MESHCENTRAL_DIR');
    process.exit(2);
}
fs.mkdirSync(OUT, { recursive: true });

const head = `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" type="text/css" href="file://${MC}/public/styles/style.css">
<style>html,body{height:100%} img{display:none} #p12{display:block}</style>
</head>`;

const body = `
<body id="body" class="fullscreen">
<div id="container">
  <div id="masthead"><div style="padding:10px;color:#fff;font:22px sans-serif">MeshCentral</div></div>
  <div id="topbar"><table><tr><td class="topbar_td">Сводка</td><td class="topbar_td">Терминал</td></tr></table></div>
  <div id="page_leftbar"><div style="height:100%;background:#036"></div></div>
  <div id="column_l">
    <div id=p12>
      <div id="p12title"><div style="padding:6px 0"><h1 style="margin:0">Терминал - устройство</h1></div></div>
      <div id=termTable style="position:relative">
        <table style="width:100%" cellpadding=0 cellspacing=0>
          <tr><td class="areaHead" style="line-height:22px">
            <span id="termstatus">Подключено</span>
            <div class="toright2"><div id="terminalCustomUiButtons" style="float:left"></div></div>
          </td></tr>
          <tr><td id="termarea3x">
            <div id="termarea3xdiv" style="width:100%;height:100%;text-align:left"></div>
            <pre id="Term"></pre>
          </td></tr>
          <tr><td class="areaFoot"><span>Latency 12ms</span></td></tr>
        </table>
      </div>
    </div>
    <br id="column_l_bottomgap" />
  </div>
  <div id="footer"><div style="padding:8px;color:#fff">Условия и конфиденциальность</div></div>
</div>
<script>
function Q(x){return document.getElementById(x)}
function QS(x){try{return Q(x).style}catch(e){}}
function QV(x,y){try{QS(x).display=(y?'':'none')}catch(e){}}
function QH(x,y){try{Q(x).innerHTML=y}catch(e){}}
function QC(x){try{return Q(x).classList}catch(e){}}
var xterm = null, xtermfit = null, pluginHandler = null;
function meshcentralAdjust() {
  var xh = 66 + 24 + 45 + 60;
  QS('termarea3x')['height'] = 'calc(100vh - ' + (74 + xh) + 'px)';
  QS('termarea3xdiv')['height'] = 'calc(100vh - ' + (74 + xh) + 'px)';
  QS('termarea3x')['max-width'] = 'calc(1px)';
}
</script>
`;

const obj = require(PLUGIN).mctermfit({ parent: { datapath: '/tmp' } });
let bundle = 'function mctfBundle(){var obj={};obj.mctermfit={};\n';
for (const n of obj.exports) { bundle += 'obj.mctermfit.' + n + ' = ' + obj[n].toString() + '\n'; }
bundle += `obj.callHook=function(h){var a=Array.prototype.slice.call(arguments,1);if(typeof obj.mctermfit[h]==='function')obj.mctermfit[h].apply(this,a)};return obj;}`;

fs.writeFileSync(path.join(OUT, 'page.html'), head + body + `<script>\n${bundle}\n</script>\n</body></html>`);
fs.writeFileSync(path.join(OUT, 'page-noplugin.html'), head + body + '</body></html>');
console.log('страницы собраны в ' + OUT);
