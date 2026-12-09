/*
 * Copyright (c) 2026-present, the Ladybird developers.
 *
 * SPDX-License-Identifier: BSD-2-Clause
 */

//! A DOM for the HTML parser of the engine to build into.
//!
//! The tree builder of the engine is generic over the DOM it builds into, through the `TreeHost` of
//! `libweb_html_tokenizer`. This is such a DOM: the nodes it holds are enough to show what the
//! parser made of a document, which is what the page of the WebAssembly build shows.

use libweb_html_tokenizer::code_units::RustFfiHtmlUtf16View;
use libweb_html_tokenizer::parser::{
    APPEND_CHILD_OFFSET, RustFfiHtmlNamespace, RustFfiHtmlParserAttribute, RustFfiHtmlQuirksMode,
    RustFfiHtmlShadowRootMode, RustFfiHtmlSlotAssignmentMode, TreeHost,
};
use std::cell::RefCell;
use std::ffi::c_void;
use std::ptr::NonNull;

/// The handle of the document, which is the first node of the DOM.
pub const DOCUMENT: usize = 1;

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum NodeKind {
    Document,
    DocumentType(String),
    DocumentFragment,
    ShadowRoot,
    Element {
        namespace: RustFfiHtmlNamespace,
        name: String,
    },
    Text(String),
    Comment(String),
}

