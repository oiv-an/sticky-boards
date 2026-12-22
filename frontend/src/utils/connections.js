// Цвета для тегов
const tagColors = [
    "#3b82f6",
    "#ef4444",
    "#10b981",
    "#f97316",
    "#8b5cf6",
    "#ec4899",
    "#f59e0b",
    "#14b8a6",
    "#6366f1",
    "#d946ef",
    "#84cc16",
    "#f43f5e",
    "#06b6d4",
    "#a855f7",
    "#eab308",
];

// Функция генерации цвета по тегу
export function generateColor(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    const index = Math.abs(hash) % tagColors.length;
    return tagColors[index];
}

export function calculateConnections(notes) {
    const connections = [];
    const processedPairs = new Set();

    // Находим все главные теги
    const mainTags = new Set();
    notes.forEach((note) => {
        if (note.tags) {
            note.tags.forEach((tag) => {
                if (tag.startsWith("#")) {
                    mainTags.add(tag);
                }
            });
        }
    });

    // Вспомогательная функция для уникального ключа
    function getPairKey(id1, id2) {
        return id1 < id2 ? `${id1}_${id2}` : `${id2}_${id1}`;
    }

    // Функция добавления связи
    function addConnection(
        note1,
        note2,
        isHierarchical = false,
        forcedTags = null,
    ) {
        const pairKey = getPairKey(note1.id, note2.id);
        if (processedPairs.has(pairKey)) return;

        const sharedTags =
            forcedTags || note1.tags.filter((tag) => note2.tags.includes(tag));

        if (sharedTags.length > 0) {
            let strength = sharedTags.length;
            if (isHierarchical && hasMainTags(note1) && hasMainTags(note2)) {
                strength += 1;
            }
            connections.push({
                from: note1.id,
                to: note2.id,
                sharedTags: sharedTags,
                strength: strength,
                isHierarchical: isHierarchical,
            });
            processedPairs.add(pairKey);
        }
    }

    function hasMainTags(note) {
        return note.tags && note.tags.some((tag) => tag.startsWith("#"));
    }

    // 1. ИЕРАРХИЧЕСКИЕ СВЯЗИ
    notes.forEach((mainNote) => {
        if (!hasMainTags(mainNote)) return;

        const mainTagsInNote = mainNote.tags.filter((tag) =>
            tag.startsWith("#"),
        );

        // A main sticker may itself belong to another topic: "#work, sticky" links to "#sticky"
        notes.forEach((regularNote) => {
            if (mainNote.id === regularNote.id) return;

            const matchingTags = [];
            mainTagsInNote.forEach((mainTag) => {
                const regularTag = mainTag.substring(1);
                if (regularNote.tags && regularNote.tags.includes(regularTag)) {
                    matchingTags.push(mainTag, regularTag);
                }
            });

            if (matchingTags.length > 0) {
                addConnection(mainNote, regularNote, true, matchingTags);
            }
        });
    });

    // 2. СВЯЗИ МЕЖДУ ГЛАВНЫМИ ТЕГАМИ
    const notesWithMainTags = notes.filter((note) => hasMainTags(note));
    for (let i = 0; i < notesWithMainTags.length; i++) {
        for (let j = i + 1; j < notesWithMainTags.length; j++) {
            const main1 = notesWithMainTags[i];
            const main2 = notesWithMainTags[j];
            // Topics of one center link to the center, not to each other
            const sharedTags = main1.tags.filter(
                (tag) => main2.tags.includes(tag) && !mainTags.has(`#${tag}`),
            );

            if (sharedTags.length > 0) {
                addConnection(main1, main2, true, sharedTags);
            }
        }
    }

    // 3. ОБЫЧНЫЕ СВЯЗИ
    for (let i = 0; i < notes.length; i++) {
        for (let j = i + 1; j < notes.length; j++) {
            const note1 = notes[i];
            const note2 = notes[j];

            if (!note1.tags || !note2.tags) continue;

            const forbiddenTags1 = note1.tags
                .filter((tag) => tag.startsWith("#"))
                .map((tag) => tag.substring(1));
            const forbiddenTags2 = note2.tags
                .filter((tag) => tag.startsWith("#"))
                .map((tag) => tag.substring(1));
            const forbiddenTags = new Set([
                ...forbiddenTags1,
                ...forbiddenTags2,
            ]);

            mainTags.forEach((mainTag) => {
                const regularTag = mainTag.substring(1);
                forbiddenTags.add(regularTag);
            });

            const freeSharedTags = note1.tags.filter(
                (tag) =>
                    !tag.startsWith("#") &&
                    !forbiddenTags.has(tag) &&
                    note2.tags.includes(tag),
            );

            const allSharedTags = note1.tags.filter(
                (tag) => !tag.startsWith("#") && note2.tags.includes(tag),
            );
            const hasOnlyHierarchyTags =
                allSharedTags.length > 0 &&
                allSharedTags.every((tag) => forbiddenTags.has(tag));

            if (freeSharedTags.length > 0 && !hasOnlyHierarchyTags) {
                addConnection(note1, note2, false, freeSharedTags);
            }
        }
    }

    return connections;
}

