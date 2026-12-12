// Ladybird Web: the painter.
//
// Draws a laid-out box tree onto a 2D canvas, the way a browser rasterizes a document.
// The painter works in document coordinates: every box is at its position in the document,
// and the vertical scroll offset is subtracted from the y of every box as it is drawn.
// The canvas is never translated, so the caller can use the same box tree for hit testing.
//
// Limitations are listed at the bottom of the file.

const TRANSPARENT_BACKGROUNDS = new Set(["transparent", "rgba(0, 0, 0, 0)", "rgba(0,0,0,0)"]);

// The style of a box, with the properties the painter needs, filled in with the defaults of
// the CSS specification when the layout module left one out.
function styleOf(box) {
    const style = box.style || {};
    return {
        display: style.display || "block",
        visibility: style.visibility || "visible",
        opacity: typeof style.opacity === "number" ? style.opacity : 1,
        color: style.color || "rgb(0, 0, 0)",
        backgroundColor: style.backgroundColor || "rgba(0, 0, 0, 0)",
        borderRadius: style.borderRadius || 0,
        borderTopWidth: style.borderTopWidth || 0,
        borderRightWidth: style.borderRightWidth || 0,
        borderBottomWidth: style.borderBottomWidth || 0,
        borderLeftWidth: style.borderLeftWidth || 0,
        borderTopStyle: style.borderTopStyle || "none",
        borderRightStyle: style.borderRightStyle || "none",
        borderBottomStyle: style.borderBottomStyle || "none",
        borderLeftStyle: style.borderLeftStyle || "none",
        borderTopColor: style.borderTopColor || style.color || "rgb(0, 0, 0)",
        borderRightColor: style.borderRightColor || style.color || "rgb(0, 0, 0)",
        borderBottomColor: style.borderBottomColor || style.color || "rgb(0, 0, 0)",
        borderLeftColor: style.borderLeftColor || style.color || "rgb(0, 0, 0)",
        boxShadow: style.boxShadow || null,
        fontSize: style.fontSize || 16,
        fontFamily: style.fontFamily || "serif",
        letterSpacing: style.letterSpacing || 0,
        textTransform: style.textTransform || "none",
        textDecorationLine: style.textDecorationLine || "none",
        listStyleType: style.listStyleType || "disc",
        listStylePosition: style.listStylePosition || "outside",
        objectFit: style.objectFit || "fill",
    };
}

// Whether a color paints nothing.
function isTransparent(color) {
    if (!color)
        return true;
    const value = String(color).trim().toLowerCase();
    if (TRANSPARENT_BACKGROUNDS.has(value))
        return true;
    // "rgba(r, g, b, a)" with a fully transparent alpha paints nothing either.
    const match = /^rgba?\(([^)]*)\)$/.exec(value);
    if (match) {
        const parts = match[1].split(",").map(part => part.trim());
        if (parts.length === 4) {
            const alpha = Number(parts[3]);
            if (!Number.isNaN(alpha) && alpha === 0)
                return true;
        }
    }
    return false;
}

// Whether the canvas has a method, so that a missing one falls back instead of throwing.
function hasMethod(ctx, name) {
    return typeof ctx[name] === "function";
}

// Draws a rectangle, rounded when the canvas can round it and the radius is not zero.
function fillRect(ctx, x, y, width, height, radius) {
    if (width <= 0 || height <= 0)
        return;
    if (radius > 0 && hasMethod(ctx, "roundRect") && hasMethod(ctx, "fill")) {
        ctx.beginPath();
        ctx.roundRect(x, y, width, height, radius);
        ctx.fill();
        return;
    }
    ctx.fillRect(x, y, width, height);
}

// The text of a box, with the transform of its style applied.
function transformedText(text, transform) {
    switch (transform) {
    case "uppercase":
        return text.toUpperCase();
    case "lowercase":
        return text.toLowerCase();
    case "capitalize":
        return text.replace(/(^|\s)(\S)/g, (_, space, letter) => space + letter.toUpperCase());
    default:
        return text;
    }
}

// The widths of the borders of a box, in the order top, right, bottom, left.
function borderWidths(style) {
    return [
        style.borderTopWidth || 0,
        style.borderRightWidth || 0,
        style.borderBottomWidth || 0,
        style.borderLeftWidth || 0,
    ];
}

