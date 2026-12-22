import { lazy, Suspense, useEffect, useRef, useState } from "react";
import DrawingPicture from "../components/DrawingPicture";
import StickerPicture from "../components/StickerPicture";
import { boardRequest } from "../utils/boardRequest";
import { SHOWCASE } from "../utils/showcase";

// The same code that draws cards on a chart board; ECharts, Mermaid, three.js and p5.js load on demand
const ChartView = lazy(() =>
    import("../components/ChartBoard").then((m) => ({ default: m.ChartView })),
);

const KINDS = [
    ["chart", "Графики, диаграммы, 3D"],
    ["stickers", "Стикеры"],
    ["drawing", "Рисование"],
];

const USES = [
    ["Компании", "Дашборды, воронки, планы и схемы процессов из данных, которые уже есть у агента."],
    ["Рисование и 3D", "Сцены на Three.js, генеративная графика на p5.js, иллюстрации и визуальные объяснения."],
    ["Мышление", "Мозговой штурм в цветных стикерах и схемы от руки, которые удобно двигать самому."],
];

/** A live sample. It runs only while it is on the screen: two 3D scenes at once are heavy for a laptop. */
function Live({ format, source, label, className = "" }) {
    const ref = useRef(null);
    const [shown, setShown] = useState(false);
    const [error, setError] = useState(null);

    useEffect(() => {
        const observer = new IntersectionObserver(
            ([entry]) => setShown(entry.isIntersecting),
            { rootMargin: "120px" },
        );
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, []);

    return (
        <figure className={`landing-live ${format} ${className}`}>
            <div ref={ref} className="landing-live-view">
                {shown && (
                    <Suspense fallback={null}>
                        <ChartView format={format} source={source} onError={setError} />
                    </Suspense>
                )}
            </div>
            {error && <pre className="chart-error">{error}</pre>}
            {label && <figcaption>{label}</figcaption>}
        </figure>
    );
}

const Feature = ({ tag, title, text, children }) => (
    <section className="landing-feature">
        <div className="landing-feature-head">
            <span className="landing-tag">{tag}</span>
            <h2>{title}</h2>
            <p>{text}</p>
        </div>
        {children}
    </section>
);

export default function HomePage() {
    const [copied, setCopied] = useState(null);
    const [error, setError] = useState(null);
    const address = `${window.location.origin}/api/mcp`;
    const lines = [
        ["Адрес MCP", address],
        ["Claude Code", `claude mcp add --transport http sticky ${address}`],
    ];

    const copy = (text) =>
        navigator.clipboard.writeText(text).then(() => setCopied(text));

    const create = (kind) =>
        boardRequest(`/b?kind=${kind}`, { method: "POST" })
            .then(({ url }) => window.location.assign(new URL(url).pathname))
            .catch((e) => setError(e.message));

    const buttons = (
        <div className="landing-actions">
            {KINDS.map(([kind, label]) => (
                <button key={kind} onClick={() => create(kind)}>
                    {label}
                </button>
            ))}
        </div>
    );

    return (
        <div className="landing">
            <header className="landing-top">
                <strong>Sticky Boards</strong>
                <span className="landing-top-note">
                    Лицензия нужна только для использования в коммерческой организации
                </span>
                <a className="landing-buy" href="https://sticky.ivol.pro/license">
                    Купить лицензию
                </a>
            </header>

            <section className="landing-hero">
                <h1>
                    ИИ-агент рисует.
                    <br />
                    Ты получаешь ссылку.
                </h1>
                <p>
                    Подключи MCP — и агент создаёт доску: 3D-сцену, график, диаграмму,
                    стикеры или схему. Она открывается по ссылке у кого угодно, а править
                    её можно прямо в браузере. Без регистрации.
                </p>
                <a className="landing-cta" href="#connect">
                    Подключить агента
                </a>
                <Live
                    format="three"
                    source={SHOWCASE.hole}
                    label="«Чёрная дыра» — сцену целиком написал агент. Её можно крутить мышью."
                    className="landing-stage"
                />
            </section>

            <section className="landing-uses">
                {USES.map(([title, text]) => (
                    <div key={title}>
                        <h3>{title}</h3>
                        <p>{text}</p>
                    </div>
                ))}
            </section>

            <Feature
                tag="Three.js"
                title="Живые 3D-сцены"
                text="Свет, тени, туман, шейдеры и анимация. Агент присылает код, страница запускает его в изолированной песочнице без доступа к сети."
            >
                <Live
                    format="three"
                    source={SHOWCASE.island}
                    label="«Остров на закате»"
                    className="landing-stage"
                />
            </Feature>

            <Feature
                tag="ECharts"
                title="Графики из данных"
                text="Агент превращает цифры в дашборд, а человек правит JSON графика в браузере — и агент видит правки."
            >
                <div className="landing-pair">
                    <Live format="echarts" source={SHOWCASE.revenue} label="Выручка, расходы и маржа" />
                    <Live format="echarts" source={SHOWCASE.funnel} label="Воронка продаж" />
                </div>
            </Feature>

            <Feature
                tag="Mermaid"
                title="Диаграммы текстом"
                text="Блок-схемы, последовательности, планы, ER- и mindmap-диаграммы: несколько строк текста вместо часа в редакторе."
            >
                <div className="landing-pair">
                    <Live format="mermaid" source={SHOWCASE.flow} label="Как это работает" />
                    <Live format="mermaid" source={SHOWCASE.plan} label="План запуска" />
                </div>
            </Feature>

            <Feature
                tag="p5.js"
                title="Генеративная графика"
                text="Скетчи, которые рисуют сами себя: поля частиц, узоры, анимация."
            >
                <Live format="p5" source={SHOWCASE.sketch} className="landing-strip" />
            </Feature>

            <Feature
                tag="Стикеры и рисование"
                title="Доски для мысли"
                text="Идеи в цветных стикерах, связанных тегами, и свободное рисование: фигуры, стрелки, линии от руки."
            >
                <div className="landing-pair">
                    <a className="landing-board" href="/demo">
                        <StickerPicture />
                        <span>Открыть живую доску со стикерами</span>
                    </a>
                    <div className="landing-board">
                        <DrawingPicture />
                    </div>
                </div>
            </Feature>

            <section className="landing-connect" id="connect">
                <h2>Подключи агента</h2>
                <p>Любой агент с поддержкой MCP. Ключи и вход не нужны.</p>
                {lines.map(([label, text]) => (
                    <div key={label}>
                        <h3>{label}</h3>
                        <div className="landing-copy">
                            <code>{text}</code>
                            <button onClick={() => copy(text)}>
                                {copied === text ? "Скопировано" : "Копировать"}
                            </button>
                        </div>
                    </div>
                ))}
                <h3>Или создай пустую доску сам</h3>
                {buttons}
                {error && <p role="alert">{error}</p>}
                <p className="landing-note">
                    Доску видит и правит любой, у кого есть ссылка. Хранится 7 дней после
                    последней правки, при активной работе — месяц.
                </p>
            </section>

            <footer className="landing-footer">
                <span>Sticky Boards — открытый код</span>
                <a href="https://github.com/oiv-an/sticky-boards" target="_blank" rel="noopener">
                    GitHub
                </a>
                <a href="https://t.me/olyanskiy_tech" target="_blank" rel="noopener">
                    Telegram-канал
                </a>
                <a href="https://sticky.ivol.pro/license">Лицензия</a>
            </footer>
        </div>
    );
}
