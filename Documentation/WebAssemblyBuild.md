# The WebAssembly build

Ladybird's core libraries, and its HTML parser, can be compiled to WebAssembly, and run inside a
page. This is what the build in `Meta/CMake/wasm` does. The page it publishes is a browser: it loads
a document, parses it with the HTML parser of the engine, lays it out with its own CSS engine, and
paints it on a canvas. The tree the parser built is shown beside it, in the inspector.

## What it is, and what it is not

The module of the build holds Ladybird's own libraries: its strings, its containers, its JSON
parser, its text codecs, and the HTML tokenizer and tree builder of the engine. The page in `Web/`
is the browser around it.

The engine's own CSS engine, and its layout engine, are **not** in this build either, and cannot
be, for the same reason: they are Rust inside the `libweb_rust` crate, which is hosted by the
`LibWeb` and `LibGC` of the engine, and the DOM of the engine is held in `GC::Cell` objects of
C++. The page therefore has a CSS engine of its own, in `Web/engine/`, which lays the tree the
parser built out and paints it.

The JavaScript runtime of the browser is **not** in this build, and cannot be. It needs 64-bit
registers and instructions:

- `Libraries/LibJS/Rust/build.rs` asserts that the pointer width of the target is 64, and fails
  the build otherwise.
- `Libraries/LibJS/Flap/src/lib.rs` has backends for `x86_64` and `aarch64` only. The bytecode of
  the runtime is turned into native code by `flapc`, ahead of time.
- The values of the runtime are NaN-boxed `u64`, which needs a 64-bit register to move.
- There is no WebAssembly target with a 64-bit register in a browser, and Rust has no `wasm64`
  target at all. (`wasm32-unknown-emscripten` is a 32-bit target.)

So the page parses HTML, lays the document out, and paints it, and it does not run the scripts of
a document.

The libraries it compiles are:

| Library        | What it holds                                      |
|----------------|----------------------------------------------------|
| `AK`           | The containers, the strings, and the formatting     |
| `LibTextCodec` | The encodings of the text                           |
| `libweb_html_tokenizer` | The HTML tokenizer and the HTML tree builder |

The other libraries of the engine — `LibCore`, `LibGC`, `LibJS`, `LibUnicode`, `LibSyntax` — are
not part of the build. `LibGC` and `LibJS` are Rust, and `LibJS` cannot be built for a browser at
all, as above.

## The HTML parser in the build

The HTML parser of the engine is written in Rust, in `Libraries/LibWeb/HTML/Parser/Rust`. It
depends on `AK` alone, so it compiles for a browser, and it is the same code that the browser of
Ladybird runs.

The parser is written against a host: it calls back into a `TreeHost`, a table of function
pointers, which builds the DOM. The crate `libweb_wasm` supplies a small host of its own, in
`Libraries/LibWeb/Wasm/Rust/src/dom.rs`, which builds a tree of nodes and remembers the quirks mode
and the parse errors of the document.

The crate exports one C function:

```c
char const* ladybird_wasm_parse_html(uint8_t const* html, size_t length, size_t* out_length);
```

It parses the bytes as UTF-8, and returns the JSON of the tree, with the length of it written to
`out_length`. The JSON of a parse holds the quirks mode of the document, the parse errors, and the
tree, which is a set of nodes with their names, their namespaces, their attributes, and their
children.

The tree builder stops when the host has to do something before it can go on, such as running a
script or looking at the encoding of a document. The host of this build does neither, so every stop
is resumed at once.

### The names the parser knows

The parser tells the names of the elements and of the attributes apart by the identity of the fly
string that holds them, and not by their text. The browser of the engine defines a symbol for every
name it knows, such as `ladybird_html_tag_name_html`, which holds that identity, and the parser
reads those symbols. This build has no browser, so the symbols are written by the build itself:
`Meta/CMake/wasm/CMakeLists.txt` reads the headers of the engine that hold the names, which are
`Libraries/LibWeb/HTML/TagNames.h`, `Libraries/LibWeb/HTML/AttributeNames.h`,
`Libraries/LibWeb/SVG/TagNames.h` and `Libraries/LibWeb/MathML/TagNames.h`, and writes a C++ file
that defines the symbols.

The identities are the ones AK's fly string table gives the names, because both the C++ of the
module and the Rust of the parser ask the same table for them. They are filled in the first time a
document is parsed, and not before, because the table has to be ready before it can hold a name.

## The C API of the module

The module exports a small C API, which `Meta/CMake/wasm/main.cpp` holds:

