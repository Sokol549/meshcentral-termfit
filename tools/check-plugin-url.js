#!/usr/bin/env node
/**
 * Диагностика загрузки плагина MeshCentral: почему «Check that you have valid JSON».
 *
 * Запускать НА СЕРВЕРЕ MeshCentral (там, где он ходит в интернет):
 *     node check-plugin-url.js
 * или внутри контейнера:
 *     docker exec -it <контейнер> node /opt/meshcentral/check-plugin-url.js
 *
 * Зависимостей нет — только встроенный https/http.
 * Ничего не меняет, только читает URL и печатает, что реально пришло.
 */
"use strict";
const https = require("https");
const http = require("http");

const URLS = [
    "https://raw.githubusercontent.com/Sokol549/meshcentral-termfit/main/config.json",
    "https://cdn.jsdelivr.net/gh/Sokol549/meshcentral-termfit@main/config.json",
    "https://github.com/Sokol549/meshcentral-termfit/archive/refs/heads/main.zip"
];

// Любой URL из командной строки проверяется вместо встроенного списка
const CUSTOM = process.argv.slice(2).filter(function (a) { return /^https?:\/\//.test(a); });
const TARGETS = CUSTOM.length ? CUSTOM : URLS;

function fetchHead(url, depth) {
    depth = depth || 0;
    return new Promise(function (resolve) {
        var q;
        try { q = new URL(url); } catch (e) { return resolve({ url, error: "некорректный URL" }); }
        var lib = (q.protocol === "http:") ? http : https;
        var opts = {
            protocol: q.protocol,
            hostname: q.hostname,
            port: q.port || undefined,
            path: q.pathname + q.search,
            headers: { "User-Agent": "MeshCentral" },
            method: "GET",
            timeout: 20000
        };
        var req = lib.get(opts, function (res) {
            if (res.headers.location && depth < 5) {
                res.resume();
                return resolve(fetchHead(new URL(res.headers.location, url).toString(), depth + 1));
            }
            var chunks = [], size = 0;
            res.on("data", function (c) {
                if (size < 4096) { chunks.push(c); }
                size += c.length;
                if (size > 512 * 1024) { req.destroy(); }
            });
            res.on("end", function () {
                var body = Buffer.concat(chunks).toString("utf8");
                resolve({
                    url: url,
                    status: res.statusCode,
                    type: res.headers["content-type"] || "(нет)",
                    size: size,
                    first: body.slice(0, 160).replace(/\r/g, ""),
                    startsWithBrace: body.trimStart().charAt(0) === "{"
                });
            });
        });
        req.on("timeout", function () { req.destroy(new Error("таймаут 20 с")); });
        req.on("error", function (e) { resolve({ url: url, error: e.message }); });
    });
}

(async function () {
    var bad = 0;
    for (var i = 0; i < TARGETS.length; i++) {
        var u = TARGETS[i];
        var r = await fetchHead(u);
        var isZip = u.toLowerCase().indexOf(".zip") >= 0;
        console.log("");
        console.log("=== " + u);
        if (r.error) {
            console.log("  ОШИБКА: " + r.error);
            console.log("  -> соединение не установлено (сеть, прокси, блокировка)");
            bad++;
            continue;
        }
        console.log("  HTTP:         " + r.status);
        console.log("  Content-Type: " + r.type);
        console.log("  Размер:       " + r.size + " байт");
        console.log("  Начало ответа: " + JSON.stringify(r.first.slice(0, 120)));
        if (isZip) {
            console.log("  ИТОГ: архив плагина (zip) — проверять на JSON не нужно");
            continue;
        }
        if (r.startsWithBrace) {
            console.log("  ИТОГ: похоже на JSON — MeshCentral примет этот URL");
        } else {
            bad++;
            console.log("  ИТОГ: ответ НЕ JSON — именно отсюда «Check that you have valid JSON»");
            if (r.type.indexOf("html") >= 0) {
                console.log("  -> пришла HTML-страница. Либо указан адрес страницы GitHub (/blob/...),");
                console.log("     либо провайдер/прокси вернул заглушку вместо содержимого.");
            }
        }
    }
    if (bad > 0) { console.log("\nПроблемных URL: " + bad + " из " + TARGETS.length); }
})();
