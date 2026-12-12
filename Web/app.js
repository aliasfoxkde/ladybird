// Ladybird Web: a browser in the browser.
//
// The page loads the WebAssembly module of the engine, and uses the HTML parser of the engine in it to
// parse documents into the tree the parser builds. The document is then laid out and painted with the
// CSS engine of this page, so that it is shown the way a browser shows it. The tree the parser built is
// shown as well, in the inspector.

import { computeStyles } from "./engine/style.js";
import { layoutDocument } from "./engine/layout.js";
import { paint, collectLinks } from "./engine/paint.js";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";

const SAMPLE_DOCUMENT = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <title>Ladybird, in a browser</title>
    <style>
        body { font-family: Georgia, serif; margin: 2em auto; max-width: 40em; line-height: 1.5; }
        h1 { font-size: 2.2em; border-bottom: 2px solid #c0c0c0; padding-bottom: 0.2em; }
        h2 { font-size: 1.4em; color: #444; }
        code { font-family: monospace; background: #f0f0f0; padding: 0 0.2em; border-radius: 3px; }
        table { border-collapse: collapse; margin: 1em 0; }
        th, td { border: 1px solid #999; padding: 0.4em 0.8em; }
        th { background: #eee; }
        blockquote { border-left: 4px solid #ccc; margin-left: 0; padding-left: 1em; color: #555; }
        .note { background: #f6f6f6; border: 1px solid #ddd; padding: 0.8em 1em; }
    </style>
</head>
<body>
    <h1>Ladybird, in a browser</h1>
    <p>This document was parsed by the HTML parser of the engine, compiled to WebAssembly, and then laid
       out and painted. The tree in the inspector is the one the parser built, and it is not the tree the
       browser of this page built.</p>
    <h2>What the parser does</h2>
    <ul>
        <li>It inserts the elements a document leaves out, such as the <code>tbody</code> of a table.</li>
        <li>It closes the elements that are left open, such as the <code>p</code> of the paragraph above.</li>
        <li>It reads the character references, such as &amp;amp; and &amp;#x1f600;.</li>
    </ul>
    <h2>A table, without a body</h2>
    <table>
        <tr><th>one</th><th>two</th></tr>
        <tr><td>three</td><td>four</td></tr>
    </table>
    <p>An unclosed paragraph, and a stray end tag:
    <p>text of the second paragraph</p>
    </span>
    <!-- A comment, which the tree holds as well. -->
    <blockquote cite="https://ladybird.org">
        <p>A quote, with an entity in it: &lt;not a tag&gt;.</p>
    </blockquote>
    <p class="note">Type an address in the bar above to load a document. Type HTML, such as
       <code>&lt;b&gt;bold&lt;/b&gt;</code>, to load it as the document itself.</p>
</body>
</html>
`;

const addressForm = document.getElementById("address-form");
const addressInput = document.getElementById("address");
const backButton = document.getElementById("back");
const forwardButton = document.getElementById("forward");
const reloadButton = document.getElementById("reload");
const viewport = document.getElementById("viewport");
const canvas = document.getElementById("canvas");
const externalFrame = document.getElementById("external");
const spacer = document.getElementById("spacer");
const pageMessage = document.getElementById("page-message");
const quirks = document.getElementById("quirks");
const nodeCount = document.getElementById("node-count");
const parseTime = document.getElementById("parse-time");
const errors = document.getElementById("errors");
const errorList = document.getElementById("error-list");
const tree = document.getElementById("tree");
const source = document.getElementById("source");
const status = document.getElementById("status");

const context = canvas.getContext("2d");
const encoder = new TextEncoder();
const decoder = new TextDecoder();

let module_ = null;

// The documents that were loaded, and where in them the browser is.
const history_ = [];
let historyIndex = -1;

// The document that is shown, and the state of its layout.
const shown = {
    root: null,
    styles: null,
    boxes: null,
    links: [],
    images: new Map(),
    url: null,
};

// Writes bytes into the memory of the module, and returns the address of them.
function writeBytes(bytes) {
    const pointer = module_._malloc(bytes.length + 1);
    module_.HEAPU8.set(bytes, pointer);
    module_.HEAPU8[pointer + bytes.length] = 0;
    return pointer;
}

// Reads the string at an address in the memory of the module.
function readString(pointer) {
    if (!pointer)
        return "";
    let end = pointer;
    while (module_.HEAPU8[end] !== 0)
        ++end;
    return decoder.decode(module_.HEAPU8.subarray(pointer, end));
}

// Parses HTML with the HTML parser of the engine, and returns the tree it built.
function parseHtml(text) {
    const bytes = encoder.encode(text);
    const address = writeBytes(bytes);
    const resultPointer = module_._ladybird_wasm_html_parse(address, bytes.length);
    const result = JSON.parse(readString(resultPointer));
    module_._ladybird_wasm_free(resultPointer);
    module_._free(address);
    return result;
}

// The element of a node of the tree, for the namespaces that have one.
function createElement(node) {
    if (node.namespace === "svg")
        return document.createElementNS(SVG_NAMESPACE, node.name);
    if (node.namespace === "mathml")
        return document.createElementNS(MATHML_NAMESPACE, node.name);
    return document.createElement(node.name);
}

// Builds the document of a node of the tree, with the elements of the browser of this page.
//
// The document is not put into the page itself: it is the data the layout engine works on, and it is
// painted onto the canvas.
function renderNode(node) {
    switch (node.type) {
    case "document": {
        const fragment = document.createDocumentFragment();
        for (const child of node.children)
            fragment.append(renderNode(child));
        return fragment;
    }
    case "element": {
        const element = createElement(node);
        for (const attribute of node.attributes)
            element.setAttribute(attribute.name, attribute.value);
        for (const child of node.children)
            element.append(renderNode(child));
        return element;
    }
    case "text":
        return document.createTextNode(node.text);
    case "comment":
        return document.createComment(node.text);
    case "doctype":
        return document.createComment(`doctype ${node.name}`);
    default:
        return document.createTextNode("");
    }
}

// The number of the nodes of a tree, and of the elements among them.
function countNodes(node) {
    let total = 1;
    let elements = 0;
    if (node.type === "element")
        ++elements;
    for (const child of node.children) {
        const counts = countNodes(child);
        total += counts.total;
        elements += counts.elements;
    }
    return { total, elements };
}

// The outline of a node of the tree, for the inspector.
function buildTreeNode(node) {
    if (node.type === "text" || node.type === "comment") {
        const span = document.createElement("span");
        span.className = node.type === "text" ? "text-node" : "comment-node";
        span.textContent = node.type === "text" ? node.text : `<!-- ${node.text} -->`;
        return span;
    }

    const details = document.createElement("details");
    if (node.type === "element")
        details.open = true;
    const summary = document.createElement("summary");

    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = node.type === "element" ? `<${node.name}>` : node.type;
    summary.append(tag);

    if (node.type === "element") {
        for (const attribute of node.attributes) {
            const attribute_ = document.createElement("span");
            attribute_.className = "attr";
            attribute_.textContent = ` ${attribute.name}="${attribute.value}"`;
            summary.append(attribute_);
        }
    }

    details.append(summary);
    for (const child of node.children)
        details.append(buildTreeNode(child));
    return details;
}

function report(message, isError) {
    status.textContent = message;
    status.classList.toggle("error", Boolean(isError));
}

function showMessage(message, isError) {
    pageMessage.textContent = message;
    pageMessage.classList.toggle("error", Boolean(isError));
}

// Measures a text with the font of a box, for the layout engine.
function measureText(text, font) {
    context.font = font;
    const metrics = context.measureText(text);
    return {
        width: metrics.width,
        ascent: metrics.fontBoundingBoxAscent ?? metrics.actualBoundingBoxAscent ?? 12,
        descent: metrics.fontBoundingBoxDescent ?? metrics.actualBoundingBoxDescent ?? 4,
    };
}

// The size of the area the document is shown in.
function viewportSize() {
    return {
        width: Math.max(1, canvas.clientWidth),
        height: Math.max(1, canvas.clientHeight),
    };
}

// The stylesheets of a document: the ones in its elements, and the ones it links to.
async function collectStylesheets(root, baseUrl) {
    const texts = [];
    const notes = [];

    for (const style of root.querySelectorAll("style"))
        texts.push(style.textContent);

    for (const link of root.querySelectorAll('link[rel~="stylesheet"]')) {
        const href = link.getAttribute("href");
        if (!href)
            continue;
        let url;
        try {
            url = new URL(href, baseUrl).href;
        } catch {
            notes.push(`The address of the stylesheet "${href}" is not an address.`);
            continue;
        }
        try {
            const response = await fetch(url);
            if (!response.ok) {
                notes.push(`The stylesheet ${url} answered ${response.status}.`);
                continue;
            }
            texts.push(await response.text());
        } catch {
            notes.push(`The stylesheet ${url} could not be read, because the policy of the same origin
                        does not allow this page to read it.`);
        }
    }

    return { texts, notes };
}

// Loads the images of a document, and paints the document again when they arrive.
function loadImages(root, baseUrl) {
    const images = new Map();
    for (const element of root.querySelectorAll("img")) {
        const source = element.getAttribute("src");
        if (!source)
            continue;
        let url;
        try {
            url = new URL(source, baseUrl).href;
        } catch {
            continue;
        }
        const image = new Image();
        image.addEventListener("load", () => repaint());
        image.addEventListener("error", () => repaint());
        image.src = url;
        images.set(url, image);
    }
    return images;
}

// Paints the document that is shown.
function repaint() {
    if (!shown.boxes)
        return;

    const size = viewportSize();
    if (canvas.width !== size.width || canvas.height !== size.height) {
        canvas.width = size.width;
        canvas.height = size.height;
    }

    paint(context, shown.boxes, {
        scrollY: viewport.scrollTop,
        images: shown.images,
        viewportWidth: size.width,
        viewportHeight: size.height,
        background: "#ffffff",
    });
}

// Lays the document out again, and paints it.
function relayout() {
    if (!shown.root)
        return;
    const size = viewportSize();
    shown.styles = computeStyles(shown.root, { stylesheets: shown.stylesheets });
    shown.boxes = layoutDocument(shown.root, shown.styles, {
        viewportWidth: size.width,
        viewportHeight: size.height,
        measureText,
    });
    shown.links = collectLinks(shown.boxes);

    // The area the document is shown in scrolls as far as the document is tall.
    const height = shown.boxes.height ?? 0;
    spacer.style.height = `${Math.max(0, height - size.height)}px`;

    repaint();
}

// Shows the tree of a parse in the inspector.
function showParse(result, elapsed, documentText) {
    quirks.textContent = result.quirks_mode;
    const counts = countNodes(result.document);
    nodeCount.textContent = `${counts.total} (${counts.elements} elements)`;
    parseTime.textContent = `${elapsed.toFixed(1)} ms`;

    errorList.replaceChildren();
    for (const error of result.parse_errors) {
        const item = document.createElement("li");
        item.textContent = error;
        errorList.append(item);
    }
    errors.hidden = result.parse_errors.length === 0;

    tree.replaceChildren(buildTreeNode(result.document));
    source.textContent = documentText;
}

// Parses a document, lays it out, and shows it. It is recorded in the history of the browser.
async function load(text, name, url) {
    const start = performance.now();
    const result = parseHtml(text);
    const elapsed = performance.now() - start;

    if (!result.ok) {
        showMessage(`The parser failed: ${result.error}`, true);
        return;
    }

    showParse(result, elapsed, text);

    const root = renderNode(result.document);
    const documentElement = root.querySelector("html") ?? root;
    const baseUrl = url ?? "about:blank";

    const { texts, notes } = await collectStylesheets(documentElement, baseUrl);

    externalFrame.hidden = true;
    canvas.hidden = false;
    viewport.scrollTop = 0;

    shown.root = documentElement;
    shown.stylesheets = texts;
    shown.url = url;
    shown.images = loadImages(documentElement, baseUrl);

    relayout();

    if (notes.length > 0)
        showMessage(notes.join(" "), true);
    else
        showMessage("");

    report(`Rendered ${name}`);

    history_.splice(historyIndex + 1);
    history_.push({ text, name, url });
    historyIndex = history_.length - 1;
    updateNavigation();
}

// Whether a string is the address of a document.
function isAddress(value) {
    return /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//") || value.startsWith("/");
}

// Shows a document that this page may not read, in the frame of the host browser.
function showExternal(url) {
    canvas.hidden = true;
    externalFrame.hidden = false;
    externalFrame.src = url;
    showMessage(`This document is shown by the browser of the host, because the policy of the same origin
                does not let this page read it, and the engine of Ladybird can only lay out what it can
                read.`);
    report(`Showing ${url}`);
}

// Loads the document at an address.
async function loadAddress(value) {
    let url;
    try {
        url = new URL(value, window.location.href);
    } catch {
        showMessage(`"${value}" is not an address.`, true);
        return;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") {
        showMessage(`The page cannot fetch a "${url.protocol}" document.`, true);
        return;
    }

    showMessage(`Loading ${url.href}…`);
    let text;
    try {
        const response = await fetch(url.href);
        if (!response.ok) {
            showMessage(`The server answered ${response.status} ${response.statusText}.`, true);
            return;
        }
        text = await response.text();
    } catch {
        // The policy of the same origin does not let this page read the document. The browser of the host
        // can still show it, in a frame of its own.
        showExternal(url.href);
        history_.splice(historyIndex + 1);
        history_.push({ text: null, name: url.href, url: url.href });
        historyIndex = history_.length - 1;
        updateNavigation();
        return;
    }

    addressInput.value = url.href;
    await load(text, url.href, url.href);
}

function onSubmit(event) {
    event.preventDefault();
    const value = addressInput.value.trim();
    if (!value)
        return;
    if (value.startsWith("<"))
        load(value, "the document in the address bar", null);
    else
        loadAddress(value);
}

function goBack() {
    if (historyIndex <= 0)
        return;
    --historyIndex;
    const entry = history_[historyIndex];
    addressInput.value = entry.name;
    showEntry(entry);
    // The load above records the document again, so the history is put back the way it was.
    history_.pop();
    historyIndex = history_.length - 1;
    updateNavigation();
}

function goForward() {
    if (historyIndex >= history_.length - 1)
        return;
    ++historyIndex;
    const entry = history_[historyIndex];
    addressInput.value = entry.name;
    showEntry(entry);
    history_.pop();
    historyIndex = history_.length - 1;
    updateNavigation();
}

// Shows an entry of the history, which may be a document this page may not read.
function showEntry(entry) {
    if (entry.text === null) {
        showExternal(entry.url);
        return;
    }
    load(entry.text, entry.name, entry.url);
}

function updateNavigation() {
    backButton.disabled = historyIndex <= 0;
    forwardButton.disabled = historyIndex >= history_.length - 1;
}

// The link of a point of the document, if there is one there.
function linkAt(x, y) {
    for (const link of shown.links) {
        if (x >= link.x && x < link.x + link.width && y >= link.y && y < link.y + link.height)
            return link;
    }
    return null;
}

function onCanvasClick(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left + viewport.scrollLeft;
    const y = event.clientY - rect.top + viewport.scrollTop;

    const link = linkAt(x, y);
    if (!link)
        return;

    let url;
    try {
        url = new URL(link.href, shown.url ?? window.location.href).href;
    } catch {
        return;
    }
    addressInput.value = url;
    loadAddress(url);
}

async function start() {
    try {
        module_ = await createLadybirdModule();
    } catch (error) {
        report(`The module of the engine could not be loaded: ${error.message}`, true);
        return;
    }

    await load(SAMPLE_DOCUMENT, "the sample document", null);
}

addressForm.addEventListener("submit", onSubmit);
backButton.addEventListener("click", goBack);
forwardButton.addEventListener("click", goForward);
reloadButton.addEventListener("click", () => {
    const entry = history_[historyIndex];
    if (entry)
        showEntry(entry);
});
canvas.addEventListener("click", onCanvasClick);
viewport.addEventListener("scroll", repaint);
window.addEventListener("resize", () => relayout());

start();
