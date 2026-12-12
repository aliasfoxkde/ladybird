// Web/engine/layout.js
//
// The layout engine of the browser. It takes a document, and the computed style of every element in
// it, and produces the tree of boxes that the painter draws.
//
// The engine knows the box model, the block and the inline formatting context, tables, lists, the two
// non-static positions, and the simple case of floats. It does not know flex boxes, grids,
// transforms, animations, or multiple columns: a flex box is laid out as a block box.
//
// Every coordinate in the tree is a document coordinate: the origin is the top left of the document,
// and the y axis grows downwards. A box carries the rectangle of its border box, and the rectangle of
// its content box. The children of a box are the boxes of its content, in the order they are painted.

const DEFAULT_STYLE = {
    display: "inline",
    position: "static",
    float: "none",
    visibility: "visible",
    overflow: "visible",
    opacity: "1",
    color: "#000000",
    backgroundColor: "transparent",
    backgroundImage: "none",
    fontSize: 16,
    fontFamily: "serif",
    fontWeight: "400",
    fontStyle: "normal",
    textDecorationLine: "none",
    lineHeight: "normal",
    letterSpacing: "normal",
    textAlign: "left",
    textTransform: "none",
    whiteSpace: "normal",
    listStyleType: "disc",
    listStylePosition: "outside",
    width: "auto",
    height: "auto",
    minWidth: "auto",
    maxWidth: "none",
    minHeight: "auto",
    maxHeight: "none",
    marginTop: 0,
    marginRight: 0,
    marginBottom: 0,
    marginLeft: 0,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    borderTopWidth: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
    borderLeftWidth: 0,
    borderTopStyle: "none",
    borderRightStyle: "none",
    borderBottomStyle: "none",
    borderLeftStyle: "none",
    borderTopColor: "#000000",
    borderRightColor: "#000000",
    borderBottomColor: "#000000",
    borderLeftColor: "#000000",
    top: "auto",
    right: "auto",
    bottom: "auto",
    left: "auto",
    zIndex: "auto",
    boxSizing: "content-box",
    verticalAlign: "baseline",
    borderRadius: "0px",
    boxShadow: "none",
    objectFit: "fill",
};

// The tags of the elements that are replaced by something else, and that have no children of their own.
const REPLACED_TAGS = new Set(["img", "canvas", "svg", "video", "iframe", "object", "embed", "audio"]);

// The tags of the elements that are laid out as an atomic box, of the size of their own content.
const CONTROL_TAGS = new Set(["input", "textarea", "select", "button"]);

// Resolves a length against a basis: the width or the height of the containing block, the font size,
// and the viewport. A length that cannot be resolved is "auto".
function resolveLength(value, basis, fontSize, viewport) {
    if (value === null || value === undefined)
        return "auto";
    if (typeof value === "number")
        return value;
    if (typeof value !== "string")
        return "auto";

    const trimmed = value.trim();
    if (trimmed === "" || trimmed === "auto" || trimmed === "none")
        return "auto";
    if (trimmed.endsWith("%")) {
        const percentage = parseFloat(trimmed);
        if (!isFinite(percentage) || basis === null || basis === undefined || !isFinite(basis))
            return "auto";
        return basis * percentage / 100;
    }
    if (trimmed.endsWith("px"))
        return parseFloat(trimmed);
    if (trimmed.endsWith("em"))
        return parseFloat(trimmed) * fontSize;
    if (trimmed.endsWith("rem"))
        return parseFloat(trimmed) * fontSize;
    if (trimmed.endsWith("vw"))
        return parseFloat(trimmed) * viewport.viewportWidth / 100;
    if (trimmed.endsWith("vh"))
        return parseFloat(trimmed) * viewport.viewportHeight / 100;
    if (trimmed.endsWith("pt"))
        return parseFloat(trimmed) * 96 / 72;

    const number = parseFloat(trimmed);
    return isFinite(number) ? number : "auto";
}

// The number a resolved length is, or a fallback when it is not a length at all.
function toPx(value, fallback) {
    return typeof value === "number" && isFinite(value) ? value : fallback;
}

// The computed style of an element, with the defaults filled in.
function styleOf(ctx, element) {
    const cached = ctx.styleCache.get(element);
    if (cached)
        return cached;
    const computed = ctx.styles && ctx.styles.get ? ctx.styles.get(element) : null;
    const style = Object.assign({}, DEFAULT_STYLE, computed || {});
    ctx.styleCache.set(element, style);
    return style;
}

// The display of an element, with the displays the engine does not know turned into the ones it does.
function normalizeDisplay(display) {
    switch (display) {
    case "flex":
    case "grid":
        return "block";
    case "inline-flex":
    case "inline-grid":
        return "inline-block";
    case "inline-table":
        return "table";
    default:
        return display;
    }
}

// Whether a display makes a box a block-level box.
function isBlockLevel(display) {
    return display === "block" || display === "list-item" || display === "table" ||
        display === "table-row" || display === "table-cell";
}

// Whether an element is replaced by something else, such as an image.
function isReplacedElement(element) {
    const tag = String(element.tagName || "").toLowerCase();
    return REPLACED_TAGS.has(tag);
}

// Whether an element is a control, which is an atomic box of the size of its own content.
function isControlElement(element) {
    const tag = String(element.tagName || "").toLowerCase();
    return CONTROL_TAGS.has(tag);
}

// The line height of a style: a number below five is a multiple of the font size, a larger one is a
// length, and "normal" is a bit more than the font size.
function lineHeightOf(style) {
    const fontSize = style.fontSize;
    const lineHeight = style.lineHeight;
    if (typeof lineHeight === "number") {
        if (lineHeight <= 0)
            return fontSize * 1.2;
        return lineHeight < 5 ? lineHeight * fontSize : lineHeight;
    }
    if (typeof lineHeight === "string") {
        if (lineHeight === "normal")
            return fontSize * 1.2;
        if (lineHeight.endsWith("%"))
            return fontSize * parseFloat(lineHeight) / 100;
        const number = parseFloat(lineHeight);
        if (isFinite(number))
            return number < 5 ? number * fontSize : number;
    }
    return fontSize * 1.2;
}

// The extra space between the letters of a style, in pixels.
function letterSpacingOf(style) {
    const letterSpacing = style.letterSpacing;
    if (typeof letterSpacing === "number")
        return letterSpacing;
    if (typeof letterSpacing === "string" && letterSpacing !== "normal") {
        const number = parseFloat(letterSpacing);
        if (isFinite(number))
            return number;
    }
    return 0;
}

