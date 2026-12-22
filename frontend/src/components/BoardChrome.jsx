import { useState } from "react";

export const Message = ({ children }) => (
    <div className="board-message">{children}</div>
);

export const Gone = () => (
    <Message>
        <h1>Доски нет</h1>
        <p>Она удалена, срок хранения истёк или ссылка неполная.</p>
        <a href="/">На главную</a>
    </Message>
);

export function KeepBanner({ session }) {
    const { info, keep, remove } = session;
    if (!info.needsKeepAnswer) return null;
    const date = new Date(info.expiresAt).toLocaleDateString("ru-RU", {
        day: "numeric",
        month: "long",
    });
    return (
        <div className="board-banner">
            <span>Доска удалится {date}</span>
            <button onClick={keep}>Оставить</button>
            <button onClick={remove}>Удалить</button>
        </div>
    );
}

export const Status = ({ session: { state } }) =>
    state.status !== "ok" && (
        <span className="board-status" title={state.message}>
            {state.status === "rejected" ? "Не сохранено" : "Нет связи"}
        </span>
    );

export function Title({ session }) {
    const { info, rename, readOnly } = session;
    const [draft, setDraft] = useState(null);

    const save = () => {
        const title = draft?.trim();
        setDraft(null);
        if (title && title !== info.title) rename(title);
    };

    if (readOnly) return <span className="board-title view">{info.title}</span>;
    return (
        <input
            className="board-title"
            aria-label="Название доски"
            maxLength={255}
            value={draft ?? info.title}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") e.currentTarget.blur();
            }}
        />
    );
}

export const TitleAndStatus = ({ session }) => (
    <>
        <Status session={session} />
        <Title session={session} />
    </>
);
