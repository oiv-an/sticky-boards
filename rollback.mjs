// Rollback Sticky Boards: current → failed_<ID>, последний bk_* → current
import { NodeSSH } from "node-ssh";
import fs from "fs";
import path from "path";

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

const SSH_KEY_PATH = path.isAbsolute(process.env.DEPLOY_SSH_KEY_PATH)
    ? process.env.DEPLOY_SSH_KEY_PATH
    : path.resolve(FRONT_DIR, process.env.DEPLOY_SSH_KEY_PATH);

const DEPLOY_ROOT = process.env.DEPLOY_REMOTE_PATH;
const CURRENT_DIR = `${DEPLOY_ROOT}/current`;
const KEEP_BACKUPS = 3;
const PHP_BIN = process.env.DEPLOY_PHP_BIN || "/www/server/php/84/bin/php";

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
    if (result.stderr && !result.stderr.toLowerCase().includes("warning")) {
        console.error("  ⚠️", result.stderr);
    }
    return result;
}

async function getDirsByPrefix(prefix) {
    const result = await ssh.execCommand(
        `cd ${DEPLOY_ROOT} && ls -1d ${prefix}_* 2>/dev/null | sort -r || true`,
    );
    return result.stdout
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean);
}

async function rollback() {
    console.log("═══════════════════════════════════════════════");
    console.log("↩️ ROLLBACK STICKY BOARDS");
    console.log("═══════════════════════════════════════════════");

    try {
        console.log("\n🔌 SSH подключение...");
        await ssh.connect(sshConfig);

        const backups = await getDirsByPrefix("bk");
        if (backups.length === 0) {
            console.error("❌ На сервере нет папок bk_* для отката.");
            process.exitCode = 1;
            return;
        }

        const targetBackup = `${DEPLOY_ROOT}/${backups[0]}`;
        const rollbackTs = backups[0].replace(/^bk_/, "");
        const failedDir = `${DEPLOY_ROOT}/failed_${rollbackTs}`;

        console.log(`📦 Бэкап для отката: ${backups[0]}`);

        const hasCurrent = await ssh.execCommand(
            `test -d ${CURRENT_DIR} && echo "yes" || echo "no"`,
        );
        if (hasCurrent.stdout.trim() !== "yes") {
            console.error(
                "❌ Папка current/ не найдена. Авто-rollback невозможен.",
            );
            process.exitCode = 1;
            return;
        }

        await run(
            `chattr -i ${CURRENT_DIR}/public/.user.ini 2>/dev/null; true`,
            "Снятие immutable с .user.ini",
        );
        await run(
            `rm -rf ${failedDir} 2>/dev/null; true`,
            "Очистка старого failed_* если существует",
        );
        await run(
            `mv ${CURRENT_DIR} ${failedDir}`,
            `current → failed_${rollbackTs}`,
        );
        await run(
            `mv ${targetBackup} ${CURRENT_DIR}`,
            `${backups[0]} → current`,
        );

        console.log("\n👤 Установка прав www:www...");
        await run(
            `chown -R www:www ${CURRENT_DIR}`,
            "chown -R www:www current/",
        );
        await run(`chmod -R 755 ${CURRENT_DIR}`, "chmod -R 755 current/");
        await run(`chmod 640 ${CURRENT_DIR}/.env`, "chmod 640 .env");
        await run(
            `test -d ${CURRENT_DIR}/var && chmod -R 775 ${CURRENT_DIR}/var || true`,
            "chmod -R 775 var/",
        );

        console.log("\n🧹 Очистка кеша после отката...");
        await run(
            `rm -rf ${CURRENT_DIR}/var/cache/* 2>&1`,
            "rm -rf var/cache/*",
        );
        await run(
            `cd ${CURRENT_DIR} && ${PHP_BIN} bin/console cache:clear --env=prod --no-debug 2>&1`,
            "cache:clear",
        );
        await run(
            `cd ${CURRENT_DIR} && ${PHP_BIN} bin/console cache:warmup --env=prod --no-debug 2>&1`,
            "cache:warmup",
        );
        await run(
            `chown -R www:www ${CURRENT_DIR}/var && chmod -R 775 ${CURRENT_DIR}/var`,
            "Фиксация прав на var/",
        );

        const failedDirs = await getDirsByPrefix("failed");
        if (failedDirs.length > KEEP_BACKUPS) {
            for (const dir of failedDirs.slice(KEEP_BACKUPS)) {
                await run(
                    `rm -rf ${DEPLOY_ROOT}/${dir}`,
                    `Удаление старого ${dir}`,
                );
            }
        }

        console.log("\n═══════════════════════════════════════════════");
        console.log("✅ ROLLBACK ЗАВЕРШЁН");
        console.log(`📂 Текущая версия: ${CURRENT_DIR}`);
        console.log(`📂 Снятая версия: ${failedDir}`);
        console.log("═══════════════════════════════════════════════");
    } catch (err) {
        console.error("\n❌ Rollback не удался:", err.message || err);
        process.exitCode = 1;
    } finally {
        ssh.dispose();
    }
}

rollback();