// The canvas font string of a style.
function buildFont(style) {
    const parts = [];
    if (style.fontStyle === "italic" || style.fontStyle === "oblique")
        parts.push(style.fontStyle);
    const weight = style.fontWeight;
    if (weight !== "normal" && weight !== "400" && weight !== 400)
        parts.push(String(weight));
    parts.push(`${style.fontSize}px`);
    parts.push(style.fontFamily);
    return parts.join(" ");
}

// The text of a node, with the text transform of a style applied to it.
function transformText(text, style) {
    switch (style.textTransform) {
    case "uppercase":
        return text.toUpperCase();
    case "lowercase":
        return text.toLowerCase();
    case "capitalize":
        return text.replace(/(^|\s)([a-z])/g, (_, space, letter) => space + letter.toUpperCase());
    default:
        return text;
    }
}

// Creates a box of a kind, with the element and the style it belongs to.
function createBox(kind, element, style) {
    return {
        kind,
        element: element || null,
        style,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        contentX: 0,
        contentY: 0,
        contentWidth: 0,
        contentHeight: 0,
        children: [],
    };
}

// Moves a box, and every box below it, by a distance.
function translateBox(box, dx, dy) {
    box.x += dx;
    box.y += dy;
    box.contentX += dx;
    box.contentY += dy;
    for (const child of box.children)
        translateBox(child, dx, dy);
}

// Measures a piece of text with the font of a style. The measure is the one of the caller: the engine
// never measures text itself.
function measureText(ctx, text, style) {
    const font = buildFont(style);
    const metrics = ctx.options.measureText(text, font);
    const spacing = letterSpacingOf(style);
    return {
        width: metrics.width + spacing * text.length,
        ascent: metrics.ascent,
        descent: metrics.descent,
    };
}

// The pieces a text is broken into: the words, the spaces between them, and the line breaks.
function tokenizeText(text, style) {
    const transformed = transformText(text, style);
    const whiteSpace = style.whiteSpace;
    const tokens = [];

    if (whiteSpace === "pre" || whiteSpace === "pre-wrap") {
        const parts = transformed.split("\n");
        for (let i = 0; i < parts.length; ++i) {
            if (i > 0)
                tokens.push({ type: "break", text: "\n" });
            const words = parts[i].split(/ +/);
            for (let j = 0; j < words.length; ++j) {
                if (j > 0)
                    tokens.push({ type: "space", text: " " });
                if (words[j].length > 0)
                    tokens.push({ type: "word", text: words[j] });
            }
        }
        return tokens;
    }

    // The white space of the text collapses into single spaces, which are kept: the space between
    // two words is in the text, even when there is an inline element between them.
    const collapsed = transformed.replace(/\s+/g, " ");
    if (collapsed.length === 0)
        return tokens;
    const words = collapsed.split(" ");
    for (let i = 0; i < words.length; ++i) {
        if (i > 0)
            tokens.push({ type: "space", text: " " });
        if (words[i].length > 0)
            tokens.push({ type: "word", text: words[i] });
    }
    return tokens;
}

// The inline items of an element: the text of it, and the atomic boxes among its children. The chain
// is the chain of inline elements the text is in, the outermost one first.
function collectInlineItems(ctx, element, items, style, chain) {
    const nodes = element.childNodes || [];
    for (const node of nodes) {
        if (node.nodeType === 3) {
            if (!node.nodeValue)
                continue;
            items.push({ type: "text", text: node.nodeValue, style, element, chain });
            continue;
        }
        if (node.nodeType !== 1)
            continue;
        const childStyle = styleOf(ctx, node);
        if (childStyle.display === "none")
            continue;
        const display = normalizeDisplay(childStyle.display);
        if (display === "inline-block" || isReplacedElement(node) || isControlElement(node)) {
            items.push({ type: "atom", element: node, style: childStyle });
            continue;
        }
        collectInlineItems(ctx, node, items, childStyle, chain.concat([node]));
    }
}

// Lays out an inline run: the items are placed on line boxes, the text is wrapped at the width of the
// run, and the lines are aligned in the run.
function layoutInlineRun(ctx, items, area, containerStyle) {
    const boxes = [];
    const lines = [];
    let pieces = [];
    let lineWidth = 0;

    const flushLine = () => {
        if (pieces.length > 0)
            lines.push({ pieces, width: lineWidth });
        pieces = [];
        lineWidth = 0;
    };

    const pushPiece = piece => {
        pieces.push(piece);
        lineWidth += piece.width;
    };

    const canWrap = style => style.whiteSpace === "normal" || style.whiteSpace === "pre-wrap";

    for (const item of items) {
        if (item.type === "text") {
            for (const token of tokenizeText(item.text, item.style)) {
                if (token.type === "break") {
                    flushLine();
                    continue;
                }
                if (token.type === "space") {
                    if (pieces.length === 0)
                        continue;
                    const metrics = measureText(ctx, token.text, item.style);
                    pushPiece({ kind: "text", text: token.text, style: item.style, element: item.element, chain: item.chain, width: metrics.width, ascent: metrics.ascent, descent: metrics.descent });
                    continue;
                }
                const metrics = measureText(ctx, token.text, item.style);
                if (canWrap(item.style) && pieces.length > 0 && lineWidth + metrics.width > area.width) {
                    const last = pieces[pieces.length - 1];
                    if (last.kind === "text" && last.text.trim().length === 0) {
                        pieces.pop();
                        lineWidth -= last.width;
                    }
                    flushLine();
                }
                pushPiece({ kind: "text", text: token.text, style: item.style, element: item.element, chain: item.chain, width: metrics.width, ascent: metrics.ascent, descent: metrics.descent });
            }
            continue;
        }

        const atom = buildAtomicBox(ctx, item.element, item.style, area.width);
        if (canWrap(containerStyle) && pieces.length > 0 && lineWidth + atom.width > area.width)
            flushLine();
        pushPiece({ kind: "atom", box: atom, width: atom.width });
    }
    flushLine();

    // Every line gets the height of its tallest participant, and its text is placed on its baseline.
    let y = area.y;
    for (const line of lines) {
        let lineHeight = lineHeightOf(containerStyle);
        let ascent = 0;
        let descent = 0;
        for (const piece of line.pieces) {
            if (piece.kind === "text") {
                lineHeight = Math.max(lineHeight, lineHeightOf(piece.style));
                ascent = Math.max(ascent, piece.ascent);
                descent = Math.max(descent, piece.descent);
            } else {
                lineHeight = Math.max(lineHeight, piece.box.height);
            }
        }

        // The line is aligned in the width of the run.
        let offset = 0;
        if (containerStyle.textAlign === "center")
            offset = (area.width - line.width) / 2;
        else if (containerStyle.textAlign === "right")
            offset = area.width - line.width;

        const baseline = y + (lineHeight - (ascent + descent)) / 2 + ascent;
        let x = area.x + offset;
        let index = 0;

        // Every inline element that has text on the line has a box of its own, and the boxes of the
        // inline elements that are in one another are in one another as well.
        const lineBoxes = [];
        const inlineBoxes = new Map();
        const boxFor = (element, chain) => {
            let box = inlineBoxes.get(element);
            if (box)
                return box;
            box = createBox("inline", element, styleOf(ctx, element));
            inlineBoxes.set(element, box);
            if (chain.length > 1) {
                const parent = boxFor(chain[chain.length - 2], chain.slice(0, chain.length - 1));
                parent.children.push(box);
            } else {
                lineBoxes.push(box);
            }
            return box;
        };

        while (index < line.pieces.length) {
            const piece = line.pieces[index];
            if (piece.kind === "text") {
                // The text of a line that is of one style is one box: the painter draws it in one go.
                const group = [];
                while (index < line.pieces.length && line.pieces[index].kind === "text" &&
                    line.pieces[index].style === piece.style) {
                    group.push(line.pieces[index]);
                    ++index;
                }
                // The white space at the end of a line is not painted. The white space that ends a run of
                // text in the middle of a line is painted, because an inline element may follow it.
                if (index >= line.pieces.length) {
                    while (group.length > 1 && group[group.length - 1].text.trim().length === 0)
                        group.pop();
                }
                let text = "";
                let width = 0;
                let groupAscent = 0;
                let groupDescent = 0;
                for (const part of group) {
                    text += part.text;
                    width += part.width;
                    groupAscent = Math.max(groupAscent, part.ascent);
                    groupDescent = Math.max(groupDescent, part.descent);
                }
                const textBox = makeTextBox({ text, style: piece.style, width, ascent: groupAscent, descent: groupDescent }, x, y, lineHeight, baseline);
                const chain = piece.chain || [];
                if (chain.length > 0) {
                    // The text is in the box of the inline element it is in.
                    for (let i = 0; i < chain.length; ++i) {
                        const inlineBox = boxFor(chain[i], chain.slice(0, i + 1));
                        growInlineBox(inlineBox, x, y, width, lineHeight);
                    }
                    boxFor(chain[chain.length - 1], chain).children.push(textBox);
                } else {
                    lineBoxes.push(textBox);
                }
                x += width;
                continue;
            }
            const box = piece.box;
            const top = baseline - box.height;
            translateBox(box, x - box.x, top - box.y);
            lineBoxes.push(box);
            x += piece.width;
            ++index;
        }
        for (const box of lineBoxes)
            boxes.push(box);
        y += lineHeight;
    }

    return { boxes, height: y - area.y };
}

