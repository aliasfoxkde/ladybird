# The helpers of Ladybird's build system that the WebAssembly build uses.
#
# Ladybird's libraries carry their own CMakeLists, which call the helpers of Meta/CMake/targets.cmake.
# Those helpers also install the libraries, package them, and generate debug information, none of which
# the WebAssembly build does: it links one module and ships it to a page. This file provides the subset
# of them the libraries need, and leaves out the rest.

# ladybird_lib(name fs_name [EXPLICIT_SYMBOL_EXPORT] [TYPE type])
#
# The library of the sources the CMakeLists of the library set. The WebAssembly build links every
# library statically into one module, so there is no shared library to give a version to.
function(ladybird_lib name fs_name)
    cmake_parse_arguments(PARSE_ARGV 2 LADYBIRD_LIB "EXPLICIT_SYMBOL_EXPORT" "TYPE" "")
    if (NOT LADYBIRD_LIB_TYPE)
        set(LADYBIRD_LIB_TYPE STATIC)
    endif()

    add_library(${name} ${LADYBIRD_LIB_TYPE} ${SOURCES} ${GENERATED_SOURCES})
    target_link_libraries(${name} PRIVATE ${LIBS})
    target_include_directories(${name} PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}")
    set_target_properties(${name} PROPERTIES POSITION_INDEPENDENT_CODE ON)

    ladybird_library_setup(${name})

    if (LADYBIRD_LIB_EXPLICIT_SYMBOL_EXPORT)
        ladybird_generate_export_header(${name} ${fs_name})
    endif()
endfunction()

# What the objects of every library are compiled and linked with.
function(ladybird_library_setup name)
    if (NOT "${name}" STREQUAL "AK")
        target_link_libraries(${name} PRIVATE AK)
    endif()
endfunction()

# The export header of a library, whose macros name the symbols the library exports.
function(ladybird_generate_export_header name fs_name)
    cmake_parse_arguments(PARSE_ARGV 2 EXPORT_HEADER "" "BASE_NAME" "")
    include(GenerateExportHeader)
    string(TOUPPER ${fs_name} fs_name_upper)
    set(base_name "")
    if (EXPORT_HEADER_BASE_NAME)
        set(base_name BASE_NAME ${EXPORT_HEADER_BASE_NAME})
    endif()
    generate_export_header(${name} ${base_name} EXPORT_MACRO_NAME ${fs_name_upper}_API EXPORT_FILE_NAME "Export.h")
endfunction()

# The WebAssembly build installs nothing.
function(ladybird_install_library_headers name library)
endfunction()

function(add_lagom_library_install_rules)
endfunction()

function(ladybird_delay_load)
endfunction()

# The unit tests of the Rust crates are the crates' own, and the WebAssembly build runs none of them.
function(test_rust_crate)
endfunction()

# The clang plugin that checks the code of the libraries is a host tool, and the WebAssembly build
# compiles with Emscripten's Clang, which cannot load it.
add_library(GenericClangPlugin INTERFACE)
add_library(JSClangPlugin INTERFACE)
