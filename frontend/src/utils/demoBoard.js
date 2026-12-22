const BLUE = "#bee3f8";
const YELLOW = "#fdec60";
const GREEN = "#cde5cb";
const RED = "#f6cdd1";
const VIOLET = "#dabfe4";
const GRAY = "#e0e0e0";

/** Sticker size in the coordinates below; on a real board a sticker is 200 wide */
export const PICTURE_SIZE = 161;
const SCALE = 200 / PICTURE_SIZE;

// Text is split into lines for the SVG picture; the demo board joins them back
export const CENTER = {
    x: 920,
    y: 448,
    height: 200,
    color: GRAY,
    title: ["Sticky: куда", "применить"],
    lines: [
        "**Синий** факт, **жёлтый**",
        "идея, **зелёный**",
        "следующий шаг,",
        "**красный** риск",
    ],
    tags: ["work", "proj", "share"],
};

const note =
    (tag) =>
    ([x, y, color, lines]) => ({ x, y, color, lines, tags: [tag] });

export const TOPICS = [
    {
        x: 614,
        y: 467,
        color: VIOLET,
        title: ["Работа с AI"],
        lines: ["Думать вместе на одной", "доске"],
        tags: ["#work"],
        line: "#e57373",
        notes: [
            [
                277,
                179,
                BLUE,
                ["Агент и человек правят", "**одну и ту же** доску"],
            ],
            [
                277,
                372,
                BLUE,
                [
                    "Агент может прочитать",
                    "только то, что",
                    "изменилось с прошлого",
                    "раза",
                ],
            ],
            [
                277,
                565,
                YELLOW,
                [
                    "Надиктовал мысли",
                    "голосом, агент",
                    "разложил их по",
                    "стикерам",
                ],
            ],
            [
                277,
                758,
                YELLOW,
                [
                    "Ссылку на доску можно",
                    "перенести в другой чат",
                    "и продолжить там",
                ],
            ],
        ].map(note("work")),
    },
    {
        x: 1225,
        y: 467,
        color: VIOLET,
        title: ["Проекты"],
        lines: ["Планы и схемы"],
        tags: ["#proj"],
        line: "#8b8cf0",
        notes: [
            [
                1564,
                275,
                YELLOW,
                ["Разобрать новую задачу", "на шаги **до** кода"],
            ],
            [1564, 468, YELLOW, ["Карта проектов:", "домены, серверы, связи"]],
            [
                1564,
                661,
                GREEN,
                [
                    "**Попробовать:** взять",
                    "одну живую задачу и",
                    "разложить её на доске",
                ],
            ],
        ].map(note("proj")),
    },
    {
        x: 920,
        y: 789,
        color: VIOLET,
        title: ["Доступ"],
        lines: ["Кто видит доску"],
        tags: ["#share"],
        line: "#f0b050",
        notes: [
            [583, 1080, BLUE, ["Входа нет: доску", "открывает ссылка"]],
            [
                808,
                1080,
                RED,
                ["Кто получил ссылку, тот", "может и **править**"],
            ],
            [1033, 1080, RED, ["Через 7 дней без правок", "доска удаляется"]],
            [
                1258,
                1080,
                YELLOW,
                [
                    "Ссылка только для",
                    "просмотра, чтобы",
                    "показывать доску",
                    "клиенту",
                ],
            ],
        ].map(note("share")),
    },
];

/** The same board as the server would return it. It lives only in the visitor's browser. */
export const DEMO_BOARD = {
    kind: "stickers",
    title: "Sticky: куда применить",
    revision: 0,
    needsKeepAnswer: false,
    files: {},
    elements: [
        CENTER,
        ...TOPICS.flatMap(({ notes, ...topic }) => [topic, ...notes]),
    ].map(({ x, y, height = PICTURE_SIZE, color, title, lines, tags }, i) => ({
        id: `demo-${i}`,
        type: "sticker",
        x: Math.round(x * SCALE),
        y: Math.round(y * SCALE),
        width: 200,
        height: Math.round(height * SCALE),
        text: (title ? `# ${title.join(" ")}\n` : "") + lines.join(" "),
        tags,
        color,
        isDeleted: false,
        version: 1,
        versionNonce: 1,
    })),
};
