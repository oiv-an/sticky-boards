import { CENTER, PICTURE_SIZE as SIZE, TOPICS } from "../utils/demoBoard";

function Sticker({ x, y, height = SIZE, color, title = [], lines, tags }) {
    const isMain = tags[0].startsWith("#");
    const textTop = y + (title.length ? 30 + title.length * 20 : 24);
    const right = x + SIZE;
    const bottom = y + height;
    return (
        <g>
            <rect
                x={x}
                y={y}
                width={SIZE}
                height={height}
                rx="8"
                fill={color}
                stroke={isMain ? "#f59e2e" : "none"}
                strokeWidth="2.5"
            />
            {title.map((text, i) => (
                <text
                    key={text}
                    x={x + 12}
                    y={y + 28 + i * 20}
                    fontSize="16"
                    fontWeight="700"
                >
                    {text}
                </text>
            ))}
            {lines.map((text, i) => (
                <text key={text} x={x + 12} y={textTop + i * 16} fontSize="11.5">
                    {/* Odd parts are between ** marks */}
                    {text.split("**").map((part, j) => (
                        <tspan key={j} fontWeight={j % 2 ? 700 : 400}>
                            {part}
                        </tspan>
                    ))}
                </text>
            ))}
            <rect
                x={x + 12}
                y={bottom - 52}
                width={SIZE - 24}
                height="20"
                rx="5"
                fill="#000"
                opacity="0.08"
            />
            <text x={x + 19} y={bottom - 38} fontSize="10">
                {tags.join(", ")}
            </text>
            <path
                d={`M${right} ${bottom - 16}V${bottom - 8}Q${right} ${bottom} ${right - 8} ${bottom}H${right - 16}Z`}
                fill="#000"
                opacity="0.18"
            />
        </g>
    );
}

/** Picture of the demo board for the home page */
export default function StickerPicture() {
    const half = SIZE / 2;
    return (
        <svg
            className="home-picture"
            viewBox="247 149 1508 1121"
            role="img"
            aria-label="Доска со стикерами «Sticky: куда применить» с темами «Работа с AI», «Проекты» и «Доступ»"
        >
            <g fill="none" strokeWidth="2.5" strokeDasharray="8 5">
                {TOPICS.map(({ x, y, line, notes }) => (
                    <g key={line} stroke={line}>
                        <path
                            strokeWidth="6"
                            strokeDasharray="none"
                            d={`M${CENTER.x + half} ${CENTER.y + CENTER.height / 2}L${x + half} ${y + half}`}
                        />
                        {notes.map((n) => (
                            <path
                                key={`${n.x} ${n.y}`}
                                d={`M${x + half} ${y + half}L${n.x + half} ${n.y + half}`}
                            />
                        ))}
                    </g>
                ))}
            </g>
            <g fill="#1e1e1e">
                {[CENTER, ...TOPICS, ...TOPICS.flatMap((t) => t.notes)].map(
                    (s) => (
                        <Sticker key={`${s.x} ${s.y}`} {...s} />
                    ),
                )}
            </g>
        </svg>
    );
}
