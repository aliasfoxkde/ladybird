// The page of the WebAssembly build of Ladybird's core libraries. It loads the module the build
// produces and calls its C API.

const status = document.getElementById("status");
const jsonSource = document.getElementById("json-source");
const jsonOutput = document.getElementById("json-output");
const jsonRun = document.getElementById("json-run");
const bytesSource = document.getElementById("bytes-source");
const bytesEncoding = document.getElementById("bytes-encoding");
const bytesOutput = document.getElementById("bytes-output");
const bytesRun = document.getElementById("bytes-run");

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let module_ = null;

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

// Calls a function of the module with the given arguments, and returns the JSON it returned. The
// addresses are freed afterwards, and the counts of bytes are not.
function call(name, arguments_, addresses) {
    const resultPointer = module_[`_${name}`](...arguments_);
    const result = JSON.parse(readString(resultPointer));
    module_._ladybird_wasm_free(resultPointer);
    for (const address of addresses)
        module_._free(address);
    return result;
}

// The text is a count of bytes, and a NUL-terminated string.
function parseJson(text) {
    const bytes = encoder.encode(text);
    const address = writeBytes(bytes);
    return call("ladybird_wasm_json_parse", [address, bytes.length], [address]);
}

// The bytes are a count of bytes, and the encoding is a NUL-terminated string.
function decodeText(bytes, encoding) {
    const address = writeBytes(bytes);
    const encodingAddress = writeBytes(encoder.encode(encoding));
    return call("ladybird_wasm_text_decode", [address, bytes.length, encodingAddress], [address, encodingAddress]);
}

function report(message, isError) {
    status.textContent = message;
    status.classList.toggle("error", Boolean(isError));
}

function show(element, result) {
    if (result.ok) {
        element.classList.remove("error");
        element.textContent = result.value;
    } else {
        element.classList.add("error");
        element.textContent = result.error;
    }
}

function onParseJson() {
    show(jsonOutput, parseJson(jsonSource.value));
}

function onDecodeText() {
    // The input is the bytes of the text, as hexadecimal, so that bytes which are not text may be
    // given as well.
    const text = bytesSource.value.replace(/[\s,]+/g, "");
    if (text.length % 2 !== 0) {
        bytesOutput.classList.add("error");
        bytesOutput.textContent = "The bytes must come in pairs, as hexadecimal digits.";
        return;
    }

    const bytes = new Uint8Array(text.length / 2);
    for (let i = 0; i < bytes.length; ++i) {
        const pair = text.slice(i * 2, i * 2 + 2);
        if (!/^[0-9a-fA-F]{2}$/.test(pair)) {
            bytesOutput.classList.add("error");
            bytesOutput.textContent = `"${pair}" is not a pair of hexadecimal digits.`;
            return;
        }
        bytes[i] = parseInt(pair, 16);
    }

    show(bytesOutput, decodeText(bytes, bytesEncoding.value));
}

async function main() {
    try {
        module_ = await createLadybirdModule();
    } catch (error) {
        report(`The module did not load: ${error}`, true);
        return;
    }

    report(readString(module_._ladybird_wasm_version()));
    jsonRun.disabled = false;
    bytesRun.disabled = false;

    jsonSource.value = '{"browser": "Ladybird", "wasm": true}';
    bytesSource.value = "48 00 69 00";
    bytesEncoding.value = "utf-16le";

    jsonRun.addEventListener("click", onParseJson);
    bytesRun.addEventListener("click", onDecodeText);
}

main();
