# The toolchain file of the WebAssembly build.
#
# It gives CMake Emscripten's compiler, and vcpkg's dependencies for the wasm32-emscripten
# triplet. Emscripten's own toolchain file comes first, so that the compilers are set before vcpkg
# looks for them.
#
# The environment needs EMSDK, which points at the Emscripten SDK, and VCPKG_ROOT, which points at
# the checkout of vcpkg.

if (NOT DEFINED ENV{EMSDK})
    message(FATAL_ERROR "The WebAssembly build needs EMSDK to point at the Emscripten SDK.")
endif()
if (NOT DEFINED ENV{VCPKG_ROOT})
    message(FATAL_ERROR "The WebAssembly build needs VCPKG_ROOT to point at the checkout of vcpkg.")
endif()

include("$ENV{EMSDK}/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake")

# vcpkg reads these when it is included, so they are set before that happens.
set(VCPKG_TARGET_TRIPLELET "wasm32-emscripten" CACHE STRING "The triplet the dependencies build for")
set(VCPKG_MANIFEST_DIR "${CMAKE_CURRENT_LIST_DIR}" CACHE PATH "The manifest of the dependencies")
set(VCPKG_OVERLAY_PORTS "${CMAKE_CURRENT_LIST_DIR}/../vcpkg/overlay-ports" CACHE STRING "The ports the repository overrides")
set(VCPKG_CHAINLOAD_TOOLCHAIN_FILE "$ENV{VCPKG_ROOT}/scripts/toolchains/emscripten.cmake" CACHE STRING "The toolchain vcpkg chains" FORCE)
set(VCPKG_MANIFEST_FEATURES "" CACHE STRING "The features of the manifest")

include("$ENV{VCPKG_ROOT}/scripts/buildsystems/vcpkg.cmake")

# The Rust crates of the engine build for the same target as the C++ of the engine.
set(RUST_TARGET_TRIPLE "wasm32-unknown-emscripten" CACHE STRING "The Rust target the crates build for")
