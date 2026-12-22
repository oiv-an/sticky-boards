export const COLORS = [
    "#FFEBEE",
    "#FFF3E0",
    "#FFF9C4",
    "#E8F5E8",
    "#E3F2FD",
    "#E8EAF6",
    "#F3E5F5",
    "#FFCDD2",
    "#FFECB3",
    "#F0F4C3",
    "#C8E6C9",
    "#BBDEFB",
    "#C5CAE9",
    "#E1BEE7",
    "#F98884",
    "#FFC259",
    "#F7F77F",
    "#8ACA8C",
    "#6EBAF7",
    "#828DCF",
    "#BE72CB",
    "#F44336",
    "#FF9800",
    "#FFEB3B",
    "#4CAF50",
    "#2196F3",
    "#3F51B2",
    "#9C27B0",
];

export const isMain = (s) => s.tags.some((tag) => tag.startsWith("#"));

const topic = (s) =>
    (
        s.tags.find((tag) => tag.startsWith("#"))?.slice(1) ??
        s.tags[0] ??
        ""
    ).toLowerCase();

export const textColor = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return r * 0.299 + g * 0.587 + b * 0.114 < 125 ? "#fff" : "#1e1e1e";
};

export const bounds = (list) => {
    const left = Math.min(...list.map((s) => s.x));
    const top = Math.min(...list.map((s) => s.y));
    return {
        left,
        top,
        width: Math.max(...list.map((s) => s.x + s.width)) - left,
        height: Math.max(...list.map((s) => s.y + s.height)) - top,
    };
};

const GAP = 40;
const TOPIC_GAP = 160;
const CENTER_GAP = 240;
const COLUMN_GAP = 120;

