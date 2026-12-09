/*
 * Copyright (c) 2026-present, the Ladybird developers.
 *
 * SPDX-License-Identifier: BSD-2-Clause
 */

//! The known names of the HTML parser, and the identities of the fly strings that hold them.
//!
//! The parser asks for the identity of the fly string of a known name, and the browser's C++
//! defines a symbol for every one of them. This module defines the same symbols, and fills them
//! with the identity of the fly string of the name, which the fly string table of AK gives.

include!(concat!(env!("OUT_DIR"), "/known_names_generated.rs"));

use std::sync::atomic::Ordering;

/// Fills the symbols of the known names with the identity of the fly string of the name.
///
/// The parser reads the symbols while it parses, so this must run before the first parse.
pub fn init_known_names() {
    for (name, symbol) in KNOWN_NAMES {
        symbol.store(ak::Utf16FlyString::from_utf8(name).raw_identity(), Ordering::Relaxed);
    }
}