// The box of an inline element grows with the fragments of the text that is in it.
function growInlineBox(box, x, y, width, height) {
    const paddingLeft = toPx(box.style.paddingLeft, 0);
    const paddingRight = toPx(box.style.paddingRight, 0);
    const left = x - paddingLeft;
    const right = x + width + paddingRight;
    if (!box.grown) {
        box.grown = true;
        box.x = left;
        box.y = y;
        box.width = right - left;
        box.height = height;
        box.contentX = x;
        box.contentY = y;
        box.contentWidth = width;
        box.contentHeight = height;
        return;
    }
    const newLeft = Math.min(box.x, left);
    const newTop = Math.min(box.y, y);
    const newRight = Math.max(box.x + box.width, right);
    const newBottom = Math.max(box.y + box.height, y + height);
    box.x = newLeft;
    box.y = newTop;
    box.width = newRight - newLeft;
    box.height = newBottom - newTop;
    box.contentX = Math.min(box.contentX, x);
    box.contentY = Math.min(box.contentY, y);
    box.contentWidth = Math.max(box.contentX + box.contentWidth, x + width) - box.contentX;
    box.contentHeight = Math.max(box.contentY + box.contentHeight, y + height) - box.contentY;
}

// The box of a piece of text: the painter draws it with its font, at its baseline.
function makeTextBox(piece, x, y, lineHeight, baseline) {
    const box = createBox("text", null, piece.style);
    // The text of a box is not a box of its own: it has no background and no border, and it is not
    // the box of a list item.
    box.style = Object.assign({}, piece.style, {
        display: "inline",
        backgroundColor: "transparent",
        backgroundImage: "none",
        borderTopWidth: 0,
        borderRightWidth: 0,
        borderBottomWidth: 0,
        borderLeftWidth: 0,
        boxShadow: "none",
    });
    box.text = piece.text;
    box.font = buildFont(piece.style);
    box.color = piece.style.color;
    box.x = x;
    box.y = y;
    box.width = piece.width;
    box.height = lineHeight;
    box.contentX = x;
    box.contentY = y;
    box.contentWidth = piece.width;
    box.contentHeight = lineHeight;
    box.baseline = baseline;
    return box;
}

// The margins of a style. The horizontal margins and the paddings of a box are a percentage of the
// width of the containing block, as they are in the browser.
function resolveMargins(ctx, style, cbWidth) {
    const fontSize = style.fontSize;
    return {
        top: resolveLength(style.marginTop, cbWidth, fontSize, ctx),
        bottom: resolveLength(style.marginBottom, cbWidth, fontSize, ctx),
        left: resolveLength(style.marginLeft, cbWidth, fontSize, ctx),
        right: resolveLength(style.marginRight, cbWidth, fontSize, ctx),
    };
}

// The width of the border of a side of a box: a border that has no style has no width.
function borderWidthOf(style, side) {
    const borderStyle = style["border" + side + "Style"];
    if (borderStyle === "none" || borderStyle === "hidden")
        return 0;
    return toPx(style["border" + side + "Width"], 0);
}

// Whether a box has a padding or a border at its top edge, which keeps the margins of its children
// from collapsing through it.
function hasTopPadding(style) {
    return toPx(style.paddingTop, 0) > 0 || borderWidthOf(style, "Top") > 0;
}

// Whether a box has a padding or a border at its bottom edge.
function hasBottomPadding(style) {
    return toPx(style.paddingBottom, 0) > 0 || borderWidthOf(style, "Bottom") > 0;
}

