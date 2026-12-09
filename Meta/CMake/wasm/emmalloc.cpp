/*
 * Copyright (c) 2026-present, the Ladybird developers.
 *
 * SPDX-License-Identifier: BSD-2-Clause
 */

// emmalloc is the allocator that mimalloc uses on Emscripten: mimalloc's primitives for Emscripten call it for
// every allocation and every free. The release of mimalloc that the repository builds has the primitives, but not
// the allocator itself, so this is it, on top of the allocator of Emscripten's libc.
//
// The primitives of mimalloc are compiled as C++, so these are as well, and they are not extern "C".

#include <stdint.h>
#include <stdlib.h>

void emmalloc_free(void* pointer)
{
    free(pointer);
}

void* emmalloc_memalign(size_t alignment, size_t size)
{
    // The alignment has to be a power of two, and at least the size of a pointer.
    if (alignment < sizeof(void*))
        alignment = sizeof(void*);

    size_t rounded_alignment = sizeof(void*);
    while (rounded_alignment < alignment)
        rounded_alignment *= 2;

    void* pointer = NULL;
    if (posix_memalign(&pointer, rounded_alignment, size) != 0)
        return NULL;
    return pointer;
}
