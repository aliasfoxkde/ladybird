// The page of the WebAssembly build of Ladybird's engine. It loads the module the build produces and
// calls its C API.

const status = document.getElementById("status");
const source = document.getElementById("source");
const output = document.getElementById("output");
const run = document.getElementById("run");

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let engine = null;

// Writes a string into the memory of the module, and returns the address of it.
function writeString(string) {
    const bytes = encoder.encode(string + "\0");
    const pointer = engine._malloc(bytes.length);
    engine.HEAPU8.set(bytes, pointer);
    return pointer;
}

// Reads the string at an address in the memory of the module.
function readString(pointer) {
    if (!pointer)
        return "";
    let end = pointer;
    while (engine.HEAPU8[end] !== 0)
        ++end;
    return decoder.decode(engine.HEAPU8.subarray(pointer, end));
}

function report(message, isError) {
    status.textContent = message;
    status.classList.toggle("error", Boolean(isError));
}

function evaluate(code) {
    const pointer = writeString(code);
    const resultPointer = engine.ladybird_wasm_eval_js(pointer);
    engine._free(pointer);
    const result = JSON.parse(readString(resultPointer));
    engine.ladybird_wasm_free(resultPointer);

    if (result.ok) {
        output.classList.remove("error");
        output.textContent = result.value;
    } else {
        output.classList.add("error");
        output.textContent = result.error;
    }
}

async function main() {
    try {
        engine = await createLadybirdModule();
    } catch (error) {
        report(`The engine did not load: ${error}`, true);
        return;
    }

    report(engine.ladybird_wasm_version());
    run.disabled = false;

    const samples = [
        "1 + 1",
        "[1, 2, 3].map(n => n * n).join(', ')",
        "'Ladybird'.toUpperCase()",
        "JSON.stringify({ engine: 'Ladybird', wasm: true })",
    ];
    let sample = 0;
    source.value = samples[sample];

    run.addEventListener("click", () => evaluate(source.value));
    source.addEventListener("keydown", event => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            evaluate(source.value);
        }
    });
    source.addEventListener("input", () => {
        sample = samples.indexOf(source.value);
    });
}

main();
