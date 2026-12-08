/**
 * Проверка диалога настроек в обоих UI (классический и Modern).
 * Ловит несовместимость API setDialogMode / setModalContent + showModal.
 *
 * Запуск: node tests/build-page.js && node tests/test-dialog.js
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
const OUT = path.join(__dirname, "tmp");
const PAGE = path.join(OUT, "page.html");
if (!fs.existsSync(PAGE)) { console.error("Сначала: node tests/build-page.js"); process.exit(2); }

const MC = process.env.MESHCENTRAL_DIR || "/tmp/opencode/mc/MeshCentral-master";

// 1) Классический UI
const classic = fs.readFileSync(PAGE, "utf8").replace("</head>", `<style>html,body{height:100%;margin:0}</style></head>`)
    .replace("</body>", `<script>
function setSessionActivity(){}
function setDialogMode(x,y,b,f,c,tag){
  window.__dlg = { x:x, y:y, b:b, c:c, tag:tag };
  window.__dlgOk = function (r) { if (f) { f(r); } };
  var d = document.getElementById('fakeDialog');
  if (!d) { d = document.createElement('div'); d.id='fakeDialog'; document.body.appendChild(d); }
  d.innerHTML = '<h4>'+(y||'')+'</h4>' + (c||'');
}
</script></body>`);

// 2) Modern UI: настоящий bootstrap + модалка MeshCentral
const pluginObj = require(path.join(__dirname, "../mctermfit.js")).mctermfit({ parent: { datapath: "/tmp" } });
let bundle = "function mctfBundle(){var obj={};obj.mctermfit={};\n";
for (const n of pluginObj.exports) { bundle += "obj.mctermfit." + n + " = " + pluginObj[n].toString() + "\n"; }
bundle += "obj.callHook=function(h){var a=Array.prototype.slice.call(arguments,1);if(typeof obj.mctermfit[h]==='function')obj.mctermfit[h].apply(this,a)};return obj;}";

const modern = `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="file://${MC}/public/styles/bootstrap.min.css">
<link rel="stylesheet" href="file://${MC}/public/styles/style-bootstrap.css">
<style>html,body{height:100%;margin:0}</style></head>
<body id="body" class="fullscreen">
<div id="container">
  <div id="masthead"></div><div id="topbar"></div><div id="page_leftbar"></div>
  <div id="column_l"><div id="p12" style="display:block">
    <div id="p12title"><h1>Терминал</h1></div>
    <div id="termTable"><table style="width:100%"><tr>
      <td class="areaHead"><div id="terminalCustomUiButtons"></div></td></tr>
      <tr><td id="termarea3x"><div id="termarea3xdiv"></div></td></tr>
      <tr><td class="areaFoot">Latency</td></tr></table></div>
  </div><br id="column_l_bottomgap"></div>
  <div id="footer"></div>
</div>
<div class="modal fade" id="xxAddAgentModal" tabindex="-1">
  <div class="modal-dialog" id="xxAddAgentModalConf"><div class="modal-content">
    <div class="modal-header"><h5 id="xxAddAgentTitle"></h5></div>
    <div class="modal-body" id="xxAddAgentBody">
      <div id="dialog1"><div id="id_dialogMessage"></div></div>
      <div id="dialog2"><div id="id_dialogOptions"></div></div>
    </div>
    <div class="modal-footer">
      <button id="idx_dlgOkButton" type="button">OK</button>
      <button id="id_dialogclose" type="button">Cancel</button>
    </div>
  </div></div>
</div>
<script src="file://${MC}/public/scripts/bootstrap.bundle.min.js"></script>
<script>
function Q(x){return document.getElementById(x)}
function QS(x){try{return Q(x).style}catch(e){}}
function QV(x,y){try{QS(x).display=(y?'':'none')}catch(e){}}
function QH(x,y){try{Q(x).innerHTML=y}catch(e){}}
var xterm=null,xtermfit=null,pluginHandler=null,xxdialogMode=0,xxdialogFunc=null,xxdialogButtons=0,xxdialogTag=null;
var xxModal=null,xxModalShown=false,xxModalHidePending=false,xxModalPendingOpen=null;
function setSessionActivity(){}
function deskDialogReleaseKeys(){}
function setDialogMode(x,y,b,f,c,tag){
  xxdialogMode=x; xxdialogFunc=f; xxdialogButtons=b; xxdialogTag=tag;
  if (y) QH('xxAddAgentTitle', y);
  if (c) { if (x==2) QH('id_dialogOptions', c); else QH('id_dialogMessage', c); }
  window.__dlg = { x:x, y:y, b:b, c:c };
}
function setModalContent(modalId,title,bodyContent){
  var t=document.getElementById(modalId+'Title');
  if(t) t.innerHTML=title;
  if(typeof bodyContent==='string'){ Q('dialog2').innerHTML=bodyContent; QV('dialog1',false); QV('dialog2',true); xxdialogMode=2; }
}
function showModal(modalId,okButtonId,okCallback){
  window.__modal = { id: modalId, ok: okButtonId, cb: !!okCallback };
  window.__modalCb = okCallback;
}
${bundle}
</script></body></html>`;

const modernFile = path.join(OUT, "page-dialog-modern.html");
fs.writeFileSync(modernFile, modern);
const classicFile = path.join(OUT, "page-dialog-classic.html");
fs.writeFileSync(classicFile, classic);

(async () => {
    const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
    let failed = false;

    // --- классический ---
    let ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    let p = await ctx.newPage();
    await p.goto("file://" + classicFile);
    await p.evaluate(() => {
        pluginHandler = new mctfBundle();
        meshcentralAdjust();
        pluginHandler.callHook("onWebUIStartupEnd");
        pluginHandler.callHook("goPageEnd", 12);
        pluginHandler.mctermfit.mctermfit("settings");
    });
    await p.waitForTimeout(600);
    let d = await p.evaluate(() => {
        const g = window.__dlg;
        return {
            opened: !!g,
            title: g && g.y,
            buttons: g && g.b,
            hasAuto: !!(g && g.c && g.c.indexOf("mctfOptAuto") >= 0),
            hasGap: !!(g && g.c && g.c.indexOf("mctfOptGap") >= 0),
            hasReset: !!(g && g.c && g.c.indexOf("reset") >= 0),
            isModernBranch: !!(typeof showModal === "function" && document.getElementById("xxAddAgentModal"))
        };
    });
    console.log("классический UI:", JSON.stringify(d));
    if (!d.opened || !d.hasAuto || !d.hasGap || !d.hasReset) { failed = true; console.log("  FAIL: диалог классического UI"); }
    if (d.isModernBranch) { failed = true; console.log("  FAIL: в классическом UI выбран ветка Modern"); }

    // Меняем настройки и нажимаем OK — значения должны сохраниться и примениться
    await p.evaluate(() => {
        document.getElementById("mctfOptGap").value = "24";
        document.getElementById("mctfOptSize").value = "18";
        document.getElementById("mctfOptCompact").checked = false;
        window.__dlgOk(1); // как dialogclose(1) в MeshCentral
    });
    await p.waitForTimeout(900);
    const saved = await p.evaluate(() => {
        const s = JSON.parse(localStorage.getItem("mctfSettings") || "{}");
        return { gap: s.gap, fontSize: s.fontSize, autoCompact: s.autoCompact, cssVar: document.documentElement.style.getPropertyValue("--mctf-h") };
    });
    console.log("после OK:", JSON.stringify(saved));
    if (saved.gap !== 24) { failed = true; console.log("  FAIL: отступ не сохранился"); }
    if (saved.fontSize !== 18) { failed = true; console.log("  FAIL: шрифт не сохранился"); }
    if (saved.autoCompact !== false) { failed = true; console.log("  FAIL: компактность не сохранилась"); }
    if (!saved.cssVar) { failed = true; console.log("  FAIL: высота не пересчиталась"); }
    await ctx.close();

    // --- Modern ---
    ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto("file://" + modernFile);
    await p.evaluate(() => {
        pluginHandler = new mctfBundle();
        pluginHandler.callHook("onWebUIStartupEnd");
        pluginHandler.callHook("goPageEnd", 12);
        pluginHandler.mctermfit.mctermfit("settings");
    });
    await p.waitForTimeout(600);
    d = await p.evaluate(() => {
        const m = window.__modal;
        const body = document.getElementById("dialog2") ? document.getElementById("dialog2").innerHTML : "";
        return {
            modalOpened: !!m,
            modalId: m && m.id,
            okButton: m && m.ok,
            hasCallback: m && m.cb,
            title: document.getElementById("xxAddAgentTitle") ? document.getElementById("xxAddAgentTitle").innerHTML : "",
            hasAuto: body.indexOf("mctfOptAuto") >= 0,
            hasReset: body.indexOf("reset") >= 0,
            isModernBranch: !!(typeof showModal === "function" && document.getElementById("xxAddAgentModal"))
        };
    });
    console.log("Modern UI:", JSON.stringify(d));
    if (!d.isModernBranch) { failed = true; console.log("  FAIL: Modern UI не распознан"); }
    if (!d.modalOpened) { failed = true; console.log("  FAIL: модалка не открыта"); }
    if (!d.hasAuto || !d.hasReset) { failed = true; console.log("  FAIL: содержимое настроек не попало в модалку"); }
    if (errors.length) { failed = true; console.log("  FAIL: ошибки JS: " + errors.join(" | ")); }

    await ctx.close();
    await browser.close();
    console.log("\n" + (failed ? "ИТОГ: есть ошибки" : "ИТОГ: диалоги ok"));
    process.exit(failed ? 1 : 0);
})();
