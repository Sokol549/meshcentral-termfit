/**
 * Проверка протокола «браузер ↔ сервер» для плагина.
 *
 * Web UI (views/default*.handlebars) обрабатывает ответ сервера так:
 *     case 'plugin': { pluginHandler[message.plugin][message.method](server, message); }
 *
 * Значит ответ обязан содержать action='plugin', plugin=<shortName> и method=<имя>,
 * а вызываемая функция получает (server, message).
 *
 * Запуск: node tests/test-protocol.js
 */
"use strict";
const path = require("path");

const pluginPath = path.join(__dirname, "../mctermfit.js");
const obj = require(pluginPath).mctermfit({ parent: { datapath: "/tmp" } });

let failed = false;
function check(name, cond, extra) {
    if (cond) { console.log("  ok   " + name); }
    else { failed = true; console.log("  FAIL " + name + (extra ? " -> " + extra : "")); }
}

console.log("serveraction -> ответ клиенту:");
const sent = [];
const fakeClient = { send: (m) => sent.push(m) };

obj.serveraction({ pluginaction: "getDefaults" }, fakeClient);

check("отправлено одно сообщение", sent.length === 1, "получено " + sent.length);
const msg = sent[0] || {};
check("action == 'plugin'", msg.action === "plugin", JSON.stringify(msg));
check("plugin == 'mctermfit'", msg.plugin === "mctermfit", String(msg.plugin));
check("есть поле method (а не pluginaction)", typeof msg.method === "string", JSON.stringify(Object.keys(msg)));
check("method == 'defaults'", msg.method === "defaults", String(msg.method));
check("pluginaction в ответе отсутствует", msg.pluginaction === undefined, String(msg.pluginaction));

console.log("\nклиентский обработчик ответа:");
// Web UI вызывает pluginHandler.mctermfit.defaults(server, message)
let received = null;
global.pluginHandler = { mctermfit: { mctermfit: (action, arg) => { received = { action, arg }; } } };
obj.defaults({ ws: {} }, msg);
check("defaults() вызван с action='defaults'", received && received.action === "defaults", JSON.stringify(received));
check("defaults() получает объект настроек", received && received.arg && (typeof received.arg.defaults === "object"),
    received ? JSON.stringify(received.arg) : "null");

console.log("\nустойчивость к неверным данным:");
try {
    obj.defaults(undefined, undefined);
    obj.serveraction({}, fakeClient);
    obj.serveraction({ pluginaction: "unknown" }, fakeClient);
    console.log("  ok   не падает на пустых/неизвестных сообщениях");
} catch (e) {
    failed = true;
    console.log("  FAIL падает: " + e.message);
}

console.log("\n" + (failed ? "ИТОГ: есть ошибки" : "ИТОГ: протокол ok"));
process.exit(failed ? 1 : 0);
