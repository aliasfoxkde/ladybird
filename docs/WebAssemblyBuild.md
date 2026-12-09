# The WebAssembly build

Ladybird's engine can be compiled to WebAssembly, and run inside a page. This is what the build in
`Meta/CMake/wasm` does.

## What it is, and what it is not

The module of the build is the engine of the browser: its JavaScript runtime, its garbage collector,
its strings, and its Unicode support. It is **not** the browser. The browser is the program that
puts a window, an address bar, a network stack, and a compositor around the engine, and none of
those exist in a page.

So the page that the build publishes is a console for the engine: it evaluates JavaScript in
Ladybird's runtime, in the browser, with nothing else around it.

The parts of the engine that a page has no use for — the networking, the graphics, the audio, the
media — are not part of the build. The libraries it compiles are:

| Library        | What it holds                                      |
|----------------|----------------------------------------------------|
| `AK`           | The containers, the strings, and the formatting     |
| `LibCore`      | The event loop, the files, and the timers           |
| `LibGC`        | The collector                                      |
| `LibJS`        | The JavaScript runtime, which is mostly Rust        |
| `LibUnicode`   | The Unicode support, which is ICU                   |
| `LibSyntax`    | The parsing of the syntaxes of the languages        |
| `LibTextCodec` | The encodings of the text                           |

## Building it

The build needs the Emscripten SDK, vcpkg, and a Rust toolchain with the `wasm32-unknown-emscripten`
target:

```sh
git clone --depth 1 https://github.com/emscripten-core/emsdk.git /opt/emsdk
/opt/emsdk/emsdk install latest
/opt/emsdk/emsdk activate latest

git clone https://github.com/microsoft/vcpkg.git /opt/vcpkg
/opt/vcpkg/bootstrap-vcpkg.sh -disableMetrics

rustup target add wasm32-unknown-emscripten
```

Then, with `EMSDK` and `VCPKG_ROOT` in the environment:

```sh
cmake -S Meta/CMake/wasm -B Build/wasm \
    -DCMAKE_TOOLCHAIN_FILE="$PWD/Meta/CMake/wasm/emscripten.toolchain.cmake" \
    -DCMAKE_BUILD_TYPE=Release \
    -DVCPKG_TARGET_TRIPLELET=wasm32-emscripten \
    -DVCPKG_MANIFEST_DIR="$PWD/Meta/CMake/wasm"

cmake --build Build/wasm --parallel
```

The dependencies of the build are the ones of `Meta/CMake/wasm/vcpkg.json`. ICU is the largest of
them, and it takes the longest to build.

## Running it

The module is `Build/wasm/ladybird-wasm.js`, with the binary of the WebAssembly next to it in
`Build/wasm/ladybird-wasm.wasm`. A page loads it, and calls its C API:

```js
const engine = await createLadybirdModule();
const result = engine.ladybird_wasm_eval_js("1 + 1"); // a JSON string
```

The script `Meta/CMake/wasm/verify.mjs` checks that the module loads and that it evaluates
JavaScript:

```sh
node Meta/CMake/wasm/verify.mjs Build/wasm
```

## Publishing it

`Meta/CMake/wasm/package.sh` writes the page into a directory, making the module as small as it can
be: the optimizer of the WebAssembly binary runs over the module, the script of the page is minified,
and a compressed copy of each file is written next to it.

```sh
Meta/CMake/wasm/package.sh Build/wasm Build/wasm/site
```

`Meta/CMake/wasm/deploy.sh` publishes that directory to the GitHub Pages of the repository, from the
`gh-pages` branch.

The workflow `.github/workflows/web-wasm.yml` does both, and publishes the page to the Pages of the
repository.

## The limits of the build

- **No threads.** GitHub Pages cannot send the headers that a browser needs to share memory between
  threads, so the module is built without threads. Ladybird's engine uses them for the work that
  does not belong on the thread of the page.
- **No network.** The engine has no sockets. A page that wants to load something loads it with
  `fetch`, and hands the bytes to the engine.
- **No rendering.** The engine does not draw. What it computes, the page draws, with the tools of
  the browser.