/**
 * Importance of a link: "main" joins the center and a topic, "topic" joins a topic
 * and its ordinary sticker, "other" is any other shared tag.
 */
export function linkLevel({ sharedTags }, a, b, centerId) {
    if (!sharedTags.some((tag) => tag.startsWith("#"))) return "other";
    const isMain = (s) => s.tags.some((tag) => tag.startsWith("#"));
    const isCentral = a.id === centerId || b.id === centerId;
    return isCentral || (isMain(a) && isMain(b)) ? "main" : "topic";
}

const CURVE_STEPS = 24;

/** Whether a part of the curve lies behind one of the stickers */
function isCovered([p0, p1, p2, p3], stickers) {
    const [left, right] = [Math.min(p0[0], p3[0]), Math.max(p0[0], p3[0])];
    const [top, bottom] = [Math.min(p0[1], p3[1]), Math.max(p0[1], p3[1])];
    const near = stickers.filter(
        (s) =>
            s.x < right &&
            s.x + s.width > left &&
            s.y < bottom &&
            s.y + s.height > top,
    );
    if (!near.length) return false;
    for (let i = 1; i < CURVE_STEPS; i++) {
        const t = i / CURVE_STEPS;
        const u = 1 - t;
        const [x, y] = [0, 1].map(
            (k) =>
                u ** 3 * p0[k] +
                3 * u * u * t * p1[k] +
                3 * u * t * t * p2[k] +
                t ** 3 * p3[k],
        );
        if (
            near.some(
                (s) =>
                    x > s.x &&
                    x < s.x + s.width &&
                    y > s.y &&
                    y < s.y + s.height,
            )
        )
            return true;
    }
    return false;
}

/**
 * Cubic curve between two stickers: four [x, y] points. It runs from edge to edge, so the whole
 * turn is made in the free space between them. If one of `stickers` covers it and the other
 * direction is free, the curve goes in the other direction.
 */
export function linkCurve(a, b, stickers = []) {
    const [x1, y1] = [a.x + a.width / 2, a.y + a.height / 2];
    const [x2, y2] = [b.x + b.width / 2, b.y + b.height / 2];
    const gapX = Math.abs(x2 - x1) - (a.width + b.width) / 2;
    const gapY = Math.abs(y2 - y1) - (a.height + b.height) / 2;
    const across = () => {
        const side = gapX > 0 ? Math.sign(x2 - x1) : 0;
        const [from, to] = [
            x1 + (side * a.width) / 2,
            x2 - (side * b.width) / 2,
        ];
        const middle = (from + to) / 2;
        return [
            [from, y1],
            [middle, y1],
            [middle, y2],
            [to, y2],
        ];
    };
    const down = () => {
        const side = gapY > 0 ? Math.sign(y2 - y1) : 0;
        const [from, to] = [
            y1 + (side * a.height) / 2,
            y2 - (side * b.height) / 2,
        ];
        const middle = (from + to) / 2;
        return [
            [x1, from],
            [x1, middle],
            [x2, middle],
            [x2, to],
        ];
    };
    const isAcross = gapX >= 80 || gapX >= gapY;
    const curve = isAcross ? across() : down();
    if (!stickers.length || (isAcross ? gapY : gapX) < 40) return curve;

    const others = stickers.filter((s) => s.id !== a.id && s.id !== b.id);
    if (!isCovered(curve, others)) return curve;
    const turned = isAcross ? down() : across();
    return isCovered(turned, others) ? curve : turned;
}
