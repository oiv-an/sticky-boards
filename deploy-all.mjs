// Deploy ALL (frontend + backend) — одной командой: node deploy-all.mjs
import { execSync } from "child_process";
import path from "path";

// -----------------------------------------------------------------------
// 1. Build frontend (vite → public/index.html, public/assets/, см. frontend/vite.config.js)
// 2. Deploy backend (node deploy-backend.mjs) — архивирует и заливает backend/
//    вместе со встроенным фронт-билдом.
// -----------------------------------------------------------------------

const rootDir = process.cwd();

console.log("═══════════════════════════════════════════════");
console.log("🚀 ПОЛНЫЙ ДЕПЛОЙ STICKY BOARDS");
console.log("═══════════════════════════════════════════════");

try {
    console.log("\n⚡ [1/2] Сборка Frontend...");
    console.log("─────────────────────────────────────────────");
    execSync("npm run build", {
        cwd: path.join(rootDir, "frontend"),
        stdio: "inherit",
    });

    console.log("\n📦 [2/2] Деплой Backend (+ встроенный Frontend)...");
    console.log("─────────────────────────────────────────────");
    execSync("node deploy-backend.mjs", {
        cwd: rootDir,
        stdio: "inherit",
    });

    console.log("\n═══════════════════════════════════════════════");
    console.log("🎉 ВСЁ ЗАДЕПЛОЕНО!");
    console.log("═══════════════════════════════════════════════");
} catch (err) {
    console.error("\n❌ Деплой прервался:", err.message);
    process.exit(1);
}
