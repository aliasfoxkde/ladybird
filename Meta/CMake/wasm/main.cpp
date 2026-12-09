/*
 * Copyright (c) 2026-present, the Ladybird developers.
 *
 * SPDX-License-Identifier: BSD-2-Clause
 */

// The C API of the WebAssembly module of Ladybird's core libraries. The page in Web/ loads the module
// and calls these functions; nothing else of the engine is exposed to the page.
//
// The module holds Ladybird's own libraries, not a browser: the JavaScript runtime of the browser needs
// 64-bit registers and instructions, which a WebAssembly module in a browser does not have yet. See
// Documentation/WebAssemblyBuild.md.

#include <stddef.h>
#include <stdint.h>

#include <AK/ByteString.h>
#include <AK/Format.h>
#include <AK/JsonParser.h>
#include <AK/JsonValue.h>
#include <AK/String.h>
#include <AK/StringBuilder.h>
#include <AK/StringView.h>
#include <AK/Try.h>
#include <LibTextCodec/Decoder.h>

#include <emscripten/emscripten.h>

#include <stdlib.h>
#include <string.h>

namespace {

using namespace AK;

// The bytes the page passes. Their count is given, because the bytes of a text encoding may hold a
// NUL, which a NUL-terminated string cannot.
static StringView bytes_view(char const* bytes, size_t length)
{
    return StringView { bytes, length };
}

// The name of an encoding, which the page passes as a NUL-terminated string.
static StringView name_view(char const* name)
{
    return StringView { name, strlen(name) };
}

// The JSON of a result, which the page reads.
static char const* return_json(String const& json)
{
    // The page frees the string with ladybird_wasm_free().
    auto view = json.bytes_as_string_view();
    auto* bytes = static_cast<char*>(calloc(1, view.length() + 1));
    if (!bytes)
        return nullptr;
    memcpy(bytes, view.characters_without_null_termination(), view.length());
    return bytes;
}

static char const* return_ok(StringView value)
{
    StringBuilder builder;
    builder.append("{\"ok\":true,\"value\":\""sv);
    builder.append_escaped_for_json(value);
    builder.append("\"}"sv);
    return return_json(builder.to_string_without_validation());
}

static char const* return_error(StringView message)
{
    StringBuilder builder;
    builder.append("{\"ok\":false,\"error\":\""sv);
    builder.append_escaped_for_json(message);
    builder.append("\"}"sv);
    return return_json(builder.to_string_without_validation());
}

} // namespace

// The HTML parser of the engine, which is in the Rust crate of the module.
extern "C" char const* ladybird_wasm_parse_html(uint8_t const* html, size_t length, size_t* out_length);

// The identities of the names the HTML parser knows, which are in the file the build writes.
extern "C" void ladybird_wasm_init_known_names();

extern "C" {

// The version of the module, which the page shows.
EMSCRIPTEN_KEEPALIVE char const* ladybird_wasm_version()
{
    return "Ladybird WebAssembly";
}

// Parses the JSON in `text`, which is `length` bytes of UTF-8, and returns it as the page reads it.
//
// The result is a JSON object with an "ok" member, which tells whether the parsing succeeded. A
// successful parsing has a "value" member, which is the JSON that was parsed. A failed one has an
// "error" member, which is the message of the error.
EMSCRIPTEN_KEEPALIVE char const* ladybird_wasm_json_parse(char const* text, size_t length)
{
    auto json = JsonParser::parse(bytes_view(text, length));
    if (json.is_error())
        return return_error(json.error().string_literal());
    auto serialized = json.value().serialized();
    return return_ok(serialized);
}

// Decodes the `length` bytes in `text` with the encoding `encoding`, and returns the text as UTF-8.
//
// The encoding is the name of one, such as "windows-1252" or "utf-16le". The result is a JSON object
// with an "ok" member, which tells whether the decoding succeeded. A successful decoding has a "value"
// member, which is the decoded text. A failed one has an "error" member, which is the message of the
// error.
EMSCRIPTEN_KEEPALIVE char const* ladybird_wasm_text_decode(char const* text, size_t length, char const* encoding)
{
    auto decoder = TextCodec::decoder_for(name_view(encoding));
    if (!decoder.has_value()) {
        auto message = MUST(String::formatted("There is no decoder for '{}'.", encoding));
        return return_error(message);
    }

    auto bytes = ByteString { text, length }.to_byte_buffer();
    auto decoded = decoder.value().to_utf8(bytes);
    if (decoded.is_error())
        return return_error(decoded.error().string_literal());
    auto text_out = decoded.value();
    return return_ok(text_out);
}

// Parses the HTML in `text`, which is `length` bytes of UTF-8, with the HTML parser of the engine, and
// returns the tree it built.
//
// The result is a JSON object with an "ok" member, which tells whether the parsing succeeded. A
// successful parsing has a "document" member, which is the tree the parser built, a "quirks_mode"
// member, which is the quirks mode of the document, and a "parse_errors" member, which is what the
// parser complained about.
EMSCRIPTEN_KEEPALIVE char const* ladybird_wasm_html_parse(char const* text, size_t length)
{
    // The parser reads the names it knows from the symbols of the build, which have to hold the
    // identities of the names before the parser looks at them.
    ladybird_wasm_init_known_names();

    size_t json_length = 0;
    auto const* json = ladybird_wasm_parse_html(reinterpret_cast<uint8_t const*>(text), length, &json_length);

    // The page frees the string with ladybird_wasm_free().
    auto* bytes = static_cast<char*>(calloc(1, json_length + 1));
    if (!bytes)
        return nullptr;
    memcpy(bytes, json, json_length);
    return bytes;
}

// Frees a string that the module returned.
EMSCRIPTEN_KEEPALIVE void ladybird_wasm_free(char* pointer)
{
    free(pointer);
}
}
