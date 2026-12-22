# Sticky Boards

[Русская версия](README.ru.md)

An online whiteboard that AI agents and people edit together. An agent connects over MCP, draws a board and returns a link. You open the link in a browser, move and edit things. The agent reads your changes back and continues.

**Try it:** https://sticky.ivol.pro shows live samples of everything the boards can do.

There is no login. A board is opened by the long key in its link, and whoever has the link can edit the board.

## How it works

1. Give your agent the MCP address of the site: `https://<your site>/api/mcp`.
2. The agent creates a board and shows you the link `https://<your site>/b/<key>`.
3. You edit the board in a browser. Changes appear on both sides within about a second.
4. The agent asks for the board again, or only for what changed since the revision it saw last.

Connecting Claude Code:

```bash
claude mcp add --transport http sticky https://<your site>/api/mcp
```

Any other MCP client that supports HTTP transport works the same way.

## Boards

- **Stickers.** Colored sticky notes with tags. A shared tag draws a line between stickers, `#tag` marks the main sticker of a topic, and the automatic layout builds a mind map around the central sticker.
- **Drawing.** An [Excalidraw](https://github.com/excalidraw/excalidraw) canvas: shapes, text, arrows, frames, images.
- **Charts.** A page of cards, each one an [ECharts](https://echarts.apache.org/) chart (the agent sends the option as JSON) or a [Mermaid](https://mermaid.js.org/) diagram (flowchart, sequence, gantt, ER and others, written as text). You edit the JSON or the text in the browser and see the result at once. A card can also hold live code: a [Three.js](https://threejs.org/) 3D scene or a [p5.js](https://p5js.org/) sketch written by the agent. The code runs in the viewer's browser inside an isolated frame with no access to the page and no network.

Every board has two links: `/b/<key>` to edit and `/v/<view key>` to only watch it live.

## MCP tools

| Tool                                                                          | What it does                                         |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| `create_sticker_board`, `add_stickers`, `update_stickers`, `arrange_stickers` | sticker boards                                       |
| `create_board`, `add_elements`, `update_elements`                             | drawing boards                                       |
| `create_chart_board`, `add_charts`, `update_charts`                           | chart boards                                         |
| `get_board`                                                                   | board content, or only changes with `since_revision` |
| `delete_elements`                                                             | removes stickers, elements or charts                 |
| `get_view_link`                                                               | view-only link                                       |
| `rename_board`, `delete_board`                                                | board itself                                         |

## Retention

A board lives 7 days after its last edit. A board edited on different days lives 30 days, then the page asks whether to keep it and waits 7 more days.

## Run on your own computer

You need only [Docker](https://docs.docker.com/get-docker/). Everything stays on your machine: the site, the database and the boards.

```bash
git clone https://github.com/oiv-an/sticky-boards.git
cd sticky-boards
docker compose up -d --build
```

Open http://localhost:8000 and connect your agent to the local address:

```bash
claude mcp add --transport http sticky http://localhost:8000/api/mcp
```

Ask the agent to draw something. It answers with a link like `http://localhost:8000/b/<key>`: open it in the browser of the same computer.

- Another port: `PORT=9000 docker compose up -d --build`.
- Stop: `docker compose down`. Boards are kept in a Docker volume; `docker compose down -v` deletes them.
- Update: `git pull`, then `docker compose up -d --build`.
- To open boards from a phone or another computer in your network, use the computer's address instead of `localhost`, in the MCP address as well: links are built from the address the agent connects to.

### On a server

Put the site behind HTTPS (a reverse proxy in front of the container) and set your own values:

```bash
APP_SECRET=$(openssl rand -hex 32) DB_PASSWORD=<password> DEFAULT_URI=https://<your site> docker compose up -d --build
```

## Run without Docker

Requirements: PHP 8.4, Composer, MySQL 8 or MariaDB 10.11, Node.js 22.

```bash
composer install
cp .env .env.local          # then put your real APP_SECRET and DATABASE_URL into .env.local
php bin/console doctrine:migrations:migrate
cd frontend && npm ci && npm run build
```

Point the web server to `public/`: requests to `/api/` go to `public/index.php`, existing files are served as they are, everything else gets `public/index.html`. `public/.htaccess` does this for Apache.

For development run `symfony serve` (or `php -S 127.0.0.1:8000 -t public`) and `npm run dev` in `frontend/`.

## Settings

Tracked files contain placeholders and paths only. Real values live in git-ignored files.

| File              | What is inside                                                                               |
| ----------------- | -------------------------------------------------------------------------------------------- |
| `.env`            | placeholders, tracked                                                                        |
| `.env.local`      | local values: `APP_SECRET`, `DATABASE_URL`                                                   |
| `.env.prod.local` | production values, merged over `.env` by the deploy script                                   |
| `frontend/.env`   | deploy settings: server, user and the **path** to your SSH key (see `frontend/.env.example`) |

Error reports to Telegram are optional. To get them, create your own bot and set `TG_ERROR_BOT_TOKEN` and `TG_ERROR_CHAT_ID` (and `TG_ERROR_THREAD_ID` for a forum topic). While they are empty, nothing is sent.

## Deploy script

`node deploy-all.mjs` builds the frontend, uploads the project over SSH into a new release folder, installs PHP dependencies, switches `current` to the new release and keeps backups. `node rollback.mjs` returns the previous release. Both read `frontend/.env`. Database migrations are not run by the script.

## Tech

PHP 8.4, Symfony 8, Doctrine ORM 3, MySQL/MariaDB, React 19, Vite, Excalidraw, ECharts, Mermaid, Three.js, p5.js.

## License

Free for individuals, for any purpose, including earning money with it. Free for non-profit organizations and educational institutions.

Use inside a commercial organization (a company or any other legal entity that works for profit) needs a license: 50 USD paid once in USDT (TRC20, BEP20 or TON) at https://sticky.ivol.pro/license. It is perpetual and gives the organization all rights to the code: use, modify, embed in its own products and services. The license is issued automatically after the payment. See [LICENSE](LICENSE).

Third-party libraries keep their own licenses; p5.js is LGPL-2.1 and is shipped as a separate unmodified file.
