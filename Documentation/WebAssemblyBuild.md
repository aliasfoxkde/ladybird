# The WebAssembly build

Ladybird's core libraries can be compiled to WebAssembly, and run inside a page. This is what the
build in `Meta/CMake/wasm` does.

## What it is, and what it is not

The module of the build holds Ladybird's own libraries: its strings, its containers, its JSON
parser, its text codecs. It is **not** the browser, and it is **not** the JavaScript runtime of the
browser either.

The JavaScript runtime cannot be compiled to WebAssembly for a browser, because it needs 64-bit
registers and instructions:

- `Libraries/LibJS/Rust/build.rs` asserts that the pointer width of the target is 64, and fails
  the build otherwise.
- `Libraries/LibJS/Flap/src/lib.rs` has backends for `x86_64` and `aarch64` only.
- The values of the runtime are NaN-boxed `u64`, which needs a 64-bit register to move.
- There is no WebAssembly target with a 64-bit register in a browser, and Rust has no `wasm64`
  target at all. (`wasm32-unknown-emscripten` is a 32-bit target.)

So the page that the build publishes is a small demonstration of Ladybird's libraries in a browser:
it parses JSON with Ladybird's parser, and decodes text with Ladybird's text codecs.

The libraries it compiles are:

| Library        | What it holds                                      |
|----------------|----------------------------------------------------|
| `AK`           | The containers, the strings, and the formatting     |
| `LibTextCodec` | The encodings of the text                           |

The other libraries of the engine — `LibCore`, `LibGC`, `LibJS`, `LibUnicode`, `LibSyntax` — are
not part of the build. `LibGC` and `LibJS` are Rust, and `LibJS` cannot be built for a browser at
all, as above.

## The C API of the module

The module exports a small C API, which `Meta/CMake/wasm/main.cpp` holds:

| Function                        | What it does                                  |
|---------------------------------|-----------------------------------------------|
| `ladybird_wasm_version()`       | The name of the module                         |
| `ladybird_wasm_json_parse(text, length)` | Parses JSON, and returns it as a JSON string |
| `ladybird_wasm_text_decode(text, length, encoding)` | Decodes text into UTF-8 |
| `ladybird_wasm_free(pointer)`   | Frees a string the module returned            |

Every function that returns a string returns it as a JSON object with an `ok` member. A successful
call has a `value` member, which is the result. A failed one has an `error` member, which is the
message of the error.

The bytes are counted, and not NUL-terminated, because the bytes of a text encoding may hold a NUL.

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
const module = await createLadybirdModule();
const pointer = module._ladybird_wasm_json_parse(textPointer, textLength); // a JSON string
```

The script `Meta/CMake/wasm/verify.mjs` checks that the module loads, and that the functions the
page calls work:

```sh
node Meta/CMake/wasm/verify.mjs Build/wasm
```

## Publishing it

`Meta/CMake/wasm/package.sh` writes the page into a directory, making the module as small as it can
be: the optimizer of the WebAssembly binary runs over the module, the scripts are minified, and a
compressed copy of each file is written next to it.

```sh
Meta/CMake/wasm/package.sh Build/wasm Build/wasm/site
```

`Meta/CMake/wasm/deploy.sh` publishes that directory to the GitHub Pages of the repository, from the
`gh-pages` branch.

The workflow `.github/workflows/web-wasm.yml` builds the module, and uploads the page as an
artifact.

## The limits of the build

- **No threads.** GitHub Pages cannot send the headers that a browser needs to share memory between
  threads, so the module is built without threads.
- **No network.** The module has no sockets. A page that wants to load something loads it with
  `fetch`, and hands the bytes to the module.
- **No rendering.** The module does not draw. What it computes, the page draws, with the tools of
  the browser.
- **32-bit pointers.** `wasm32-unknown-emscripten` has 32-bit pointers, so the libraries are built
  with the changes that 32-bit pointers need: a `f16` type of their own, a source of randomness
  from `getentropy()`, and no thread names.
