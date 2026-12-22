// Sends uncaught frontend errors to the backend (/api/client-error -> optional Telegram bot of the site owner).
// The bot token is never in JS. Max ~5 reports per page load, same error sent once.

const sent = new Set();
let budget = 5;

function report(payload) {
    try {
        const key = `${payload.message}|${payload.source}|${payload.line}`;
        if (sent.has(key) || budget <= 0) return;
        sent.add(key);
        budget--;

        const body = JSON.stringify({
            ...payload,
            url: window.location.href,
            userAgent: navigator.userAgent,
        }).slice(0, 5000);

        fetch("/api/client-error", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            keepalive: true,
            credentials: "same-origin",
        }).catch(() => {});
    } catch {
        // never break the app because of the reporter
    }
}

export function initErrorReporter() {
    window.addEventListener("error", (e) => {
        if (!e.message) return; // resource load errors
        report({
            type: "error",
            message: String(e.message).slice(0, 500),
            source: e.filename || "",
            line: e.lineno || 0,
            column: e.colno || 0,
            stack: (e.error && e.error.stack
                ? String(e.error.stack)
                : ""
            ).slice(0, 3000),
        });
    });

    window.addEventListener("unhandledrejection", (e) => {
        const r = e.reason;
        report({
            type: "unhandledrejection",
            message: String(
                (r && r.message) || r || "Unhandled rejection",
            ).slice(0, 500),
            source: "",
            line: 0,
            stack: (r && r.stack ? String(r.stack) : "").slice(0, 3000),
        });
    });
}
