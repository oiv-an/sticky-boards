// Libraries stay separate unmodified files in /assets (p5.js is LGPL), fetched only when a card needs them.
// Relative paths: the `exports` field of three does not list build/.
import threeCoreUrl from "../../node_modules/three/build/three.core.js?url";
import threeUrl from "../../node_modules/three/build/three.module.js?url";
import orbitUrl from "../../node_modules/three/examples/jsm/controls/OrbitControls.js?url";
import p5Url from "../../node_modules/p5/lib/p5.min.js?url";

const LIBS = {
    three: { core: threeCoreUrl, three: threeUrl, orbit: orbitUrl },
    p5: { p5: p5Url },
};
const loading = new Map();

const text = (url) =>
    fetch(url).then((response) => {
        if (!response.ok)
            throw new Error(`Library not loaded: ${response.status}`);
        return response.text();
    });

/** Library sources as text: the frame cannot fetch anything itself. */
export const loadLibs = (format) => {
    if (!loading.has(format)) {
        const entries = Object.entries(LIBS[format]);
        const promise = Promise.all(entries.map(([, url]) => text(url))).then(
            (texts) =>
                Object.fromEntries(
                    entries.map(([name], i) => [name, texts[i]]),
                ),
        );
        // A failed download must not be remembered
        promise.catch(() => loading.delete(format));
        loading.set(format, promise);
    }
    return loading.get(format);
};

/**
 * Document of the frame that runs code written by an agent or by whoever has the edit link.
 * The frame is sandboxed without allow-same-origin, so it has its own empty origin: no access to
 * this page, its storage or the board key. The policy below also closes the network, so the code
 * cannot load or send anything. Libraries and code arrive in one message and are turned into blob URLs.
 */
export const FRAME = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; worker-src blob:">
<style>
html, body, #container { width: 100%; height: 100%; margin: 0; overflow: hidden; background: #fff; }
canvas { display: block; }
</style>
</head>
<body>
<div id="container"></div>
<script>
const report = (error) => parent.postMessage({ sandboxError: String((error && error.message) || error) }, "*");
addEventListener("error", (e) => report(e.message));
addEventListener("unhandledrejection", (e) => report(e.reason));
const blob = (source) => URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
const script = (fields) => document.body.append(Object.assign(document.createElement("script"), fields));

addEventListener("message", async (e) => {
    if (e.source !== parent || !e.data || !e.data.libs) return;
    const { format, code, libs } = e.data;
    try {
        if (format === "three") {
            // three.module.js imports its core by a relative path, which a blob URL cannot resolve
            const three = blob(libs.three.replaceAll("./three.core.js", blob(libs.core)));
            const THREE = await import(three);
            const { OrbitControls } = await import(blob(libs.orbit.replace(/from\\s*['"]three['"]/, "from '" + three + "'")));
            const AsyncFunction = (async () => {}).constructor;
            await new AsyncFunction("THREE", "OrbitControls", "container", code)(THREE, OrbitControls, document.getElementById("container"));
        } else {
            // Global mode: p5 starts by itself when it finds setup() or draw() on load
            document.getElementById("container").remove();
            script({ textContent: code });
            script({ src: blob(libs.p5) });
        }
    } catch (error) {
        report(error);
    }
}, { once: true });
// The page stops the frame when these stop coming: an endless loop cannot report itself
setInterval(() => parent.postMessage({ sandboxAlive: true }, "*"), 1000);
parent.postMessage({ sandboxReady: true }, "*");
</script>
</body>
</html>`;