// The styles of the borders of a box, in the order top, right, bottom, left.
function borderStyles(style) {
    return [
        style.borderTopStyle || "none",
        style.borderRightStyle || "none",
        style.borderBottomStyle || "none",
        style.borderLeftStyle || "none",
    ];
}

// The colors of the borders of a box, in the order top, right, bottom, left.
function borderColors(style) {
    return [
        style.borderTopColor || style.color || "rgb(0, 0, 0)",
        style.borderRightColor || style.color || "rgb(0, 0, 0)",
        style.borderBottomColor || style.color || "rgb(0, 0, 0)",
        style.borderLeftColor || style.color || "rgb(0, 0, 0)",
    ];
}

// The four sides of a border box, as a rectangle each. Every side lies inside the border box,
// because the border box already includes the borders.
function borderSides(box, widths) {
    const [top, right, bottom, left] = widths;
    return [
        { side: "top", x: box.x, y: box.y, width: box.width, height: top, thickness: top },
        { side: "right", x: box.x + box.width - right, y: box.y, width: right, height: box.height, thickness: right },
        { side: "bottom", x: box.x, y: box.y + box.height - bottom, width: box.width, height: bottom, thickness: bottom },
        { side: "left", x: box.x, y: box.y, width: left, height: box.height, thickness: left },
    ];
}

// Draws one side of a border.
function drawBorderSide(ctx, rect, style, color, radius) {
    if (rect.thickness <= 0 || style === "none")
        return;
    const thickness = rect.thickness;
    ctx.strokeStyle = color;
    switch (style) {
    case "dashed":
        ctx.setLineDash([thickness, thickness]);
        ctx.lineWidth = thickness;
        strokeInset(ctx, rect);
        break;
    case "dotted":
        ctx.setLineDash([thickness, thickness]);
        ctx.lineWidth = thickness;
        if ("lineCap" in ctx)
            ctx.lineCap = "round";
        strokeInset(ctx, rect);
        break;
    case "double":
        // Two thinner lines, the outer one and the inner one.
        ctx.setLineDash([]);
        ctx.lineWidth = Math.max(1, thickness / 3);
        strokeInset(ctx, rect, thickness / 3);
        strokeInset(ctx, rect, (thickness * 2) / 3);
        break;
    default:
        ctx.setLineDash([]);
        if (radius > 0 && hasMethod(ctx, "roundRect") && hasMethod(ctx, "stroke")) {
            ctx.beginPath();
            ctx.roundRect(rect.x, rect.y, rect.width, rect.height, radius);
            ctx.stroke();
            break;
        }
        ctx.fillStyle = color;
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
        break;
    }
    ctx.setLineDash([]);
}

// Strokes a rectangle, inset by half of the width of the line so that the line stays inside it.
function strokeInset(ctx, rect, inset) {
    const amount = inset === undefined ? rect.thickness / 2 : inset;
    const x = rect.x + amount;
    const y = rect.y + amount;
    const width = rect.width - amount * 2;
    const height = rect.height - amount * 2;
    if (width <= 0 || height <= 0)
        return;
    ctx.strokeRect(x, y, width, height);
}

// Draws the borders of a box. The borders lie inside the border box, which already includes
// them, and they are drawn at the position of the box in the viewport.
function drawBorders(ctx, box, style, scrollY) {
    const widths = borderWidths(style);
    const styles = borderStyles(style);
    const colors = borderColors(style);
    const shifted = { x: box.x, y: box.y - scrollY, width: box.width, height: box.height };
    const sides = borderSides(shifted, widths);
    for (let i = 0; i < sides.length; ++i) {
        const rect = sides[i];
        if (rect.thickness <= 0 || styles[i] === "none")
            continue;
        ctx.save();
        drawBorderSide(ctx, rect, styles[i], colors[i], style.borderRadius);
        ctx.restore();
    }
}