// The margins of a box, with the margins of its children that collapse with it folded into them.
function collapsedMargins(ctx, element, cbWidth) {
    const style = styleOf(ctx, element);
    const margins = resolveMargins(ctx, style, cbWidth);
    let top = toPx(margins.top, 0);
    let bottom = toPx(margins.bottom, 0);

    if (!hasTopPadding(style)) {
        const first = firstBlockChild(ctx, element);
        if (first) {
            const child = collapsedMargins(ctx, first, cbWidth);
            top = Math.max(top, child.top);
        }
    }
    if (!hasBottomPadding(style)) {
        const last = lastBlockChild(ctx, element);
        if (last) {
            const child = collapsedMargins(ctx, last, cbWidth);
            bottom = Math.max(bottom, child.bottom);
        }
    }

    return { top, bottom, left: margins.left, right: margins.right };
}

// The first child of an element that is in the flow: a block-level child, or inline content.
function firstInFlowChild(ctx, element) {
    const nodes = element.childNodes || [];
    for (const child of nodes) {
        if (child.nodeType === 3) {
            if (child.nodeValue && child.nodeValue.trim().length > 0)
                return { inline: true, element: null };
            continue;
        }
        if (child.nodeType !== 1)
            continue;
        const style = styleOf(ctx, child);
        if (style.display === "none")
            continue;
        const display = normalizeDisplay(style.display);
        return { inline: !isBlockLevel(display), element: child };
    }
    return null;
}

// The last child of an element that is in the flow.
function lastInFlowChild(ctx, element) {
    const nodes = element.childNodes || [];
    for (let i = nodes.length - 1; i >= 0; --i) {
        const child = nodes[i];
        if (child.nodeType === 3) {
            if (child.nodeValue && child.nodeValue.trim().length > 0)
                return { inline: true, element: null };
            continue;
        }
        if (child.nodeType !== 1)
            continue;
        const style = styleOf(ctx, child);
        if (style.display === "none")
            continue;
        const display = normalizeDisplay(style.display);
        return { inline: !isBlockLevel(display), element: child };
    }
    return null;
}

// The first in-flow block child of an element, if it is one.
function firstBlockChild(ctx, element) {
    const child = firstInFlowChild(ctx, element);
    return child && !child.inline ? child.element : null;
}

// The last in-flow block child of an element, if it is one.
function lastBlockChild(ctx, element) {
    const child = lastInFlowChild(ctx, element);
    return child && !child.inline ? child.element : null;
}

// The content of an element, split into the runs of inline content and the block-level children.
function collectSegments(ctx, element) {
    const segments = [];
    let run = null;

    const startRun = () => {
        if (!run)
            run = { type: "inline", items: [] };
        return run;
    };

    const flush = () => {
        if (run && run.items.length > 0)
            segments.push(run);
        run = null;
    };

    const visit = (node, style) => {
        const nodes = node.childNodes || [];
        for (const child of nodes) {
            if (child.nodeType === 3) {
                if (!child.nodeValue)
                    continue;
                startRun().items.push({ type: "text", text: child.nodeValue, style, element: node, chain: [] });
                continue;
            }
            if (child.nodeType !== 1)
                continue;
            const childStyle = styleOf(ctx, child);
            if (childStyle.display === "none")
                continue;
            const display = normalizeDisplay(childStyle.display);
            if (display === "inline-block" || isReplacedElement(child) || isControlElement(child)) {
                startRun().items.push({ type: "atom", element: child, style: childStyle });
                continue;
            }
            if (isBlockLevel(display)) {
                flush();
                segments.push({ type: "block", element: child });
                continue;
            }
            // An inline element: its content joins the run, in the style of the element.
            const items = startRun().items;
            collectInlineItems(ctx, child, items, childStyle, [child]);
        }
    };

    visit(element, styleOf(ctx, element));
    flush();
    return segments;
}

// The width of the content of an element, when it is as wide as it wants to be.
function maxContentWidth(ctx, element, style) {
    let width = 0;
    const nodes = element.childNodes || [];
    for (const child of nodes) {
        if (child.nodeType === 3) {
            if (!child.nodeValue)
                continue;
            width += measureText(ctx, child.nodeValue, style).width;
            continue;
        }
        if (child.nodeType !== 1)
            continue;
        const childStyle = styleOf(ctx, child);
        if (childStyle.display === "none")
            continue;
        width += maxContentWidth(ctx, child, childStyle);
    }
    return width;
}

// Lays out the children of a block box, and returns the height of its content.
function layoutBlockChildren(ctx, box, area) {
    const segments = collectSegments(ctx, box.element);
    const floats = [];
    // The margins of the document do not collapse out of it: they are in the document.
    const isRoot = box === ctx.rootBox;
    const rootMargins = isRoot ? collapsedMargins(ctx, box.element, area.width) : null;
    let cursor = area.y + (isRoot ? rootMargins.top : 0);
    let contentEnd = area.y;
    let previousBottom = null;
    let lastBottomMargin = 0;
    let first = true;

    for (const segment of segments) {
        if (segment.type === "inline") {
            // The floats that are beside the run shorten the width of its lines.
            let runX = area.x;
            let runWidth = area.width;
            let left = 0;
            let right = 0;
            for (const float of floats) {
                if (float.y > cursor)
                    continue;
                if (float.y + float.height <= cursor)
                    continue;
                if (float.side === "left")
                    left = Math.max(left, float.x + float.width - area.x);
                else
                    right = Math.max(right, area.x + area.width - float.x);
            }
            runX = area.x + left;
            runWidth = Math.max(0, area.width - left - right);
            const run = layoutInlineRun(ctx, segment.items, { x: runX, y: cursor, width: runWidth }, box.style);
            for (const child of run.boxes)
                box.children.push(child);
            cursor += run.height;
            contentEnd = cursor;
            previousBottom = null;
            lastBottomMargin = 0;
            first = false;
            continue;
        }

        const element = segment.element;
        const style = styleOf(ctx, element);

        if (style.position === "absolute" || style.position === "fixed") {
            // An absolutely positioned box is placed after the tree is laid out, against the box of
            // its nearest positioned ancestor.
            const placeholder = createBox("block", element, style);
            box.children.push(placeholder);
            ctx.absolutes.push({ element, placeholder, parent: box, index: box.children.length - 1 });
            first = false;
            continue;
        }

        const margins = collapsedMargins(ctx, element, area.width);

        if (style.float === "left" || style.float === "right") {
            const floatBox = layoutFloat(ctx, element, area, cursor, style.float);
            box.children.push(floatBox);
            floats.push({ x: floatBox.x, y: floatBox.y, width: floatBox.width, height: floatBox.height, side: style.float });
            contentEnd = Math.max(contentEnd, floatBox.y + floatBox.height);
            first = false;
            continue;
        }

        let top;
        if (first) {
            // The margin of the first block child is inside the content of the box, unless it
            // collapses with the margin of the box itself.
            top = cursor + (isRoot ? 0 : (hasTopPadding(box.style) ? margins.top : 0));
        } else {
            top = cursor + Math.max(previousBottom === null ? 0 : previousBottom, margins.top);
        }

        const child = layoutBlockLevel(ctx, element, { x: area.x, y: top, width: area.width });
        box.children.push(child);
        cursor = top + child.height;
        contentEnd = cursor;
        lastBottomMargin = margins.bottom;
        previousBottom = hasBottomPadding(style) ? 0 : margins.bottom;
        first = false;
    }

    // The margin of the last block child is inside the content of the box, unless it collapses with
    // the margin of the box itself.
    if (isRoot)
        contentEnd += rootMargins.bottom;
    else if (lastBottomMargin > 0 && hasBottomPadding(box.style))
        contentEnd += lastBottomMargin;

    return contentEnd - area.y;
}

