// Deploy script for Sticky Boards backend (Symfony + React build in public/)
// Источник: этот репозиторий (backend/), React уже собран в public/ (npm run build в frontend/)
// Откат: node rollback.mjs (или вручную: mv current failed_TS && mv bk_<ID> current)

import { NodeSSH } from "node-ssh";
import fs from "fs";
import path from "path";
import { ZipArchive } from "archiver";

// ╔═══════════════════════════════════════════════════════════════════════╗
// ║                СТРАТЕГИЯ ДЕПЛОЯ STICKY BOARDS                     ║
// ╠═══════════════════════════════════════════════════════════════════════╣
// ║  Сервер: /www/wwwroot/sticky-boards/                                ║
// ║  nginx root (BT Panel): /www/wwwroot/sticky-boards/current/public   ║
// ║                                                                     ║
// ║  1. Архивируем backend/ (без vendor, var, env, frontend-исходников) ║
// ║  2. Deploy-id на сервере: YYYYMMDD_NNN                              ║
// ║  3. Загружаем в новую папку v_YYYYMMDD_NNN                          ║
// ║  4. .env = backend/.env + backend/.env.prod.local (секреты прода),  ║
// ║     полная перезапись, затем APP_ENV=prod                           ║
// ║  5. composer install --no-dev (guard на vendor)                     ║
// ║  6. var/log из current/ (только логи)                               ║
// ║  7. current → bk_YYYYMMDD_NNN, v_YYYYMMDD_NNN → current             ║
// ║  8. Права www:www, cache:clear + cache:warmup (prod)                ║
// ║  9. Ротация bk_*: 5 за сегодня + последний за каждый прошлый день   ║
// ║ 10. Копия архива и .env → var/deploy/last.zip|last.env              ║
// ║     (для локальных копий по AI_DEPLOY_BACKUP_RULES.md)              ║
// ╚═══════════════════════════════════════════════════════════════════════╝

const FRONT_DIR = "frontend";

function loadEnv() {
    const envPath = path.join(FRONT_DIR, ".env");
    if (!fs.existsSync(envPath)) {
        console.error(`❌ Файл ${envPath} не найден!`);
        process.exit(1);
    }

    const content = fs.readFileSync(envPath, "utf8");
    for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIndex = trimmed.indexOf("=");
        if (eqIndex === -1) continue;
        const key = trimmed.substring(0, eqIndex).trim();
        const value = trimmed.substring(eqIndex + 1).trim();
        if (!process.env[key]) process.env[key] = value;
    }
}

loadEnv();

const required = [
    "DEPLOY_HOST",
    "DEPLOY_USER",
    "DEPLOY_SSH_KEY_PATH",
    "DEPLOY_REMOTE_PATH",
];
const missing = required.filter((v) => !process.env[v]);
if (missing.length > 0) {
    console.error("❌ Нет переменных:", missing.join(", "));
    process.exit(1);
}

// Путь к ключу в frontend/.env указан относительно frontend/
const SSH_KEY_PATH = path.isAbsolute(process.env.DEPLOY_SSH_KEY_PATH)
    ? process.env.DEPLOY_SSH_KEY_PATH
    : path.resolve(FRONT_DIR, process.env.DEPLOY_SSH_KEY_PATH);

const DEPLOY_ROOT = process.env.DEPLOY_REMOTE_PATH;
const CURRENT_DIR = `${DEPLOY_ROOT}/current`;
// Старая версия до перехода на current/ — только как источник логов при первом деплое
const LEGACY_DIR = `${DEPLOY_ROOT}/backend`;
const LOCAL_BACKEND = ".";
const ARCHIVE_NAME = "deploy.zip";
const LAST_DIR = path.join("var", "deploy");
const KEEP_TODAY_BACKUPS = 5;
const WEB_USER = process.env.DEPLOY_WEB_USER || "www";
const WEB_GROUP = process.env.DEPLOY_WEB_GROUP || "www";
// Не полагаемся на системный symlink `/usr/bin/php`: панель может переключить версию.
const PHP_BIN = process.env.DEPLOY_PHP_BIN || "/www/server/php/84/bin/php";
const COMPOSER_BIN = process.env.DEPLOY_COMPOSER_BIN || "/usr/bin/composer";

