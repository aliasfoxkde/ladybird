# The WebAssembly build of Ladybird's engine.
#
# It compiles the libraries of the engine for wasm32-unknown-emscripten and links them into one
# module, which the page in Web/ loads. The build is separate from the build of the browser itself:
# the browser needs a window system, a network stack, and a display, none of which a page has.
#
# Configure it with Emscripten's CMake, for example:
#
#     emcmake cmake -S Meta/CMake/wasm -B Build/wasm \
#         -DCMAKE_BUILD_TYPE=Release \
#         -DVCPKG_TARGET_TRIPLELET=wasm32-emscripten \
#         -DVCPKG_MANIFEST_DIR=Meta/CMake/wasm
#
cmake_minimum_required(VERSION 3.25)

project(ladybird-wasm C CXX)

set(CMAKE_CXX_STANDARD 23)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

set(LADYBIRD_SOURCE_DIR "${CMAKE_CURRENT_LIST_DIR}/../../..")

# This project is not rooted at the root of the repository, so the Rust crates take their toolchain from there.
set(RUST_TOOLCHAIN_FILE "${LADYBIRD_SOURCE_DIR}/rust-toolchain.toml")

include("${LADYBIRD_SOURCE_DIR}/Meta/CMake/rust_crate.cmake")

# The Rust runtime of the engine is a set of crates, which build for the target of the build.
set(RUST_TARGET_TRIPLE "wasm32-unknown-emscripten" CACHE STRING "The Rust target the crates build for")
if (NOT RUST_TARGET_TRIPLE STREQUAL "wasm32-unknown-emscripten")
    message(FATAL_ERROR "The WebAssembly build builds the Rust crates for wasm32-unknown-emscripten, not for ${RUST_TARGET_TRIPLE}.")
endif()

include("${CMAKE_CURRENT_LIST_DIR}/glue.cmake")

# AK compiles the math functions of the LLVM libc, whose headers the vcpkg port llvm-libc installs.
find_path(LLVM_LIBC_INCLUDE_DIR NAMES llvm-libc/shared/math.h REQUIRED)

# The libraries of the engine link the allocator and the threads of the platform.
find_package(mimalloc CONFIG REQUIRED)
find_package(Threads REQUIRED)

# The dependencies the libraries of the engine link.
find_package(FastFloat CONFIG REQUIRED)
find_package(ICU 78.3 EXACT REQUIRED COMPONENTS data i18n uc)
find_package(simdutf CONFIG REQUIRED)
find_package(zmij CONFIG REQUIRED)

include_directories(${LADYBIRD_SOURCE_DIR})
include_directories(${LADYBIRD_SOURCE_DIR}/Libraries)
include_directories(${LADYBIRD_SOURCE_DIR}/Services)
include_directories(${CMAKE_BINARY_DIR})
include_directories(${CMAKE_BINARY_DIR}/Libraries)

# The libraries of the engine that a page can hold. The JavaScript runtime of the browser is not among
# them: its interpreter needs 64-bit registers and instructions, which a WebAssembly module in a browser
# does not have. See Documentation/WebAssemblyBuild.md.
add_subdirectory("${LADYBIRD_SOURCE_DIR}/AK" AK)
add_subdirectory("${LADYBIRD_SOURCE_DIR}/Libraries/LibTextCodec" LibTextCodec)

# The HTML parser of the engine, which the page runs to parse the documents it shows. The crate holds
# the DOM the parser builds into and the C API of it.
import_rust_crate(MANIFEST_PATH ../../../Libraries/LibWeb/Wasm/Rust/Cargo.toml CRATE_NAME libweb_wasm)

# The module the page loads. Its exports are the C API of main.cpp.
#
# emmalloc.cpp is the allocator that mimalloc uses on Emscripten, which the release of mimalloc that the repository
# builds does not have.
add_executable(ladybird-wasm main.cpp emmalloc.cpp)
target_link_libraries(ladybird-wasm PRIVATE LibTextCodec AK libweb_wasm)
add_dependencies(ladybird-wasm libweb_wasm-build)
target_include_directories(ladybird-wasm PRIVATE "${CMAKE_CURRENT_LIST_DIR}")

set(LADYBIRD_WASM_EXPORTS
    "_ladybird_wasm_version"
    "_ladybird_wasm_json_parse"
    "_ladybird_wasm_text_decode"
    "_ladybird_wasm_html_parse"
    "_ladybird_wasm_free"
    "_malloc"
    "_free"
)

string(REPLACE ";" "," LADYBIRD_WASM_EXPORTS_COMMA "${LADYBIRD_WASM_EXPORTS}")

target_link_options(ladybird-wasm PRIVATE
    "LINKER:--export=__wasm_call_ctors"
    "LINKER:--no-entry"
    "LINKER:--strip-debug"
    # The settings of Emscripten go to its compiler, which passes them on to the linker.
    "-sEXPORTED_FUNCTIONS=${LADYBIRD_WASM_EXPORTS_COMMA}"
    "-sALLOW_MEMORY_GROWTH=1"
    "-sMODULARIZE=1"
    "-sEXPORT_NAME=createLadybirdModule"
    # The module runs in a page, and in Node, which is where the acceptance check runs it.
    "-sENVIRONMENT=web,node"
    # The page reads the bytes the module returns, and writes the bytes it passes, in the memory of the
    # module. It needs the view of that memory for it.
    "-sEXPORTED_RUNTIME_METHODS=HEAPU8"
    "-sFILESYSTEM=0"
    "-sSTACK_SIZE=1048576"
    "--closure=0"
)

set_target_properties(ladybird-wasm PROPERTIES
    OUTPUT_NAME "ladybird-wasm"
    SUFFIX ".js"
    LINK_DEPENDS "${CMAKE_CURRENT_LIST_DIR}/main.cpp"
)

# The module and the page that loads it are copied next to each other, so that the page can load the
# module with a relative path.
add_custom_command(TARGET ladybird-wasm POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E copy_directory
        "${LADYBIRD_SOURCE_DIR}/Web"
        "$<TARGET_FILE_DIR:ladybird-wasm>"
    COMMENT "Copying the page next to the module"
)
