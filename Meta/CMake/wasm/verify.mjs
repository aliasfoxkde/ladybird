// Verifies that the module of the WebAssembly build loads, and that it evaluates JavaScript.
//
//     node Meta/CMake/wasm/verify.mjs <directory-with-the-module>
//
// The module is built for a browser, so it is loaded here the way a browser loads it: the script is
// run, and the module it defines is given the binary of the WebAssembly, so that it does not have
// to fetch it.

import { readFile } from "node:fs/promises";
import { resolve, dirname, join } from "node:path";
import { runInThisContext } from "node:vm";

const directory = resolve(process.argv[2] ?? "Build/wasm/site");
const script_path = join(directory, "ladybird-wasm.js");
const binary_path = join(directory, "ladybird-wasm.wasm");

const source = await readFile(script_path, "utf8");
runInThisContext(source, { filename: script_path });

if (typeof createLadybirdModule !== "function")
    throw new Error(`${script_path} does not define createLadybirdModule.`);

const wasmBinary = await readFile(binary_path);
const engine = await createLadybirdModule({ wasmBinary });

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function evaluate(code) {
    const bytes = encoder.encode(code + "\0");
    const pointer = engine._malloc(bytes.length);
    engine.HEAPU8.set(bytes, pointer);
    const result_pointer = engine.ladybird_wasm_eval_js(pointer);
    engine._free(pointer);

    let end = result_pointer;
    while (engine.HEAPU8[end] !== 0)
        ++end;
    const json = decoder.decode(engine.HEAPU8.subarray(result_pointer, end));
    engine.ladybird_wasm_free(result_pointer);
    return JSON.parse(json);
}

const cases = [
    ["1 + 1", { ok: true, value: "2" }],
    ["'Ladybird'.toUpperCase()", { ok: true, value: "LADYBIRD" }],
    ["[1, 2, 3].map(n => n * n).join(' ')", { ok: true, value: "1 4 9" }],
];

let failed = false;
for (const [code, expected] of cases) {
    const result = evaluate(code);
    const matches = result.ok === expected.ok && result.value === expected.value;
    console.log(`${matches ? "ok  " : "FAIL"} ${code} => ${JSON.stringify(result)}`);
    if (!matches)
        failed = true;
}

// An evaluation that throws has to report the error, and not crash the module.
const thrown = evaluate("throw new Error('boom')");
if (thrown.ok !== false || !thrown.error.includes("boom")) {
    console.log(`FAIL throw new Error('boom') => ${JSON.stringify(thrown)}`);
    failed = true;
} else {
    console.log(`ok   throw new Error('boom') => ${JSON.stringify(thrown)}`);
}

// The module keeps what it evaluated, so that the page can keep the state of the engine.
const state = evaluate("globalThis.counter = (globalThis.counter ?? 0) + 1; globalThis.counter");
if (state.value !== "1") {
    console.log(`FAIL the state of the engine was not kept => ${JSON.stringify(state)}`);
    failed = true;
}

if (failed) {
    console.error("The module did not pass the verification.");
    process.exit(1);
}

console.log("The module loads and evaluates JavaScript.");
