// Ladybird Web: the cascade, and the computed styles of the elements of a tree.
//
// The module takes the rules of the stylesheets of a document, matches them against the elements of a
// tree, and computes the style of every element: the value of every property, after the cascade, the
// inheritance and the initial values have been applied.
//
// The rules come from the parser in css.js. The style of an element is a plain object, and the keys of
// that object are the contract the layout and the paint of the page use.

import { parseStylesheet } from "./css.js";

// The stylesheet of the user agent: the defaults every browser gives the elements of a document.
export const USER_AGENT_STYLESHEET = `
html { display: block; font-size: 16px; }
body { display: block; margin: 8px; font-family: serif; }

div, p, h1, h2, h3, h4, h5, h6, ul, ol, dl, pre, form, fieldset, address, article, aside, footer,
header, hgroup, main, nav, section, figure, figcaption, hr, dialog, details, summary, center,
menu, dir { display: block; }
li { display: list-item; }
head, style, script, title, meta, link, base, noscript, template { display: none; }
span, a, strong, em, b, i, small, label, code, cite, abbr, q, sub, sup, u, s, mark, time, var,
kbd, samp, data, output, ruby, bdi, bdo, br, wbr, big, tt { display: inline; }
img { display: inline-block; }

table { display: table; border-collapse: separate; border-spacing: 2px; }
thead { display: table-header-group; }
tbody { display: table-row-group; }
tfoot { display: table-footer-group; }
tr { display: table-row; }
td, th { display: table-cell; padding: 1px; }
caption { display: table-caption; }
col { display: table-column; }
colgroup { display: table-column-group; }

h1 { font-size: 2em; margin: 0.67em 0; font-weight: 700; }
h2 { font-size: 1.5em; margin: 0.83em 0; font-weight: 700; }
h3 { font-size: 1.17em; margin: 1em 0; font-weight: 700; }
h4 { font-size: 1em; margin: 1.33em 0; font-weight: 700; }
h5 { font-size: 0.83em; margin: 1.67em 0; font-weight: 700; }
h6 { font-size: 0.67em; margin: 2.33em 0; font-weight: 700; }
p { margin: 1em 0; }
blockquote { margin: 1em 40px; }
figure { margin: 1em 40px; }
ul, ol { margin: 1em 0; padding-left: 40px; }
ul { list-style-type: disc; }
ol { list-style-type: decimal; }
dl { margin: 1em 0; }
dd { margin-left: 40px; }
hr { display: block; margin: 0.5em auto; border-top: 1px solid #808080; }
pre { margin: 1em 0; white-space: pre; }
small { font-size: 0.83em; }
big { font-size: 1.17em; }

b, strong, th { font-weight: 700; }
i, em, cite, var, address, dfn { font-style: italic; }
a { text-decoration: underline; color: #0000ee; }
code, kbd, samp, pre, tt { font-family: monospace; }
`;

// The colors a name may stand for.
const NAMED_COLORS = {
    aliceblue: "#f0f8ff", antiquewhite: "#faebd7", aqua: "#00ffff", aquamarine: "#7fffd4", azure: "#f0ffff", beige: "#f5f5dc", bisque: "#ffe4c4", black: "#000000", blanchedalmond: "#ffebcd", blue: "#0000ff", blueviolet: "#8a2be2", brown: "#a52a2a", burlywood: "#deb887", cadetblue: "#5f9ea0", chartreuse: "#7fff00", chocolate: "#d2691e",
    coral: "#ff7f50", cornflowerblue: "#6495ed", cornsilk: "#fff8dc", crimson: "#dc143c", cyan: "#00ffff", darkblue: "#00008b", darkcyan: "#008b8b", darkgoldenrod: "#b8860b", darkgray: "#a9a9a9", darkgreen: "#006400", darkgrey: "#a9a9a9", darkkhaki: "#bdb76b", darkmagenta: "#8b008b", darkolivegreen: "#556b2f", darkorange: "#ff8c00",
    darkorchid: "#9932cc", darkred: "#8b0000", darksalmon: "#e9967a", darkseagreen: "#8fbc8f", darkslateblue: "#483d8b", darkslategray: "#2f4f4f", darkslategrey: "#2f4f4f", darkturquoise: "#00ced1", darkviolet: "#9400d3", deeppink: "#ff1493", deepskyblue: "#00bfff", dimgray: "#696969", dimgrey: "#696969", dodgerblue: "#1e90ff",
    firebrick: "#b22222", floralwhite: "#fffaf0", forestgreen: "#228b22", fuchsia: "#ff00ff", gainsboro: "#dcdcdc", ghostwhite: "#f8f8ff", gold: "#ffd700", goldenrod: "#daa520", gray: "#808080", green: "#008000", greenyellow: "#adff2f", grey: "#808080", honeydew: "#f0fff0", hotpink: "#ff69b4", indianred: "#cd5c5c", indigo: "#4b0082",
    ivory: "#fffff0", khaki: "#f0e68c", lavender: "#e6e6fa", lavenderblush: "#fff0f5", lawngreen: "#7cfc00", lemonchiffon: "#fffacd", lightblue: "#add8e6", lightcoral: "#f08080", lightcyan: "#e0ffff", lightgoldenrodyellow: "#fafad2", lightgray: "#d3d3d3", lightgreen: "#90ee90", lightgrey: "#d3d3d3", lightpink: "#ffb6c1", lightsalmon: "#ffa07a",
    lightseagreen: "#20b2aa", lightskyblue: "#87cefa", lightslategray: "#778899", lightslategrey: "#778899", lightsteelblue: "#b0c4de", lightyellow: "#ffffe0", lime: "#00ff00", limegreen: "#32cd32", linen: "#faf0e6", magenta: "#ff00ff", maroon: "#800000", mediumaquamarine: "#66cdaa", mediumblue: "#0000cd",
    mediumorchid: "#ba55d3", mediumpurple: "#9370db", mediumseagreen: "#3cb371", mediumslateblue: "#7b68ee", mediumspringgreen: "#00fa9a", mediumturquoise: "#48d1cc", mediumvioletred: "#c71585", midnightblue: "#191970", mintcream: "#f5fffa", mistyrose: "#ffe4e1", moccasin: "#ffe4b5", navajowhite: "#ffdead", navy: "#000080",
    oldlace: "#fdf5e6", olive: "#808000", olivedrab: "#6b8e23", orange: "#ffa500", orangered: "#ff4500", orchid: "#da70d6", palegoldenrod: "#eee8aa", palegreen: "#98fb98", paleturquoise: "#afeeee", palevioletred: "#db7093", papayawhip: "#ffefd5", peachpuff: "#ffdab9", peru: "#cd853f", pink: "#ffc0cb", plum: "#dda0dd",
    powderblue: "#b0e0e6", purple: "#800080", red: "#ff0000", rosybrown: "#bc8f8f", royalblue: "#4169e1", saddlebrown: "#8b4513", salmon: "#fa8072", sandybrown: "#f4a460", seagreen: "#2e8b57", seashell: "#fff5ee", sienna: "#a0522d", silver: "#c0c0c0", skyblue: "#87ceeb", slateblue: "#6a5acd", slategray: "#708090", slategrey: "#708090",
    snow: "#fffafa", springgreen: "#00ff7f", steelblue: "#4682b4", tan: "#d2b48c", teal: "#008080", thistle: "#d8bfd8", tomato: "#ff6347", turquoise: "#40e0d0", violet: "#ee82ee", wheat: "#f5deb3", white: "#ffffff", whitesmoke: "#f5f5f5", yellow: "#ffff00", yellowgreen: "#9acd32",
};