// Lays out a box that is floated out of the flow, at the edge of the content of its parent.
function layoutFloat(ctx, element, area, y, side) {
    const style = styleOf(ctx, element);
    const fontSize = style.fontSize;
    const margins = resolveMargins(ctx, style, area.width);
    const widthSpec = resolveLength(style.width, area.width, fontSize, ctx);
    const paddingLeft = toPx(resolveLength(style.paddingLeft, area.width, fontSize, ctx), 0);
    const paddingRight = toPx(resolveLength(style.paddingRight, area.width, fontSize, ctx), 0);
    const borderLeft = borderWidthOf(style, "Left");
    const borderRight = borderWidthOf(style, "Right");
    const extras = paddingLeft + paddingRight + borderLeft + borderRight;

    let contentWidth;
    if (widthSpec === "auto")
        contentWidth = Math.min(area.width - extras, maxContentWidth(ctx, element, style));
    else
        contentWidth = style.boxSizing === "border-box" ? Math.max(0, widthSpec - extras) : widthSpec;

    const box = layoutBlockBox(ctx, element, { x: area.x, y, width: area.width, forcedWidth: contentWidth }, "block");
    if (side === "right") {
        const x = area.x + area.width - box.width - toPx(margins.right, 0);
        translateBox(box, x - box.x, 0);
    }
    return box;
}

// Lays out a block-level box: its geometry, and the boxes of its content.
function layoutBlockBox(ctx, element, cb, kind) {
    const style = styleOf(ctx, element);
    const fontSize = style.fontSize;
    const box = createBox(kind, element, style);
    ctx.boxMap.set(element, box);

    const cbWidth = cb.width;
    const margins = resolveMargins(ctx, style, cbWidth);
    const paddingLeft = toPx(resolveLength(style.paddingLeft, cbWidth, fontSize, ctx), 0);
    const paddingRight = toPx(resolveLength(style.paddingRight, cbWidth, fontSize, ctx), 0);
    const paddingTop = toPx(resolveLength(style.paddingTop, cbWidth, fontSize, ctx), 0);
    const paddingBottom = toPx(resolveLength(style.paddingBottom, cbWidth, fontSize, ctx), 0);
    const borderLeft = borderWidthOf(style, "Left");
    const borderRight = borderWidthOf(style, "Right");
    const borderTop = borderWidthOf(style, "Top");
    const borderBottom = borderWidthOf(style, "Bottom");
    const horizontalExtras = paddingLeft + paddingRight + borderLeft + borderRight;
    const verticalExtras = paddingTop + paddingBottom + borderTop + borderBottom;

    const widthSpec = resolveLength(style.width, cbWidth, fontSize, ctx);
    const minWidth = resolveLength(style.minWidth, cbWidth, fontSize, ctx);
    const maxWidth = resolveLength(style.maxWidth, cbWidth, fontSize, ctx);
    const borderBox = style.boxSizing === "border-box";

    let marginLeft = margins.left === "auto" ? 0 : toPx(margins.left, 0);
    let marginRight = margins.right === "auto" ? 0 : toPx(margins.right, 0);
    let contentWidth;
    if (widthSpec === "auto")
        contentWidth = cbWidth - horizontalExtras - marginLeft - marginRight;
    else
        contentWidth = borderBox ? Math.max(0, widthSpec - horizontalExtras) : widthSpec;

    if (minWidth !== "auto") {
        const limit = borderBox ? Math.max(0, minWidth - horizontalExtras) : minWidth;
        contentWidth = Math.max(contentWidth, limit);
    }
    if (maxWidth !== "auto") {
        const limit = borderBox ? Math.max(0, maxWidth - horizontalExtras) : maxWidth;
        contentWidth = Math.min(contentWidth, limit);
    }
    if (cb.forcedWidth !== undefined)
        contentWidth = cb.forcedWidth;

    // The margins that are "auto" take the space that is left over. A width that is "auto" takes all the
    // width of its box, so there is nothing left over, unless a limit such as max-width made it smaller.
    if (cb.forcedWidth === undefined) {
        const remaining = cbWidth - contentWidth - horizontalExtras - marginLeft - marginRight;
        if (margins.left === "auto" && margins.right === "auto") {
            marginLeft = remaining / 2;
            marginRight = remaining / 2;
        } else if (margins.left === "auto") {
            marginLeft = remaining;
        } else if (margins.right === "auto") {
            marginRight = remaining;
        }
    }

    const x = cb.x + marginLeft;
    const y = cb.y;
    box.x = x;
    box.y = y;
    box.width = contentWidth + horizontalExtras;
    box.contentX = x + borderLeft + paddingLeft;

    // The marker of a list item takes its place to the left of the content.
    let markerWidth = 0;
    if (style.display === "list-item")
        markerWidth = 1.2 * fontSize;
    box.contentX += markerWidth;
    box.contentWidth = Math.max(0, contentWidth - markerWidth);
    box.contentY = y + borderTop + paddingTop;

    const area = { x: box.contentX, y: box.contentY, width: box.contentWidth };
    const childrenHeight = layoutBlockChildren(ctx, box, area);

    const heightSpec = resolveLength(style.height, cb.height, fontSize, ctx);
    let contentHeight;
    if (heightSpec !== "auto")
        contentHeight = borderBox ? Math.max(0, heightSpec - verticalExtras) : heightSpec;
    else if (cb.forcedHeight !== undefined)
        contentHeight = cb.forcedHeight;
    else
        contentHeight = childrenHeight;

    const minHeight = resolveLength(style.minHeight, cb.height, fontSize, ctx);
    const maxHeight = resolveLength(style.maxHeight, cb.height, fontSize, ctx);
    if (minHeight !== "auto") {
        const limit = borderBox ? Math.max(0, minHeight - verticalExtras) : minHeight;
        contentHeight = Math.max(contentHeight, limit);
    }
    if (maxHeight !== "auto") {
        const limit = borderBox ? Math.max(0, maxHeight - verticalExtras) : maxHeight;
        contentHeight = Math.min(contentHeight, limit);
    }

    box.contentHeight = contentHeight;
    box.height = contentHeight + verticalExtras;

    // A relatively positioned box is moved after it is laid out, and it moves what is below it.
    if (style.position === "relative") {
        const dx = toPx(resolveLength(style.left, cbWidth, fontSize, ctx), 0);
        const dy = toPx(resolveLength(style.top, cb.height, fontSize, ctx), 0);
        translateBox(box, dx, dy);
    }

    return box;
}