// Parses a box shadow, such as "2px 2px 4px rgba(0, 0, 0, 0.5)".
function parseBoxShadow(value) {
    if (!value || typeof value !== "string")
        return null;
    const parts = value.trim().split(/\s+/);
    const lengths = [];
    let color = "rgb(0, 0, 0)";
    for (const part of parts) {
        const number = /^-?(\d+(\.\d+)?)(px)?$/.exec(part);
        if (number)
            lengths.push(Number(number[1]));
        else
            color = part;
    }
    if (lengths.length < 2)
        return null;
    return {
        offsetX: lengths[0],
        offsetY: lengths[1],
        blur: lengths.length > 2 ? lengths[2] : 0,
        spread: lengths.length > 3 ? lengths[3] : 0,
        color,
        inset: /inset/.test(value),
    };
}

// Draws the shadow of a box, behind the box itself.
function drawBoxShadow(ctx, box, style, scrollY) {
    const shadow = parseBoxShadow(style.boxShadow);
    if (!shadow || shadow.inset)
        return;
    ctx.save();
    ctx.shadowColor = shadow.color;
    ctx.shadowBlur = shadow.blur;
    ctx.shadowOffsetX = shadow.offsetX;
    ctx.shadowOffsetY = shadow.offsetY;
    ctx.fillStyle = style.backgroundColor;
    fillRect(ctx, box.x, box.y - scrollY, box.width, box.height, style.borderRadius);
    ctx.shadowColor = "rgba(0, 0, 0, 0)";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.restore();
}

// The number of the item in a list, and the letter of it, for the markers of the list items.
function listItemNumber(index) {
    return index + 1;
}

// The marker of a list item, as the text of it.
function listMarkerText(type, index) {
    switch (type) {
    case "decimal":
        return String(listItemNumber(index));
    case "lower-alpha":
        return alphaMarker(index);
    case "upper-alpha":
        return alphaMarker(index).toUpperCase();
    case "lower-roman":
        return romanMarker(index).toLowerCase();
    case "upper-roman":
        return romanMarker(index).toUpperCase();
    default:
        return "";
    }
}

// The letter of a list item, where the first item is "a".
function alphaMarker(index) {
    let value = index;
    let text = "";
    do {
        text = String.fromCharCode(97 + (value % 26)) + text;
        value = Math.floor(value / 26) - 1;
    } while (value >= 0);
    return text;
}

