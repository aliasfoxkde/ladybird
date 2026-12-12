#!/usr/bin/env bash
#
# Packages the WebAssembly build of the engine into the directory the page is served from.
#
#     Meta/CMake/wasm/package.sh <build-directory> <output-directory>
#
# It makes the module as small as it can be: the optimizer of the WebAssembly binary runs over the
# module, the JavaScript of the page is minified, and a compressed copy of each file is written next
# to it. A server that serves the compressed copy saves the browser the work of decompressing it.

set -euo pipefail

build_dir=$(readlink -f "${1:?the build directory of the WebAssembly build}")
output_dir=$(readlink -f "${2:?the directory to write the page to}")
source_dir=$(readlink -f "$(dirname "${BASH_SOURCE[0]}")/../../../Web")

if [[ ! -f "${build_dir}/ladybird-wasm.wasm" ]]; then
    echo "There is no module in ${build_dir}. Build the WebAssembly build first." >&2
    exit 1
fi

mkdir -p "${output_dir}"
cp "${build_dir}/ladybird-wasm.js" "${output_dir}/"
cp "${build_dir}/ladybird-wasm.wasm" "${output_dir}/"

# The page, and the modules of the engine of the page, which are in the engine/ directory of it.
cp -r "${source_dir}/." "${output_dir}/"

# The optimizer of the WebAssembly binary. It shrinks the module and takes the names and the
# locations of the functions and the sources out of it.
#
# The features the module uses are named, because the optimizer rejects a module that uses a feature
# it does not know to be allowed.
if command -v wasm-opt > /dev/null 2>&1; then
    wasm-opt "${output_dir}/ladybird-wasm.wasm" \
        -Oz \
        --strip-debug \
        --strip-producers \
        --strip-target-features \
        --vacuum \
        --enable-bulk-memory \
        --enable-exception-handling \
        --enable-nontrapping-float-to-int \
        --enable-sign-ext \
        --enable-mutable-globals \
        --enable-multivalue \
        --enable-reference-types \
        -o "${output_dir}/ladybird-wasm.wasm"
    echo "Optimized the module."
else
    echo "wasm-opt is not installed. The module is not optimized." >&2
fi

# The minifier of the JavaScript. It minifies the script of the page, and the loader of the module.
#
# The names at the top level are left alone, because the page calls createLadybirdModule(), which the
# loader exports under that name.
if command -v terser > /dev/null 2>&1; then
    # The script of the page is a module, so it is minified as one. The names it exports are the names
    # the other modules import, so they are left alone.
    terser "${output_dir}/app.js" --module --compress --mangle --output "${output_dir}/app.js"
    for file in "${output_dir}"/engine/*.js; do
        terser "${file}" --module --compress --output "${file}"
    done
    terser "${output_dir}/ladybird-wasm.js" --compress --mangle --output "${output_dir}/ladybird-wasm.js"
    echo "Minified the scripts."
else
    echo "terser is not installed. The scripts are not minified." >&2
fi

# The compressed copies of the files. A server that is configured to serve them picks the copy that
# matches what the browser says it understands.
for file in "${output_dir}"/* "${output_dir}"/engine/*; do
    case "${file}" in
    *.gz | *.br) continue ;;
    esac
    [[ -f "${file}" ]] || continue
    gzip -9 -k -f "${file}"
    if command -v brotli > /dev/null 2>&1; then
        brotli -f -k -q 11 "${file}"
    fi
done

ls -l "${output_dir}"
