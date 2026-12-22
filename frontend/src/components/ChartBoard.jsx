import { useEffect, useRef, useState } from "react";
import useBoardSession from "../hooks/useBoardSession";
import useStickers from "../hooks/useStickers";
import { fitNarrow, safeOption, seriesProblem } from "../utils/chartOption";
import { FRAME, loadLibs } from "../utils/sandbox";
import { beat, join, leave, RUN, started } from "../utils/sandboxGuard";
import { Gone, KeepBanner, TitleAndStatus } from "./BoardChrome";
import Icon from "./Icon";
import ShareButtons from "./ShareButtons";

const RENDER_DELAY_MS = 250;
// Code restarts the whole frame, so it waits longer for a pause in typing
const RUN_DELAY_MS = 700;
// Below this chart width (a phone) pies are drawn smaller, see fitNarrow()
const NARROW_WIDTH = 480;
// Same limits as ChartEditor.php
const MAX_SOURCE = 200000;
const SAMPLES = {
    echarts: JSON.stringify(
        {
            tooltip: {},
            xAxis: { type: "category", data: ["A", "B", "C", "D"] },
            yAxis: { type: "value" },
            series: [{ type: "bar", data: [12, 20, 15, 8] }],
        },
        null,
        4,
    ),
    mermaid: "flowchart LR\n    a[Start] --> b{Check}\n    b -->|yes| c[Done]\n    b -->|no| a",
    three: `const scene = new THREE.Scene();
scene.background = new THREE.Color("#101425");
const camera = new THREE.PerspectiveCamera(50, container.clientWidth / container.clientHeight, 0.1, 100);
camera.position.set(0, 0, 6);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(container.clientWidth, container.clientHeight);
container.append(renderer.domElement);

const knot = new THREE.Mesh(
    new THREE.TorusKnotGeometry(1.3, 0.42, 220, 32),
    new THREE.MeshStandardMaterial({ color: "#6c8cff", roughness: 0.25, metalness: 0.6 }),
);
scene.add(knot);
scene.add(new THREE.HemisphereLight("#ffffff", "#202040", 1.2));
const light = new THREE.DirectionalLight("#ffd9a0", 3);
light.position.set(3, 4, 5);
scene.add(light);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

addEventListener("resize", () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
});
renderer.setAnimationLoop((time) => {
    knot.rotation.set(time / 3000, time / 2000, 0);
    controls.update();
    renderer.render(scene, camera);
});`,
    p5: `function setup() {
    createCanvas(windowWidth, windowHeight);
    noStroke();
}

function draw() {
    background(16, 20, 37, 40);
    for (let i = 0; i < 60; i++) {
        const angle = i * 0.4 + frameCount * 0.02;
        const radius = 40 + i * 3 + 30 * sin(frameCount * 0.03 + i);
        fill(100 + i * 2, 140, 255 - i * 2);
        circle(width / 2 + cos(angle) * radius, height / 2 + sin(angle) * radius, 6 + i * 0.15);
    }
}

function windowResized() {
    resizeCanvas(windowWidth, windowHeight);
}`,
};
const SOURCE_LABELS = { echarts: "JSON", mermaid: "Текст" };

const newId = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
        b.toString(16).padStart(2, "0"),
    ).join("");

// Cards the server has not placed yet go to the end
const byOrder = (a, b) => {
    const left = a.index ?? "~";
    const right = b.index ?? "~";
    return left < right ? -1 : left > right ? 1 : 0;
};

