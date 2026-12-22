import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { generateColor } from "../utils/connections";
import { COLORS, isMain, textColor } from "../utils/stickers";
import Icon from "./Icon";

// _italic_ needs a space or a bracket outside, so names like user_name and window.__x stay as they are
const INLINE =
    /(\*\*.+?\*\*|(?<![^\s([{"'«„“*–—-])_(?![\s_]).*?(?<![\s_])_(?![\p{L}\d_]))/u;

const inline = (line) =>
    line.split(INLINE).map((part, i) => {
        // Odd parts are the matches
        if (i % 2 === 0) return part;
        return part.startsWith("**") ? (
            <strong key={i}>{inline(part.slice(2, -2))}</strong>
        ) : (
            <em key={i}>{inline(part.slice(1, -1))}</em>
        );
    });

const Markdown = ({ text }) =>
    text.split("\n").map((line, i) => {
        const heading = line.match(/^(#{1,6})\s+(.*)$/);
        return heading ? (
            <div key={i} className="sticker-heading" style={{ fontSize: 22 - heading[1].length * 2 }}>
                {inline(heading[2])}
            </div>
        ) : (
            <div key={i}>{line ? inline(line) : "\u00a0"}</div>
        );
    });

/** onPick(color, final): final is false while the user is still choosing a custom color */
export const Palette = ({ onPick }) => (
    <div className="palette" onPointerDown={(e) => e.stopPropagation()}>
        {COLORS.map((color) => (
            <button
                key={color}
                aria-label={color}
                style={{ background: color }}
                onClick={() => onPick(color, true)}
            />
        ))}
        <input
            type="color"
            aria-label="Свой цвет"
            defaultValue="#ffeb3b"
            onChange={(e) => onPick(e.target.value, false)}
        />
    </div>
);

function TextEditor({ value, onChange, onDone }) {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        el.focus({ preventScroll: true });
        el.setSelectionRange(el.value.length, el.value.length);
    }, []);
    useLayoutEffect(() => {
        ref.current.style.height = "auto";
        ref.current.style.height = `${ref.current.scrollHeight}px`;
    }, [value]);
    return (
        <textarea
            ref={ref}
            className="sticker-text"
            aria-label="Текст"
            maxLength={5000}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onDone}
            onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
        />
    );
}

const tagColor = (tag) => generateColor(tag.replace(/^#/, ""));

const Chips = ({ tags }) =>
    tags.map((tag) => (
        <span
            key={tag}
            className={tag.startsWith("#") ? "chip main" : "chip"}
            style={{ "--tag": tagColor(tag) }}
        >
            {tag.replace(/^#/, "")}
        </span>
    ));

function Tags({ tags, onBegin, onChange, onDone }) {
    const [draft, setDraft] = useState(null);
    if (draft === null) {
        return (
            <button
                className={tags.length ? "sticker-tags" : "sticker-tags empty"}
                aria-label="Теги"
                onClick={() => {
                    onBegin();
                    setDraft(tags.join(", "));
                }}
            >
                {tags.length ? <Chips tags={tags} /> : "+ тег"}
            </button>
        );
    }
    return (
        <input
            className="sticker-tags-input"
            aria-label="Теги"
            autoFocus
            value={draft}
            onChange={(e) => {
                setDraft(e.target.value);
                const list = e.target.value.split(",").map((t) => t.trim());
                onChange([...new Set(list.filter(Boolean))]);
            }}
            onBlur={() => {
                setDraft(null);
                onDone();
            }}
            onKeyDown={(e) => ["Enter", "Escape"].includes(e.key) && e.currentTarget.blur()}
        />
    );
}

export default function Sticker({
    sticker: s, store, readOnly, selected, dimmed, editing, picking,
    onPress, onResize, onEditEnd, onTogglePalette, onPick, onDuplicate, onDelete,
}) {
    const ref = useRef(null);
    const patch = (fields) => store.patch([[s.id, fields]]);
    const mainTag = s.tags.find((tag) => tag.startsWith("#"));
    const className = [
        "sticker",
        isMain(s) && "main",
        selected && "selected",
        dimmed && "dimmed",
        picking && "picking",
    ].filter(Boolean).join(" ");

    return (
        <div
            ref={ref}
            data-sticker={s.id}
            className={className}
            style={{
                left: s.x,
                top: s.y,
                width: s.width,
                minHeight: s.height,
                backgroundColor: s.color,
                color: textColor(s.color),
                "--tag": mainTag && tagColor(mainTag),
            }}
            onPointerDown={onPress}
            onDoubleClick={(e) => e.stopPropagation()}
        >
            {editing ? (
                <TextEditor
                    value={s.text}
                    onChange={(text) => patch({ text })}
                    onDone={() => {
                        // Text may have outgrown the sticker: the agent places others by this height
                        const height = ref.current?.offsetHeight ?? 0;
                        if (height > s.height) patch({ height });
                        store.end();
                        onEditEnd();
                    }}
                />
            ) : (
                <div className="sticker-text">
                    <Markdown text={s.text} />
                </div>
            )}
            {readOnly ? (
                s.tags.length > 0 && (
                    <div className="sticker-tags">
                        <Chips tags={s.tags} />
                    </div>
                )
            ) : (
                <>
                    <Tags
                        tags={s.tags}
                        onBegin={store.begin}
                        onChange={(tags) => patch({ tags })}
                        onDone={store.end}
                    />
                    <div className="sticker-actions">
                        <div>
                            <button aria-label="Цвет" onClick={onTogglePalette}><Icon name="color" /></button>
                            <button aria-label="Копия" onClick={onDuplicate}><Icon name="copy" /></button>
                            <button aria-label="Удалить" onClick={onDelete}><Icon name="trash" /></button>
                        </div>
                    </div>
                    {picking && <Palette onPick={onPick} />}
                    <div className="sticker-resize" onPointerDown={onResize} />
                </>
            )}
        </div>
    );
}