const EXCLUDE = [
    "vendor/**",
    "var/**",
    ".env",
    ".env.local",
    ".env.*.local",
    ".git/**",
    ".ssh/**",
    ".idea/**",
    "frontend/**",
    "node_modules/**",
    "AI_INSTRUCTIONS.md",
    "README*.md",
    "LICENSE",
    "Dockerfile",
    ".dockerignore",
    "compose.yaml",
    "**/.DS_Store",
    "deploy-all.mjs",
    "deploy-backend.mjs",
    "rollback.mjs",
    "package.json",
    "package-lock.json",
    ARCHIVE_NAME,
];

const sshConfig = {
    host: process.env.DEPLOY_HOST,
    username: process.env.DEPLOY_USER,
    privateKey: fs.readFileSync(SSH_KEY_PATH, "utf8"),
    port: parseInt(process.env.DEPLOY_SSH_PORT || "22", 10),
    readyTimeout: 30000,
    keepaliveInterval: 10000,
};

const ssh = new NodeSSH();

async function run(cmd, label) {
    if (label) console.log(`  → ${label}`);
    const result = await ssh.execCommand(cmd);
    if (result.stdout) console.log(result.stdout);
    if (result.stderr && !result.stderr.includes("warning")) {
        console.error("  ⚠️", result.stderr);
    }
    return result;
}

function getDatePrefix() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
}

async function getNextDeployId(datePrefix) {
    const result = await ssh.execCommand(
        `cd ${DEPLOY_ROOT} && (ls -1d v_${datePrefix}_* bk_${datePrefix}_* 2>/dev/null || true) | sed -E 's/^(v|bk)_${datePrefix}_([0-9]{3}).*/\\2/' | sort -n | tail -1`,
    );

    const lastNumber = parseInt((result.stdout || "").trim() || "0", 10);
    const nextNumber = Number.isFinite(lastNumber) ? lastNumber + 1 : 1;
    return `${datePrefix}_${String(nextNumber).padStart(3, "0")}`;
}

async function assertRemotePathFree(remotePath, label) {
    const result = await ssh.execCommand(
        `test -e ${remotePath} && echo "exists" || echo "free"`,
    );
    if (result.stdout.trim() === "exists") {
        throw new Error(
            `${label} уже существует: ${remotePath}. Деплой остановлен, чтобы не перезаписать рабочую версию.`,
        );
    }
}

async function cleanupBackups(datePrefix) {
    await run(
        `cd ${DEPLOY_ROOT} && tmp="/tmp/sticky_backups_${datePrefix}.txt" && (ls -1d bk_* 2>/dev/null || true) | sort > "$tmp" && grep "^bk_${datePrefix}_" "$tmp" | sort | head -n -${KEEP_TODAY_BACKUPS} | xargs -r rm -rf && for d in $(grep -v "^bk_${datePrefix}_" "$tmp" | sed -E 's/^bk_([0-9]{8})_.*/\\1/' | sort -u); do grep "^bk_\${d}_" "$tmp" | sort | head -n -1 | xargs -r rm -rf; done && rm -f "$tmp"`,
        `Удаление старых: за сегодня оставляем ${KEEP_TODAY_BACKUPS}, за прошлые дни — последний backup каждого дня`,
    );
}