function EChartsView({ source, onError }) {
    const ref = useRef(null);
    const chartRef = useRef(null);
    const [ready, setReady] = useState(false);
    const [narrow, setNarrow] = useState(false);

    useEffect(() => {
        let cancelled = false;
        let observer = null;
        // ECharts is heavy: loaded only when a chart is on the page
        import("echarts").then((echarts) => {
            if (cancelled || !ref.current) return;
            chartRef.current = echarts.init(ref.current);
            observer = new ResizeObserver(([entry]) => {
                chartRef.current?.resize();
                setNarrow(entry.contentRect.width < NARROW_WIDTH);
            });
            observer.observe(ref.current);
            setReady(true);
        });
        return () => {
            cancelled = true;
            observer?.disconnect();
            chartRef.current?.dispose();
            chartRef.current = null;
        };
    }, []);

    useEffect(() => {
        if (!ready) return undefined;
        const timer = setTimeout(() => {
            try {
                const option = safeOption(JSON.parse(source));
                // notMerge: parts removed from the option must disappear from the chart
                chartRef.current.setOption(narrow ? fitNarrow(option) : option, true);
                onError(seriesProblem(option, chartRef.current));
            } catch (e) {
                // The last good chart stays on screen while the text is broken
                onError(e.message);
            }
        }, RENDER_DELAY_MS);
        return () => clearTimeout(timer);
    }, [source, ready, narrow, onError]);

    return <div ref={ref} className="chart-view" />;
}

let mermaidLoading = null;
let mermaidCounter = 0;
const loadMermaid = () =>
    (mermaidLoading ??= import("mermaid").then(({ default: mermaid }) => {
        // strict: no HTML labels with scripts, no click handlers from the diagram text
        mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            suppressErrorRendering: true,
        });
        return mermaid;
    }));

