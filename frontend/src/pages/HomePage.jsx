import { useState } from "react";
import DrawingPicture from "../components/DrawingPicture";
import StickerPicture from "../components/StickerPicture";
import { boardRequest } from "../utils/boardRequest";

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

    return (
        <main className="home">
            <h1>Sticky Boards</h1>
            <p>Доски, на которых ИИ-агент и человек работают вместе.</p>
            <section className="home-connect">
                <h2>Подключи свою доску</h2>
                <a className="home-demo" href="/demo">
                    <StickerPicture />
                </a>
                {lines.map(([label, text]) => (
                    <div key={label}>
                        <h3>{label}</h3>
                        <div className="home-copy">
                            <code>{text}</code>
                            <button onClick={() => copy(text)}>
                                {copied === text ? "Скопировано" : "Копировать"}
                            </button>
                        </div>
                    </div>
                ))}
            </section>
            <DrawingPicture />
            <div className="home-kinds">
                <button className="home-create" onClick={() => create("stickers")}>
                    Доска со стикерами
                </button>
                <button className="home-create" onClick={() => create("drawing")}>
                    Доска для рисования
                </button>
            </div>
            {error && <p role="alert">{error}</p>}
            <p className="home-note">
                Без регистрации: доску видит и правит любой, у кого есть ссылка.
                Хранится 7 дней после последней правки, при активной работе — месяц.
            </p>
        </main>
    );
}