| Function                        | What it does                                  |
|---------------------------------|-----------------------------------------------|
| `ladybird_wasm_version()`       | The name of the module                         |
| `ladybird_wasm_json_parse(text, length)` | Parses JSON, and returns it as a JSON string |
| `ladybird_wasm_text_decode(text, length, encoding)` | Decodes text into UTF-8 |
| `ladybird_wasm_html_parse(text, length)` | Parses HTML, and returns the tree as JSON |
| `ladybird_wasm_free(pointer)`   | Frees a string the module returned            |

Every function that returns a string returns it as a JSON object with an `ok` member. A successful
call has a `value` member, which is the result. A failed one has an `error` member, which is the
message of the error. The parse of HTML is the exception: it returns the tree itself, with an
`ok` member, a `quirks_mode` member, and a `parse_errors` member.

The bytes are counted, and not NUL-terminated, because the bytes of a text encoding may hold a NUL.

The strings that the Rust part returns are in the buffer of the module, which the next call
overwrites. The C API copies them into memory of the C allocator, which `ladybird_wasm_free()`
frees. A Rust static library and the C library of Emscripten do not share an allocator.

## The page

The page is in `Web/`:

| File           | What it holds                                     |
|----------------|---------------------------------------------------|
| `index.html`   | The chrome of the browser, the viewport, and the inspector |
| `app.js`       | Loads the module, parses documents, lays them out, and paints them |
| `style.css`    | The look of the page                              |
| `engine/css.js`   | The parser of the stylesheets                 |
| `engine/style.js` | The cascade, and the computed style of every element |
| `engine/layout.js`| The box tree: the flow, the inline formatting, the tables |
| `engine/paint.js` | The painter, which draws the box tree on a canvas |

The address bar takes an address, which the page fetches, or HTML, which it parses as it is. The
document is drawn on a canvas of the page, from the tree the parser of the engine built, so that
the tree that is on the screen is the tree of the engine, and not the tree the browser of the
page built for itself.

The tree of the engine is turned into a DOM of the page, which the engine of the page works on. It
is a detached tree: it is not put into the page itself, because the page draws it, and the
elements of the browser of the page would draw it a second time.

### The engine of the page

The four modules of `Web/engine/` are plain ES modules, and there is no build step for them: the
page loads them as they are, and the minifier of `Meta/CMake/wasm/package.sh` minifies them in
place.

`css.js` parses a stylesheet into rules. It is a scanner, and it never throws: a rule it cannot
read is skipped, and a declaration it cannot read is dropped. `@media` rules are flattened, and
their media queries are not evaluated.

`style.js` holds the cascade. It has the stylesheet of the user agent of the page, the stylesheets
of the document, the styles of the elements, and the attributes of the elements, and it computes the
style of every element. The shorthands are expanded when a declaration is read, so that a
declaration of `margin` sets the four margins, and a declaration of `border` sets the widths, the
styles, and the colors of the four sides.

`layout.js` lays the tree out. It builds the box tree: the box model, the block flow with the
collapsing of the margins, the inline formatting with the breaking of the lines and the baselines,
the tables, the lists and their markers, the replaced elements, the positioned elements, and the
floats. It does not do flexbox, grid, transforms, animations, or columns.

`paint.js` paints the box tree. It draws the background, the borders, the text, the markers of the
lists, the replaced elements, and the shadows of the boxes, in the order of the tree. It does not do
gradients, and it does not clip the overflow.

### A document the page may not read

The module of the build has no sockets, so the page fetches a document with `fetch`, and the policy
of the same origin decides which documents it may read. A document it may not read is shown in a
frame of the browser of the host, and the page says so.

The inspector beside the document holds the quirks mode of the document, the count of its nodes,
the time the parse took, the errors of the parser, the outline of the tree, and the source of the
document.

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
page calls work. It parses a document, and checks the tree that came out of it:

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

- **No JavaScript.** A document is parsed, and drawn, but its scripts do not run. The runtime of the
  engine cannot be built for a browser, as above.
- **No threads.** GitHub Pages cannot send the headers that a browser needs to share memory between
  threads, so the module is built without threads.
- **No network.** The module has no sockets. A page that wants to load something loads it with
  `fetch`, and hands the bytes to the module. The same-origin policy decides which documents the
  page may fetch.
- **No rendering in the module.** The module does not draw. The CSS engine and the layout engine
  of the page lay the document out, and the page draws it, with the tools of the browser.
- **32-bit pointers.** `wasm32-unknown-emscripten` has 32-bit pointers, so the libraries are built
  with the changes that 32-bit pointers need: a `f16` type of their own, a source of randomness
  from `getentropy()`, and no thread names.