function MermaidView({ source, onError }) {
    const [svg, setSvg] = useState("");

    useEffect(() => {
        let cancelled = false;
        const timer = setTimeout(() => {
            loadMermaid()
                .then((mermaid) => mermaid.render(`mermaid-${++mermaidCounter}`, source))
                .then((result) => {
                    if (cancelled) return;
                    setSvg(result.svg);
                    onError(null);
                })
                .catch((e) => !cancelled && onError(e.message));
        }, RENDER_DELAY_MS);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [source, onError]);

    // The SVG is built and sanitized by Mermaid in strict mode
    return <div className="chart-view mermaid" dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Three.js or p5.js code in an isolated frame, see utils/sandbox.js. A new code version gets a new frame. */
function SandboxView({ source, format, onError }) {
    const ref = useRef(null);
    const member = useRef(null);
    const [code, setCode] = useState(source);
    // What the watchdog decided for a code version (utils/sandboxGuard.js); a new version runs again
    const [guard, setGuard] = useState(null);
    const mode = guard?.code === code ? guard.mode : RUN;

    useEffect(() => {
        const timer = setTimeout(() => setCode(source), RUN_DELAY_MS);
        return () => clearTimeout(timer);
    }, [source]);

    useEffect(() => {
        const m = join(
            (next, message) => {
                setGuard({ code, mode: next });
                if (message) onError(message);
            },
            () => {
                const box = ref.current?.getBoundingClientRect();
                return !!box && box.bottom > 0 && box.top < window.innerHeight;
            },
        );
        member.current = m;
        return () => leave(m);
    }, [code, onError]);

    useEffect(() => {
        const frame = ref.current;
        const m = member.current;
        // No frame while the watchdog holds or has stopped the card
        if (!frame || !m) return undefined;
        let cancelled = false;
        const onMessage = (e) => {
            if (e.source !== frame.contentWindow || !e.data) return;
            beat(m);
            if (e.data.sandboxError) onError(e.data.sandboxError);
            if (!e.data.sandboxReady) return;
            onError(null);
            loadLibs(format)
                .then((libs) => {
                    if (cancelled) return;
                    frame.contentWindow.postMessage({ format, code, libs }, "*");
                    started(m);
                })
                .catch((error) => !cancelled && onError(error.message));
        };
        window.addEventListener("message", onMessage);
        return () => {
            cancelled = true;
            window.removeEventListener("message", onMessage);
        };
    }, [format, code, mode, onError]);

    if (mode !== RUN) return <div className="chart-view" />;

    return (
        <iframe
            key={code}
            ref={ref}
            className="chart-view sandbox"
            title={format}
            // No allow-same-origin: the code must not reach this page
            sandbox="allow-scripts"
            srcDoc={FRAME}
        />
    );
}

const VIEWS = { echarts: EChartsView, mermaid: MermaidView };

/** The picture of one card without the card around it: the home page shows its samples with it. */
export function ChartView({ format, source, onError }) {
    const View = VIEWS[format] ?? SandboxView;
    return <View source={source} format={format} onError={onError} />;
}

function ChartCard({ chart, store, readOnly }) {
    const [open, setOpen] = useState(false);
    const [error, setError] = useState(null);
    const View = VIEWS[chart.format] ?? SandboxView;
    // One undo step per visit of a field, not per key
    const field = (name) => ({
        value: chart[name],
        onFocus: store.begin,
        onBlur: store.end,
        onChange: (e) => store.patch([[chart.id, { [name]: e.target.value }]]),
    });

    return (
        <section className="chart-card" style={{ width: chart.width }}>
            <header className="chart-card-head">
                {readOnly ? (
                    <h2>{chart.title}</h2>
                ) : (
                    <input
                        className="chart-card-title"
                        aria-label="Название"
                        maxLength={255}
                        {...field("title")}
                    />
                )}
                {!readOnly && (
                    <>
                        <button onClick={() => setOpen(!open)} aria-pressed={open}>
                            {SOURCE_LABELS[chart.format] ?? "Код"}
                        </button>
                        <button
                            className="icon"
                            aria-label="Удалить"
                            onClick={() => store.commit([[chart.id, { isDeleted: true }]])}
                        >
                            <Icon name="trash" />
                        </button>
                    </>
                )}
            </header>
            <div style={{ height: chart.height }}>
                <View source={chart.source} format={chart.format} onError={setError} />
            </div>
            {error && <pre className="chart-error">{error}</pre>}
            {open && !readOnly && (
                <textarea
                    className="chart-source"
                    aria-label="Исходник"
                    spellCheck={false}
                    maxLength={MAX_SOURCE}
                    {...field("source")}
                />
            )}
        </section>
    );
}

export default function ChartBoard({ path, board, readOnly }) {
    const [charts, store] = useStickers(board.elements);
    const session = useBoardSession(path, board, store.scene, readOnly);
    const { markDirty } = session;

    useEffect(() => {
        store.listen(markDirty);
    }, [store, markDirty]);

    if (session.state.status === "gone") return <Gone />;

    const live = [...charts.values()].filter((c) => !c.isDeleted).sort(byOrder);
    const add = (format) =>
        store.commit([
            [
                newId(),
                {
                    type: "chart",
                    format,
                    title: "",
                    source: SAMPLES[format],
                    x: 0,
                    y: 0,
                    width: 640,
                    height: 420,
                    isDeleted: false,
                },
            ],
        ]);

    return (
        <div className="board">
            <KeepBanner session={session} />
            <header className="sticker-header">
                <TitleAndStatus session={session} />
                <span className="sticker-spacer" />
                {!readOnly && (
                    <>
                        <button className="icon" onClick={store.undo} aria-label="Отменить"><Icon name="undo" /></button>
                        <button className="icon" onClick={store.redo} aria-label="Вернуть"><Icon name="redo" /></button>
                        <button onClick={() => add("echarts")}>+ График</button>
                        <button onClick={() => add("mermaid")}>+ Диаграмма</button>
                        <button onClick={() => add("three")}>+ 3D</button>
                        <button onClick={() => add("p5")}>+ Скетч</button>
                        <ShareButtons session={session} />
                        <button className="icon" onClick={session.remove} aria-label="Удалить доску"><Icon name="trash" /></button>
                    </>
                )}
            </header>
            <main className="chart-list">
                {live.map((chart) => (
                    <ChartCard key={chart.id} chart={chart} store={store} readOnly={readOnly} />
                ))}
            </main>
        </div>
    );
}
