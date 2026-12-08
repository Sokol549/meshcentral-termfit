// Проверка серверной части плагина: загрузка, exports, hooks.
"use strict";
const path = require('path');
const pluginPath = require('path').join(__dirname, '../mctermfit.js');

const pluginHandler = {
    pluginPath: path.dirname(pluginPath),
    parent: { datapath: '/tmp', currentVer: '1.3.2', db: { getPlugins: (cb) => cb(null, []) } }
};

const obj = require(pluginPath).mctermfit(pluginHandler);
const missing = [];
for (const name of obj.exports) {
    if (typeof obj[name] !== 'function') missing.push(name);
}
console.log('exports:', obj.exports.join(', '));
console.log('missing:', missing.length ? missing.join(', ') : 'none');
console.log('server_startup:', typeof obj.server_startup);
console.log('serveraction:', typeof obj.serveraction);

// prepExports-подобная проверка: функции должны сериализоваться в браузер
for (const name of obj.exports) {
    const src = obj[name].toString();
    if (!src.startsWith('function')) throw new Error('not a function: ' + name);
    console.log('  ' + name + ' -> ' + src.length + ' bytes');
}

// Клиентская функция не должна ссылаться на ноды вне браузера
const client = obj.mctermfit.toString();
for (const bad of ['require(', '__dirname', 'process.']) {
    if (client.includes(bad)) throw new Error('client function leaks server API: ' + bad);
}
console.log('client function: ok,', client.length, 'bytes');