// The initial value of every property a style holds.
const INITIAL_STYLE = {
    display: "inline", position: "static",
    float: "none", visibility: "visible",
    overflow: "visible", opacity: 1,
    color: "rgb(0, 0, 0)", backgroundColor: "rgba(0, 0, 0, 0)",
    backgroundImage: null, fontSize: 16,
    fontFamily: "serif", fontWeight: 400,
    fontStyle: "normal", textDecorationLine: "none",
    lineHeight: 19.2, letterSpacing: 0,
    textAlign: "left", textTransform: "none",
    whiteSpace: "normal", listStyleType: "disc",
    listStylePosition: "outside", width: "auto",
    height: "auto", minWidth: "auto",
    maxWidth: "auto", minHeight: "auto",
    maxHeight: "auto", marginTop: 0, marginRight: 0, marginBottom: 0, marginLeft: 0,
    paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, borderTopWidth: 0, borderRightWidth: 0, borderBottomWidth: 0, borderLeftWidth: 0,
    borderTopStyle: "none", borderRightStyle: "none", borderBottomStyle: "none", borderLeftStyle: "none", borderTopColor: "rgb(0, 0, 0)", borderRightColor: "rgb(0, 0, 0)",
    borderBottomColor: "rgb(0, 0, 0)", borderLeftColor: "rgb(0, 0, 0)", top: "auto", right: "auto", bottom: "auto", left: "auto",
    zIndex: 0, boxSizing: "content-box",
    verticalAlign: "baseline", borderRadius: 0,
    boxShadow: null, objectFit: "fill",
};

// The properties of the style a declaration may set.
const SUPPORTED_PROPERTIES = new Set([
    "display", "position", "float", "visibility",
    "overflow", "opacity", "color", "background-color",
    "background-image", "font-size", "font-family", "font-weight",
    "font-style", "text-decoration-line", "line-height", "letter-spacing",
    "text-align", "text-transform", "white-space", "list-style-type",
    "list-style-position", "width", "height", "min-width",
    "max-width", "min-height", "max-height", "margin-top",
    "margin-right", "margin-bottom", "margin-left", "padding-top",
    "padding-right", "padding-bottom", "padding-left", "border-top-width",
    "border-right-width", "border-bottom-width", "border-left-width", "border-top-style",
    "border-right-style", "border-bottom-style", "border-left-style", "border-top-color",
    "border-right-color", "border-bottom-color", "border-left-color", "top",
    "right", "bottom", "left", "z-index",
    "box-sizing", "vertical-align", "border-radius", "box-shadow",
]);

// The sides of a box, and the sides of a border, in the order a shorthand writes them.
const SIDES = ["top", "right", "bottom", "left"];

// The widths a border may have, when the width is a keyword.
const BORDER_WIDTH_KEYWORDS = { thin: 1, medium: 3, thick: 5 };

// The styles a border may have.
const BORDER_STYLES = new Set([
    "none", "hidden", "dotted", "dashed", "solid", "double", "groove", "ridge", "inset", "outset"
]);

// The pseudo-classes whose argument the engine needs.
const ARGUMENT_PSEUDOS = new Set(["nth-child", "nth-last-child", "nth-of-type", "nth-last-of-type"]);

// The pseudo-classes that depend on a state of the page, and that therefore never match.
const DYNAMIC_PSEUDOS = new Set([
    "hover", "active", "focus", "focus-visible", "focus-within", "visited", "target", "checked",
    "disabled", "enabled", "indeterminate", "valid", "invalid", "required", "optional",
    "in-range", "out-of-range", "read-only", "read-write", "placeholder-shown", "user-invalid",
    "user-valid", "default", "playing", "paused", "muted", "buffering", "seeking"
]);

// The pseudo-elements, which never match an element of the tree.
const PSEUDO_ELEMENTS = new Set([
    "before", "after", "first-line", "first-letter", "marker", "selection", "placeholder",
    "backdrop", "file-selector-button", "grammar-error", "spelling-error", "target-text",
    "view-transition", "part"
]);

// Parses a color into the "rgb(r, g, b)" or "rgba(r, g, b, a)" form the engine works with. Returns
// null when the value is not a color at all.
function parseColor(value, currentColor) {
    if (typeof value !== "string")
        return null;

    const raw = value.trim().toLowerCase();
    if (raw.length === 0)
        return null;

    if (raw === "transparent")
        return "rgba(0, 0, 0, 0)";

    if (raw === "currentcolor")
        return currentColor ?? INITIAL_STYLE.color;

    if (raw.startsWith("#")) {
        const hex = raw.slice(1);
        if (!/^[0-9a-f]+$/.test(hex))
            return null;
        if (hex.length === 3 || hex.length === 4) {
            const r = parseInt(hex[0] + hex[0], 16);
            const g = parseInt(hex[1] + hex[1], 16);
            const b = parseInt(hex[2] + hex[2], 16);
            const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
            return formatColor(r, g, b, a);
        }
        if (hex.length === 6 || hex.length === 8) {
            const r = parseInt(hex.slice(0, 2), 16);
            const g = parseInt(hex.slice(2, 4), 16);
            const b = parseInt(hex.slice(4, 6), 16);
            const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
            return formatColor(r, g, b, a);
        }
        return null;
    }

    const named = NAMED_COLORS[raw];
    if (named !== undefined)
        return parseColor(named, currentColor);

    const functional = /^([a-z]+)\(([^)]*)\)$/.exec(raw);
    if (!functional)
        return null;

    const name = functional[1];
    const parts = functional[2].split(/[,/\s]+/).filter(part => part.length > 0);

    if (name === "rgb" || name === "rgba") {
        if (parts.length < 3)
            return null;
        const r = colorChannel(parts[0], 255);
        const g = colorChannel(parts[1], 255);
        const b = colorChannel(parts[2], 255);
        if (r === null || g === null || b === null)
            return null;
        let a = 1;
        if (parts.length > 3) {
            a = alphaChannel(parts[3]);
            if (a === null)
                return null;
        }
        return formatColor(r, g, b, a);
    }

    if (name === "hsl" || name === "hsla") {
        if (parts.length < 3)
            return null;
        const h = parseFloat(parts[0]);
        const s = percentage(parts[1]);
        const l = percentage(parts[2]);
        if (Number.isNaN(h) || s === null || l === null)
            return null;
        let a = 1;
        if (parts.length > 3) {
            a = alphaChannel(parts[3]);
            if (a === null)
                return null;
        }
        const rgb = hslToRgb(h, s / 100, l / 100);
        return formatColor(rgb[0], rgb[1], rgb[2], a);
    }

    return null;
}

