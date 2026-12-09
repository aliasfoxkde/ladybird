/*
 * Copyright (c) 2026-present, the Ladybird developers.
 *
 * SPDX-License-Identifier: BSD-2-Clause
 */

//! The parts of the engine of Ladybird that the page of the WebAssembly build runs.
//!
//! The page shows what the HTML parser of the engine makes of a document. The parser is the one of
//! `Libraries/LibWeb/HTML/Parser/Rust`, which is the tokenizer and the tree builder of the engine,
//! and it builds into the DOM of `dom`, which is enough to show the tree it made.

#[path = "../../../../RustDemangle.rs"]
mod rust_demangle;

#[path = "../../../../RustPanic.rs"]
mod rust_panic;

mod dom;
mod known_names;

use libweb_html_tokenizer::code_units::CodeUnits;
use libweb_html_tokenizer::parser::{RunResult, TreeConstruction};
use libweb_html_tokenizer::tokenizer::HtmlTokenizer;
use std::cell::RefCell;

/// The text of a JSON string.
fn escape_json(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for character in text.chars() {
        match character {
            '"' => escaped.push_str("\\\""),
            '\\' => escaped.push_str("\\\\"),
            '\n' => escaped.push_str("\\n"),
            '\r' => escaped.push_str("\\r"),
            '\t' => escaped.push_str("\\t"),
            '\u{08}' => escaped.push_str("\\b"),
            '\u{0c}' => escaped.push_str("\\f"),
            character if (character as u32) < 0x20 => {
                escaped.push_str(&format!("\\u{:04x}", character as u32));
            }
            character => escaped.push(character),
        }
    }
    escaped
}

/// The JSON of a string.
fn json_string(text: &str) -> String {
    format!("\"{}\"", escape_json(text))
}

fn write_node(dom: &dom::Dom, handle: usize, out: &mut String) {
    let node = dom.node(handle);
    out.push_str("{\"type\":");
    out.push_str(&json_string(node.kind.type_name()));
    match &node.kind {
        dom::NodeKind::Element { namespace, name } => {
            out.push_str(",\"name\":");
            out.push_str(&json_string(name));
            out.push_str(",\"namespace\":");
            out.push_str(&json_string(match namespace {
                libweb_html_tokenizer::parser::RustFfiHtmlNamespace::Html => "html",
                libweb_html_tokenizer::parser::RustFfiHtmlNamespace::MathMl => "mathml",
                libweb_html_tokenizer::parser::RustFfiHtmlNamespace::Svg => "svg",
                libweb_html_tokenizer::parser::RustFfiHtmlNamespace::Other => "other",
            }));
            out.push_str(",\"attributes\":[");
            for (index, (name, value)) in node.attributes.iter().enumerate() {
                if index > 0 {
                    out.push(',');
                }
                out.push_str("{\"name\":");
                out.push_str(&json_string(name));
                out.push_str(",\"value\":");
                out.push_str(&json_string(value));
                out.push('}');
            }
            out.push(']');
        }
        dom::NodeKind::DocumentType(name) => {
            out.push_str(",\"name\":");
            out.push_str(&json_string(name));
        }
        dom::NodeKind::Text(text) | dom::NodeKind::Comment(text) => {
            out.push_str(",\"text\":");
            out.push_str(&json_string(text));
        }
        _ => {}
    }
    out.push_str(",\"children\":[");
    for (index, &child) in node.children.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        write_node(dom, child, out);
    }
    out.push_str("]}");
}

/// The JSON of a parse, which the page reads.
pub fn parse_html_json(html: &str) -> String {
    let result = parse_html(html);
    let dom = &result.dom;

    let mut out = String::new();
    out.push_str("{\"ok\":true,\"quirks_mode\":");
    out.push_str(&json_string(dom.quirks_mode.name()));
    out.push_str(",\"parse_errors\":[");
    for (index, error) in dom.parse_errors.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str(&json_string(error));
    }
    out.push_str("],\"document\":");
    write_node(dom, dom::DOCUMENT, &mut out);
    out.push('}');
    out
}

/// Parses HTML, the way the browser of the engine does, and returns the tree it built.
pub fn parse_html(html: &str) -> dom::ParseResult {
    known_names::init_known_names();
    dom::begin_parse();

    let code_units: Vec<u16> = html.encode_utf16().collect();
    let mut tokenizer = HtmlTokenizer::new(CodeUnits::from(code_units));
    let mut construction = TreeConstruction::default();

    // The tree builder stops when it has to let the host do something before it can go on, such as
    // running a script or looking at the encoding of a document. The host of this build does neither,
    // so every stop is resumed at once. The count of stops is bounded, so that a document that asks
    // for one over and over cannot keep the page busy forever.
    let mut stops = 0;
    loop {
        // SAFETY: The tree construction and the tokenizer live until the end of this function, and the
        // host is the one of this module, which lives for the whole program.
        let result = unsafe {
            TreeConstruction::run(
                &raw mut construction,
                dom::host(),
                &raw mut tokenizer,
                dom::host_pointer(),
                false,
                false,
                false,
            )
        };
        match result {
            RunResult::Ok => break,
            RunResult::ExecuteScript => {
                construction.take_pending_script();
            }
            RunResult::ExecuteSvgScript => {
                construction.take_pending_svg_script();
            }
            RunResult::ProcessMetaElement => {
                construction.take_pending_meta_element();
            }
        }
        stops += 1;
        if stops > 1000 {
            break;
        }
    }

    dom::take_dom()
}

thread_local! {
    static BUFFER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// Parses the HTML in `html`, which is `length` bytes of UTF-8, and returns the JSON of the tree.
///
/// The JSON is in the buffer of the module, which the next call overwrites. The length of it is
/// written to `out_length`.
///
/// # Safety
///
/// `html` must point at `length` bytes of UTF-8, and `out_length` must point at a writable `usize`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ladybird_wasm_parse_html(html: *const u8, length: usize, out_length: *mut usize) -> *const u8 {
    // SAFETY: The caller guarantees that the pointer and the length are a buffer of UTF-8 bytes.
    let bytes = if html.is_null() {
        &[][..]
    } else {
        unsafe { ak::slice_from_raw_parts(html, length) }
    };
    let text = String::from_utf8_lossy(bytes);
    let json = parse_html_json(&text);

    BUFFER.with_borrow_mut(|buffer| {
        buffer.clear();
        buffer.extend_from_slice(json.as_bytes());
        // SAFETY: The caller guarantees that the pointer is writable.
        unsafe { *out_length = buffer.len() };
        buffer.as_ptr()
    })
}
