// Ladybird Web: a browser in the browser.
//
// The page loads the WebAssembly module of the engine, and uses the HTML parser of the engine in it to
// parse documents into the tree that the parser builds. The tree is shown as a document, and as the
// outline the inspector holds.

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";

const SAMPLE_DOCUMENT = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <title>Ladybird, in a browser</title>
</head>
<body>
    <h1>Ladybird, in a browser</h1>
    <p>This document was parsed by the HTML parser of the engine, compiled to WebAssembly. The tree
       below is the one the parser built, and it is not the tree the browser of this page built.</p>
    <h2>What the parser does</h2>
    <ul>
        <li>It inserts the elements a document leaves out, such as the <code>tbody</code> of a table.</li>
        <li>It closes the elements that are left open, such as the <code>p</code> of the paragraph above.</li>
        <li>It reads the character references, such as &amp;amp; and &amp;#x1f600;.</li>
    </ul>
    <h2>A table, without a body</h2>
    <table>
        <tr><td>one</td><td>two</td></tr>
        <tr><td>three</td><td>four</td></tr>
    </table>
    <p>An unclosed paragraph, and a stray end tag:
    <p>text of the second paragraph</p>
    </span>
    <!-- A comment, which the tree holds as well. -->
    <blockquote cite="https://ladybird.org">
        <p>A quote, with an entity in it: &lt;not a tag&gt;.</p>
    </blockquote>
</body>
</html>
`;

const addressForm = document.getElementById("address-form");
const addressInput = document.getElementById("address");
const backButton = document.getElementById("back");
const forwardButton = document.getElementById("forward");
const reloadButton = document.getElementById("reload");
const page = document.getElementById("page");
const pageMessage = document.getElementById("page-message");
const quirks = document.getElementById("quirks");
const nodeCount = document.getElementById("node-count");
const parseTime = document.getElementById("parse-time");
const errors = document.getElementById("errors");
const errorList = document.getElementById("error-list");
const tree = document.getElementById("tree");
const source = document.getElementById("source");
const status = document.getElementById("status");

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let module_ = null;

// The documents that were loaded, and where in them the browser is.
const history_ = [];
let historyIndex = -1;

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

// Shows the tree of a parse.
function showParse(result, elapsed, documentText) {
    page.replaceChildren(renderNode(result.document));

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

// Parses a document and shows it, and records it in the history of the browser.
function load(text, name) {
    const start = performance.now();
    const result = parseHtml(text);
    const elapsed = performance.now() - start;

    if (!result.ok) {
        showMessage(`The parser failed: ${result.error}`, true);
        return;
    }

    showParse(result, elapsed, text);
    showMessage("");
    report(`Parsed ${name}`);

    history_.splice(historyIndex + 1);
    history_.push({ text, name });
    historyIndex = history_.length - 1;
    updateNavigation();
}

function updateNavigation() {
    backButton.disabled = historyIndex <= 0;
    forwardButton.disabled = historyIndex >= history_.length - 1;
}

// Whether a string is the address of a document.
function isAddress(value) {
    return /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//") || value.startsWith("/");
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

    showMessage(`Loading ${url.href}…`);
    let text;
    try {
        const response = await fetch(url.href);
        if (!response.ok) {
            showMessage(`The server answered ${response.status} ${response.statusText}.`, true);
            return;
        }
        text = await response.text();
    } catch (error) {
        showMessage(`The document could not be fetched: ${error.message}. A page may only fetch a document
            that allows it, which is what the same-origin policy decides.`, true);
        return;
    }

    addressInput.value = url.href;
    load(text, url.href);
}

function onSubmit(event) {
    event.preventDefault();
    const value = addressInput.value.trim();
    if (!value)
        return;
    if (value.startsWith("<"))
        load(value, "the document in the address bar");
    else
        loadAddress(value);
}

function goBack() {
    if (historyIndex <= 0)
        return;
    --historyIndex;
    const entry = history_[historyIndex];
    addressInput.value = entry.name;
    load(entry.text, entry.name);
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
    load(entry.text, entry.name);
    history_.pop();
    historyIndex = history_.length - 1;
    updateNavigation();
}

async function main() {
    try {
        module_ = await createLadybirdModule();
    } catch (error) {
        report(`The module did not load: ${error}`, true);
        showMessage("The module of the engine did not load, so there is nothing to show.", true);
        return;
    }

    report(`Ladybird ${readString(module_._ladybird_wasm_version())}`);

    addressForm.addEventListener("submit", onSubmit);
    backButton.addEventListener("click", goBack);
    forwardButton.addEventListener("click", goForward);
    reloadButton.addEventListener("click", () => {
        if (historyIndex >= 0)
            load(history_[historyIndex].text, history_[historyIndex].name);
    });

    addressInput.value = "the sample document";
    load(SAMPLE_DOCUMENT, "the sample document");
}

main();