// The numerals of a list item, where the first item is "i".
function romanMarker(index) {
    const numerals = [
        [1000, "m"], [900, "cm"], [500, "d"], [400, "cd"],
        [100, "c"], [90, "xc"], [50, "l"], [40, "xl"],
        [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"],
    ];
    let value = listItemNumber(index);
    if (value > 3999)
        return String(value);
    let text = "";
    for (const [amount, numeral] of numerals) {
        while (value >= amount) {
            text += numeral;
            value -= amount;
        }
    }
    return text;
}

// The first text box inside a box, which is where the marker of a list item goes.
function firstTextBox(box) {
    if (box.kind === "text")
        return box;
    for (const child of box.children || []) {
        const found = firstTextBox(child);
        if (found)
            return found;
    }
    return null;
}

// Draws the marker of a list item.
function drawListMarker(ctx, box, style, scrollY, index) {
    const type = style.listStyleType;
    if (!type || type === "none")
        return;
    const text = firstTextBox(box);
    const fontSize = style.fontSize;
    let baseline = text ? text.baseline : box.contentY + fontSize;
    const y = baseline - scrollY;

    ctx.save();
    ctx.fillStyle = style.color;
    ctx.strokeStyle = style.color;

    const markerText = listMarkerText(type, index);
    if (markerText) {
        ctx.font = `${fontSize}px ${style.fontFamily || "serif"}`;
        ctx.textBaseline = "alphabetic";
        ctx.textAlign = "left";
        const width = measureWidth(ctx, markerText);
        const x = style.listStylePosition === "inside" ? box.contentX : box.contentX - width - 6;
        ctx.fillText(markerText, x, y);
    } else {
        const size = fontSize * 0.6;
        const center = y - size * 0.35;
        let x = box.contentX - size - 6;
        if (style.listStylePosition === "inside")
            x = box.contentX;
        switch (type) {
        case "circle":
            ctx.beginPath();
            ctx.arc(x + size / 2, center, size / 2, 0, Math.PI * 2);
            strokePath(ctx, x, center - size / 2, size, size);
            break;
        case "square":
            ctx.fillRect(x, center - size / 2, size, size);
            break;
        default:
            // "disc", and every type the specification does not name, is a filled circle.
            ctx.beginPath();
            ctx.arc(x + size / 2, center, size / 2, 0, Math.PI * 2);
            fillPath(ctx, x, center - size / 2, size, size);
            break;
        }
    }
    ctx.restore();
}

// Fills the path of the canvas, or the rectangle that bounds it, when the canvas has no fill.
function fillPath(ctx, x, y, width, height) {
    if (hasMethod(ctx, "fill")) {
        ctx.fill();
        return;
    }
    ctx.fillRect(x, y, width, height);
}

// Strokes the path of the canvas, or the rectangle that bounds it, when the canvas has no stroke.
function strokePath(ctx, x, y, width, height) {
    if (hasMethod(ctx, "stroke")) {
        ctx.stroke();
        return;
    }
    ctx.strokeRect(x, y, width, height);
}

// The width of a string, as the canvas measures it.
function measureWidth(ctx, text) {
    if (!hasMethod(ctx, "measureText"))
        return text.length * 8;
    const metrics = ctx.measureText(text);
    return metrics && typeof metrics.width === "number" ? metrics.width : text.length * 8;
}

// Draws the text of a text box.
function drawText(ctx, box, style, scrollY) {
    const text = transformedText(box.text || "", style.textTransform);
    if (text.length === 0)
        return;
    ctx.save();
    ctx.font = box.font || style.font;
    ctx.fillStyle = box.color || style.color;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    if ("letterSpacing" in ctx)
        ctx.letterSpacing = `${style.letterSpacing}px`;
    ctx.fillText(text, box.x, box.baseline - scrollY);
    if ("letterSpacing" in ctx)
        ctx.letterSpacing = "0px";
    ctx.restore();

    if (style.textDecorationLine === "underline") {
        ctx.save();
        ctx.fillStyle = box.color || style.color;
        ctx.fillRect(box.x, box.baseline - scrollY + 2, box.width, 1);
        ctx.restore();
    }
}

// The size of an image, as the browser knows it.
function imageSize(image) {
    const width = image.naturalWidth || image.width || 0;
    const height = image.naturalHeight || image.height || 0;
    return { width, height };
}

// Draws a replaced element, which is an image.
function drawReplaced(ctx, box, style, scrollY, images) {
    const image = images && box.src ? images.get(box.src) : null;
    const x = box.x;
    const y = box.y - scrollY;
    if (!image || !image.complete) {
        // The image is not there yet, so its text stands in for it.
        if (!box.alt)
            return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, box.width, box.height);
        ctx.clip();
        ctx.font = box.font || `${style.fontSize}px serif`;
        ctx.fillStyle = style.color;
        ctx.textBaseline = "alphabetic";
        ctx.textAlign = "left";
        ctx.fillText(box.alt, box.contentX, box.contentY + style.fontSize - scrollY);
        ctx.restore();
        return;
    }

    const size = imageSize(image);
    if (size.width <= 0 || size.height <= 0) {
        ctx.drawImage(image, x, y, box.width, box.height);
        return;
    }

    const fit = style.objectFit;
    if (fit === "fill" || !fit) {
        ctx.drawImage(image, x, y, box.width, box.height);
        return;
    }

    const scaleX = box.width / size.width;
    const scaleY = box.height / size.height;
    let scale;
    if (fit === "cover")
        scale = Math.max(scaleX, scaleY);
    else
        scale = Math.min(scaleX, scaleY);
    const drawWidth = size.width * scale;
    const drawHeight = size.height * scale;
    const drawX = x + (box.width - drawWidth) / 2;
    const drawY = y + (box.height - drawHeight) / 2;

    ctx.save();
    if (fit === "cover") {
        ctx.beginPath();
        ctx.rect(x, y, box.width, box.height);
        ctx.clip();
    }
    ctx.drawImage(image, drawX, drawY, drawWidth, drawHeight);
    ctx.restore();
}

