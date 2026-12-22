import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useBoardSession from "../hooks/useBoardSession";
import useStickers from "../hooks/useStickers";
import { calculateConnections, generateColor, linkCurve, linkLevel } from "../utils/connections";
import { arrange, bounds, findCenter, freeSpot } from "../utils/stickers";
import { Gone, KeepBanner, TitleAndStatus } from "./BoardChrome";
import Icon from "./Icon";
import ShareButtons from "./ShareButtons";
import Sticker, { Palette } from "./Sticker";

// Same colors as StickerEditor::COLORS
const QUICK_COLORS = [
    "#ffe98a", "#ffd0a1", "#ffb8b1", "#ffc4dd",
    "#d9c8ff", "#b5dcff", "#bdebc4", "#e6e8ec",
];
const SIZE = 200;
const DRAG_THRESHOLD = 4;
const PINCH_START = "sticker-pinch-start";
const clampScale = (scale) => Math.min(3, Math.max(0.1, scale));
const newId = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
        b.toString(16).padStart(2, "0"),
    ).join("");

/** Follows the pointer until it is released, wherever it goes. A pinch cancels it. */
const track = (onMove, onUp) => {
    const up = (e) => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        window.removeEventListener(PINCH_START, up);
        onUp?.(e);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener(PINCH_START, up);
};

// Weakest first, so that main links are drawn on top
const LINK_STYLES = {
    other: { strokeWidth: 3, strokeDasharray: "0.1 9", opacity: 0.8 },
    topic: { strokeWidth: 2.5, strokeDasharray: "10 7", opacity: 0.75 },
    main: { strokeWidth: 7, opacity: 0.9 },
};
const LEVELS = Object.keys(LINK_STYLES);

