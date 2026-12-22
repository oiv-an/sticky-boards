// Samples the home page shows live. The two scenes are kept exactly as an agent drew them over MCP.
import hole from "../showcase/hole.three.txt?raw";
import island from "../showcase/island.three.txt?raw";

const MONTHS = [
    "Янв",
    "Фев",
    "Мар",
    "Апр",
    "Май",
    "Июн",
    "Июл",
    "Авг",
    "Сен",
    "Окт",
    "Ноя",
    "Дек",
];

const revenue = {
    color: ["#4c6ef5", "#12b886", "#f59f00"],
    tooltip: { trigger: "axis" },
    legend: { bottom: 0 },
    grid: { left: 48, right: 48, top: 24, bottom: 56 },
    xAxis: { type: "category", data: MONTHS },
    yAxis: [
        { type: "value", name: "млн ₽" },
        { type: "value", name: "%", max: 60, splitLine: { show: false } },
    ],
    series: [
        {
            name: "Выручка",
            type: "bar",
            barMaxWidth: 22,
            itemStyle: { borderRadius: [6, 6, 0, 0] },
            data: [42, 48, 55, 51, 63, 70, 74, 69, 82, 91, 97, 112],
        },
        {
            name: "Расходы",
            type: "bar",
            barMaxWidth: 22,
            itemStyle: { borderRadius: [6, 6, 0, 0] },
            data: [30, 33, 36, 35, 40, 43, 44, 43, 48, 52, 54, 60],
        },
        {
            name: "Маржа",
            type: "line",
            yAxisIndex: 1,
            smooth: true,
            symbolSize: 8,
            lineStyle: { width: 3 },
            data: [29, 31, 35, 31, 37, 39, 41, 38, 41, 43, 44, 46],
        },
    ],
};

const funnel = {
    color: ["#4c6ef5", "#7950f2", "#be4bdb", "#e64980", "#f76707"],
    tooltip: {},
    series: [
        {
            type: "funnel",
            left: "8%",
            width: "84%",
            top: 16,
            bottom: 16,
            gap: 4,
            label: { position: "inside", formatter: "{b}: {c}" },
            itemStyle: { borderRadius: 6 },
            data: [
                { name: "Посетители", value: 12400 },
                { name: "Регистрации", value: 5300 },
                { name: "Пробный период", value: 2100 },
                { name: "Оплата", value: 860 },
                { name: "Продление", value: 610 },
            ],
        },
    ],
};

const flow = `flowchart LR
    user([Человек]) -->|просит| agent[ИИ-агент]
    agent -->|MCP| board[(Доска)]
    board -->|ссылка| user
    user -->|правит в браузере| board
    board -->|читает правки| agent
    board -->|ссылка для просмотра| team([Команда])`;

const plan = `gantt
    dateFormat YYYY-MM-DD
    axisFormat %d.%m
    section Продукт
    Исследование      :done, a1, 2026-01-12, 10d
    Прототип          :active, a2, after a1, 14d
    Бета              :a3, after a2, 21d
    section Запуск
    Лендинг           :b1, after a1, 12d
    Первые клиенты    :b2, after a3, 14d`;

const sketch = `let points = [];

function setup() {
    createCanvas(windowWidth, windowHeight);
    colorMode(HSB, 360, 100, 100, 100);
    background(232, 60, 10);
    for (let i = 0; i < 900; i++) points.push(spawn());
}

function spawn() {
    return { x: random(width), y: random(height), hue: random(190, 330), life: random(60, 260) };
}

function draw() {
    noStroke();
    fill(232, 60, 10, 5);
    rect(0, 0, width, height);
    const t = frameCount * 0.003;
    strokeWeight(1.4);
    for (const p of points) {
        const angle = noise(p.x * 0.0022, p.y * 0.0022, t) * TWO_PI * 2.5;
        const nx = p.x + cos(angle) * 2.2;
        const ny = p.y + sin(angle) * 2.2;
        stroke(p.hue, 70, 100, 55);
        line(p.x, p.y, nx, ny);
        p.x = nx;
        p.y = ny;
        if (--p.life < 0 || nx < 0 || ny < 0 || nx > width || ny > height) Object.assign(p, spawn());
    }
}

function windowResized() {
    resizeCanvas(windowWidth, windowHeight);
    background(232, 60, 10);
}`;

export const SHOWCASE = {
    hole,
    island,
    revenue: JSON.stringify(revenue),
    funnel: JSON.stringify(funnel),
    flow,
    plan,
    sketch,
};