// The number a channel of a color stands for, between 0 and 255.
function colorChannel(text, scale) {
    if (text.endsWith("%")) {
        const amount = parseFloat(text);
        if (Number.isNaN(amount))
            return null;
        return clamp(Math.round(amount * scale / 100), 0, scale);
    }
    const number = parseFloat(text);
    if (Number.isNaN(number))
        return null;
    return clamp(Math.round(number), 0, scale);
}

// The alpha of a color, between 0 and 1.
function alphaChannel(text) {
    if (text.endsWith("%")) {
        const amount = parseFloat(text);
        if (Number.isNaN(amount))
            return null;
        return clamp(amount / 100, 0, 1);
    }
    const number = parseFloat(text);
    if (Number.isNaN(number))
        return null;
    return clamp(number, 0, 1);
}

// The number a percentage stands for, between 0 and 100.
function percentage(text) {
    if (!text.endsWith("%"))
        return null;
    const number = parseFloat(text);
    if (Number.isNaN(number))
        return null;
    return clamp(number, 0, 100);
}

// Turns a hue, a saturation and a lightness into the three channels of a color.
function hslToRgb(hue, saturation, lightness) {
    const h = ((hue % 360) + 360) % 360 / 360;
    const s = clamp(saturation, 0, 1);
    const l = clamp(lightness, 0, 1);

    if (s === 0)
        return [Math.round(l * 255), Math.round(l * 255), Math.round(l * 255)];

    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;

    const channel = (t) => {
        let value = t;
        if (value < 0)
            value += 1;
        if (value > 1)
            value -= 1;
        if (value < 1 / 6)
            return p + (q - p) * 6 * value;
        if (value < 1 / 2)
            return q;
        if (value < 2 / 3)
            return p + (q - p) * (2 / 3 - value) * 6;
        return p;
    };

    return [
        Math.round(channel(h + 1 / 3) * 255),
        Math.round(channel(h) * 255),
        Math.round(channel(h - 1 / 3) * 255)
    ];
}