impl NodeKind {
    pub fn type_name(&self) -> &'static str {
        match self {
            Self::Document => "document",
            Self::DocumentType(_) => "doctype",
            Self::DocumentFragment => "fragment",
            Self::ShadowRoot => "shadow-root",
            Self::Element { .. } => "element",
            Self::Text(_) => "text",
            Self::Comment(_) => "comment",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Node {
    pub kind: NodeKind,
    pub parent: usize,
    pub children: Vec<usize>,
    pub attributes: Vec<(String, String)>,
    pub template_content: usize,
    pub shadow_root: usize,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum QuirksMode {
    No,
    Limited,
    Yes,
}

impl QuirksMode {
    pub fn name(self) -> &'static str {
        match self {
            Self::No => "no",
            Self::Limited => "limited",
            Self::Yes => "yes",
        }
    }
}

pub struct Dom {
    nodes: Vec<Node>,
    pub quirks_mode: QuirksMode,
    pub parse_errors: Vec<String>,
}

impl Dom {
    fn new() -> Self {
        let mut dom = Self {
            nodes: Vec::new(),
            quirks_mode: QuirksMode::No,
            parse_errors: Vec::new(),
        };
        let document = dom.create_node(NodeKind::Document);
        debug_assert_eq!(document, DOCUMENT);
        dom
    }

    fn create_node(&mut self, kind: NodeKind) -> usize {
        self.nodes.push(Node {
            kind,
            parent: 0,
            children: Vec::new(),
            attributes: Vec::new(),
            template_content: 0,
            shadow_root: 0,
        });
        self.nodes.len()
    }

    pub fn node(&self, handle: usize) -> &Node {
        &self.nodes[handle - 1]
    }

    fn node_mut(&mut self, handle: usize) -> &mut Node {
        &mut self.nodes[handle - 1]
    }

    fn index_in_parent(&self, handle: usize) -> usize {
        let parent = self.node(handle).parent;
        self.node(parent)
            .children
            .iter()
            .position(|&child| child == handle)
            .unwrap_or(0)
    }

    fn has_element_child(&self, handle: usize) -> bool {
        self.node(handle)
            .children
            .iter()
            .any(|&child| matches!(self.node(child).kind, NodeKind::Element { .. }))
    }

    fn is_host_including_inclusive_ancestor(&self, ancestor: usize, node: usize) -> bool {
        let mut current = node;
        while current != 0 {
            if current == ancestor {
                return true;
            }
            let current_node = self.node(current);
            current = if current_node.parent != 0 {
                current_node.parent
            } else {
                current_node.template_content
            };
        }
        false
    }

    fn child_at_offset(&self, parent: usize, offset: usize) -> Option<usize> {
        if offset == APPEND_CHILD_OFFSET {
            return None;
        }
        self.node(parent).children.get(offset).copied()
    }

    fn child_before_offset(&self, parent: usize, offset: usize) -> Option<usize> {
        let children = &self.node(parent).children;
        match offset {
            APPEND_CHILD_OFFSET => children.last().copied(),
            0 => None,
            _ => Some(children[offset - 1]),
        }
    }

    fn remove(&mut self, handle: usize) {
        let parent = self.node(handle).parent;
        if parent == 0 {
            return;
        }
        let index = self.index_in_parent(handle);
        self.node_mut(parent).children.remove(index);
        self.node_mut(handle).parent = 0;
    }

    fn insert_before(&mut self, parent: usize, handle: usize, reference_child: Option<usize>) {
        self.remove(handle);
        let index = match reference_child {
            Some(reference_child) => self.index_in_parent(reference_child),
            None => self.node(parent).children.len(),
        };
        self.node_mut(parent).children.insert(index, handle);
        self.node_mut(handle).parent = parent;
    }

    fn insert_text(&mut self, parent: usize, offset: usize, text: &str) {
        if matches!(self.node(parent).kind, NodeKind::Document) {
            return;
        }
        if let Some(previous_child) = self.child_before_offset(parent, offset)
            && let NodeKind::Text(previous_text) = &mut self.node_mut(previous_child).kind
        {
            previous_text.push_str(text);
            return;
        }
        let reference_child = self.child_at_offset(parent, offset);
        let text_node = self.create_node(NodeKind::Text(text.to_owned()));
        self.insert_before(parent, text_node, reference_child);
    }
}

/// The DOM of one parse, which the page shows.
pub struct ParseResult {
    pub dom: Dom,
}

thread_local! {
    static DOM: RefCell<Dom> = RefCell::new(Dom::new());
}

fn with_dom<R>(callback: impl FnOnce(&mut Dom) -> R) -> R {
    DOM.with_borrow_mut(callback)
}

/// The text of a name that the parser passes as the identity of one of the engine's strings.
fn name_text(raw: usize) -> String {
    if raw == 0 {
        return String::new();
    }
    let word = raw;
    // SAFETY: The word is the raw representation of a live AK::Utf16String, which the parser keeps alive for
    // the call it passes it in.
    let units = unsafe { ak::utf16_string_units(&word) };
    match units {
        ak::Utf16StringUnits::Ascii(bytes) => String::from_utf8_lossy(bytes).into_owned(),
        ak::Utf16StringUnits::Latin1(bytes) => bytes.iter().map(|&byte| char::from(byte)).collect(),
        ak::Utf16StringUnits::Utf16(units) => String::from_utf16_lossy(units),
    }
}

/// The text of a string that the parser passes as a view of the engine's strings.
fn view_text(view: RustFfiHtmlUtf16View) -> String {
    if view.length == 0 {
        return String::new();
    }
    if !view.latin1.is_null() {
        // SAFETY: The view points at the code units of a live string, which the parser keeps alive for the call.
        let bytes = unsafe { ak::slice_from_raw_parts(view.latin1, view.length) };
        return bytes.iter().map(|&byte| char::from(byte)).collect();
    }
    // SAFETY: The view points at the code units of a live string, which the parser keeps alive for the call.
    let units = unsafe { ak::slice_from_raw_parts(view.utf16, view.length) };
    String::from_utf16_lossy(units)
}

/// The attributes of an element, as the parser passes them.
fn attributes_of(attributes: *const RustFfiHtmlParserAttribute, count: usize) -> Vec<(String, String)> {
    let mut result = Vec::with_capacity(count);
    if attributes.is_null() {
        return result;
    }
    // SAFETY: The parser passes an array of `count` attributes, which it keeps alive for the call.
    let attributes = unsafe { ak::slice_from_raw_parts(attributes, count) };
    for attribute in attributes {
        result.push((name_text(attribute.local_name), view_text(attribute.value)));
    }
    result
}

/// The DOM the tree builder of the engine builds into.
pub struct Host;

pub static HOST: TreeHost = TreeHost {
    document_node: Host::document_node,
    document_html_element: Host::document_html_element,
    set_document_quirks_mode: Host::set_document_quirks_mode,
    document_is_iframe_srcdoc_document: Host::document_is_iframe_srcdoc_document,
    log_parse_error: Host::log_parse_error,
    parse_errors_enabled: Host::parse_errors_enabled,
    visit_node: Host::visit_node,
    create_document_type: Host::create_document_type,
    create_comment: Host::create_comment,
    insert_text: Host::insert_text,
    add_missing_attribute: Host::add_missing_attribute,
    remove_node: Host::remove_node,
    handle_element_popped: Host::handle_element_popped,
    set_script_source_line: Host::set_script_source_line,
    mark_script_already_started: Host::mark_script_already_started,
    parent_node: Host::parent_node,
    element_cannot_be_inserted: Host::element_cannot_be_inserted,
    node_index: Host::node_index,
    create_element: Host::create_element,
    append_child: Host::append_child,
    insert_node: Host::insert_node,
    reinsert_last_node: Host::reinsert_last_node,
    move_all_children: Host::move_all_children,
    template_content: Host::template_content,
    attach_declarative_shadow_root: Host::attach_declarative_shadow_root,
    set_template_content: Host::set_template_content,
    is_shadow_host: Host::is_shadow_host,
    sanitizer_action: Host::sanitizer_action,
    child_at_index: Host::child_at_index,
    declarative_shadow_root_attributes: Host::declarative_shadow_root_attributes,
    set_script_text_from_parser: Host::set_script_text_from_parser,
};

impl Host {
    unsafe extern "C" fn document_node(_parser: *mut c_void) -> usize {
        DOCUMENT
    }

    unsafe extern "C" fn document_html_element(_parser: *mut c_void) -> usize {
        with_dom(|dom| {
            let element = dom.node(DOCUMENT).children.iter().copied().find(|&child| {
                matches!(
                    dom.node(child).kind,
                    NodeKind::Element {
                        namespace: RustFfiHtmlNamespace::Html,
                        ..
                    }
                )
            });
            element.unwrap_or(0)
        })
    }

    unsafe extern "C" fn set_document_quirks_mode(_parser: *mut c_void, mode: RustFfiHtmlQuirksMode) {
        with_dom(|dom| {
            dom.quirks_mode = match mode {
                RustFfiHtmlQuirksMode::No => QuirksMode::No,
                RustFfiHtmlQuirksMode::Limited => QuirksMode::Limited,
                RustFfiHtmlQuirksMode::Yes => QuirksMode::Yes,
            };
        });
    }

    unsafe extern "C" fn document_is_iframe_srcdoc_document(_parser: *mut c_void) -> bool {
        false
    }

    unsafe extern "C" fn log_parse_error(_parser: *mut c_void, message_ptr: *const u8, message_len: usize) {
        // SAFETY: The parser passes the bytes of a message it keeps alive for the call.
        let bytes = unsafe { ak::slice_from_raw_parts(message_ptr, message_len) };
        let message = String::from_utf8_lossy(bytes).into_owned();
        with_dom(|dom| dom.parse_errors.push(message));
    }

    unsafe extern "C" fn parse_errors_enabled() -> bool {
        true
    }

    unsafe extern "C" fn visit_node(_visitor: *mut c_void, _node: usize) {}

    unsafe extern "C" fn create_document_type(
        _parser: *mut c_void,
        name: RustFfiHtmlUtf16View,
        _public_id: RustFfiHtmlUtf16View,
        _system_id: RustFfiHtmlUtf16View,
    ) -> usize {
        let name = view_text(name);
        with_dom(|dom| dom.create_node(NodeKind::DocumentType(name)))
    }

    unsafe extern "C" fn create_comment(_parser: *mut c_void, data: RustFfiHtmlUtf16View) -> usize {
        let data = view_text(data);
        with_dom(|dom| dom.create_node(NodeKind::Comment(data)))
    }

    unsafe extern "C" fn insert_text(parent: usize, offset: usize, text: RustFfiHtmlUtf16View, _is_ascii: bool) {
        let text = view_text(text);
        with_dom(|dom| dom.insert_text(parent, offset, &text));
    }

    unsafe extern "C" fn add_missing_attribute(
        _parser: *mut c_void,
        element: usize,
        local_name: usize,
        value: RustFfiHtmlUtf16View,
    ) {
        let name = name_text(local_name);
        let value = view_text(value);
        with_dom(|dom| dom.node_mut(element).attributes.push((name, value)));
    }

    unsafe extern "C" fn remove_node(node: usize) {
        with_dom(|dom| dom.remove(node));
    }

    unsafe extern "C" fn handle_element_popped(_element: usize) {}

    unsafe extern "C" fn set_script_source_line(_parser: *mut c_void, _element: usize, _source_line_number: usize) {}

    unsafe extern "C" fn mark_script_already_started(_parser: *mut c_void, _element: usize) {}

    unsafe extern "C" fn parent_node(node: usize) -> usize {
        with_dom(|dom| dom.node(node).parent)
    }

    unsafe extern "C" fn element_cannot_be_inserted(target_parent: usize, element: usize) -> bool {
        with_dom(|dom| {
            dom.node(element).parent != 0
                || dom.is_host_including_inclusive_ancestor(element, target_parent)
                || (matches!(dom.node(target_parent).kind, NodeKind::Document) && dom.has_element_child(target_parent))
        })
    }

    unsafe extern "C" fn node_index(node: usize) -> usize {
        with_dom(|dom| dom.index_in_parent(node))
    }

    unsafe extern "C" fn create_element(
        _parser: *mut c_void,
        _intended_parent: usize,
        namespace_: RustFfiHtmlNamespace,
        _namespace_uri_ptr: *const u16,
        _namespace_uri_len: usize,
        local_name: usize,
        attributes: *const RustFfiHtmlParserAttribute,
        attribute_count: usize,
        _had_duplicate_attribute: bool,
        _form_element: usize,
        _parsing_template_contents: bool,
    ) -> usize {
        let name = name_text(local_name);
        let attributes = attributes_of(attributes, attribute_count);
        with_dom(|dom| {
            let element = dom.create_node(NodeKind::Element {
                namespace: namespace_,
                name,
            });
            dom.node_mut(element).attributes = attributes;
            element
        })
    }

    unsafe extern "C" fn append_child(parent: usize, child: usize) {
        with_dom(|dom| dom.insert_before(parent, child, None));
    }

    unsafe extern "C" fn insert_node(
        parent: usize,
        offset: usize,
        child: usize,
        _queue_custom_element_reactions: bool,
    ) {
        with_dom(|dom| {
            let reference_child = dom.child_at_offset(parent, offset);
            dom.insert_before(parent, child, reference_child);
        });
    }

    unsafe extern "C" fn reinsert_last_node(parent: usize, offset: usize, last_node: usize) {
        with_dom(|dom| {
            let reference_child = dom.child_at_offset(parent, offset);
            dom.remove(last_node);
            let can_be_inserted = !dom.is_host_including_inclusive_ancestor(last_node, parent)
                && (!matches!(dom.node(parent).kind, NodeKind::Document) || !dom.has_element_child(parent))
                && reference_child.is_none_or(|reference_child| dom.node(reference_child).parent == parent);
            if can_be_inserted {
                dom.insert_before(parent, last_node, reference_child);
            }
        });
    }

    unsafe extern "C" fn move_all_children(from: usize, to: usize) {
        with_dom(|dom| {
            for child in dom.node(from).children.clone() {
                dom.insert_before(to, child, None);
            }
        });
    }

    unsafe extern "C" fn template_content(element: usize) -> usize {
        with_dom(|dom| {
            if dom.node(element).template_content == 0 {
                let content = dom.create_node(NodeKind::DocumentFragment);
                dom.node_mut(element).template_content = content;
            }
            dom.node(element).template_content
        })
    }

    unsafe extern "C" fn attach_declarative_shadow_root(
        host: usize,
        _mode: RustFfiHtmlShadowRootMode,
        _slot_assignment: RustFfiHtmlSlotAssignmentMode,
        _clonable: bool,
        _serializable: bool,
        _delegates_focus: bool,
        _keep_custom_element_registry_null: bool,
    ) -> usize {
        with_dom(|dom| {
            if dom.node(host).shadow_root != 0 {
                return 0;
            }
            let shadow_root = dom.create_node(NodeKind::ShadowRoot);
            dom.node_mut(host).shadow_root = shadow_root;
            shadow_root
        })
    }

    unsafe extern "C" fn set_template_content(element: usize, content: usize) {
        with_dom(|dom| dom.node_mut(element).template_content = content);
    }

    unsafe extern "C" fn is_shadow_host(node: usize) -> bool {
        with_dom(|dom| dom.node(node).shadow_root != 0)
    }

    unsafe extern "C" fn sanitizer_action(_parser: *mut c_void, _element: usize) -> u8 {
        0
    }

    unsafe extern "C" fn child_at_index(parent: usize, index: usize) -> usize {
        with_dom(|dom| dom.node(parent).children.get(index).copied().unwrap_or(0))
    }

    unsafe extern "C" fn declarative_shadow_root_attributes(_element: usize) -> u32 {
        0
    }

    unsafe extern "C" fn set_script_text_from_parser(_element: usize) {}
}

/// The DOM of a parse, which the page shows.
pub fn take_dom() -> ParseResult {
    DOM.with_borrow_mut(|slot| ParseResult {
        dom: std::mem::replace(&mut *slot, Dom::new()),
    })
}

/// Starts a parse, which puts a DOM in place for the tree builder to build into.
pub fn begin_parse() {
    DOM.with_borrow_mut(|slot| *slot = Dom::new());
}

/// The host the tree builder of the engine takes.
pub fn host() -> &'static TreeHost {
    &HOST
}

/// The pointer the tree builder passes to the functions of the host.
pub fn host_pointer() -> *mut c_void {
    NonNull::<c_void>::dangling().as_ptr()
}