// Lays out a box that is a child of a block container.
function layoutBlockLevel(ctx, element, cb) {
    const style = styleOf(ctx, element);
    const display = normalizeDisplay(style.display);
    if (display === "table")
        return layoutTable(ctx, element, cb);
    if (display === "table-row" || display === "table-cell")
        return layoutBlockBox(ctx, element, cb, display);
    return layoutBlockBox(ctx, element, cb, "block");
}

// The rows of a table: the rows are the children of the table, or of the groups of rows in it.
function collectTableRows(ctx, element) {
    const rows = [];
    const visit = parent => {
        for (const child of parent.children || []) {
            const style = styleOf(ctx, child);
            if (style.display === "none")
                continue;
            const display = normalizeDisplay(style.display);
            if (display === "table-row")
                rows.push(child);
            else if (display === "table-row-group" || display === "table")
                visit(child);
        }
    };
    visit(element);
    return rows;
}

// The cells of a row of a table.
function collectTableCells(ctx, row) {
    const cells = [];
    for (const child of row.children || []) {
        const style = styleOf(ctx, child);
        if (style.display === "none")
            continue;
        if (normalizeDisplay(style.display) === "table-cell")
            cells.push(child);
    }
    return cells;
}

// The paddings and the borders of a cell, which the column of the cell has room for.
function cellExtras(ctx, cell) {
    const style = styleOf(ctx, cell);
    const fontSize = style.fontSize;
    const width = ctx.viewportWidth;
    const paddingLeft = toPx(resolveLength(style.paddingLeft, width, fontSize, ctx), 0);
    const paddingRight = toPx(resolveLength(style.paddingRight, width, fontSize, ctx), 0);
    return paddingLeft + paddingRight + borderWidthOf(style, "Left") + borderWidthOf(style, "Right");
}

// Lays out a table: the cells of the first row set the columns, and the rows are laid out one under
// the other.
function layoutTable(ctx, element, cb) {
    const style = styleOf(ctx, element);
    const fontSize = style.fontSize;
    const box = createBox("table", element, style);
    ctx.boxMap.set(element, box);

    const margins = resolveMargins(ctx, style, cb.width);
    const paddingLeft = toPx(resolveLength(style.paddingLeft, cb.width, fontSize, ctx), 0);
    const paddingRight = toPx(resolveLength(style.paddingRight, cb.width, fontSize, ctx), 0);
    const paddingTop = toPx(resolveLength(style.paddingTop, cb.width, fontSize, ctx), 0);
    const paddingBottom = toPx(resolveLength(style.paddingBottom, cb.width, fontSize, ctx), 0);
    const borderLeft = borderWidthOf(style, "Left");
    const borderRight = borderWidthOf(style, "Right");
    const borderTop = borderWidthOf(style, "Top");
    const borderBottom = borderWidthOf(style, "Bottom");

    let marginLeft = margins.left === "auto" ? 0 : toPx(margins.left, 0);
    let marginRight = margins.right === "auto" ? 0 : toPx(margins.right, 0);

    const rows = collectTableRows(ctx, element);
    const firstCells = rows.length > 0 ? collectTableCells(ctx, rows[0]) : [];

    // The columns: the cells of the first row set their widths.
    const columns = [];
    for (const cell of firstCells) {
        const cellStyle = styleOf(ctx, cell);
        const specified = resolveLength(cellStyle.width, cb.width, cellStyle.fontSize, ctx);
        const extras = cellExtras(ctx, cell);
        const preferred = specified !== "auto" ? specified + extras : maxContentWidth(ctx, cell, cellStyle) + extras;
        columns.push({ specified: specified === "auto" ? null : specified, preferred });
    }

    const widthSpec = resolveLength(style.width, cb.width, fontSize, ctx);
    const totalPreferred = columns.reduce((sum, column) => sum + column.preferred, 0);
    let tableWidth;
    if (widthSpec !== "auto")
        tableWidth = widthSpec;
    else if (style.display === "inline-table")
        tableWidth = totalPreferred;
    else
        tableWidth = cb.width;

    // The space that is left over is shared by the columns that have no width of their own.
    const widths = columns.map(column => column.specified !== null ? column.specified : column.preferred);
    const total = widths.reduce((sum, width) => sum + width, 0);
    const automatic = widths.map((width, index) => columns[index].specified === null);
    const automaticCount = automatic.filter(Boolean).length;
    if (total < tableWidth) {
        const extra = tableWidth - total;
        const share = automaticCount > 0 ? extra / automaticCount : extra / widths.length;
        for (let i = 0; i < widths.length; ++i) {
            if (automaticCount > 0 && !automatic[i])
                continue;
            widths[i] += share;
        }
    } else if (total > tableWidth) {
        const scale = tableWidth / total;
        for (let i = 0; i < widths.length; ++i)
            widths[i] *= scale;
    }

    const margin = marginLeft;
    box.x = cb.x + margin;
    box.y = cb.y;
    box.width = tableWidth + paddingLeft + paddingRight + borderLeft + borderRight;
    box.contentX = box.x + borderLeft + paddingLeft;
    box.contentY = box.y + borderTop + paddingTop;
    box.contentWidth = tableWidth;

    let y = box.contentY;
    for (const row of rows) {
        const rowStyle = styleOf(ctx, row);
        const rowBox = createBox("table-row", row, rowStyle);
        ctx.boxMap.set(row, rowBox);
        const cells = collectTableCells(ctx, row);
        let x = box.contentX;
        let rowHeight = 0;
        const cellBoxes = [];
        for (let i = 0; i < cells.length; ++i) {
            const cell = cells[i];
            const width = widths[i] !== undefined ? widths[i] : 0;
            const cellBox = layoutBlockBox(ctx, cell, { x, y, width }, "table-cell");
            cellBoxes.push(cellBox);
            rowHeight = Math.max(rowHeight, cellBox.height);
            x += width;
        }
        // The cells of a row are as tall as the row, and are aligned in it.
        for (const cellBox of cellBoxes) {
            const extra = rowHeight - cellBox.height;
            if (extra > 0) {
                const align = cellBox.style.verticalAlign;
                if (align === "middle")
                    translateBox(cellBox, 0, extra / 2);
                else if (align === "bottom")
                    translateBox(cellBox, 0, extra);
                const extras = cellBox.height - cellBox.contentHeight;
                cellBox.height = rowHeight;
                cellBox.contentHeight = rowHeight - extras;
            }
        }
        rowBox.x = box.contentX;
        rowBox.y = y;
        rowBox.width = tableWidth;
        rowBox.height = rowHeight;
        rowBox.contentX = box.contentX;
        rowBox.contentY = y;
        rowBox.contentWidth = tableWidth;
        rowBox.contentHeight = rowHeight;
        rowBox.children = cellBoxes;
        box.children.push(rowBox);
        y += rowHeight;
    }

    const contentHeight = y - box.contentY;
    box.contentHeight = contentHeight;
    box.height = contentHeight + paddingTop + paddingBottom + borderTop + borderBottom;
    return box;
}