// .env для прода = backend/.env, где ключи заменены/дополнены значениями из backend/.env.prod.local
function buildProdEnv() {
    const basePath = path.join(LOCAL_BACKEND, ".env");
    const prodPath = path.join(LOCAL_BACKEND, ".env.prod.local");
    if (!fs.existsSync(basePath))
        throw new Error(`ENV-файл не найден: ${basePath}`);
    if (!fs.existsSync(prodPath))
        throw new Error(`Секреты прода не найдены: ${prodPath}`);

    const parse = (text) => {
        const map = new Map();
        for (const line of text.split("\n")) {
            const m = line.match(/^\s*([A-Z0-9_]+)\s*=(.*)$/);
            if (m) map.set(m[1], m[2]);
        }
        return map;
    };

    const prod = parse(fs.readFileSync(prodPath, "utf8"));
    const used = new Set();
    const out = fs
        .readFileSync(basePath, "utf8")
        .split("\n")
        .map((line) => {
            const m = line.match(/^\s*([A-Z0-9_]+)\s*=/);
            if (m && prod.has(m[1])) {
                used.add(m[1]);
                return `${m[1]}=${prod.get(m[1])}`;
            }
            return line;
        });
    const extra = [...prod.keys()].filter((k) => !used.has(k));
    if (extra.length) {
        out.push("", "###> prod secrets (.env.prod.local) ###");
        for (const k of extra) out.push(`${k}=${prod.get(k)}`);
    }
    return out.join("\n").replace(/^APP_ENV=.*$/m, "APP_ENV=prod") + "\n";
}