// The color of a set of channels, in the form the engine uses.
function formatColor(r, g, b, a) {
    if (a >= 1)
        return `rgb(${r}, ${g}, ${b})`;
    const alpha = Math.round(a * 1000) / 1000;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Keeps a number between two bounds.
function clamp(value, low, high) {
    if (value < low)
        return low;
    if (value > high)
        return high;
    return value;
}

// Resolves a length into the number of pixels it stands for.
//
// The basis is what a percentage is a part of. A percentage without a basis stays the string it was,
// since the layout of the page resolves it against the box that holds the element. The context holds
// the size of the viewport, the font size of the element, and the font size of the root.
export function resolveLength(value, basis, { viewportWidth = 1024, viewportHeight = 768, fontSize = 16, rootFontSize = fontSize } = {}) {
    if (value === null || value === undefined)
        return "auto";

    if (typeof value === "number")
        return value;

    const raw = String(value).trim();
    if (raw.length === 0)
        return "auto";
    if (raw === "auto")
        return "auto";
    if (raw === "none")
        return 0;

    const match = /^([+-]?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i.exec(raw);
    if (!match)
        return raw;

    const number = parseFloat(match[1]);
    const unit = match[2].toLowerCase();

    switch (unit) {
    case "":
    case "px":
        return number;
    case "%":
        return typeof basis === "number" ? basis * number / 100 : raw;
    case "em":
        return number * fontSize;
    case "rem":
        return number * rootFontSize;
    case "ex":
        return number * fontSize * 0.5;
    case "ch":
        return number * fontSize * 0.5;
    case "pt":
        return number * 96 / 72;
    case "pc":
        return number * 16;
    case "in":
        return number * 96;
    case "cm":
        return number * 96 / 2.54;
    case "mm":
        return number * 96 / 25.4;
    case "vw":
        return number * viewportWidth / 100;
    case "vh":
        return number * viewportHeight / 100;
    default:
        return raw;
    }
}

// The style of an element of the tree.
export function styleOf(styles, element) {
    if (!styles || typeof styles.get !== "function")
        return undefined;
    return styles.get(element);
}

// The font of a style, in the form a canvas context takes.
export function fontString(style) {
    const pieces = [];
    if (style.fontStyle === "italic")
        pieces.push("italic");
    pieces.push(String(style.fontWeight));
    pieces.push(`${style.fontSize}px`);
    pieces.push(style.fontFamily);
    return pieces.join(" ");
}

// The name of the tag of an element, in lower case.
function tagOf(element) {
    if (!element || typeof element.tagName !== "string")
        return "";
    return element.tagName.toLowerCase();
}

// The value of an attribute of an element, or null when the element does not have it.
function attributeOf(element, name) {
    if (!element || typeof element.getAttribute !== "function")
        return null;
    const value = element.getAttribute(name);
    return value === undefined ? null : value;
}

// The elements that are the children of an element.
function childrenOf(element) {
    if (!element || !element.children)
        return [];
    return Array.from(element.children);
}

// Whether a class of an element is among its classes.
function hasClass(element, name) {
    if (!element || !element.classList || typeof element.classList.contains !== "function")
        return false;
    return element.classList.contains(name);
}

// The index of an element among the children of its parent, counted from one.
function elementIndex(element) {
    const parent = element.parentElement;
    if (!parent)
        return 1;
    const children = childrenOf(parent);
    const index = children.indexOf(element);
    return index < 0 ? 1 : index + 1;
}

// The number of the children of the parent of an element that have the same tag, counted from the
// front.
function typeIndex(element) {
    const parent = element.parentElement;
    if (!parent)
        return 1;
    const tag = tagOf(element);
    let count = 0;
    for (const child of childrenOf(parent)) {
        if (tagOf(child) !== tag)
            continue;
        ++count;
        if (child === element)
            return count;
    }
    return count;
}

// The number of the children of the parent of an element that have the same tag, counted from the
// end.
function lastTypeIndex(element) {
    const parent = element.parentElement;
    if (!parent)
        return 1;
    const tag = tagOf(element);
    let count = 0;
    for (const child of childrenOf(parent)) {
        if (tagOf(child) === tag)
            ++count;
    }
    let seen = 0;
    for (const child of childrenOf(parent)) {
        if (tagOf(child) !== tag)
            continue;
        ++seen;
        if (child === element)
            return count - seen + 1;
    }
    return 1;
}

// Parses the argument of ":nth-child()" and the like into the "an + b" it stands for.
function parseNth(argument) {
    if (!argument)
        return null;

    const text = argument.trim().toLowerCase().replace(/\s+/g, "");
    if (text.length === 0)
        return null;
    if (text === "odd")
        return { a: 2, b: 1 };
    if (text === "even")
        return { a: 2, b: 0 };

    const expression = /^([+-]?\d*)n([+-]\d+)?$/.exec(text);
    if (expression) {
        let a = expression[1];
        if (a === "" || a === "+")
            a = 1;
        else if (a === "-")
            a = -1;
        else
            a = parseInt(a, 10);
        const b = expression[2] ? parseInt(expression[2], 10) : 0;
        return { a, b };
    }

    if (/^[+-]?\d+$/.test(text))
        return { a: 0, b: parseInt(text, 10) };

    return null;
}

// Whether an index is one of the "an + b" indices of a ":nth-child()" argument.
function matchesNth(index, nth) {
    if (!nth)
        return false;
    if (nth.a === 0)
        return index === nth.b;
    const step = (index - nth.b) / nth.a;
    return Number.isInteger(step) && step >= 0;
}

// Whether an element matches a pseudo-class the engine knows.
function matchesPseudoClass(element, name, argument) {
    switch (name) {
    case "first-child":
        return !element.previousElementSibling;
    case "last-child":
        return !element.nextElementSibling;
    case "only-child":
        return !element.previousElementSibling && !element.nextElementSibling;
    case "first-of-type":
        return typeIndex(element) === 1;
    case "last-of-type":
        return lastTypeIndex(element) === 1;
    case "only-of-type":
        return typeIndex(element) === 1 && lastTypeIndex(element) === 1;
    case "nth-child":
        return matchesNth(elementIndex(element), parseNth(argument));
    case "nth-last-child": {
        const parent = element.parentElement;
        const count = parent ? childrenOf(parent).length : 1;
        return matchesNth(count - elementIndex(element) + 1, parseNth(argument));
    }
    case "nth-of-type":
        return matchesNth(typeIndex(element), parseNth(argument));
    case "nth-last-of-type":
        return matchesNth(lastTypeIndex(element), parseNth(argument));
    case "empty":
        return (element.childElementCount ?? childrenOf(element).length) === 0;
    case "root":
        return !element.parentElement;
    case "link":
        return tagOf(element) === "a" && attributeOf(element, "href") !== null;
    default:
        return false;
    }
}

// Whether an element matches the compound selector a part of a selector holds.
function matchesPart(element, part) {
    if (!element || !part)
        return false;

    if (part.tag !== null && part.tag !== "" && part.tag !== "*" && part.tag !== tagOf(element))
        return false;

    if (part.id !== null && part.id !== "" && attributeOf(element, "id") !== part.id)
        return false;

    for (const className of part.classes ?? []) {
        if (!hasClass(element, className))
            return false;
    }

    for (const attribute of part.attributes ?? []) {
        if (!matchesAttribute(element, attribute))
            return false;
    }

    for (const pseudo of part.pseudos ?? []) {
        const decoded = decodePseudo(pseudo);

        // The parser of the engine keeps the argument of ":not()" apart, since it is not a part of
        // the selector itself.
        if (decoded.name === "not") {
            if (part.notSelector === undefined)
                return false;
            if (matchesNot(element, part.notSelector))
                return false;
            continue;
        }

        if (!matchesPseudo(element, decoded))
            return false;
    }

    return true;
}

// Whether an element matches an attribute selector.
function matchesAttribute(element, attribute) {
    if (!attribute)
        return false;

    const value = attributeOf(element, attribute.name);
    if (value === null)
        return false;

    const op = attribute.op;
    if (!op)
        return true;

    const expected = attribute.value ?? "";
    switch (op) {
    case "=":
        return value === expected;
    case "~=":
        return expected.length > 0 && value.split(/\s+/).includes(expected);
    case "|=":
        return value === expected || value.startsWith(`${expected}-`);
    case "^=":
        return expected.length > 0 && value.startsWith(expected);
    case "$=":
        return expected.length > 0 && value.endsWith(expected);
    case "*=":
        return expected.length > 0 && value.includes(expected);
    default:
        return false;
    }
}

// Whether an element matches a pseudo-class of a part of a selector.
function matchesPseudo(element, pseudo) {
    const decoded = typeof pseudo === "string" ? decodePseudo(pseudo) : pseudo;
    if (!decoded)
        return true;

    if (decoded.name === "not")
        return !matchesNot(element, decoded.argument);

    if (PSEUDO_ELEMENTS.has(decoded.name))
        return true;

    if (DYNAMIC_PSEUDOS.has(decoded.name))
        return false;

    return matchesPseudoClass(element, decoded.name, decoded.argument);
}

// Whether an element matches what a ":not()" excludes.
function matchesNot(element, argument) {
    if (!argument)
        return false;

    if (argument.parts) {
        const parts = argument.parts;
        if (parts.length === 0)
            return false;
        return matchesPart(element, parts[parts.length - 1]);
    }

    const part = {
        combinator: "descendant",
        tag: argument.tag ?? null,
        id: argument.id ?? null,
        classes: argument.classes ?? [],
        attributes: argument.attributes ?? [],
        pseudos: argument.pseudos ?? []
    };
    return matchesPart(element, part);
}

// Whether an element matches a selector.
export function matchesSelector(element, selector) {
    if (!selector || !Array.isArray(selector.parts))
        return false;

    const parts = selector.parts;
    if (parts.length === 0)
        return false;

    let current = element;
    if (!matchesPart(current, parts[parts.length - 1]))
        return false;

    for (let i = parts.length - 2; i >= 0; --i) {
        const combinator = parts[i + 1].combinator;
        const part = parts[i];

        if (combinator === "child") {
            const parent = current.parentElement;
            if (!parent || !matchesPart(parent, part))
                return false;
            current = parent;
        } else if (combinator === "adjacent") {
            const previous = current.previousElementSibling;
            if (!previous || !matchesPart(previous, part))
                return false;
            current = previous;
        } else if (combinator === "sibling") {
            let previous = current.previousElementSibling;
            let found = null;
            while (previous) {
                if (matchesPart(previous, part)) {
                    found = previous;
                    break;
                }
                previous = previous.previousElementSibling;
            }
            if (!found)
                return false;
            current = found;
        } else {
            let ancestor = current.parentElement;
            let found = null;
            while (ancestor) {
                if (matchesPart(ancestor, part)) {
                    found = ancestor;
                    break;
                }
                ancestor = ancestor.parentElement;
            }
            if (!found)
                return false;
            current = found;
        }
    }

    return true;
}

// Encodes the argument of a pseudo-class into a name the parser of the engine keeps, so that the
// engine can read it back. The parser keeps the name of a pseudo-class, but not its argument.
function encodeArgument(text) {
    let encoded = "";
    for (const character of text.toLowerCase()) {
        if (character >= "0" && character <= "9")
            encoded += `d${character}`;
        else if (character === "n")
            encoded += "n";
        else if (character === "+")
            encoded += "p";
        else if (character === "-")
            encoded += "m";
        else if (character === " ")
            continue;
        else
            encoded += `x${character.charCodeAt(0).toString(16)}`;
    }
    return encoded;
}

// Reads back the argument of a pseudo-class that encodeArgument wrote.
function decodeArgument(encoded) {
    let text = "";
    let i = 0;

    while (i < encoded.length) {
        const character = encoded[i];
        if (character === "d") {
            let j = i + 1;
            while (j < encoded.length && encoded[j] >= "0" && encoded[j] <= "9")
                ++j;
            if (j === i + 1)
                return null;
            text += encoded.slice(i + 1, j);
            i = j;
        } else if (character === "n") {
            text += "n";
            ++i;
        } else if (character === "p") {
            text += "+";
            ++i;
        } else if (character === "m") {
            text += "-";
            ++i;
        } else if (character === "x") {
            const code = parseInt(encoded.slice(i + 1, i + 3), 16);
            if (Number.isNaN(code))
                return null;
            text += String.fromCharCode(code);
            i += 3;
        } else {
            return null;
        }
    }

    return text;
}

// Splits a pseudo-class into its name and its argument.
function decodePseudo(name) {
    if (typeof name !== "string")
        return { name: "", argument: null };

    for (const known of ARGUMENT_PSEUDOS) {
        if (!name.startsWith(`${known}-`))
            continue;
        const argument = decodeArgument(name.slice(known.length + 1));
        if (argument !== null)
            return { name: known, argument };
    }

    return { name: name.toLowerCase(), argument: null };
}

// The end of a string that starts at the given place.
function skipStringLiteral(text, start) {
    const quote = text[start];
    let i = start + 1;
    while (i < text.length) {
        if (text[i] === "\\") {
            i += 2;
            continue;
        }
        if (text[i] === quote)
            return i + 1;
        ++i;
    }
    return text.length;
}

// The place after the parenthesis that closes the one at the given place.
function skipParenthesis(text, start) {
    let depth = 0;
    let i = start;

    while (i < text.length) {
        const character = text[i];
        if (character === "\"" || character === "'") {
            i = skipStringLiteral(text, i);
            continue;
        }
        if (character === "(")
            ++depth;
        else if (character === ")") {
            --depth;
            if (depth === 0)
                return i + 1;
        }
        ++i;
    }

    return text.length;
}

// Writes the argument of the pseudo-classes the engine needs into the name of the pseudo-class, so
// that the parser of the engine keeps it.
function encodePseudoArguments(text) {
    let encoded = "";
    let i = 0;

    while (i < text.length) {
        const character = text[i];

        if (character === "/" && text[i + 1] === "*") {
            const end = text.indexOf("*/", i + 2);
            const stop = end < 0 ? text.length : end + 2;
            encoded += text.slice(i, stop);
            i = stop;
            continue;
        }

        if (character === "\"" || character === "'") {
            const stop = skipStringLiteral(text, i);
            encoded += text.slice(i, stop);
            i = stop;
            continue;
        }

        if (character === ":") {
            let j = i + 1;
            let name = "";
            while (j < text.length && /[a-zA-Z-]/.test(text[j])) {
                name += text[j];
                ++j;
            }

            const lower = name.toLowerCase();
            if (ARGUMENT_PSEUDOS.has(lower) && text[j] === "(") {
                const stop = skipParenthesis(text, j);
                const argument = text.slice(j + 1, Math.max(j + 1, stop - 1));
                encoded += `:${name}-${encodeArgument(argument)}`;
                i = stop;
                continue;
            }
        }

        encoded += character;
        ++i;
    }

    return encoded;
}

// Parses a stylesheet. The rules of the sheet are parsed twice: once as they are, and once with the
// arguments of the pseudo-classes the engine needs written into their names, since the parser of the
// engine keeps the name of a pseudo-class, but not its argument.
function parseSheet(text) {
    if (typeof text !== "string" || text.length === 0)
        return { rules: [], mediaRules: [] };

    const plain = parseStylesheet(text);
    const encoded = parseStylesheet(encodePseudoArguments(text));

    if (encoded.rules.length !== plain.rules.length || encoded.mediaRules.length !== plain.mediaRules.length)
        return plain;

    return encoded;
}

// Whether the rules of a media block apply to the media the page is shown in.
function mediaMatches(query, media) {
    if (typeof query !== "string")
        return false;

    const condition = query.toLowerCase().trim();
    if (condition.length === 0)
        return true;

    const current = (media ?? "all").toLowerCase().trim();

    if (condition.includes("not "))
        return !mediaMatches(condition.replace("not ", ""), media);

    if (condition === "all")
        return true;

    if (condition.includes("screen")) {
        if (current === "print")
            return false;
        if (current !== "screen" && current !== "all")
            return false;
    }

    if (condition.includes("print"))
        return current === "print";

    return true;
}

// Splits the value of a shorthand into the parts it holds.
function splitValues(value) {
    const parts = [];
    let depth = 0;
    let quote = null;
    let current = "";

    for (const character of value) {
        if (quote) {
            current += character;
            if (character === quote)
                quote = null;
            continue;
        }
        if (character === "\"" || character === "'") {
            quote = character;
            current += character;
            continue;
        }
        if (character === "(")
            ++depth;
        else if (character === ")")
            --depth;
        if (depth === 0 && /\s/.test(character)) {
            if (current.length > 0) {
                parts.push(current);
                current = "";
            }
            continue;
        }
        current += character;
    }

    if (current.length > 0)
        parts.push(current);

    return parts;
}

// Whether a token is the width of a border.
function isBorderWidth(token) {
    const lower = token.toLowerCase();
    if (lower === "thin" || lower === "medium" || lower === "thick")
        return true;
    return /^[+-]?(\d+\.?\d*|\.\d+)(px|em|rem|pt|pc|in|cm|mm|ex|ch|vw|vh)?$/i.test(token);
}

// Whether a token is the style of a border.
function isBorderStyle(token) {
    return BORDER_STYLES.has(token.toLowerCase());
}

// Expands the value of the "border" shorthand into the width, the style and the color of a side.
function expandBorderSides(value) {
    const tokens = splitValues(value);
    let width = null;
    let style = null;
    let color = null;

    for (const token of tokens) {
        if (style === null && isBorderStyle(token)) {
            style = token.toLowerCase();
            continue;
        }
        if (width === null && isBorderWidth(token)) {
            width = token;
            continue;
        }
        if (color === null)
            color = token;
    }

    return { width, style, color };
}

// Whether a token is the weight of a font.
function isFontWeight(token) {
    const lower = token.toLowerCase();
    if (lower === "bold" || lower === "bolder" || lower === "lighter")
        return true;
    return /^[1-9]00$/.test(lower);
}

// Whether a token is the size of a font.
function isFontSizeToken(token) {
    const lower = token.toLowerCase();
    if (/^(xx?-)?small$/.test(lower) || lower === "medium" || /^(xx?-)?large$/.test(lower))
        return true;
    return /^[+-]?(\d+\.?\d*|\.\d+)(px|em|rem|pt|pc|in|cm|mm|ex|ch|vw|vh|%)$/i.test(token);
}

// Expands the value of the "font" shorthand into the parts it holds.
function expandFont(value) {
    const tokens = splitValues(value);
    const expanded = { style: null, weight: null, size: null, lineHeight: null, family: [] };

    let i = 0;
    for (; i < tokens.length; ++i) {
        const token = tokens[i];
        const lower = token.toLowerCase();

        if (expanded.style === null && (lower === "italic" || lower === "oblique")) {
            expanded.style = "italic";
            continue;
        }

        if (expanded.weight === null && isFontWeight(token)) {
            expanded.weight = lower;
            continue;
        }

        if (expanded.weight === null && lower === "normal") {
            expanded.style = "normal";
            continue;
        }

        // The size of the font may hold the height of the line after it, as in "20px/2".
        const slash = token.indexOf("/");
        const size = slash >= 0 ? token.slice(0, slash) : token;

        if (isFontSizeToken(size)) {
            if (slash >= 0)
                expanded.lineHeight = token.slice(slash + 1);
            expanded.size = size;
            ++i;
            break;
        }

        break;
    }

    expanded.family = tokens.slice(i).join(" ");

    if (expanded.lineHeight === null)
        expanded.lineHeight = "normal";

    return expanded;
}

// Expands the value of the "background" shorthand into the color and the image it holds.
function expandBackground(value) {
    const expanded = { color: null, image: null };

    for (const token of splitValues(value)) {
        const lower = token.toLowerCase();
        if (lower.startsWith("url(") || lower.startsWith("linear-gradient(") || lower.startsWith("radial-gradient(")) {
            if (expanded.image === null)
                expanded.image = token;
            continue;
        }
        if (expanded.color === null && parseColor(token, null) !== null)
            expanded.color = token;
    }

    return expanded;
}

// Expands a declaration into the properties of the style it sets. A declaration of a shorthand sets
// every property the shorthand holds.
function expandDeclaration(property, value) {
    const expanded = [];

    switch (property) {
    case "margin":
    case "padding": {
        const sides = expandBox(splitValues(value));
        for (let i = 0; i < SIDES.length; ++i)
            expanded.push({ property: `${property}-${SIDES[i]}`, value: sides[i] });
        return expanded;
    }
    case "border-width":
    case "border-style":
    case "border-color": {
        const sides = expandBox(splitValues(value));
        for (let i = 0; i < SIDES.length; ++i)
            expanded.push({ property: `${property}-${SIDES[i]}`, value: sides[i] });
        return expanded;
    }
    case "border": {
        const sides = expandBorderSides(value);
        for (const side of SIDES) {
            expanded.push({ property: `border-${side}-width`, value: sides.width ?? "medium" });
            expanded.push({ property: `border-${side}-style`, value: sides.style ?? "none" });
            expanded.push({ property: `border-${side}-color`, value: sides.color ?? "currentcolor" });
        }
        return expanded;
    }
    case "border-top":
    case "border-right":
    case "border-bottom":
    case "border-left": {
        const side = property.slice("border-".length);
        const sides = expandBorderSides(value);
        expanded.push({ property: `border-${side}-width`, value: sides.width ?? "medium" });
        expanded.push({ property: `border-${side}-style`, value: sides.style ?? "none" });
        expanded.push({ property: `border-${side}-color`, value: sides.color ?? "currentcolor" });
        return expanded;
    }
    case "font": {
        const parts = expandFont(value);
        if (parts.style !== null)
            expanded.push({ property: "font-style", value: parts.style });
        if (parts.weight !== null)
            expanded.push({ property: "font-weight", value: parts.weight });
        if (parts.size !== null)
            expanded.push({ property: "font-size", value: parts.size });
        expanded.push({ property: "line-height", value: parts.lineHeight });
        expanded.push({ property: "font-family", value: parts.family });
        return expanded;
    }
    case "background": {
        const parts = expandBackground(value);
        expanded.push({ property: "background-color", value: parts.color ?? "transparent" });
        expanded.push({ property: "background-image", value: parts.image ?? "none" });
        return expanded;
    }
    case "list-style": {
        let type = null;
        let position = null;
        for (const token of splitValues(value)) {
            const lower = token.toLowerCase();
            if (lower === "inside" || lower === "outside") {
                position = lower;
                continue;
            }
            if (type === null)
                type = token;
        }
        expanded.push({ property: "list-style-type", value: type ?? "none" });
        expanded.push({ property: "list-style-position", value: position ?? "outside" });
        return expanded;
    }
    case "text-decoration": {
        let line = "none";
        for (const token of splitValues(value)) {
            const lower = token.toLowerCase();
            if (lower === "underline" || lower === "line-through" || lower === "overline" || lower === "none")
                line = lower;
        }
        expanded.push({ property: "text-decoration-line", value: line });
        return expanded;
    }
    case "overflow":
        expanded.push({ property: "overflow", value: value.trim() });
        return expanded;
    case "white-space":
        expanded.push({ property: "white-space", value: value.trim() });
        return expanded;
    default:
        break;
    }

    if (SUPPORTED_PROPERTIES.has(property))
        expanded.push({ property, value });

    return expanded;
}

// The values of the four sides of a box, from the one to four values a shorthand holds.
function expandBox(parts) {
    switch (parts.length) {
    case 0:
        return ["0", "0", "0", "0"];
    case 1:
        return [parts[0], parts[0], parts[0], parts[0]];
    case 2:
        return [parts[0], parts[1], parts[0], parts[1]];
    case 3:
        return [parts[0], parts[1], parts[2], parts[1]];
    default:
        return [parts[0], parts[1], parts[2], parts[3]];
    }
}

// The declarations of the style attribute of an element.
function parseInlineStyle(text) {
    const declarations = [];

    let depth = 0;
    let quote = null;
    let current = "";

    const flush = () => {
        const chunk = current.trim();
        current = "";
        if (chunk.length === 0)
            return;

        const colon = chunk.indexOf(":");
        if (colon < 0)
            return;

        const property = chunk.slice(0, colon).trim().toLowerCase();
        let value = chunk.slice(colon + 1).trim();
        if (property.length === 0)
            return;

        let important = false;
        const bang = /!\s*important\s*$/i.exec(value);
        if (bang) {
            important = true;
            value = value.slice(0, bang.index).trim();
        }

        declarations.push({ property, value, important });
    };

    for (const character of text) {
        if (quote) {
            current += character;
            if (character === quote)
                quote = null;
            continue;
        }
        if (character === "\"" || character === "'") {
            quote = character;
            current += character;
            continue;
        }
        if (character === "(")
            ++depth;
        else if (character === ")")
            --depth;
        if (character === ";" && depth === 0) {
            flush();
            continue;
        }
        current += character;
    }
    flush();

    return declarations;
}

// Computes the style of every element of a tree.
//
// The root is the element the styles are computed for, and the options hold the text of the
// stylesheets of the document, the media the page is shown in, and the size of the viewport.
export function computeStyles(root, options = {}) {
    const styles = new Map();
    if (!root)
        return styles;

    const viewportWidth = options.viewportWidth ?? 1024;
    const viewportHeight = options.viewportHeight ?? 768;
    const media = options.media ?? "all";

    const userAgentRules = [];
    const authorRules = [];

    // The rules of every stylesheet of an origin share one counter, so that a rule of the last
    // stylesheet wins against a rule of the first one when they weigh the same.
    collectRules(USER_AGENT_STYLESHEET, userAgentRules, media, { order: 0 });
    const authorOrder = { order: 0 };
    for (const text of options.stylesheets ?? [])
        collectRules(text, authorRules, media, authorOrder);

    const context = {
        viewportWidth,
        viewportHeight,
        rootFontSize: 16
    };

    computeElement(root, null, userAgentRules, authorRules, styles, context);

    return styles;
}

// Reads the rules of a stylesheet, and the rules of the media blocks that apply.
function collectRules(text, rules, media, counter) {
    const sheet = parseSheet(text);

    for (const rule of sheet.rules ?? []) {
        rules.push({ rule, order: counter.order++, media: null });
    }

    for (const block of sheet.mediaRules ?? []) {
        if (!mediaMatches(block.media, media))
            continue;
        for (const rule of block.rules ?? [])
            rules.push({ rule, order: counter.order++, media: block.media });
    }
}

// Computes the style of an element, and of the elements below it.
function computeElement(element, parentStyle, userAgentRules, authorRules, styles, context) {
    const winners = new Map();

    for (const entry of userAgentRules)
        collectDeclarations(element, entry, winners, 0, 3);

    for (const entry of authorRules)
        collectDeclarations(element, entry, winners, 1, 4);

    const inline = attributeOf(element, "style");
    if (inline !== null && inline.length > 0)
        collectInlineDeclarations(inline, winners);

    const style = computeStyle(element, winners, parentStyle, context);
    styles.set(element, style);

    for (const child of childrenOf(element))
        computeElement(child, style, userAgentRules, authorRules, styles, context);
}

// Collects the declarations of a rule that match an element, and keeps the ones that win.
function collectDeclarations(element, entry, winners, normalRank, importantRank) {
    for (const selector of entry.rule.selectors ?? []) {
        if (!matchesSelector(element, selector))
            continue;

        const specificity = selector.specificity ?? 0;

        for (const [index, declaration] of (entry.rule.declarations ?? []).entries()) {
            for (const expanded of expandDeclaration(declaration.property, declaration.value)) {
                const rank = declaration.important ? importantRank : normalRank;
                keepWinner(winners, expanded.property, expanded.value, [rank, specificity, entry.order, index]);
            }
        }
    }
}

// Collects the declarations of the style attribute of an element.
function collectInlineDeclarations(text, winners) {
    let order = 0;

    for (const declaration of parseInlineStyle(text)) {
        for (const expanded of expandDeclaration(declaration.property, declaration.value)) {
            const rank = declaration.important ? 4 : 2;
            keepWinner(winners, expanded.property, expanded.value, [rank, 1000000, 0, order++]);
        }
    }
}

// Keeps the declaration that wins the property, when it wins against the one that is there.
function keepWinner(winners, property, value, score) {
    const current = winners.get(property);
    if (!current || compareScores(score, current.score) > 0)
        winners.set(property, { value, score });
}

// Compares two scores of the cascade. The higher one wins.
function compareScores(a, b) {
    for (let i = 0; i < a.length; ++i) {
        if (a[i] !== b[i])
            return a[i] - b[i];
    }
    return 0;
}

// The value a declaration set, when the element has one.
function declared(winners, property) {
    const winner = winners.get(property);
    return winner ? winner.value : undefined;
}

// Computes the style of one element.
function computeStyle(element, winners, parentStyle, context) {
    const inherited = (name) => parentStyle ? parentStyle[name] : INITIAL_STYLE[name];

    // The size of the font of the element decides the lengths that are written in "em".
    const parentFontSize = parentStyle ? parentStyle.fontSize : INITIAL_STYLE.fontSize;

    let fontSize = parentFontSize;
    const fontSizeValue = declared(winners, "font-size");
    if (fontSizeValue !== undefined) {
        const resolved = resolveFontSize(fontSizeValue, parentFontSize, context);
        if (resolved !== null)
            fontSize = resolved;
    }

    if (!parentStyle)
        context.rootFontSize = fontSize;

    const lengths = {
        viewportWidth: context.viewportWidth,
        viewportHeight: context.viewportHeight,
        fontSize,
        rootFontSize: context.rootFontSize
    };

    const style = {};

    style.display = keyword(declared(winners, "display"), ["block", "inline", "inline-block", "list-item",
        "none", "table", "table-row", "table-cell", "flex", "grid", "inline-flex", "inline-table",
        "table-row-group", "table-header-group", "table-footer-group", "table-caption",
        "table-column", "table-column-group", "contents"], "inline");

    style.position = keyword(declared(winners, "position"), ["static", "relative", "absolute", "fixed"], "static");
    style.float = keyword(declared(winners, "float"), ["none", "left", "right"], "none");
    style.visibility = keyword(declared(winners, "visibility"), ["visible", "hidden"], "visible");
    style.overflow = keyword(declared(winners, "overflow"), ["visible", "hidden", "auto", "scroll"], "visible");

    const opacity = declared(winners, "opacity");
    style.opacity = opacity === undefined ? INITIAL_STYLE.opacity : clamp(parseFloat(opacity) || 0, 0, 1);

    // The color of the element, which the colors that are "currentcolor" follow.
    const colorValue = declared(winners, "color");
    style.color = colorValue === undefined
        ? inherited("color")
        : (parseColor(colorValue, inherited("color")) ?? inherited("color"));

    const backgroundColor = declared(winners, "background-color");
    style.backgroundColor = backgroundColor === undefined
        ? INITIAL_STYLE.backgroundColor
        : (parseColor(backgroundColor, style.color) ?? INITIAL_STYLE.backgroundColor);

    const backgroundImage = declared(winners, "background-image");
    style.backgroundImage = backgroundImage === undefined || backgroundImage.toLowerCase() === "none"
        ? null
        : backgroundImage.trim();

    style.fontSize = fontSize;
    style.fontFamily = declared(winners, "font-family") ?? inherited("fontFamily");

    const fontWeight = declared(winners, "font-weight");
    style.fontWeight = fontWeight === undefined ? inherited("fontWeight") : parseFontWeight(fontWeight, inherited("fontWeight"));

    const fontStyle = declared(winners, "font-style");
    style.fontStyle = fontStyle === undefined ? inherited("fontStyle") : (fontStyle.trim().toLowerCase() === "italic" ? "italic" : "normal");

    const decoration = declared(winners, "text-decoration-line");
    if (decoration === undefined) {
        style.textDecorationLine = inherited("textDecorationLine");
    } else {
        style.textDecorationLine = decoration.toLowerCase().includes("underline") ? "underline" : "none";
    }

    const lineHeight = declared(winners, "line-height");
    style.lineHeight = lineHeight === undefined
        ? (parentStyle ? parentStyle.lineHeight : 1.2 * fontSize)
        : resolveLineHeight(lineHeight, fontSize, lengths, parentStyle ? parentStyle.lineHeight : null);

    const letterSpacing = declared(winners, "letter-spacing");
    style.letterSpacing = letterSpacing === undefined
        ? inherited("letterSpacing")
        : resolveLength(letterSpacing.trim().toLowerCase() === "normal" ? "0px" : letterSpacing, null, lengths);

    const textAlign = declared(winners, "text-align");
    style.textAlign = textAlign === undefined ? inherited("textAlign") : parseTextAlign(textAlign);
    const textTransform = declared(winners, "text-transform");
    style.textTransform = textTransform === undefined ? inherited("textTransform") : parseTextTransform(textTransform);
    const whiteSpace = declared(winners, "white-space");
    style.whiteSpace = whiteSpace === undefined ? inherited("whiteSpace") : parseWhiteSpace(whiteSpace);

    const listStyleType = declared(winners, "list-style-type");
    style.listStyleType = listStyleType === undefined ? inherited("listStyleType") : listStyleType.trim();
    const listStylePosition = declared(winners, "list-style-position");
    style.listStylePosition = listStylePosition === undefined
        ? inherited("listStylePosition")
        : (listStylePosition.trim().toLowerCase() === "inside" ? "inside" : "outside");

    style.width = lengthProperty(declared(winners, "width"), "auto", lengths);
    style.height = lengthProperty(declared(winners, "height"), "auto", lengths);
    style.minWidth = lengthProperty(declared(winners, "min-width"), "auto", lengths);
    style.maxWidth = lengthProperty(declared(winners, "max-width"), "auto", lengths);
    style.minHeight = lengthProperty(declared(winners, "min-height"), "auto", lengths);
    style.maxHeight = lengthProperty(declared(winners, "max-height"), "auto", lengths);

    for (const side of SIDES) {
        const name = capitalize(side);

        const margin = declared(winners, `margin-${side}`);
        style[`margin${name}`] = margin === undefined
            ? INITIAL_STYLE[`margin${name}`]
            : lengthProperty(margin, "auto", lengths);

        const padding = declared(winners, `padding-${side}`);
        style[`padding${name}`] = padding === undefined
            ? INITIAL_STYLE[`padding${name}`]
            : resolveLength(padding, null, lengths);
    }

    for (const side of SIDES) {
        const name = capitalize(side);
        const borderStyle = declared(winners, `border-${side}-style`);
        const borderWidth = declared(winners, `border-${side}-width`);
        const borderColor = declared(winners, `border-${side}-color`);

        const styleValue = borderStyle === undefined ? "none" : borderStyle.trim().toLowerCase();
        style[`border${name}Style`] = BORDER_STYLES.has(styleValue) ? styleValue : "none";

        let width = 0;
        if (borderWidth !== undefined) {
            const lower = borderWidth.trim().toLowerCase();
            if (lower in BORDER_WIDTH_KEYWORDS)
                width = BORDER_WIDTH_KEYWORDS[lower];
            else if (styleValue === "none" || styleValue === "hidden")
                width = 0;
            else {
                const resolved = resolveLength(borderWidth, null, lengths);
                width = typeof resolved === "number" ? resolved : 0;
            }
        }
        style[`border${name}Width`] = width;

        style[`border${name}Color`] = borderColor === undefined
            ? INITIAL_STYLE[`border${name}Color`]
            : (parseColor(borderColor, style.color) ?? INITIAL_STYLE[`border${name}Color`]);
    }

    style.top = lengthProperty(declared(winners, "top"), "auto", lengths);
    style.right = lengthProperty(declared(winners, "right"), "auto", lengths);
    style.bottom = lengthProperty(declared(winners, "bottom"), "auto", lengths);
    style.left = lengthProperty(declared(winners, "left"), "auto", lengths);

    const zIndex = declared(winners, "z-index");
    style.zIndex = zIndex === undefined ? 0 : (parseInt(zIndex, 10) || 0);

    const boxSizing = declared(winners, "box-sizing");
    style.boxSizing = boxSizing === undefined ? "content-box" : (boxSizing.trim().toLowerCase() === "border-box" ? "border-box" : "content-box");

    const verticalAlign = declared(winners, "vertical-align");
    style.verticalAlign = verticalAlign === undefined ? "baseline" : parseVerticalAlign(verticalAlign);

    const borderRadius = declared(winners, "border-radius");
    style.borderRadius = borderRadius === undefined ? 0 : resolveLength(borderRadius, null, lengths);

    const boxShadow = declared(winners, "box-shadow");
    style.boxShadow = boxShadow === undefined || boxShadow.trim().toLowerCase() === "none" ? null : boxShadow.trim();

    const objectFit = declared(winners, "object-fit");
    style.objectFit = objectFit === undefined ? "fill" : keyword(objectFit, ["fill", "contain", "cover", "none", "scale-down"], "fill");

    return style;
}

// The size of a font, which is a length that is relative to the font of the parent.
function resolveFontSize(value, parentFontSize, context) {
    const raw = value.trim().toLowerCase();

    switch (raw) {
    case "smaller":
        return parentFontSize * 0.8;
    case "larger":
        return parentFontSize * 1.2;
    case "xx-small":
        return 9;
    case "x-small":
        return 10;
    case "small":
        return 13;
    case "medium":
        return 16;
    case "large":
        return 18;
    case "x-large":
        return 24;
    case "xx-large":
        return 32;
    default:
        break;
    }

    const resolved = resolveLength(raw, parentFontSize, {
        viewportWidth: context.viewportWidth,
        viewportHeight: context.viewportHeight,
        fontSize: parentFontSize,
        rootFontSize: context.rootFontSize
    });

    return typeof resolved === "number" ? resolved : null;
}

// The height of a line, which is a length, a factor or a percentage of the size of the font.
function resolveLineHeight(value, fontSize, lengths, parentLineHeight) {
    const raw = value.trim().toLowerCase();

    if (raw === "normal")
        return 1.2 * fontSize;

    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(raw))
        return parseFloat(raw) * fontSize;

    if (raw.endsWith("%")) {
        const amount = parseFloat(raw);
        if (!Number.isNaN(amount))
            return amount / 100 * fontSize;
    }

    const resolved = resolveLength(raw, null, lengths);
    if (typeof resolved === "number")
        return resolved;

    return parentLineHeight ?? 1.2 * fontSize;
}

// The weight of a font, which is a number between 100 and 900.
function parseFontWeight(value, parentWeight) {
    const raw = value.trim().toLowerCase();

    switch (raw) {
    case "bold":
        return 700;
    case "bolder":
        return parentWeight >= 600 ? 900 : 700;
    case "lighter":
        return parentWeight <= 500 ? 100 : 400;
    case "normal":
        return 400;
    default:
        break;
    }

    const number = parseInt(raw, 10);
    if (Number.isNaN(number))
        return parentWeight;
    return clamp(number, 100, 900);
}

// The alignment of the text of a block.
function parseTextAlign(value) {
    switch (value.trim().toLowerCase()) {
    case "center":
        return "center";
    case "right":
    case "end":
        return "right";
    case "justify":
        return "justify";
    case "left":
    case "start":
        return "left";
    default:
        return "left";
    }
}

// The way the text of an element is written out.
function parseTextTransform(value) {
    switch (value.trim().toLowerCase()) {
    case "uppercase":
        return "uppercase";
    case "lowercase":
        return "lowercase";
    case "capitalize":
        return "capitalize";
    default:
        return "none";
    }
}

// The way the white space of an element is handled.
function parseWhiteSpace(value) {
    switch (value.trim().toLowerCase()) {
    case "pre":
        return "pre";
    case "nowrap":
        return "nowrap";
    case "pre-wrap":
        return "pre-wrap";
    default:
        return "normal";
    }
}

// The alignment of an inline box in the line it sits in.
function parseVerticalAlign(value) {
    switch (value.trim().toLowerCase()) {
    case "middle":
        return "middle";
    case "top":
    case "text-top":
        return "top";
    case "bottom":
    case "text-bottom":
        return "bottom";
    default:
        return "baseline";
    }
}

// A keyword of a property, from the list the property allows.
function keyword(value, allowed, fallback) {
    if (value === undefined)
        return fallback;
    const lower = value.trim().toLowerCase();
    return allowed.includes(lower) ? lower : fallback;
}

// A length of a property, which may be "auto".
function lengthProperty(value, fallback, lengths) {
    if (value === undefined)
        return fallback;
    const raw = value.trim().toLowerCase();
    if (raw === "auto")
        return "auto";
    if (raw === "none")
        return 0;
    return resolveLength(raw, null, lengths);
}

// The name of a side of a box, with its first letter in upper case.
function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
}