// Draws one box, and then the boxes inside it.
function paintBox(ctx, box, options, listIndex) {
    if (!box)
        return;
    const style = styleOf(box);
    if (style.visibility === "hidden")
        return;

    const scrollY = options.scrollY || 0;
    const y = box.y - scrollY;

    ctx.save();
    if (style.opacity < 1)
        ctx.globalAlpha = style.opacity;

    // The shadow of the box lies behind the box, so it is drawn first.
    if (style.boxShadow)
        drawBoxShadow(ctx, box, style, scrollY);

    if (!isTransparent(style.backgroundColor)) {
        ctx.fillStyle = style.backgroundColor;
        fillRect(ctx, box.x, y, box.width, box.height, style.borderRadius);
    }

    drawBorders(ctx, box, style, scrollY);

    ctx.restore();

    // The marker of a list item lies over the background of the item, and under its text.
    if (style.display === "list-item")
        drawListMarker(ctx, box, style, scrollY, listIndex || 0);

    if (box.kind === "text")
        drawText(ctx, box, style, scrollY);
    else if (box.kind === "replaced")
        drawReplaced(ctx, box, style, scrollY, options.images);

    // The children of the box are painted after the box, so that the background of a parent
    // lies under the content of its children.
    let childIndex = 0;
    for (const child of box.children || []) {
        const childStyle = styleOf(child);
        paintBox(ctx, child, options, childStyle.display === "list-item" ? childIndex : 0);
        if (childStyle.display === "list-item")
            ++childIndex;
    }
}

// Paints the box tree onto the canvas.
export function paint(ctx, rootBox, options) {
    const settings = options || {};
    const width = settings.viewportWidth || 0;
    const height = settings.viewportHeight || 0;

    ctx.save();
    ctx.fillStyle = settings.background || "rgb(255, 255, 255)";
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    if (!rootBox)
        return;
    paintBox(ctx, rootBox, {
        scrollY: settings.scrollY || 0,
        images: settings.images || new Map(),
    });
}

// The text of a box, from the text boxes inside it.
function textOf(box) {
    if (box.kind === "text")
        return box.text || "";
    let text = "";
    for (const child of box.children || [])
        text += textOf(child);
    return text;
}

// Returns the list of links in the document, for hit testing and navigation.
export function collectLinks(rootBox) {
    const links = [];
    if (!rootBox)
        return links;
    walkForLinks(rootBox, links);
    return links;
}

// Walks the tree, and gathers the links.
function walkForLinks(box, links) {
    const style = styleOf(box);
    if (style.visibility === "hidden")
        return;

    const element = box.element;
    if (element && typeof element.getAttribute === "function") {
        const href = element.getAttribute("href");
        if (href !== null && href !== undefined) {
            links.push({
                x: box.x,
                y: box.y,
                width: box.width,
                height: box.height,
                href,
                text: textOf(box),
            });
        }
    }

    for (const child of box.children || [])
        walkForLinks(child, links);
}

// The limitations of the painter:
//
// - Opacity is applied to a box with ctx.globalAlpha, which does not blend a box with its
//   children the way the specification does; a box with an opacity below one paints its
//   children at full opacity, one level of opacity at a time.
// - Gradients, background images, and any background that is not a plain color are not painted.
//   The backgroundImage of a style is ignored.
// - Transforms are not painted: a box is always an axis-aligned rectangle, and a rotation, a
//   skew, or a scale in the style has no effect.
// - The borders of a box with a border radius are drawn as straight strips, not as the corners
//   the radius describes. Only the background of such a box is rounded.
// - The borders of an inline box are drawn as a rectangle around the whole box, and not as the
//   fragments of the border that the text of the box breaks it into.
// - The overflow of a box is not painted: a box does not clip the content that overflows it.
// - Floats, positioned boxes, and negative z-index values are not ordered: the tree is painted
//   in the order it has, with the parents before their children.
// - A box shadow is painted as the shadow of the background of the box only, and an inset
//   shadow is not painted at all.
// - Text is painted with the font, the color, and the position of the text box, and the text is
//   not laid out again: the alignment of the text is the one the layout module computed.
// - The marker of a list item is painted at the middle of the first line of the item, and the
//   marker of a list item that has no text is painted at the top of the box.