// Lays out an element that is replaced by something else, such as an image.
function layoutReplaced(ctx, element, style, cb) {
    const fontSize = style.fontSize;
    const box = createBox("replaced", element, style);
    ctx.boxMap.set(element, box);

    const margins = resolveMargins(ctx, style, cb.width);
    const paddingLeft = toPx(resolveLength(style.paddingLeft, cb.width, fontSize, ctx), 0);
    const paddingRight = toPx(resolveLength(style.paddingRight, cb.width, fontSize, ctx), 0);
    const paddingTop = toPx(resolveLength(style.paddingTop, cb.width, fontSize, ctx), 0);
    const paddingBottom = toPx(resolveLength(style.paddingBottom, cb.width, fontSize, ctx), 0);
    const borderLeft = borderWidthOf(style, "Left");
    const borderRight = borderWidthOf(style, "Right");
    const borderTop = borderWidthOf(style, "Top");
    const borderBottom = borderWidthOf(style, "Bottom");
    const horizontalExtras = paddingLeft + paddingRight + borderLeft + borderRight;
    const verticalExtras = paddingTop + paddingBottom + borderTop + borderBottom;

    let marginLeft = margins.left === "auto" ? 0 : toPx(margins.left, 0);
    let marginRight = margins.right === "auto" ? 0 : toPx(margins.right, 0);

    let widthSpec = resolveLength(style.width, cb.width, fontSize, ctx);
    if (widthSpec === "auto") {
        const attribute = parseFloat(element.getAttribute("width") || "");
        widthSpec = isFinite(attribute) ? attribute : "auto";
    }
    let heightSpec = resolveLength(style.height, cb.height, fontSize, ctx);
    if (heightSpec === "auto") {
        const attribute = parseFloat(element.getAttribute("height") || "");
        heightSpec = isFinite(attribute) ? attribute : "auto";
    }

    const alt = element.getAttribute("alt") || "";
    let contentWidth;
    let contentHeight;
    if (widthSpec === "auto" && heightSpec === "auto") {
        // The size of the image is not known: the alt text takes its place.
        contentWidth = 0;
        contentHeight = lineHeightOf(style);
    } else {
        contentWidth = style.boxSizing === "border-box" ? Math.max(0, widthSpec - horizontalExtras) : widthSpec;
        contentHeight = heightSpec === "auto" ? 0 :
            (style.boxSizing === "border-box" ? Math.max(0, heightSpec - verticalExtras) : heightSpec);
    }

    const minWidth = resolveLength(style.minWidth, cb.width, fontSize, ctx);
    const maxWidth = resolveLength(style.maxWidth, cb.width, fontSize, ctx);
    if (minWidth !== "auto")
        contentWidth = Math.max(contentWidth, minWidth);
    if (maxWidth !== "auto")
        contentWidth = Math.min(contentWidth, maxWidth);

    box.x = cb.x + marginLeft;
    box.y = cb.y;
    box.width = contentWidth + horizontalExtras;
    box.height = contentHeight + verticalExtras;
    box.contentX = box.x + borderLeft + paddingLeft;
    box.contentY = box.y + borderTop + paddingTop;
    box.contentWidth = contentWidth;
    box.contentHeight = contentHeight;
    box.src = element.getAttribute("src") || "";
    box.alt = alt;

    // The alt text of an image whose size is not known is drawn in the place of the image.
    if (alt.length > 0 && widthSpec === "auto" && heightSpec === "auto") {
        const metrics = measureText(ctx, alt, style);
        const textBox = makeTextBox({ text: alt, style, width: metrics.width, ascent: metrics.ascent, descent: metrics.descent },
            box.contentX, box.contentY, lineHeightOf(style), box.contentY + lineHeightOf(style));
        box.children.push(textBox);
    }

    return box;
}

// Lays out a control, which is an atomic box of the size of its own content.
function layoutControl(ctx, element, style, cbWidth) {
    const tag = String(element.tagName || "").toLowerCase();
    const fontSize = style.fontSize;
    const box = createBox("inline-block", element, style);
    ctx.boxMap.set(element, box);

    const margins = resolveMargins(ctx, style, cbWidth);
    const paddingLeft = toPx(resolveLength(style.paddingLeft, cbWidth, fontSize, ctx), 0);
    const paddingRight = toPx(resolveLength(style.paddingRight, cbWidth, fontSize, ctx), 0);
    const paddingTop = toPx(resolveLength(style.paddingTop, cbWidth, fontSize, ctx), 0);
    const paddingBottom = toPx(resolveLength(style.paddingBottom, cbWidth, fontSize, ctx), 0);
    const borderLeft = borderWidthOf(style, "Left");
    const borderRight = borderWidthOf(style, "Right");
    const borderTop = borderWidthOf(style, "Top");
    const borderBottom = borderWidthOf(style, "Bottom");

    const height = lineHeightOf(style);
    let text = "";
    if (tag === "input")
        text = element.getAttribute("value") || "";
    else if (tag === "textarea")
        text = "";
    else if (tag === "select")
        text = element.textContent || "";
    else
        text = element.textContent || "";

    let contentWidth;
    if (tag === "input")
        contentWidth = measureText(ctx, text.length > 0 ? text : "x".repeat(20), style).width;
    else if (tag === "textarea")
        contentWidth = measureText(ctx, "x".repeat(20), style).width;
    else
        contentWidth = measureText(ctx, text, style).width;
    contentWidth += 8;

    const contentHeight = tag === "textarea" ? height * 2 + 4 : height + 4;

    let marginLeft = margins.left === "auto" ? 0 : toPx(margins.left, 0);
    let marginRight = margins.right === "auto" ? 0 : toPx(margins.right, 0);

    const widthSpec = resolveLength(style.width, cbWidth, fontSize, ctx);
    if (widthSpec !== "auto") {
        const extras = paddingLeft + paddingRight + borderLeft + borderRight;
        contentWidth = style.boxSizing === "border-box" ? Math.max(0, widthSpec - extras) : widthSpec;
    }

    box.x = marginLeft;
    box.y = 0;
    box.width = contentWidth + paddingLeft + paddingRight + borderLeft + borderRight;
    box.height = contentHeight + paddingTop + paddingBottom + borderTop + borderBottom;
    box.contentX = box.x + borderLeft + paddingLeft;
    box.contentY = box.y + borderTop + paddingTop;
    box.contentWidth = contentWidth;
    box.contentHeight = contentHeight;

    return box;
}

