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

# The names the HTML parser of the engine knows, and the symbols that hold them.
#
# The parser tells the names of the elements and of the attributes apart by the identity of the fly
# string that holds them. The browser of the engine defines a symbol for every name it knows, and the
# parser reads those symbols. This build has no browser, so the symbols are written here, from the
# headers the browser reads them from.
function(ladybird_wasm_collect_known_names header macro prefix)
    file(READ "${header}" content)

    # The definition of the macro itself is not a name.
    string(REGEX REPLACE "#[ \t]*define[^\n]*\n" "" content "${content}")

    string(REGEX MATCHALL "${macro}\\([A-Za-z0-9_]+,[ \t]*\"[^\"]*\"" entries "${content}")

    set(definitions "")
    set(assignments "")
    set(index ${LADYBIRD_WASM_KNOWN_NAME_COUNT})
    foreach (entry IN LISTS entries)
        string(REGEX MATCH "${macro}\\(([A-Za-z0-9_]+),[ \t]*\"([^\"]*)\"" matched "${entry}")
        set(identifier "${CMAKE_MATCH_1}")
        set(name "${CMAKE_MATCH_2}")
        string(APPEND definitions "::FlatPtr ${prefix}_${identifier} = 0;\n")
        string(APPEND assignments "    s_known_names[${index}] = new AK::Utf16FlyString(AK::Utf16FlyString::from_utf8(\"${name}\"sv));\n")
        string(APPEND assignments "    ${prefix}_${identifier} = s_known_names[${index}]->raw_identity();\n")
        math(EXPR index "${index} + 1")
    endforeach()

    if (NOT definitions)
        message(FATAL_ERROR "The build found no names in ${header}.")
    endif()

    set(LADYBIRD_WASM_KNOWN_NAME_DEFINITIONS "${LADYBIRD_WASM_KNOWN_NAME_DEFINITIONS}${definitions}" PARENT_SCOPE)
    set(LADYBIRD_WASM_KNOWN_NAME_ASSIGNMENTS "${LADYBIRD_WASM_KNOWN_NAME_ASSIGNMENTS}${assignments}" PARENT_SCOPE)
    set(LADYBIRD_WASM_KNOWN_NAME_COUNT "${index}" PARENT_SCOPE)
endfunction()

set(LADYBIRD_WASM_KNOWN_NAME_DEFINITIONS "")
set(LADYBIRD_WASM_KNOWN_NAME_ASSIGNMENTS "")
set(LADYBIRD_WASM_KNOWN_NAME_COUNT 0)

ladybird_wasm_collect_known_names("${LADYBIRD_SOURCE_DIR}/Libraries/LibWeb/HTML/TagNames.h" "__ENUMERATE_HTML_TAG" "ladybird_html_tag_name")
ladybird_wasm_collect_known_names("${LADYBIRD_SOURCE_DIR}/Libraries/LibWeb/HTML/AttributeNames.h" "__ENUMERATE_HTML_ATTRIBUTE" "ladybird_html_attribute_name")
ladybird_wasm_collect_known_names("${LADYBIRD_SOURCE_DIR}/Libraries/LibWeb/SVG/TagNames.h" "__ENUMERATE_SVG_TAG" "ladybird_svg_tag_name")
ladybird_wasm_collect_known_names("${LADYBIRD_SOURCE_DIR}/Libraries/LibWeb/MathML/TagNames.h" "__ENUMERATE_MATHML_TAG" "ladybird_mathml_tag_name")

file(WRITE "${CMAKE_CURRENT_BINARY_DIR}/known_names.cpp"
"// Generated by the build of the WebAssembly module. Do not edit.
//
// The HTML parser of the engine tells the names of the elements and of the attributes apart by the
// identity of the fly string that holds them. The browser of the engine defines a symbol for every
// name it knows, and the parser reads those symbols. This build has no browser, so the symbols are
// defined here, and they hold the identity that AK's fly string table gives the name.

#include <AK/StringView.h>
#include <AK/Types.h>
#include <AK/Utf16FlyString.h>

using namespace AK;

extern \"C\" {

${LADYBIRD_WASM_KNOWN_NAME_DEFINITIONS}}

// The names the symbols above hold.
//
// The identity of a name is the address of the data that holds it, and that data is freed when the
// last reference to it goes. The names are therefore kept for as long as the module lives.
static AK::Utf16FlyString* s_known_names[${LADYBIRD_WASM_KNOWN_NAME_COUNT}];

// Fills the symbols above with the identity of the name they hold.
//
// The identities are read the first time a document is parsed, and not before, because the fly string
// table of AK has to be ready before it can hold a name.
extern \"C\" void ladybird_wasm_init_known_names()
{
    static bool initialized = false;
    if (initialized)
        return;
    initialized = true;

${LADYBIRD_WASM_KNOWN_NAME_ASSIGNMENTS}}
")

# The names of the elements and of the attributes are in the headers of the engine, so a change to
# them has to write the file above again.
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
    "${LADYBIRD_SOURCE_DIR}/Libraries/LibWeb/HTML/TagNames.h"
    "${LADYBIRD_SOURCE_DIR}/Libraries/LibWeb/HTML/AttributeNames.h"
    "${LADYBIRD_SOURCE_DIR}/Libraries/LibWeb/SVG/TagNames.h"
    "${LADYBIRD_SOURCE_DIR}/Libraries/LibWeb/MathML/TagNames.h"
)

# The module the page loads. Its exports are the C API of main.cpp.
#
# emmalloc.cpp is the allocator that mimalloc uses on Emscripten, which the release of mimalloc that the repository
# builds does not have.
add_executable(ladybird-wasm main.cpp emmalloc.cpp "${CMAKE_CURRENT_BINARY_DIR}/known_names.cpp")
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
