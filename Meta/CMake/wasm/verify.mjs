// The acceptance check of the WebAssembly module.
//
//     node Meta/CMake/wasm/verify.mjs <directory-with-the-module>
//
// It loads the module the way the page does, and checks that the functions the page calls work.

import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const directory = resolve(process.argv[2] ?? 'Build/wasm');

const require = createRequire(import.meta.url);
const createModule = require(join(directory, 'ladybird-wasm.js'));
const wasmBinary = await readFile(join(directory, 'ladybird-wasm.wasm'));
const module = await createModule({ wasmBinary });

const encoder = new TextEncoder();

// Writes the bytes into the memory of the module, and returns the address of them.
function writeBytes(bytes) {
    const pointer = module._malloc(bytes.length + 1);
    module.HEAPU8.set(bytes, pointer);
    module.HEAPU8[pointer + bytes.length] = 0;
    return pointer;
}

// Reads the string at an address in the memory of the module.
function readString(pointer) {
    if (!pointer)
        throw new Error('the module returned no string');
    const bytes = module.HEAPU8;
    let end = pointer;
    while (bytes[end] !== 0)
        end += 1;
    return new TextDecoder().decode(bytes.subarray(pointer, end));
}

// Calls a function of the module, and returns the JSON it returned. The addresses are freed
// afterwards, and the counts of bytes are not.
function call(name, arguments_, addresses) {
    const resultPointer = module[`_${name}`](...arguments_);
    const result = JSON.parse(readString(resultPointer));
    module._ladybird_wasm_free(resultPointer);
    for (const address of addresses)
        module._free(address);
    return result;
}

let failures = 0;

function check(description, condition, detail) {
    if (condition) {
        console.log(`ok - ${description}`);
    } else {
        failures += 1;
        console.error(`not ok - ${description}${detail ? `: ${detail}` : ''}`);
    }
}

const version = readString(module._ladybird_wasm_version());
check('the module has a version', version.length > 0, version);
check('the version is Ladybird’s', version.includes('Ladybird'), version);

// The text is a count of bytes, and a NUL-terminated string.
function parseJson(text) {
    const bytes = encoder.encode(text);
    const address = writeBytes(bytes);
    return call('ladybird_wasm_json_parse', [address, bytes.length], [address]);
}

// The bytes are a count of bytes, and the encoding is a NUL-terminated string.
function decodeText(bytes, encoding) {
    const address = writeBytes(bytes);
    const encodingAddress = writeBytes(encoder.encode(encoding));
    return call('ladybird_wasm_text_decode', [address, bytes.length, encodingAddress], [address, encodingAddress]);
}

const json = parseJson('{"a":1,"b":[true,null,2.5],"c":{"d":"e"}}');
check('the module parses JSON', json.ok === true, JSON.stringify(json));
check('the parsed JSON keeps its members', json.value.includes('"a"') && json.value.includes('2.5'), json.value);

const badJson = parseJson('not json at all');
check('the module rejects JSON that is not JSON', badJson.ok === false, JSON.stringify(badJson));
check('the rejection has a message', typeof badJson.error === 'string' && badJson.error.length > 0, JSON.stringify(badJson));

// The bytes of "Hi" in UTF-16LE.
const decoded = decodeText(new Uint8Array([0x48, 0x00, 0x69, 0x00]), 'utf-16le');
check('the module decodes text', decoded.ok === true, JSON.stringify(decoded));
check('the decoded text is right', decoded.value === 'Hi', JSON.stringify(decoded));

// The byte 0xE9 is "é" in ISO-8859-1.
const decodedLatin1 = decodeText(new Uint8Array([0x48, 0xE9, 0x69]), 'iso-8859-1');
check('the module decodes single-byte text', decodedLatin1.ok === true, JSON.stringify(decodedLatin1));
check('the decoded single-byte text is right', decodedLatin1.value === 'Héi', JSON.stringify(decodedLatin1));

const unknown = decodeText(encoder.encode('Hi'), 'no-such-encoding');
check('the module rejects an encoding it does not have', unknown.ok === false, JSON.stringify(unknown));

// The HTML is a count of bytes.
function parseHtml(text) {
    const bytes = encoder.encode(text);
    const address = writeBytes(bytes);
    return call('ladybird_wasm_html_parse', [address, bytes.length], [address]);
}

// The names of the elements of a tree, and the text of its text nodes.
function walk(node, names, texts) {
    if (node.type === 'element')
        names.push(node.name);
    if (node.type === 'text')
        texts.push(node.text);
    for (const child of node.children)
        walk(child, names, texts);
}

const html = parseHtml('<!DOCTYPE html><html><head><title>A title</title></head><body><p>one<p>two<table><tr><td>cell</table></body></html>');
check('the module parses HTML', html.ok === true, JSON.stringify(html).slice(0, 200));
check('the document has no quirks', html.quirks_mode === 'no', html.quirks_mode);

const names = [];
const texts = [];
walk(html.document, names, texts);
check('the tree holds the elements of the document', names.includes('html') && names.includes('head') && names.includes('body'), names.join(','));
check('the tree holds the title of the document', texts.some(text => text.includes('A title')), texts.join('|'));
check('the parser closes the paragraphs of the document', texts.includes('one') && texts.includes('two'), texts.join('|'));
check('the parser adds the body of the table', names.includes('tbody'), names.join(','));

const empty = parseHtml('');
check('the module parses an empty document', empty.ok === true, JSON.stringify(empty).slice(0, 200));

// The page of the build, and the modules of its engine. The page is checked here, because the
// module alone is not the build: the page is what runs it.
const pageFiles = ['index.html', 'app.js', 'style.css', 'engine/css.js', 'engine/style.js', 'engine/layout.js', 'engine/paint.js'];
for (const file of pageFiles) {
    let present = false;
    try {
        present = (await stat(join(directory, file))).isFile();
    } catch {
        present = false;
    }
    check(`the page holds ${file}`, present);
}

// The modules of the engine of the page are loaded the way the browser loads them.
async function loadModule(name) {
    return await import(pathToFileURL(join(directory, 'engine', name)).href);
}

const css = await loadModule('css.js');
check('the engine of the page parses a stylesheet', typeof css.parseStylesheet === 'function');

const rules = css.parseStylesheet('p { color: red; } .x { margin: 1em } @media print { p { color: blue } }');
check('the parser of the stylesheets reads the rules of a sheet', Array.isArray(rules.rules) && rules.rules.length >= 2, JSON.stringify(rules).slice(0, 200));

const style = await loadModule('style.js');
check('the engine of the page computes styles', typeof style.computeStyles === 'function');
check('the engine of the page has the stylesheet of the user agent', typeof style.USER_AGENT_STYLESHEET === 'string');

const layout = await loadModule('layout.js');
check('the engine of the page lays a document out', typeof layout.layoutDocument === 'function');

const paint = await loadModule('paint.js');
check('the engine of the page paints a document', typeof paint.paint === 'function');
check('the engine of the page finds the links of a document', typeof paint.collectLinks === 'function');

if (failures > 0) {
    console.error(`${failures} check(s) failed.`);
    process.exit(1);
}
console.log('All checks passed.');