// Lays out a box that is placed on a line of inline content.
function buildAtomicBox(ctx, element, style, availableWidth) {
    if (isReplacedElement(element))
        return layoutReplaced(ctx, element, style, { x: 0, y: 0, width: availableWidth, height: undefined });
    if (isControlElement(element))
        return layoutControl(ctx, element, style, availableWidth);

    // An inline block is as wide as it wants to be, at most the width it is given.
    const widthSpec = resolveLength(style.width, availableWidth, style.fontSize, ctx);
    let contentWidth;
    if (widthSpec === "auto")
        contentWidth = Math.min(availableWidth, maxContentWidth(ctx, element, style));
    else
        contentWidth = style.boxSizing === "border-box" ? Math.max(0, widthSpec) : widthSpec;
    return layoutBlockBox(ctx, element, { x: 0, y: 0, width: availableWidth, height: undefined, forcedWidth: contentWidth }, "inline-block");
}

// Lays out the boxes that are positioned absolutely, against the box of their nearest positioned
// ancestor, or against the viewport.
function layoutAbsolutes(ctx) {
    for (const entry of ctx.absolutes) {
        const element = entry.element;
        const style = styleOf(ctx, element);
        const fontSize = style.fontSize;

        let ancestor = element.parentElement;
        let ancestorBox = null;
        while (ancestor) {
            const box = ctx.boxMap.get(ancestor);
            const ancestorStyle = styleOf(ctx, ancestor);
            if (box && ancestorStyle.position !== "static") {
                ancestorBox = box;
                break;
            }
            ancestor = ancestor.parentElement;
        }
        const containing = ancestorBox ?
            { x: ancestorBox.contentX, y: ancestorBox.contentY, width: ancestorBox.contentWidth, height: ancestorBox.contentHeight } :
            { x: 0, y: 0, width: ctx.viewportWidth, height: ctx.viewportHeight };

        const left = resolveLength(style.left, containing.width, fontSize, ctx);
        const right = resolveLength(style.right, containing.width, fontSize, ctx);
        const top = resolveLength(style.top, containing.height, fontSize, ctx);
        const bottom = resolveLength(style.bottom, containing.height, fontSize, ctx);
        const widthSpec = resolveLength(style.width, containing.width, fontSize, ctx);
        const heightSpec = resolveLength(style.height, containing.height, fontSize, ctx);

        let usedWidth;
        if (widthSpec !== "auto")
            usedWidth = widthSpec;
        else if (left !== "auto" && right !== "auto")
            usedWidth = containing.width - left - right;
        else
            usedWidth = containing.width;

        const paddingLeft = toPx(resolveLength(style.paddingLeft, containing.width, fontSize, ctx), 0);
        const paddingRight = toPx(resolveLength(style.paddingRight, containing.width, fontSize, ctx), 0);
        const extras = paddingLeft + paddingRight + borderWidthOf(style, "Left") + borderWidthOf(style, "Right");
        const contentWidth = style.boxSizing === "border-box" ? Math.max(0, usedWidth - extras) : usedWidth;

        const box = layoutBlockLevel(ctx, element, {
            x: 0,
            y: 0,
            width: containing.width,
            height: containing.height,
            forcedWidth: contentWidth,
        });

        let x = containing.x;
        if (left !== "auto")
            x = containing.x + left;
        else if (right !== "auto")
            x = containing.x + containing.width - right - box.width;

        let y = containing.y;
        if (top !== "auto")
            y = containing.y + top;
        else if (bottom !== "auto")
            y = containing.y + containing.height - bottom - box.height;
        else if (heightSpec !== "auto")
            y = containing.y;

        translateBox(box, x - box.x, y - box.y);
        entry.parent.children[entry.index] = box;
    }
}

// Lays out a document, and returns the tree of boxes that the painter draws.
export function layoutDocument(root, styles, options) {
    const ctx = {
        styles,
        options,
        viewportWidth: options.viewportWidth,
        viewportHeight: options.viewportHeight,
        styleCache: new Map(),
        boxMap: new Map(),
        absolutes: [],
    };

    const style = styleOf(ctx, root);
    const fontSize = style.fontSize;
    const box = createBox("block", root, style);
    ctx.boxMap.set(root, box);
    ctx.rootBox = box;

    const paddingLeft = toPx(resolveLength(style.paddingLeft, options.viewportWidth, fontSize, ctx), 0);
    const paddingRight = toPx(resolveLength(style.paddingRight, options.viewportWidth, fontSize, ctx), 0);
    const paddingTop = toPx(resolveLength(style.paddingTop, options.viewportWidth, fontSize, ctx), 0);
    const paddingBottom = toPx(resolveLength(style.paddingBottom, options.viewportWidth, fontSize, ctx), 0);
    const borderLeft = borderWidthOf(style, "Left");
    const borderRight = borderWidthOf(style, "Right");
    const borderTop = borderWidthOf(style, "Top");
    const borderBottom = borderWidthOf(style, "Bottom");

    // The root box is the box of the document: it fills the viewport, and it is as tall as the
    // document is.
    box.x = 0;
    box.y = 0;
    box.width = options.viewportWidth;
    box.contentX = borderLeft + paddingLeft;
    box.contentY = borderTop + paddingTop;
    box.contentWidth = Math.max(0, options.viewportWidth - paddingLeft - paddingRight - borderLeft - borderRight);

    const area = { x: box.contentX, y: box.contentY, width: box.contentWidth };
    const contentHeight = layoutBlockChildren(ctx, box, area);
    box.contentHeight = contentHeight;
    box.height = contentHeight + paddingTop + paddingBottom + borderTop + borderBottom;

    layoutAbsolutes(ctx);

    return box;
}
