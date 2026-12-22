const isObject = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Copy of a part of the option without the places where ECharts takes HTML or a URL from it.
 * The walk is deep: the same parts also live inside baseOption, timeline options, media and series data.
 */
const clean = (value, key) => {
    if (Array.isArray(value)) return value.map((item) => clean(item, key));
    if (!isObject(value)) return value;
    const out = {};
    for (const [name, item] of Object.entries(value)) {
        // Assigning this name would replace the prototype of the copy
        if (name === "__proto__") continue;
        // The data view window puts its texts (lang) and the data into the page as HTML
        if (name === "dataView") continue;
        // Title links and links of treemap / sunburst nodes are opened as they are, "javascript:" included
        if ((name === "link" || name === "sublink") && typeof item === "string")
            continue;
        // Old browsers get a page built from this text
        if (name === "lang" && key === "saveAsImage") continue;
        out[name] = clean(item, name);
    }
    // Tooltips are HTML by default; richText draws them as plain text
    if (key === "tooltip") out.renderMode = "richText";
    if (out.nodeClick === "link") out.nodeClick = false;
    return out;
};

/**
 * The option comes from whoever has the edit link and is shown to everyone with the view link,
 * and the chart is drawn on the board page itself, where a script could read the board key from the address.
 */
export const safeOption = (option) => {
    if (!isObject(option)) throw new Error("The option must be a JSON object");
    return clean(option, "");
};

const NARROW_PIE = 0.68;
const shrink = (radius) =>
    typeof radius === "number"
        ? radius * NARROW_PIE
        : typeof radius === "string" && radius.endsWith("%")
          ? `${parseFloat(radius) * NARROW_PIE}%`
          : radius;

const fitPie = (series) => {
    if (!isObject(series) || series.type !== "pie") return series;
    const outside = ["outside", "outer"].includes(
        series.label?.position ?? "outside",
    );
    if (series.label?.show === false || !outside) return series;
    // The default radius is small enough already
    const radius = series.radius;
    if (radius === undefined) return series;
    return {
        ...series,
        radius: Array.isArray(radius) ? radius.map(shrink) : shrink(radius),
    };
};

/**
 * On a phone a pie takes the whole width and ECharts hides the outside labels that no longer fit,
 * leaving only their lines. A smaller pie keeps the labels. Options with their own `media` rules are left alone.
 */
export const fitNarrow = (option) => {
    if (Array.isArray(option.media)) return option;
    const fit = (root) =>
        Array.isArray(root.series)
            ? { ...root, series: root.series.map(fitPie) }
            : isObject(root.series)
              ? { ...root, series: fitPie(root.series) }
              : root;
    return isObject(option.baseOption)
        ? { ...option, baseOption: fit(option.baseOption) }
        : fit(option);
};

/**
 * ECharts silently skips a series of a type it does not know, the card just stays empty.
 * Returns the text of the problem or null.
 */
export const seriesProblem = (option, chart) => {
    const root = isObject(option.baseOption) ? option.baseOption : option;
    const series = [root.series ?? []].flat().filter(isObject);
    const drawn = new Set(
        chart
            .getModel()
            .getSeries()
            .map((s) => s.subType),
    );
    const unknown = [
        ...new Set(
            series.map((s) => s.type).filter((type) => !drawn.has(type)),
        ),
    ];
    if (!unknown.length) return null;
    return unknown
        .map((type) =>
            type === undefined
                ? "A series has no type"
                : `Unknown series type: ${JSON.stringify(type)}`,
        )
        .join("\n");
};