function Connections({ stickers }) {
    // Positions change on every drag step, links only when tags change
    const tagsKey = JSON.stringify(stickers.map(({ id, tags }) => ({ id, tags })));
    const links = useMemo(() => {
        const list = JSON.parse(tagsKey);
        const byId = new Map(list.map((s) => [s.id, s]));
        const centerId = findCenter(list)?.id;
        return calculateConnections(list)
            .map((link) => {
                const from = byId.get(link.from);
                const to = byId.get(link.to);
                const level = linkLevel(link, from, to, centerId);
                // A main link has the color of its topic, not of the center
                const child = from.id === centerId ? to : from;
                const tag =
                    (level === "main" && child.tags.find((t) => t.startsWith("#"))) ||
                    link.sharedTags[0];
                return { ...link, level, color: generateColor(tag.replace(/^#/, "")) };
            })
            .sort((p, q) => LEVELS.indexOf(p.level) - LEVELS.indexOf(q.level));
    }, [tagsKey]);
    const byId = new Map(stickers.map((s) => [s.id, s]));
    return (
        <svg className="sticker-links" width="1" height="1">
            {links.map(({ from, to, level, color }) => {
                const a = byId.get(from);
                const b = byId.get(to);
                if (!a || !b) return null;
                const [start, ...rest] = linkCurve(a, b, stickers);
                return (
                    <path
                        key={`${from} ${to}`}
                        d={`M${start.join(" ")}C${rest.flat().join(" ")}`}
                        fill="none"
                        stroke={color}
                        strokeLinecap="round"
                        {...LINK_STYLES[level]}
                    />
                );
            })}
        </svg>
    );
}

function Minimap({ stickers, view, size, onNavigate }) {
    if (!stickers.length || !size.width) return null;
    const screen = {
        x: -view.x / view.scale,
        y: -view.y / view.scale,
        width: size.width / view.scale,
        height: size.height / view.scale,
    };
    const area = bounds([...stickers, screen]);
    const go = (e) => {
        const svg = e.currentTarget;
        const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(
            svg.getScreenCTM().inverse(),
        );
        onNavigate(point.x, point.y);
    };
    return (
        <svg
            className="sticker-minimap"
            viewBox={`${area.left} ${area.top} ${area.width} ${area.height}`}
            onPointerDown={(e) => {
                e.stopPropagation();
                go(e);
            }}
        >
            {stickers.map((s) => (
                <rect key={s.id} x={s.x} y={s.y} width={s.width} height={s.height} fill={s.color} rx={24} />
            ))}
            <rect {...screen} className="sticker-minimap-screen" />
        </svg>
    );
}

export default function StickerBoard({ path, board, readOnly }) {
    const [stickers, store] = useStickers(board.elements);
    const canvasRef = useRef(null);
    const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
    const [size, setSize] = useState({ width: 0, height: 0 });
    const [selected, setSelected] = useState(() => new Set());
    const [editing, setEditing] = useState(null);
    const [picking, setPicking] = useState(null); // sticker id or "group"
    const [lasso, setLasso] = useState(null);
    const [query, setQuery] = useState("");
    const searchRef = useRef(null);

    const fit = useCallback(() => {
        const list = store.live();
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return;
        if (!list.length) {
            setView({ x: 0, y: 0, scale: 1 });
            return;
        }
        const b = bounds(list);
        const scale = Math.max(
            0.1,
            Math.min(1, (rect.width - 100) / b.width, (rect.height - 160) / b.height),
        );
        setView({
            scale,
            x: rect.width / 2 - (b.left + b.width / 2) * scale,
            y: rect.height / 2 - (b.top + b.height / 2) * scale,
        });
    }, [store]);

    const scene = useMemo(
        () => ({
            ...store.scene,
            receive: (elements) => {
                const wasEmpty = store.live().length === 0;
                store.scene.receive(elements);
                if (wasEmpty) fit();
            },
        }),
        [store, fit],
    );
    const session = useBoardSession(path, board, scene, readOnly);
    const { markDirty } = session;
    const gone = session.state.status === "gone";

    useEffect(() => {
        store.listen(markDirty);
    }, [store, markDirty]);

    useEffect(() => {
        const el = canvasRef.current;
        if (!el) return undefined;
        let first = true;
        const observer = new ResizeObserver(() => {
            setSize({ width: el.clientWidth, height: el.clientHeight });
            if (first) fit();
            first = false;
        });
        observer.observe(el);
        // React attaches wheel listeners as passive, and the page must not zoom
        const onWheel = (e) => {
            e.preventDefault();
            const rect = el.getBoundingClientRect();
            const unit = e.deltaMode === 1 ? 16 : 1;
            setView((v) => {
                if (!e.ctrlKey && !e.metaKey)
                    return { ...v, x: v.x - e.deltaX * unit, y: v.y - e.deltaY * unit };
                const delta = Math.max(-50, Math.min(50, e.deltaY * unit));
                const scale = clampScale(v.scale * Math.exp(-delta * 0.01));
                const px = e.clientX - rect.left;
                const py = e.clientY - rect.top;
                const ratio = scale / v.scale;
                return { scale, x: px - (px - v.x) * ratio, y: py - (py - v.y) * ratio };
            });
        };
        // Two fingers: zoom and move. Each finger has also started a drag of its own, cancel both
        let pinch = null;
        const readPinch = ({ touches: [a, b] }) => {
            const rect = el.getBoundingClientRect();
            return {
                x: (a.clientX + b.clientX) / 2 - rect.left,
                y: (a.clientY + b.clientY) / 2 - rect.top,
                distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
            };
        };
        const onTouch = (e) => {
            pinch = e.touches.length === 2 ? readPinch(e) : null;
            if (pinch) window.dispatchEvent(new Event(PINCH_START));
        };
        const onTouchMove = (e) => {
            if (!pinch || e.touches.length !== 2) return;
            e.preventDefault();
            const from = pinch;
            const to = readPinch(e);
            pinch = to;
            setView((v) => {
                const scale = clampScale((v.scale * to.distance) / from.distance);
                const ratio = scale / v.scale;
                return {
                    scale,
                    x: to.x - (from.x - v.x) * ratio,
                    y: to.y - (from.y - v.y) * ratio,
                };
            });
        };
        el.addEventListener("wheel", onWheel, { passive: false });
        el.addEventListener("touchstart", onTouch, { passive: true });
        el.addEventListener("touchmove", onTouchMove, { passive: false });
        el.addEventListener("touchend", onTouch);
        el.addEventListener("touchcancel", onTouch);
        return () => {
            observer.disconnect();
            el.removeEventListener("wheel", onWheel);
            el.removeEventListener("touchstart", onTouch);
            el.removeEventListener("touchmove", onTouchMove);
            el.removeEventListener("touchend", onTouch);
            el.removeEventListener("touchcancel", onTouch);
        };
    }, [fit, gone]);

    const live = [...stickers.values()].filter((s) => !s.isDeleted);
    // The agent may delete a selected sticker
    const chosen = live.filter((s) => selected.has(s.id));
    const needle = query.trim().toLowerCase();
    const matches = (s) =>
        !needle ||
        s.text.toLowerCase().includes(needle) ||
        s.tags.some((tag) => tag.toLowerCase().includes(needle));

    const toBoard = (clientX, clientY) => {
        const rect = canvasRef.current.getBoundingClientRect();
        return {
            x: (clientX - rect.left - view.x) / view.scale,
            y: (clientY - rect.top - view.y) / view.scale,
        };
    };
    const centerOn = (x, y) =>
        setView((v) => ({
            ...v,
            x: size.width / 2 - x * v.scale,
            y: size.height / 2 - y * v.scale,
        }));
    const zoom = (factor) =>
        setView((v) => {
            const scale = clampScale(v.scale * factor);
            const ratio = scale / v.scale;
            return {
                scale,
                x: size.width / 2 - (size.width / 2 - v.x) * ratio,
                y: size.height / 2 - (size.height / 2 - v.y) * ratio,
            };
        });

    const edit = (id) => {
        store.begin();
        setEditing(id);
    };

    /** Stickers grow with their text, so take the heights on screen */
    const measure = (list) => {
        const heights = new Map(
            [...canvasRef.current.querySelectorAll("[data-sticker]")].map((el) => [
                el.dataset.sticker,
                el.offsetHeight,
            ]),
        );
        return list.map((s) => ({
            ...s,
            height: Math.max(s.height, heights.get(s.id) ?? 0),
        }));
    };

    const create = (color, center) => {
        const at = center ?? {
            x: (size.width / 2 - view.x) / view.scale,
            y: (size.height / 2 - view.y) / view.scale,
        };
        const { x, y } = freeSpot(
            measure(live),
            Math.round(at.x - SIZE / 2),
            Math.round(at.y - SIZE / 2),
            SIZE,
        );
        const isVisible =
            x * view.scale + view.x >= 0 &&
            y * view.scale + view.y >= 0 &&
            (x + SIZE) * view.scale + view.x <= size.width &&
            (y + SIZE) * view.scale + view.y <= size.height;
        if (!isVisible) centerOn(x + SIZE / 2, y + SIZE / 2);
        const id = newId();
        store.commit([
            [id, { type: "sticker", x, y, width: SIZE, height: SIZE, text: "", tags: [], color, isDeleted: false }],
        ]);
        setSelected(new Set([id]));
        edit(id);
    };

    const duplicate = (list) => {
        const shift = list.length === 1 ? { x: list[0].width + 20, y: 0 } : { x: 40, y: 40 };
        const copies = list.map((s) => [
            newId(),
            {
                type: "sticker",
                x: s.x + shift.x,
                y: s.y + shift.y,
                width: s.width,
                height: s.height,
                text: s.text,
                tags: s.tags,
                color: s.color,
                isDeleted: false,
            },
        ]);
        store.commit(copies);
        setSelected(new Set(copies.map(([id]) => id)));
    };

    const remove = (list) => {
        store.commit(list.map((s) => [s.id, { isDeleted: true }]));
        setSelected(new Set());
    };

    const pick = (list, color, final) => {
        const patches = list.map((s) => [s.id, { color }]);
        if (final) {
            store.commit(patches);
            setPicking(null);
        } else {
            // Custom color: one undo step until the palette is closed
            store.begin();
            store.patch(patches);
        }
    };

    const layOut = (mode) => {
        const list = chosen.length > 1 ? chosen : live;
        if (!list.length) return;
        const measured = measure(list);
        const height = new Map(measured.map((s) => [s.id, s.height]));
        store.commit(
            arrange(measured, mode).map(([id, at]) => [id, { ...at, height: height.get(id) }]),
        );
        fit();
    };

    const align = (mode) => {
        const b = bounds(chosen);
        if (mode === "left") store.commit(chosen.map((s) => [s.id, { x: b.left }]));
        if (mode === "top") store.commit(chosen.map((s) => [s.id, { y: b.top }]));
        if (mode === "row") {
            const sorted = [...chosen].sort((p, q) => p.x - q.x);
            let x = b.left;
            store.commit(
                sorted.map((s) => {
                    const at = [s.id, { x, y: b.top }];
                    x += s.width + 40;
                    return at;
                }),
            );
        }
    };

    const pressSticker = (e, s) => {
        // Middle button pans the canvas; on a view-only board any press does
        if (readOnly || e.button === 1) return;
        e.stopPropagation();
        if (e.button !== 0 || e.target.closest("input, textarea, button")) return;
        // Finish text editing first: it closes its own undo step
        document.activeElement?.blur();
        store.end();

        if (e.ctrlKey || e.metaKey || e.shiftKey) {
            setSelected((prev) => {
                const next = new Set(prev);
                if (!next.delete(s.id)) next.add(s.id);
                return next;
            });
            return;
        }
        const ids = selected.has(s.id) ? chosen.map((c) => c.id) : [s.id];
        if (!selected.has(s.id)) setSelected(new Set(ids));

        const start = new Map(ids.map((id) => [id, store.get(id)]));
        const onText = Boolean(e.target.closest(".sticker-text"));
        const { clientX, clientY } = e;
        let moved = false;
        track(
            (ev) => {
                const dx = ev.clientX - clientX;
                const dy = ev.clientY - clientY;
                if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
                if (!moved) store.begin();
                moved = true;
                store.patch(
                    [...start].map(([id, from]) => [
                        id,
                        {
                            x: Math.round(from.x + dx / view.scale),
                            y: Math.round(from.y + dy / view.scale),
                        },
                    ]),
                );
            },
            (ev) => {
                if (moved) {
                    store.end();
                } else if (ev.type === "pointerup") {
                    setSelected(new Set([s.id]));
                    if (onText) edit(s.id);
                }
            },
        );
    };

    const resizeSticker = (e, s) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        document.activeElement?.blur();
        const { clientX, clientY } = e;
        const height = e.currentTarget.parentElement.offsetHeight;
        store.begin();
        track(
            (ev) =>
                store.patch([
                    [
                        s.id,
                        {
                            width: Math.round(Math.max(120, s.width + (ev.clientX - clientX) / view.scale)),
                            height: Math.round(Math.max(100, height + (ev.clientY - clientY) / view.scale)),
                        },
                    ],
                ]),
            store.end,
        );
    };

    const pressCanvas = (e) => {
        if (e.button > 1) return;
        document.activeElement?.blur();
        const { clientX, clientY } = e;
        if (readOnly || e.button === 1 || e.pointerType === "touch") {
            e.preventDefault();
            track((ev) =>
                setView((v) => ({
                    ...v,
                    x: view.x + ev.clientX - clientX,
                    y: view.y + ev.clientY - clientY,
                })),
            );
            if (e.button === 0) setSelected(new Set());
            return;
        }
        const from = toBoard(clientX, clientY);
        const base = e.ctrlKey || e.metaKey || e.shiftKey ? selected : new Set();
        setSelected(base);
        track(
            (ev) => {
                const to = toBoard(ev.clientX, ev.clientY);
                const left = Math.min(from.x, to.x);
                const top = Math.min(from.y, to.y);
                const right = Math.max(from.x, to.x);
                const bottom = Math.max(from.y, to.y);
                setLasso({ left, top, width: right - left, height: bottom - top });
                const inside = store
                    .live()
                    .filter(
                        (s) =>
                            s.x < right &&
                            s.x + s.width > left &&
                            s.y < bottom &&
                            s.y + s.height > top,
                    );
                setSelected(new Set([...base, ...inside.map((s) => s.id)]));
            },
            () => setLasso(null),
        );
    };

    useEffect(() => {
        const onKeyDown = (e) => {
            const ctrl = e.ctrlKey || e.metaKey;
            // e.code: shortcuts must work in the Russian layout too
            if (ctrl && e.code === "KeyF") {
                e.preventDefault();
                searchRef.current?.focus();
                return;
            }
            if (readOnly || e.target.closest?.("input, textarea, select")) return;
            const actions = {
                KeyZ: () => (e.shiftKey ? store.redo() : store.undo()),
                KeyY: () => store.redo(),
                KeyA: () => setSelected(new Set(live.map((s) => s.id))),
                KeyD: () => chosen.length && duplicate(chosen),
            };
            if (ctrl && actions[e.code]) {
                e.preventDefault();
                actions[e.code]();
            } else if (e.key === "Escape") {
                setSelected(new Set());
                setPicking(null);
                setQuery("");
            } else if ((e.key === "Delete" || e.key === "Backspace") && chosen.length) {
                e.preventDefault();
                remove(chosen);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    });

    if (gone) return <Gone />;

    return (
        <div
            className="board"
            onPointerDownCapture={(e) => {
                if (picking && !e.target.closest(".palette, .sticker-actions, .selection-bar")) {
                    store.end();
                    setPicking(null);
                }
            }}
        >
            <KeepBanner session={session} />
            <header className="sticker-header">
                <TitleAndStatus session={session} />
                <input
                    ref={searchRef}
                    className="sticker-search"
                    type="search"
                    placeholder="Поиск"
                    aria-label="Поиск"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key !== "Escape") return;
                        setQuery("");
                        e.currentTarget.blur();
                    }}
                />
                {needle && <span>{live.filter(matches).length}</span>}
                <span className="sticker-spacer" />
                {!readOnly && (
                    <>
                        <button className="icon" onClick={store.undo} aria-label="Отменить"><Icon name="undo" /></button>
                        <button className="icon" onClick={store.redo} aria-label="Вернуть"><Icon name="redo" /></button>
                        <select
                            aria-label="Разложить"
                            value=""
                            onChange={(e) => layOut(e.target.value)}
                        >
                            <option value="" disabled hidden>Разложить</option>
                            <option value="topic">По темам</option>
                            <option value="color">По цветам</option>
                            <option value="grid">Сеткой</option>
                        </select>
                        {path ? (
                            <>
                                <ShareButtons session={session} />
                                <button className="icon" onClick={session.remove} aria-label="Удалить доску"><Icon name="trash" /></button>
                            </>
                        ) : (
                            <button onClick={() => window.location.assign("/")}>На главную</button>
                        )}
                    </>
                )}
            </header>

            <main
                ref={canvasRef}
                className={readOnly ? "sticker-canvas view" : "sticker-canvas"}
                style={{
                    backgroundPosition: `${view.x}px ${view.y}px`,
                    backgroundSize: `${24 * view.scale}px ${24 * view.scale}px`,
                }}
                onPointerDown={pressCanvas}
                onDoubleClick={(e) => !readOnly && create(QUICK_COLORS[0], toBoard(e.clientX, e.clientY))}
            >
                <div
                    className="sticker-world"
                    style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
                >
                    <Connections stickers={live} />
                    {live.map((s) => {
                        const targets = selected.has(s.id) ? chosen : [s];
                        return (
                            <Sticker
                                key={s.id}
                                sticker={s}
                                store={store}
                                readOnly={readOnly}
                                selected={selected.has(s.id)}
                                dimmed={!matches(s)}
                                editing={editing === s.id}
                                picking={picking === s.id}
                                onPress={(e) => pressSticker(e, s)}
                                onResize={(e) => resizeSticker(e, s)}
                                onEditEnd={() => setEditing(null)}
                                onTogglePalette={() => {
                                    store.end();
                                    setPicking(picking === s.id ? null : s.id);
                                }}
                                onPick={(color, final) => pick(targets, color, final)}
                                onDuplicate={() => duplicate([s])}
                                onDelete={() => remove([s])}
                            />
                        );
                    })}
                    {lasso && <div className="sticker-lasso" style={lasso} />}
                </div>
            </main>

            {chosen.length > 1 && (
                <div className="selection-bar">
                    <span>{chosen.length}</span>
                    <button onClick={() => setPicking(picking === "group" ? null : "group")}>Цвет</button>
                    <button onClick={() => align("left")}>По левому краю</button>
                    <button onClick={() => align("top")}>По верху</button>
                    <button onClick={() => align("row")}>В ряд</button>
                    <button onClick={() => duplicate(chosen)}>Копия</button>
                    <button onClick={() => remove(chosen)}>Удалить</button>
                    {picking === "group" && (
                        <Palette onPick={(color, final) => pick(chosen, color, final)} />
                    )}
                </div>
            )}
            {!readOnly && <div className="sticker-colors">
                {QUICK_COLORS.map((color) => (
                    <button
                        key={color}
                        aria-label={`Новый стикер ${color}`}
                        style={{ background: color }}
                        onClick={() => create(color)}
                    >
                        +
                    </button>
                ))}
            </div>}
            <div className="sticker-zoom">
                <button onClick={() => zoom(1 / 1.25)} aria-label="Мельче">−</button>
                <button onClick={fit} aria-label="Показать всё">{Math.round(view.scale * 100)}%</button>
                <button onClick={() => zoom(1.25)} aria-label="Крупнее">+</button>
            </div>
            <Minimap stickers={live} view={view} size={size} onNavigate={centerOn} />
        </div>
    );
}
