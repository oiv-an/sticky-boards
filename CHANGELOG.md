# Changelog

All notable changes to the Sticky Boards project will be documented in this file.

---

## [3.1.0] - 2026-12-22

### RU
- **Добавлено**: запуск одной командой в Docker (`docker compose up -d --build`), README на двух языках, лицензия
- **Добавлено**: отчёты об ошибках в свой Telegram-бот необязательны: пока бот не задан, ничего не отправляется
- **Исправлено**: линии на доске стикеров не прячутся за соседними стикерами; тема без центра раскладывается вокруг главного стикера; повторная раскладка ничего не сдвигает
- **Исправлено**: панель инструментов доски рисования помещается на экране телефона, название доски перенесено в меню
- **Исправлено**: `text_color` для обычного текста, `note` возвращается как `note`, `update_stickers` не принимает пустой текст, подчёркивания в тексте стикера
- **Добавлено**: `/robots.txt`, страница «Страницы нет» для неизвестных адресов
- **Удалено**: всё от прежней версии сайта: Telegram-бот, старые статические файлы, планы и документы; в репозитории только заглушки настроек и пути к ключам

### EN
- **Added**: one-command Docker start (`docker compose up -d --build`), README in two languages, license
- **Added**: error reports to your own Telegram bot are optional: nothing is sent while no bot is set
- **Fixed**: links on sticker boards no longer hide behind neighbouring stickers; a topic without a center is laid out around its main sticker; arranging twice moves nothing
- **Fixed**: the drawing board toolbar fits a phone screen, the board title moved to the menu
- **Fixed**: `text_color` on plain text, `note` is returned as `note`, `update_stickers` refuses an empty text, underscores in sticker text
- **Added**: `/robots.txt`, a "page not found" screen for unknown addresses
- **Removed**: everything of the previous site version: the Telegram bot, old static files, plans and documents; the repository holds only setting placeholders and paths to keys

---

## [3.0.0] - 2026-12-22

### RU
- **Изменено**: проект переделан в MCP-сервис досок для ИИ-агентов: адрес `/api/mcp`, 12 инструментов, протокол 2026-07-28 и старые клиенты с `initialize`
- **Удалено**: вход, аккаунты, старый API досок, ИИ-чат на сайте, KnpU OAuth и Security bundle. Доступ к доске только по длинному ключу в ссылке `/b/<ключ>`
- **Добавлено**: два вида досок: стикеры и рисование (Excalidraw). Живое обновление, агент видит, что изменил пользователь (`since_revision`)
- **Добавлено**: ссылка только для просмотра `/v/<ключ просмотра>`
- **Добавлено**: хранение 7 дней после последней правки, 30 дней при работе в разные дни, затем вопрос об удалении
- **Добавлено**: три уровня связей на доске стикеров, раскладка вокруг центра, щипок на телефоне, демо-доска `/demo`, главная с адресом MCP
- **Изменено**: Symfony 8.2.2, Doctrine ORM 3.8, Vite 8.4, все пакеты обновлены
- **База**: новая таблица `drawing`, миграции `Version20261222010000`, `Version20261222020000`, `Version20261222030000`
- **Файлы**: `src/Service/`, `src/Controller/`, `src/Entity/Drawing.php`, `src/Repository/DrawingRepository.php`, `migrations/`, `config/`, `frontend/src/`, `public/`

### EN
- **Changed**: the project is rebuilt as an MCP board service for AI agents: `/api/mcp`, 12 tools, protocol 2026-07-28 plus legacy `initialize` clients
- **Removed**: login, accounts, old boards API, on-site AI chat, KnpU OAuth and the Security bundle. A board is accessed only by the long key in its `/b/<key>` link
- **Added**: two kinds of boards: stickers and drawing (Excalidraw). Live updates, the agent sees what the user changed (`since_revision`)
- **Added**: view-only link `/v/<view key>`
- **Added**: retention of 7 days after the last edit, 30 days when edited on different days, then a keep/delete question
- **Added**: three link levels on sticker boards, layout around the center, pinch zoom on phones, `/demo` board, home page with the MCP address
- **Changed**: Symfony 8.2.2, Doctrine ORM 3.8, Vite 8.4, all packages updated
- **Database**: new table `drawing`, migrations `Version20261222010000`, `Version20261222020000`, `Version20261222030000`
