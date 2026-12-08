/**
 * Terminal Fit — плагин для MeshCentral
 *
 * Зачем: MeshCentral считает высоту области терминала по жёстко зашитым
 * константам (views/default*.handlebars):
 *
 *     QS('termarea3x')['height'] = 'calc(100vh - ' + (74 + xh + xh2) + 'px)';
 *
 * xh считается как 66+24+45+60, то есть «в среднем». Если реальная шапка выше
 * (другой UI-режим, масштаб браузера, панели закладок, короткий экран ноутбука),
 * низ терминала уезжает за границу окна и последние строки не видны.
 *
 * Плагин не патчит views: он измеряет реальные границы DOM и подставляет
 * точную высоту через CSS-переменную с !important.
 *
 * @author sokol
 * @license Apache-2.0
 * @version 1.0.0
 */

"use strict";

module.exports.mctermfit = function (parent) {
    var obj = {};

    obj.parent = parent;              // pluginHandler
    obj.meshServer = parent.parent;   // главный объект сервера
    obj.fs = require('fs');
    obj.path = require('path');

    // Эти функции уезжают в браузер через pluginHandler.prepExports()
    obj.exports = ['onWebUIStartupEnd', 'goPageEnd', 'onDeviceRefreshEnd', 'defaults', 'mctermfit'];

    // Значения по умолчанию можно задать в config.json в разделе "defaults"
    obj.getDefaults = function () {
        try {
            var conf = JSON.parse(obj.fs.readFileSync(obj.path.join(__dirname, 'config.json'), 'utf8'));
            if (conf && (typeof conf.defaults === 'object') && (conf.defaults != null)) { return conf.defaults; }
        } catch (e) { /* ignore */ }
        return {};
    };

    obj.server_startup = function () { /* плагин полностью клиентский */ };

    // Сообщения из Web UI: meshserver.send({ action: 'plugin', plugin: 'mctermfit', pluginaction: ... })
    // Ответ уходит как { action: 'plugin', plugin, method }, потому что в Web UI
    // ветка приёма читает именно message.plugin + message.method.
    obj.serveraction = function (command, myparent) {
        try {
            switch (command.pluginaction) {
                case 'getDefaults':
                    myparent.send({ action: 'plugin', plugin: 'mctermfit', method: 'defaults', defaults: obj.getDefaults() });
                    break;
                default:
                    break;
            }
        } catch (ex) { /* ignore */ }
    };

    // ---------- хуки Web UI ----------
    obj.onWebUIStartupEnd = function () {
        try { pluginHandler.mctermfit.mctermfit('init'); } catch (e) { console.log('mctermfit init:', e); }
    };

    obj.goPageEnd = function (x) {
        try { pluginHandler.mctermfit.mctermfit('page', x); } catch (e) { }
    };

    obj.onDeviceRefreshEnd = function () {
        try { pluginHandler.mctermfit.mctermfit('refresh'); } catch (e) { }
    };

    // Ответ сервера на 'getDefaults' приходит как method == 'defaults'.
    // Web UI вызывает pluginHandler[p][method](server, message), поэтому
    // второй аргумент — это сообщение, а первый — объект сокета.
    obj.defaults = function (a, b) {
        var message = (b && (typeof b === 'object')) ? b : a;
        try { pluginHandler.mctermfit.mctermfit('defaults', message); } catch (e) { }
    };

    /**
     * Клиентская часть. Всё состояние живёт на pluginHandler.mctermfit.
     */
    obj.mctermfit = function (action, arg) {
        var self = pluginHandler.mctermfit;
        var STORE = 'mctfSettings';

        var DEF = {
            auto: true,
            autoCompact: true,
            manualHeight: 600,
            gap: 6,
            hideFooter: false,
            focus: false,
            showButton: true,
            applyFont: true,
            fontSize: 13,
            lineHeight: 1.0,
            fontFamily: ''
        };

        // ---------- настройки ----------
        function loadSettings() {
            var saved = {};
            try { saved = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { saved = {}; }
            if ((saved == null) || (typeof saved != 'object')) { saved = {}; }
            var serverDef = self._serverDefaults || {};
            var s = {};
            for (var k in DEF) {
                if (saved[k] !== undefined) { s[k] = saved[k]; }
                else if (serverDef[k] !== undefined) { s[k] = serverDef[k]; }
                else { s[k] = DEF[k]; }
            }
            self._settings = s;
            return s;
        }
        function saveSettings(s) {
            self._settings = s;
            try { localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) { }
        }
        function getSettings() {
            if (!self._settings) { loadSettings(); }
            return self._settings;
        }

        // ---------- стили ----------
        function domReady() {
            return (typeof document !== 'undefined') && (document != null) && (document.getElementById != null) && (document.head != null);
        }

        function injectCss() {
            if (!domReady()) { return; }
            if (document.getElementById('mctf-style')) { return; }
            var css = [
                /* Высота области терминала — перебивает инлайновый calc() */
                'body.mctf-active:not(.fulldesk) #termarea3x {',
                '  height: var(--mctf-h, auto) !important;',
                '  max-height: var(--mctf-h, none) !important;',
                '  min-height: 80px !important;',
                '  overflow: hidden !important;',
                '}',
                'body.mctf-active:not(.fulldesk) #termarea3xdiv {',
                '  height: 100% !important;',
                '  max-height: 100% !important;',
                '}',
                'body.mctf-active:not(.fulldesk) #termarea3x > .xterm,',
                'body.mctf-active:not(.fulldesk) #termarea3x > pre#Term {',
                '  height: 100% !important;',
                '}',
                /* Фокус-режим: минимум интерфейса вокруг терминала */
                'body.mctf-focus #masthead,',
                'body.mctf-focus #topbar,',
                'body.mctf-focus #page_leftbar,',
                'body.mctf-focus #footer { display: none !important; }',
                /* fulldesk задаёт свою сетку — не перебиваем её */
                'body.mctf-focus:not(.fulldesk) #container {',
                '  grid-template-columns: 0 auto !important;',
                '  -ms-grid-columns: 0 auto !important;',
                '  grid-template-rows: 0 0 auto 0 !important;',
                '  -ms-grid-rows: 0 0 auto 0 !important;',
                '}',
                'body.mctf-focus #column_l { padding-bottom: 0 !important; }',
                /* Скрытие нижней панели — только на вкладке терминала */
                'body.mctf-nofooter.mctf-active #footer { display: none !important; }',
                'body.mctf-nofooter.mctf-active:not(.mctf-focus):not(.fulldesk) #container {',
                '  grid-template-rows: 66px minmax(24px, max-content) auto 0px !important;',
                '  -ms-grid-rows: 66px minmax(24px, max-content) auto 0px !important;',
                '}',
                /* Кнопки плагина */
                '#mctfBtn, #mctfFocusBtn { margin: 0 0 0 4px !important; }',
                /* Компактный режим: заголовок терминала дублирует имя вкладки и
                   съедает 60-90px. Сжимаем его, когда места мало. */
                'body.mctf-compact #p12title { height: auto !important; min-height: 0 !important; padding: 0 !important; }',
                'body.mctf-compact #p12title h1 { font-size: 13px !important; line-height: 1 !important; margin: 0 !important; padding: 2px 0 !important; }',
                'body.mctf-compact #p12title .backButton, body.mctf-compact #p12title .viewSelector { transform: scale(0.8); }'
            ].join('\n');
            var st = document.createElement('style');
            st.id = 'mctf-style';
            st.type = 'text/css';
            st.appendChild(document.createTextNode(css));
            (document.head || document.documentElement).appendChild(st);
        }

        // ---------- геометрия ----------
        function isVisible(el) {
            if (!el) { return false; }
            var r = el.getBoundingClientRect();
            if (r.height <= 0) { return false; }
            var st = window.getComputedStyle(el);
            return (st.display !== 'none') && (st.visibility !== 'hidden');
        }

        // Высота строки футера в grid-раскладке #container.
        // Важно брать именно строку грида, а не высоту содержимого футера:
        // row `auto` может «выдавиться» за экран, и тогда footer.top — плавающая величина.
        function footerRowHeight() {
            if (document.body.classList.contains('mctf-nofooter') || document.body.classList.contains('mctf-focus')) { return 0; }
            var container = document.getElementById('container');
            if (container) {
                var rows = window.getComputedStyle(container).gridTemplateRows;
                if (rows && (rows !== 'none')) {
                    var parts = rows.trim().split(/\s+/);
                    var last = parseFloat(parts[parts.length - 1]);
                    if (!isNaN(last)) { return last; }
                }
            }
            var footer = document.getElementById('footer');
            return (footer && isVisible(footer)) ? footer.getBoundingClientRect().height : 0;
        }

        function computeHeight(s) {
            // clientHeight не включает горизонтальную прокрутку и не «скачет» при зуме
            var winH = document.documentElement.clientHeight || window.innerHeight || 0;
            var tt = document.getElementById('termTable');
            if (!tt || (winH <= 0)) { return 0; }

            // termTable = строки [areaHead][termarea3x][areaFoot]
            var top = tt.getBoundingClientRect().top;
            var headEl = tt.querySelector('.areaHead');
            var headH = (headEl && isVisible(headEl)) ? headEl.getBoundingClientRect().height : 0;
            var footEl = tt.querySelector('.areaFoot');
            var footH = (footEl && isVisible(footEl)) ? footEl.getBoundingClientRect().height : 0;

            // ВАЖНО: нижняя граница считается из размеров, а НЕ из текущей позиции футера.
            // Позиция футера зависит от высоты терминала — если брать её, получается
            // обратная связь, и терминал схлопывается на каждой итерации.
            var bottom = winH - footerRowHeight();

            var colL = document.getElementById('column_l');
            if (colL) { bottom -= (parseFloat(window.getComputedStyle(colL).paddingBottom) || 0); }

            var gapEl = document.getElementById('column_l_bottomgap');
            var gapH = (gapEl && isVisible(gapEl)) ? gapEl.getBoundingClientRect().height : 0;

            var h = Math.floor(bottom - top - headH - footH - gapH - (parseInt(s.gap, 10) || 0));
            if (h < 80) { h = 80; }
            return h;
        }

        // ---------- шрифт терминала ----------
        function applyFont() {
            var s = getSettings();
            if (!s.applyFont) { return; }
            if ((typeof xterm === 'undefined') || (xterm == null) || (xterm.options == null)) { return; }
            var sig = s.fontSize + '|' + s.lineHeight + '|' + s.fontFamily;
            if (self._fontSig === sig) { return; }
            self._fontSig = sig;
            try {
                xterm.options.fontSize = parseInt(s.fontSize, 10) || 13;
                xterm.options.lineHeight = parseFloat(s.lineHeight) || 1.0;
                if (s.fontFamily) { xterm.options.fontFamily = s.fontFamily; }
                if (typeof xterm.clearTextureAtlas === 'function') { xterm.clearTextureAtlas(); }
            } catch (e) { }
        }

        function fitTerminal() {
            if ((typeof xtermfit !== 'undefined') && (xtermfit != null) && (typeof xtermfit.fit === 'function')) {
                try { xtermfit.fit(); } catch (e) { }
            }
        }

        function apply(force) {
            var body = document.body;
            if (!body.classList.contains('mctf-active')) { return; }
            if (body.classList.contains('fulldesk')) { return; } // в fullscreen растягивает сам MeshCentral
            var s = getSettings();

            if (s.auto) {
                var h = computeHeight(s);

                // Если места мало — сжимаем заголовок терминала (с гистерезисом,
                // чтобы не дёргался туда-сюда на граничном размере окна).
                if (s.autoCompact !== false) {
                    var wantCompact = self._compact ? (h < 330) : (h < 220);
                    if (wantCompact !== !!self._compact) {
                        self._compact = wantCompact;
                        if (wantCompact) { body.classList.add('mctf-compact'); } else { body.classList.remove('mctf-compact'); }
                        h = computeHeight(s); // размеры изменились — пересчитываем
                    }
                }

                if (h <= 0) { return; }
                if (!force && (self._lastH === h)) { applyFont(); return; }
                self._lastH = h;
                document.documentElement.style.setProperty('--mctf-h', h + 'px');
            } else {
                var mh = parseInt(s.manualHeight, 10) || 0;
                if (mh <= 0) { return; }
                if (!force && (self._lastH === mh)) { applyFont(); return; }
                self._lastH = mh;
                document.documentElement.style.setProperty('--mctf-h', mh + 'px');
            }

            applyFont();
            fitTerminal();
        }

        function applySoon(delays) {
            delays = delays || [0, 30, 120, 400];
            for (var i = 0; i < delays.length; i++) {
                (function (d) { setTimeout(function () { apply(true); }, d); })(delays[i]);
            }
        }

        // ---------- классы состояния ----------
        function applyClasses() {
            var s = getSettings();
            var body = document.body;
            if (s.hideFooter) { body.classList.add('mctf-nofooter'); } else { body.classList.remove('mctf-nofooter'); }
            if (s.focus && (self._page === 12)) { body.classList.add('mctf-focus'); } else { body.classList.remove('mctf-focus'); }
            body.classList.remove('mctf-active');
            if ((self._page === 12) && document.getElementById('termTable')) { body.classList.add('mctf-active'); }
            if (!(self._page === 12)) { body.classList.remove('mctf-compact'); self._compact = false; }
        }

        // ---------- кнопки ----------
        function esc(x) {
            return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        }
        function isModern() {
            return (typeof showModal === 'function') && (typeof setModalContent === 'function') && (document.getElementById('xxAddAgentModal') != null);
        }
        function btnClass() { return isModern() ? 'btn btn-secondary btn-sm' : ''; }

        function removeButtons() {
            var c = document.getElementById('mctfButtons');
            if (c && c.parentNode) { c.parentNode.removeChild(c); }
        }

        // MeshCentral перезаписывает innerHTML у #terminalCustomUiButtons через
        // QH(...) при обновлении custom UI, поэтому кнопки кладём в СВОЙ
        // контейнер-сосед: его это не затрагивает.
        function buttonsHost() {
            var host = document.getElementById('terminalCustomUiButtons');
            if (!host) { return null; }
            var c = document.getElementById('mctfButtons');
            if (!c) {
                c = document.createElement('div');
                c.id = 'mctfButtons';
                c.style.cssText = 'float:left;display:inline-flex;gap:4px;align-items:center';
                if (host.parentNode) { host.parentNode.insertBefore(c, host.nextSibling); }
                else { host.appendChild(c); }
            }
            return c;
        }

        function ensureButtons() {
            var s = getSettings();
            if (!s.showButton) { removeButtons(); return; }
            var host = buttonsHost();
            if (!host) { return; }

            if (!document.getElementById('mctfBtn')) {
                var b1 = document.createElement('input');
                b1.type = 'button';
                b1.id = 'mctfBtn';
                b1.value = '⤢ Fit';
                b1.className = btnClass();
                b1.title = 'Terminal Fit: подогнать терминал и открыть настройки (Alt+Shift+T)';
                b1.onclick = function () { pluginHandler.mctermfit.mctermfit('settings'); };
                host.appendChild(b1);
            }
            if (!document.getElementById('mctfFocusBtn')) {
                var b2 = document.createElement('input');
                b2.type = 'button';
                b2.id = 'mctfFocusBtn';
                b2.value = '◱';
                b2.className = btnClass();
                b2.title = 'Terminal Fit: фокус-режим — убрать шапку и меню (Alt+Shift+F)';
                b2.onclick = function () { pluginHandler.mctermfit.mctermfit('focus'); };
                host.appendChild(b2);
            }
        }

        // ---------- диалог настроек ----------
        function settingsHtml(s) {
            var cb = function (id, val, label) {
                return '<label style="display:block;margin:2px 0"><input type=checkbox id=' + id + ' ' + (val ? 'checked' : '') + '> ' + label + '</label>';
            };
            var num = function (id, val, label, min, max, step, w) {
                return '<label style="display:block;margin:2px 0">' + label + ' <input type=number id=' + id + ' min=' + min + ' max=' + max + ' step=' + step + ' value="' + esc(val) + '" style="width:' + (w || 90) + 'px"></label>';
            };
            var x = '<div style="text-align:left;line-height:1.6">';
            x += cb('mctfOptAuto', s.auto, 'Автоподгонка высоты по реальному окну');
            x += cb('mctfOptCompact', s.autoCompact !== false, 'Сжимать заголовок терминала, когда места мало');
            x += num('mctfOptManual', s.manualHeight, 'Высота вручную, px:', 150, 4000, 10);
            x += num('mctfOptGap', s.gap, 'Отступ снизу, px:', 0, 120, 1);
            x += '<hr style="margin:8px 0">';
            x += cb('mctfOptNofooter', s.hideFooter, 'Скрыть нижнюю панель сайта');
            x += cb('mctfOptFocus', s.focus, 'Фокус-режим (скрыть шапку, меню и футер)');
            x += cb('mctfOptButton', s.showButton, 'Показывать кнопки в панели терминала');
            x += '<hr style="margin:8px 0">';
            x += cb('mctfOptFont', s.applyFont, 'Применять шрифт к терминалу');
            x += num('mctfOptSize', s.fontSize, 'Шрифт, px:', 8, 32, 1);
            x += num('mctfOptLh', s.lineHeight, 'Высота строки:', 0.8, 2, 0.05);
            x += '<label style="display:block;margin:2px 0">Семейство: <input type=text id=mctfOptFamily value="' + esc(s.fontFamily) + '" style="width:100%" placeholder="monospace"></label>';
            x += '<hr style="margin:8px 0"><span style="cursor:pointer;text-decoration:underline" onclick="pluginHandler.mctermfit.mctermfit(\'reset\')">Сбросить все настройки</span>';
            x += '</div>';
            return x;
        }

        function readSettingsFromDialog() {
            var s = getSettings();
            var q = function (id) { return document.getElementById(id); };
            if (q('mctfOptAuto')) { s.auto = q('mctfOptAuto').checked; }
            if (q('mctfOptCompact')) { s.autoCompact = q('mctfOptCompact').checked; }
            if (q('mctfOptManual')) { s.manualHeight = parseInt(q('mctfOptManual').value, 10) || 600; }
            if (q('mctfOptGap')) { s.gap = parseInt(q('mctfOptGap').value, 10) || 0; }
            if (q('mctfOptNofooter')) { s.hideFooter = q('mctfOptNofooter').checked; }
            if (q('mctfOptFocus')) { s.focus = q('mctfOptFocus').checked; }
            if (q('mctfOptButton')) { s.showButton = q('mctfOptButton').checked; }
            if (q('mctfOptFont')) { s.applyFont = q('mctfOptFont').checked; }
            if (q('mctfOptSize')) { s.fontSize = parseInt(q('mctfOptSize').value, 10) || 13; }
            if (q('mctfOptLh')) { s.lineHeight = parseFloat(q('mctfOptLh').value) || 1.0; }
            if (q('mctfOptFamily')) { s.fontFamily = q('mctfOptFamily').value || ''; }
            saveSettings(s);
            self._fontSig = null;
            self._lastH = null;
            applyClasses();
            ensureButtons();
            applySoon([0, 50, 250, 700]);
        }

        function openSettings() {
            var s = getSettings();
            var html = settingsHtml(s);
            try {
                if (isModern()) {
                    setModalContent('xxAddAgent', 'Terminal Fit', html);
                    showModal('xxAddAgentModal', 'idx_dlgOkButton', function () { readSettingsFromDialog(); });
                } else {
                    setDialogMode(2, 'Terminal Fit', 3, function (b) { if (b) { readSettingsFromDialog(); } }, html, 'mctf');
                }
            } catch (e) { console.log('mctermfit settings:', e); }
        }

        // ---------- события ----------
        function onResize() { applySoon([0, 50, 250, 600]); }

        function onKey(e) {
            if (!e || !e.altKey || !e.shiftKey) { return; }
            var k = (e.key || '').toLowerCase();
            if (k === 'f') { pluginHandler.mctermfit.mctermfit('focus'); e.preventDefault(); return false; }
            if (k === 't') { pluginHandler.mctermfit.mctermfit('settings'); e.preventDefault(); return false; }
        }

        // ---------- команды ----------
        // Плагин может быть вызван до готовности Web UI (хук приходит раньше DOM).
        // В этом случае тихо ждём DOMContentLoaded и повторяем вызов.
        if (!domReady()) {
            if (!self._waitingDom) {
                self._waitingDom = true;
                try {
                    if ((typeof document !== 'undefined') && (document != null) && (document.addEventListener != null)) {
                        document.addEventListener('DOMContentLoaded', function () {
                            self._waitingDom = false;
                            try { pluginHandler.mctermfit.mctermfit(action, arg); } catch (e) { }
                        });
                    }
                } catch (e) { }
            }
            return;
        }

        switch (action) {
            case 'init': {
                if (!self._settings) { loadSettings(); }
                injectCss();
                if (!self._inited) {
                    self._inited = true;
                    window.addEventListener('resize', onResize, true);
                    window.addEventListener('keydown', onKey, true);
                    self._interval = setInterval(function () {
                        if (!document.body.classList.contains('mctf-active')) { return; }
                        // MeshCentral может перерисовать панель терминала при переподключении
                        ensureButtons();
                        apply(false);
                    }, 1000);
                    try {
                        if ((typeof meshserver !== 'undefined') && (meshserver != null)) {
                            meshserver.send({ action: 'plugin', plugin: 'mctermfit', pluginaction: 'getDefaults' });
                        }
                    } catch (e) { }
                }
                if (self._page === 12) { applyClasses(); ensureButtons(); applySoon(); }
                break;
            }
            case 'defaults': {
                if (arg && (typeof arg.defaults === 'object') && (arg.defaults != null)) {
                    self._serverDefaults = arg.defaults;
                    var saved = {};
                    try { saved = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { saved = {}; }
                    var hasOwn = false;
                    for (var k in arg.defaults) { if (saved[k] !== undefined) { hasOwn = true; break; } }
                    if (!hasOwn) { self._settings = null; loadSettings(); }
                }
                break;
            }
            case 'page': {
                self._page = arg;
                self._lastH = null;
                applyClasses();
                if (arg === 12) { ensureButtons(); applySoon(); } else { removeButtons(); }
                break;
            }
            case 'refresh': {
                if (self._page === 12) { ensureButtons(); applySoon(); }
                break;
            }
            case 'settings': { openSettings(); break; }
            case 'focus': {
                var s3 = getSettings();
                s3.focus = !s3.focus;
                saveSettings(s3);
                applyClasses();
                self._lastH = null;
                applySoon([0, 50, 200, 500]);
                break;
            }
            case 'reset': {
                try { localStorage.removeItem(STORE); } catch (e) { }
                self._settings = null; self._lastH = null; self._fontSig = null;
                loadSettings();
                applyClasses();
                ensureButtons();
                applySoon();
                break;
            }
            default: break;
        }
    };

    return obj;
};
