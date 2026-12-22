const INK = "#1e1e1e";

const FLOWERS = [
    [484, 472, "#ffb8c0"],
    [528, 492, "#c4a8ff"],
    [572, 468, "#ffe98a"],
    [748, 484, "#ffb8c0"],
    [792, 464, "#c4a8ff"],
];

const ARROWS = [
    "M318 671H643M625 663L643 671L625 680",
    "M234 711L232 802M224 785L232 802L240 785",
    "M727 712V800M719 783L727 800L735 783",
    "M315 837H391M331 829L315 837L331 845M375 829L391 837L375 845",
    "M567 837H643M583 829L567 837L583 845M627 829L643 837L627 845",
];

const LABELS = [
    [235, 677, "Иван"],
    [727, 679, "AI-агент"],
    [231, 843, "Браузер"],
    [479, 843, "Доска"],
    [727, 843, "MCP API"],
];

const ARROW_LABELS = [
    [482, 676, 58, "нарисуй"],
    [233, 762, 50, "правит"],
    [727, 762, 48, "рисует"],
];

/** Sample drawing board for the home page: a landscape and the "how it works" diagram */
export default function DrawingPicture() {
    return (
        <svg
            className="home-picture home-drawing"
            viewBox="108 73 742 855"
            role="img"
            aria-label="Доска для рисования: домик в горах и схема, как человек и ИИ-агент работают на одной доске"
        >
            <defs>
                {/* Slightly uneven lines, as if drawn by hand */}
                <filter id="home-rough" x="-5%" y="-5%" width="110%" height="110%">
                    <feTurbulence baseFrequency="0.02" numOctaves="2" seed="4" />
                    <feDisplacementMap in="SourceGraphic" scale="4" />
                </filter>
            </defs>

            <g
                filter="url(#home-rough)"
                stroke={INK}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <rect x="119" y="84" width="720" height="449" rx="24" fill="#c5e5ff" stroke="#5aaef5" />
                <g fill="#fff" stroke="none">
                    <ellipse cx="228" cy="165" rx="38" ry="20" />
                    <ellipse cx="272" cy="153" rx="40" ry="30" />
                    <ellipse cx="318" cy="164" rx="38" ry="21" />
                </g>
                <g stroke="#737b84">
                    <path d="M345 185L193 401H497Z" fill="#9ea5ad" />
                    <path d="M577 153L405 401H754Z" fill="#c3c8cf" />
                    <path d="M577 153L532 220L555 209L578 229L601 209L626 220Z" fill="#fff" />
                </g>
                <g stroke="#f08c00" strokeWidth="3">
                    <circle cx="747" cy="169" r="36" fill="#ffe98a" />
                    {Array.from({ length: 12 }, (_, i) => (
                        <path
                            key={i}
                            d="M747 122V103"
                            transform={`rotate(${i * 30} 747 169)`}
                        />
                    ))}
                </g>
                <rect x="119" y="405" width="720" height="128" rx="24" fill="#a6f2ae" stroke="#51cf66" />

                <path d="M411 171C416 195 380 195 384 212C388 228 408 232 382 254" fill="none" stroke="#737b84" strokeWidth="4" />
                <rect x="371" y="261" width="23" height="55" rx="5" fill="#e01b24" />
                <rect x="239" y="334" width="176" height="126" rx="22" fill="#ffce99" />
                <path d="M327 249L219 334H435Z" fill="#ff7075" />
                <rect x="259" y="385" width="44" height="75" rx="10" fill="#966040" />
                <circle cx="293" cy="424" r="3.5" fill="#ffe98a" />
                <rect x="335" y="361" width="57" height="48" rx="11" fill="#fff0b3" />
                <path d="M363 361V409M335 385H392" fill="none" />

                <rect x="654" y="385" width="21" height="76" rx="4" fill="#966040" />
                <g fill="#5dd869" stroke="#2b9a3b">
                    <circle cx="643" cy="357" r="40" />
                    <circle cx="687" cy="357" r="40" />
                    <circle cx="665" cy="314" r="42" />
                </g>
                {FLOWERS.map(([x, y, color]) => (
                    <g key={x}>
                        <path d={`M${x} ${y + 8}V${y + 29}`} stroke="#2b9a3b" strokeWidth="3" />
                        <circle cx={x} cy={y} r="8" fill={color} />
                    </g>
                ))}

                <rect x="119" y="598" width="720" height="319" rx="8" fill="#fff" stroke="#adb5bd" />
                <ellipse cx="235" cy="672" rx="81" ry="37" fill="#ffe98a" />
                <rect x="647" y="637" width="160" height="72" rx="17" fill="#c4a8ff" />
                <rect x="150" y="805" width="161" height="64" rx="16" fill="#96ceff" />
                <rect x="647" y="805" width="160" height="64" rx="16" fill="#96ceff" />
                <path d="M480 777L395 837L480 897L564 837Z" fill="#a6f2ae" />
                {ARROWS.map((d) => (
                    <path key={d} d={d} fill="none" />
                ))}
            </g>

            <text x="119" y="591" fontSize="13" fill="#737b84">
                Как это работает
            </text>
            <g textAnchor="middle" fontWeight="600" fill={INK}>
                {LABELS.map(([x, y, text]) => (
                    <text key={text} x={x} y={y} fontSize="18">
                        {text}
                    </text>
                ))}
                {ARROW_LABELS.map(([x, y, width, text]) => (
                    <g key={text}>
                        <rect x={x - width / 2 - 3} y={y - 16} width={width + 6} height="23" fill="#fff" />
                        <text x={x} y={y} fontSize="14">
                            {text}
                        </text>
                    </g>
                ))}
            </g>
        </svg>
    );
}