const groupBy = (list, keyOf) => {
    const groups = new Map();
    for (const s of list) {
        const key = keyOf(s);
        groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    for (const group of groups.values())
        group.sort((a, b) => isMain(b) - isMain(a));
    return groups;
};

/**
 * The sticker all topics belong to: "#project" when main stickers of topics are tagged "project",
 * otherwise an ordinary sticker tagged with at least two topics and half of them all.
 * Keep in sync with StickerEditor::center() on the server.
 */
export function findCenter(list) {
    const topics = new Set();
    const links = new Map();
    const mains = list.filter(isMain);
    for (const s of mains) {
        const own = topic(s);
        topics.add(own);
        for (const tag of s.tags) {
            const target = tag.toLowerCase();
            if (target !== own)
                links.set(target, (links.get(target) ?? new Set()).add(own));
        }
    }

    let best = null;
    let most = 0;
    for (const s of mains) {
        const count = links.get(topic(s))?.size ?? 0;
        if (count > most) [best, most] = [s, count];
    }
    if (best) return best;

    for (const s of list) {
        if (isMain(s)) continue;
        const own = new Set(s.tags.map((tag) => tag.toLowerCase()));
        const count = [...own].filter((tag) => topics.has(tag)).length;
        if (count < 2 || count * 2 < topics.size || count < most) continue;
        // Two equal candidates: neither is the center
        best = count > most ? s : null;
        most = count;
    }
    return best;
}

/** Columns of stickers, each centered vertically */
function stacks(columns) {
    const filled = columns.filter((stack) => stack.length);
    const heights = filled.map((stack) =>
        stack.reduce((sum, s) => sum + s.height + GAP, -GAP),
    );
    const height = Math.max(...heights);
    const cells = [];
    let x = 0;
    filled.forEach((stack, i) => {
        let y = (height - heights[i]) / 2;
        for (const s of stack) {
            cells.push({ s, x, y });
            y += s.height + GAP;
        }
        x += Math.max(...stack.map((s) => s.width)) + COLUMN_GAP;
    });
    return { width: x - COLUMN_GAP, height, cells };
}

/** Stickers row by row */
function rows(group, columns) {
    const cells = [];
    let width = 0;
    let y = 0;
    for (let i = 0; i < group.length; i += columns) {
        const row = group.slice(i, i + columns);
        let x = 0;
        for (const s of row) {
            cells.push({ s, x, y });
            x += s.width + GAP;
        }
        width = Math.max(width, x - GAP);
        y += Math.max(...row.map((s) => s.height)) + GAP;
    }
    return { width, height: y - GAP, cells };
}

const isOrdinary = (s) => !isMain(s);

/**
 * One topic beside the center: main stickers in the inner column, ordinary ones in one column
 * behind them. A second column would hide its lines behind the first one.
 */
function block(group, center) {
    const bare = (s) => s.tags.map((tag) => tag.replace(/^#+/, "").toLowerCase());
    const own = new Set(bare(center));
    if (!group.some((s) => isMain(s) || bare(s).some((tag) => own.has(tag))))
        return rows(group, 2);
    return stacks([group.filter(isMain), group.filter(isOrdinary)]);
}

/** One topic without a center: the main sticker in the middle, ordinary ones on both sides */
function star(group) {
    const main = group.filter(isMain);
    if (!main.length) return rows(group, 3);
    const ordinary = group.filter(isOrdinary);
    const half = Math.ceil(ordinary.length / 2);
    return stacks([ordinary.slice(half), main, ordinary.slice(0, half)]);
}

/**
 * Mind map: topics to the right and left of the center, main stickers on the inner side,
 * so that nothing covers the lines from the center. The center stays where it is.
 * Keep in sync with StickerEditor::placeAround() on the server.
 */
function arrangeAround(center, list) {
    const topics = groupBy(
        list.filter((s) => s.id !== center.id),
        topic,
    );
    const right = { side: 1, blocks: [], height: 0 };
    const left = { side: -1, blocks: [], height: 0 };
    for (const group of topics.values()) {
        const b = block(group, center);
        const half = right.height <= left.height ? right : left;
        half.blocks.push(b);
        half.height += b.height + TOPIC_GAP;
    }
    const gap = Math.max(CENTER_GAP, Math.max(right.height, left.height) / 8);
    const result = [[center.id, { x: center.x, y: center.y }]];
    for (const { side, blocks, height } of [right, left]) {
        const edge = side > 0 ? center.x + center.width + gap : center.x - gap;
        let top = center.y + (center.height - height + TOPIC_GAP) / 2;
        for (const b of blocks) {
            for (const { s, x, y } of b.cells)
                result.push([
                    s.id,
                    {
                        x: Math.round(side > 0 ? edge + x : edge - x - s.width),
                        y: Math.round(top + y),
                    },
                ]);
            top += b.height + TOPIC_GAP;
        }
    }
    return result;
}

/**
 * New positions as [id, {x, y}]. mode: "topic", "color" or "grid".
 * Keep the grid in sync with StickerEditor::placeGrid() on the server.
 */
export function arrange(list, mode) {
    const center = mode === "topic" ? findCenter(list) : null;
    if (center) return arrangeAround(center, list);

    const groups = groupBy(list, (s) => {
        if (mode === "topic") return topic(s);
        return mode === "color" ? s.color.toLowerCase() : "";
    });
    const blocks = [...groups.values()].map((group) => {
        if (mode === "topic") return star(group);
        return rows(group, mode === "grid" ? Math.ceil(Math.sqrt(list.length)) : 3);
    });
    const across = Math.ceil(Math.sqrt(blocks.length));
    const widths = [];
    const heights = [];
    blocks.forEach(({ width, height }, at) => {
        const column = at % across;
        const line = Math.floor(at / across);
        widths[column] = Math.max(widths[column] ?? 0, width);
        heights[line] = Math.max(heights[line] ?? 0, height);
    });

    const { left, top } = bounds(list);
    const offset = (sizes, index) =>
        sizes.slice(0, index).reduce((sum, size) => sum + size + TOPIC_GAP, 0);
    return blocks.flatMap(({ width, height, cells }, at) => {
        const column = at % across;
        const line = Math.floor(at / across);
        const x0 = left + offset(widths, column) + (widths[column] - width) / 2;
        const y0 = top + offset(heights, line) + (heights[line] - height) / 2;
        return cells.map(({ s, x, y }) => [
            s.id,
            { x: Math.round(x0 + x), y: Math.round(y0 + y) },
        ]);
    });
}

/** Top left corner of the free place for a new sticker nearest to the given one */
export function freeSpot(list, x, y, size) {
    const step = 40;
    const margin = 20;
    const isFree = (px, py) =>
        list.every(
            (s) =>
                px >= s.x + s.width + margin ||
                px + size + margin <= s.x ||
                py >= s.y + s.height + margin ||
                py + size + margin <= s.y,
        );
    for (let ring = 0; ring < 200; ring++) {
        const found = [];
        for (let i = -ring; i <= ring; i++)
            for (let j = -ring; j <= ring; j += Math.abs(i) === ring ? 1 : 2 * ring)
                if (isFree(x + i * step, y + j * step)) found.push([i, j]);
        if (found.length) {
            found.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
            return { x: x + found[0][0] * step, y: y + found[0][1] * step };
        }
    }
    return { x, y };
}
