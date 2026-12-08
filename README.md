# Terminal Fit — плагин для MeshCentral

Терминал больше не уезжает за нижнюю границу окна. Высота области терминала
считается по реальным замерам DOM, а не по жёстко зашитым константам.

## Проблема

MeshCentral выставляет высоту терминала инлайновым стилем (`views/default.handlebars`):

```js
var xh = 66 + 24 + 45 + 60;                    // «средняя» высота шапки
QS('termarea3x')['height'] = 'calc(100vh - ' + (74 + xh) + 'px)';
```

Итог — `100vh - 269px`, где 269 px это предположение о высоте шапки, панелей
и футера. Если шапка реально выше (длинное имя устройства в заголовке,
другой режим интерфейса, баннер, масштаб браузера 110 %, короткий экран
ноутбука), низ терминала обрезается — последние строки вывода не видны.

## Что делает плагин

- Измеряет фактическую позицию `#termTable`, высоту `.areaHead`, `.areaFoot`,
  строки футера в гриде и высоту окна — и подставляет точное значение
  в CSS-переменную `--mctf-h`, которая перебивает инлайновый `calc()`.
- Ничего не патчит в `views/*.handlebars` — переживает обновления MeshCentral.
- Не вмешивается в полноэкранный режим (`fulldesk`): там MeshCentral
  растягивает терминал сам.
- Когда места мало, автоматически сжимает заголовок терминала
  (он дублирует имя вкладки и съедает 60–90 px).
- Пересчитывает высоту при `resize`, при переключении вкладок
  и при перерисовке панели устройства.

## Установка

### Вариант 1. Через Web UI сервера

1. Раздел «Мои серверы» → «Плагины» → загрузка плагина по URL.
2. Указать URL файла `config.json`:

   ```
   https://raw.githubusercontent.com/Sokol549/meshcentral-termfit/main/config.json
   ```

3. В списке плагинов нажать «Установить», затем «Включить».

MeshCentral скачает zip-архив из репозитория и сам разложит файлы.

> Установщик плагинов срезает первый уровень каталога в архиве, поэтому
> `config.json` и `mctermfit.js` лежат в корне репозитория — не внутри
> вложенной папки.

Если интернет на сервере закрыт, используйте вариант 2.

### Вариант 2. Копированием файлов (без интернета на сервере)

1. Создать каталог и скопировать в него два файла:

   ```
   <meshcentral>/meshcentral-data/plugins/mctermfit/
   ├── config.json
   └── mctermfit.js
   ```

2. Включить плагины в `meshcentral-data/config.json`:

   ```json
   "settings": {
     "plugins": { "enabled": true }
   }
   ```

3. Перезапустить MeshCentral и включить плагин в разделе
   «Мои серверы» → «Плагины».

> Для Docker-установки каталог `meshcentral-data` обычно вынесен в volume —
> кладите файлы в него, а не внутрь контейнера.

## Если при установке по URL ошибка

```
Error getting plugin config. Check that you have valid JSON.
```

Эта ошибка означает не «нет сети», а «сервер получил ответ, но он
не начинается с `{`». MeshCentral читает конфиг так:

```js
if (configStr[0] == '{') { ... } else { reject("... valid JSON."); }
```

Частые причины:

| Причина | Как отличить |
|---|---|
| Указан адрес страницы GitHub (`github.com/.../blob/main/config.json`) | приходит HTML, `Content-Type: text/html` |
| Указан `github.com/.../raw/...` | GitHub отвечает редиректом, тело пустое |
| Провайдер или прокси подменяет ответ заглушкой | HTML/текст вместо JSON |

Правильный адрес — только `raw.githubusercontent.com`:

```
https://raw.githubusercontent.com/Sokol549/meshcentral-termfit/main/config.json
```

Проверить, что именно приходит по URL **с самого сервера**:

```bash
# на сервере MeshCentral
node check-plugin-url.js
node check-plugin-url.js "https://ваш-адрес/config.json"
```

```bash
# внутри Docker
docker cp tools/check-plugin-url.js <контейнер>:/tmp/
docker exec -it <контейнер> node /tmp/check-plugin-url.js
```

Скрипт печатает HTTP-статус, `Content-Type`, размер и первые байты ответа —
сразу видно, JSON это, HTML или пустота.

Если сеть на сервере закрыта, используйте вариант 2 (копирование файлов).

## Использование

На вкладке «Терминал» появляются две кнопки:

| Кнопка | Действие |
|---|---|
| `⤢ Fit` | Настройки плагина |
| `◱` | Фокус-режим: убрать шапку, меню и футер |

Горячие клавиши: `Alt+Shift+T` — настройки, `Alt+Shift+F` — фокус-режим.

Настройки (хранятся в браузере пользователя, `localStorage`):

- автоподгонка высоты / фиксированная высота в пикселях;
- отступ снизу;
- скрытие нижней панели сайта (только на вкладке терминала);
- фокус-режим;
- компактный заголовок терминала;
- шрифт терминала: размер, высота строки, семейство.

Значения по умолчанию для всех пользователей задаются на сервере —
в `config.json` плагина, раздел `defaults`:

```json
"defaults": { "gap": 6, "autoCompact": true, "focus": false }
```

Пользовательские настройки из браузера имеют приоритет.

## Проверка

Тесты не требуют установки зависимостей — нужны `playwright` (глобально
или через `PLAYWRIGHT_PATH`) и локальная копия исходников MeshCentral
для браузерных проверок.

| Тест | Что проверяет |
|---|---|
| `tests/test-server.js` | загрузка модуля, состав `obj.exports`, отсутствие серверных API в клиентской функции |
| `tests/test-prepexports.js` | сборка бандла настоящим `pluginHandler.prepExports()` и исполнение в изолированном контексте |
| `tests/test-protocol.js` | формат ответа сервера (`message.plugin` + `message.method`) |
| `tests/build-page.js` | сборка тестовой страницы на реальном `style.css` MeshCentral |
| `tests/test-layout.js` | разные разрешения и высоты шапки, отсутствие обрезки, стабильность |
| `tests/test-modern-ui.js` | Modern UI (`style-bootstrap.css`) |
| `tests/test-modes.js` | обычный / фокус / без футера / fullscreen и их комбинации |
| `tests/test-resize.js` | изменение размера окна и возврат к исходной высоте |
| `tests/test-buttons.js` | кнопки переживают перезапись `#terminalCustomUiButtons` |
| `tests/test-dialog.js` | диалог настроек в обоих UI, сохранение значений |
| `tests/test-install.js` | установка через Web UI: `config.json` по URL, скачивание zip, распаковка, загрузка модуля |

```bash
export MESHCENTRAL_DIR=/path/to/meshcentral
node tests/test-server.js
node tests/test-prepexports.js
node tests/test-protocol.js
node tests/build-page.js && node tests/test-layout.js
node tests/test-modern-ui.js
node tests/test-modes.js
node tests/test-resize.js
node tests/test-buttons.js
node tests/test-dialog.js
node tests/test-install.js      # требует доступа в интернет
```

## Структура

```
meshcentral-termfit/
├── config.json      метаданные плагина (+ defaults)
├── mctermfit.js     серверный модуль + клиентская логика
├── changelog.md
├── README.md
└── tests/           проверки (в архив плагина не входят)
```

Клиентские функции уезжают в браузер через `pluginHandler.prepExports()`,
поэтому клиентская часть не должна использовать `require`, `__dirname`
и прочие серверные API.

## Лицензия

MIT