async function deploy() {
    const datePrefix = getDatePrefix();
    const prodEnvFile = path.join(LAST_DIR, "deploy.env.tmp");

    console.log("═══════════════════════════════════════════════");
    console.log("🚀 ДЕПЛОЙ BACKEND (Symfony + React) → Sticky Boards");
    console.log(`📍 Суточный префикс: ${datePrefix}`);
    console.log("═══════════════════════════════════════════════");

    if (!fs.existsSync(path.join(LOCAL_BACKEND, "public", "index.html"))) {
        console.error(
            "❌ public/index.html не найден — сначала соберите фронт (node deploy-all.mjs)",
        );
        process.exit(1);
    }

    fs.mkdirSync(LAST_DIR, { recursive: true });
    fs.writeFileSync(prodEnvFile, buildProdEnv(), { mode: 0o600 });

    console.log("\n📦 Архивация backend/...");
    await zipDirectory(LOCAL_BACKEND, ARCHIVE_NAME, EXCLUDE);

    let success = false;
    try {
        console.log("\n🔌 SSH подключение...");
        await ssh.connect(sshConfig);

        const runtimeCheck = await ssh.execCommand(
            `test -x ${PHP_BIN} && ${PHP_BIN} -r 'exit(PHP_VERSION_ID >= 80400 ? 0 : 1);'`,
        );
        if (runtimeCheck.code !== 0) {
            throw new Error(`PHP runtime недоступен: ${PHP_BIN}`);
        }
        const phpVersion = await ssh.execCommand(
            `${PHP_BIN} -r 'echo PHP_VERSION;'`,
        );
        console.log(
            `  → PHP runtime: ${PHP_BIN} (${phpVersion.stdout.trim()})`,
        );

        const deployId = await getNextDeployId(datePrefix);
        const newDir = `${DEPLOY_ROOT}/v_${deployId}`;
        const backupDir = `${DEPLOY_ROOT}/bk_${deployId}`;

        console.log(`📍 Deploy ID: ${deployId}`);
        console.log(`📦 Новая версия: v_${deployId}`);
        console.log(`↩️ Backup текущей версии: bk_${deployId}`);

        await assertRemotePathFree(newDir, "Папка новой версии");
        await assertRemotePathFree(backupDir, "Папка backup");

        await run(`mkdir ${newDir}`, `Создание v_${deployId}/ без перезаписи`);

        console.log(`\n⬆️ Загрузка архива...`);
        await ssh.putFile(ARCHIVE_NAME, `${newDir}/${ARCHIVE_NAME}`);

        await run(
            `cd ${newDir} && unzip -q -o ${ARCHIVE_NAME} && rm ${ARCHIVE_NAME}`,
            "Распаковка",
        );

        await ssh.putFile(prodEnvFile, `${newDir}/.env`);
        console.log(
            "  → .env (backend/.env + .env.prod.local) полностью перезаписал .env новой версии",
        );
        await run(
            `sed -i -E 's/^APP_ENV=.*/APP_ENV=prod/' ${newDir}/.env && chmod 640 ${newDir}/.env`,
            "APP_ENV → prod после полной загрузки .env",
        );

        // НЕ копируем var/cache — там DI Container старой версии.
        await run(
            `mkdir -p ${newDir}/var/cache ${newDir}/var/log`,
            "Создание var/cache и var/log (чистый)",
        );
        const logSource = await ssh.execCommand(
            `test -d ${CURRENT_DIR}/var/log && echo "${CURRENT_DIR}" || (test -d ${LEGACY_DIR}/var/log && echo "${LEGACY_DIR}" || echo "")`,
        );
        const logDir = logSource.stdout.trim();
        if (logDir) {
            await run(
                `cp -a ${logDir}/var/log/. ${newDir}/var/log/ 2>/dev/null; true`,
                `var/log из ${logDir} → новая версия`,
            );
        }

        console.log("\n📦 composer install...");
        const composerResult = await run(
            `cd ${newDir} && COMPOSER_ALLOW_SUPERUSER=1 ${PHP_BIN} ${COMPOSER_BIN} install --no-dev --no-scripts --optimize-autoloader --no-interaction 2>&1 | tail -5`,
            `composer install через ${PHP_BIN}`,
        );

        // GUARD: vendor должен собраться. Иначе current НЕ трогаем.
        const vendorCheck = await ssh.execCommand(
            `test -f ${newDir}/vendor/autoload_runtime.php && echo "ok" || echo "missing"`,
        );
        if (composerResult.code !== 0 || vendorCheck.stdout.trim() !== "ok") {
            await ssh.execCommand(`rm -rf ${newDir}`);
            throw new Error(
                `composer install не собрал vendor (autoload_runtime.php отсутствует). ` +
                    `current НЕ тронут — прод жив. Битая версия v_${deployId} удалена.`,
            );
        }

        console.log("\n🔄 Переключение версий...");
        await assertRemotePathFree(
            backupDir,
            "Папка backup перед переключением",
        );
        const hasCurrentDir = await ssh.execCommand(
            `test -d ${CURRENT_DIR} && echo "yes" || echo "no"`,
        );
        if (hasCurrentDir.stdout.trim() === "yes") {
            await run(
                `chattr -i ${CURRENT_DIR}/public/.user.ini 2>/dev/null; true`,
            );
            await run(
                `mv ${CURRENT_DIR} ${backupDir}`,
                `current → bk_${deployId}`,
            );
        }
        await run(`mv ${newDir} ${CURRENT_DIR}`, `v_${deployId} → current`);
        // BT Panel держит current/.user.ini (open_basedir, chattr +i): переносим его в новую версию
        await run(
            `if [ -f ${backupDir}/.user.ini ]; then chattr -i ${backupDir}/.user.ini; cp -a ${backupDir}/.user.ini ${CURRENT_DIR}/.user.ini; fi; true`,
            ".user.ini панели → новая версия",
        );

        console.log(`\n👤 Установка прав ${WEB_USER}:${WEB_GROUP}...`);
        await run(
            `chown -R ${WEB_USER}:${WEB_GROUP} ${CURRENT_DIR}`,
            `chown -R ${WEB_USER}:${WEB_GROUP} current/`,
        );
        await run(
            `find ${CURRENT_DIR} -type d -exec chmod 755 {} +`,
            "chmod 755 для директорий",
        );
        await run(
            `find ${CURRENT_DIR} -type f -exec chmod 644 {} +`,
            "chmod 644 для файлов",
        );
        await run(
            `chmod 755 ${CURRENT_DIR}/public/index.php ${CURRENT_DIR}/bin/console`,
            "chmod 755 index.php, bin/console",
        );
        await run(`chmod 640 ${CURRENT_DIR}/.env`, "chmod 640 .env");
        await run(
            `mkdir -p ${CURRENT_DIR}/var/cache/prod ${CURRENT_DIR}/var/log`,
            "Создание cache/log каталогов",
        );
        await run(
            `chown -R ${WEB_USER}:${WEB_GROUP} ${CURRENT_DIR}/var`,
            `chown -R ${WEB_USER}:${WEB_GROUP} var/`,
        );
        await run(`chmod -R 775 ${CURRENT_DIR}/var`, "chmod -R 775 var/");

        console.log(
            "\n🧹 Очистка кеша (полная, чтобы убить любой старый Container)...",
        );
        await run(
            `rm -rf ${CURRENT_DIR}/var/cache/* 2>&1`,
            "rm -rf var/cache/*",
        );
        const cacheClear = await run(
            `cd ${CURRENT_DIR} && ${PHP_BIN} bin/console cache:clear --env=prod --no-debug 2>&1`,
            "cache:clear",
        );
        const cacheWarmup = await run(
            `cd ${CURRENT_DIR} && ${PHP_BIN} bin/console cache:warmup --env=prod --no-debug 2>&1`,
            "cache:warmup",
        );
        if (cacheClear.code !== 0 || cacheWarmup.code !== 0) {
            throw new Error(
                "Symfony cache не собран после переключения release",
            );
        }
        await run(
            `chown -R ${WEB_USER}:${WEB_GROUP} ${CURRENT_DIR}/var && chmod -R 775 ${CURRENT_DIR}/var`,
            "Финальная фиксация прав на var/",
        );

        console.log("\n🗑️ Безопасная очистка старых бэкапов...");
        await cleanupBackups(datePrefix);

        const checkResult = await ssh.execCommand(
            `test -f ${CURRENT_DIR}/public/index.html && echo "FRONT_OK" || echo "FRONT_MISSING"`,
        );
        const hasFront = checkResult.stdout.includes("FRONT_OK");

        const lsResult = await ssh.execCommand(
            `cd ${DEPLOY_ROOT} && ls -1d bk_* 2>/dev/null || echo "(нет бэкапов)"`,
        );
        console.log("\n📂 Бэкапы на сервере:");
        console.log(lsResult.stdout);

        success = true;
        console.log("\n═══════════════════════════════════════════════");
        console.log("🎉 ДЕПЛОЙ BACKEND ЗАВЕРШЁН!");
        console.log(`📂 Backend: ${CURRENT_DIR}/`);
        console.log(
            `📂 Frontend: ${hasFront ? "✅ public/index.html" : "⚠️ public/index.html отсутствует — запустите deploy-all.mjs"}`,
        );
        console.log(
            `↩️ Откат: node rollback.mjs (или SSH: cd ${DEPLOY_ROOT} && mv current failed_$(date +%s) && mv ${backupDir} current)`,
        );
        console.log(
            `💾 Для локальной копии: ${LAST_DIR}/last.zip + ${LAST_DIR}/last.env`,
        );
        console.log("═══════════════════════════════════════════════");
    } catch (err) {
        console.error("\n❌ Деплой не удался:", err.message || err);
        process.exitCode = 1;
    } finally {
        if (success) {
            fs.renameSync(ARCHIVE_NAME, path.join(LAST_DIR, "last.zip"));
            fs.renameSync(prodEnvFile, path.join(LAST_DIR, "last.env"));
            fs.chmodSync(path.join(LAST_DIR, "last.env"), 0o600);
        } else {
            if (fs.existsSync(ARCHIVE_NAME)) fs.unlinkSync(ARCHIVE_NAME);
            if (fs.existsSync(prodEnvFile)) fs.unlinkSync(prodEnvFile);
        }
        ssh.dispose();
    }
}

function zipDirectory(source, out, excludeGlobs = []) {
    // archiver 8: class-based API
    const archive = new ZipArchive({ zlib: { level: 9 } });
    const stream = fs.createWriteStream(out);

    return new Promise((resolve, reject) => {
        archive
            .glob("**/*", { cwd: source, dot: true, ignore: excludeGlobs })
            .on("error", (err) => reject(err))
            .pipe(stream);
        stream.on("close", () => {
            const sizeMB = (fs.statSync(out).size / 1024 / 1024).toFixed(2);
            console.log(`📦 Архив: ${sizeMB} MB`);
            resolve();
        });
        archive.finalize();
    });
}

deploy();
