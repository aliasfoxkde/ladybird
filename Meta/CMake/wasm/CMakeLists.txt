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

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

set(LADYBIRD_SOURCE_DIR "${CMAKE_CURRENT_LIST_DIR}/../..")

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

include_directories(${LADYBIRD_SOURCE_DIR})
include_directories(${LADYBIRD_SOURCE_DIR}/Libraries)
include_directories(${LADYBIRD_SOURCE_DIR}/Services)
include_directories(${CMAKE_BINARY_DIR})
include_directories(${CMAKE_BINARY_DIR}/Libraries)

# The libraries of the engine. The browser itself adds many more to this list: the graphics, the
# networking, and the audio of the browser are not part of a page.
add_subdirectory("${LADYBIRD_SOURCE_DIR}/AK" ak)
add_subdirectory("${LADYBIRD_SOURCE_DIR}/Libraries/LibCore" LibCore)
add_subdirectory("${LADYBIRD_SOURCE_DIR}/Libraries/LibGC" LibGC)
add_subdirectory("${LADYBIRD_SOURCE_DIR}/Libraries/LibSyntax" LibSyntax)
add_subdirectory("${LADYBIRD_SOURCE_DIR}/Libraries/LibTextCodec" LibTextCodec)
add_subdirectory("${LADYBIRD_SOURCE_DIR}/Libraries/LibUnicode" LibUnicode)
add_subdirectory("${LADYBIRD_SOURCE_DIR}/Libraries/LibThreading" LibThreading)
add_subdirectory("${LADYBIRD_SOURCE_DIR}/Libraries/LibJS" LibJS)

# The module the page loads. Its exports are the C API of main.cpp.
add_executable(ladybird-wasm main.cpp)
target_link_libraries(ladybird-wasm PRIVATE LibJS LibJSHeaders LibGC LibCore LibUnicode LibTextCodec LibSyntax AK)
target_include_directories(ladybird-wasm PRIVATE "${CMAKE_CURRENT_LIST_DIR}")

set(LADYBIRD_WASM_EXPORTS
    "_ladybird_wasm_version"
    "_ladybird_wasm_eval_js"
    "_ladybird_wasm_free"
    "_malloc"
    "_free"
)

string(REPLACE ";" "," LADYBIRD_WASM_EXPORTS_COMMA "${LADYBIRD_WASM_EXPORTS}")

target_link_options(ladybird-wasm PRIVATE
    "LINKER:--export=__wasm_call_ctors"
    "LINKER:-sEXPORTED_FUNCTIONS=${LADYBIRD_WASM_EXPORTS_COMMA}"
    "LINKER:-sALLOW_MEMORY_GROWTH=1"
    "LINKER:-sMODULARIZE=1"
    "LINKER:-sEXPORT_NAME=createLadybirdModule"
    "LINKER:-sENVIRONMENT=web"
    "LINKER:-sFILESYSTEM=0"
    "LINKER:-sSTACK_SIZE=1048576"
    "LINKER:--closure=0"
    "LINKER:--no-entry"
    "LINKER:--strip-debug"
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
        "${CMAKE_CURRENT_LIST_DIR}/../../../Web"
        "$<TARGET_FILE_DIR:ladybird-wasm>"
    COMMENT "Copying the page next to the module"
)
