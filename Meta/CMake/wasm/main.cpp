/*
 * Copyright (c) 2026-present, the Ladybird developers.
 *
 * SPDX-License-Identifier: BSD-2-Clause
 */

// The C API of the WebAssembly module of the engine. The page in Web/ loads the module and calls
// these functions; nothing else of the engine is exposed to the page.

#include <AK/Format.h>
#include <AK/String.h>
#include <AK/StringView.h>
#include <AK/Utf16String.h>
#include <AK/Utf16StringBuilder.h>
#include <AK/Utf16View.h>
#include <LibJS/Runtime/ExecutionContext.h>
#include <LibJS/Runtime/GlobalObject.h>
#include <LibJS/Runtime/Realm.h>
#include <LibJS/Runtime/Value.h>
#include <LibJS/Runtime/VM.h>
#include <LibJS/Script.h>

#include <emscripten/emscripten.h>

#include <stdlib.h>
#include <string.h>

namespace {

using namespace AK;

// The engine of the module. It is created once, when the page calls into the module for the first
// time, and it keeps whatever the page has evaluated so far.
struct Engine {
    JS::NonnullRefPtr<JS::VM> vm;
    JS::NonnullOwnPtr<JS::ExecutionContext> execution_context;

    Engine()
        : vm(JS::VM::create())
        , execution_context(JS::create_simple_execution_context<JS::GlobalObject>(*vm))
    {
    }

    JS::Realm& realm() { return *execution_context->realm(); }
};

static Engine& engine()
{
    static Engine engine;
    return engine;
}

// The JSON of the result of an evaluation.
static char const* return_json(Utf16String json)
{
    // The page frees the string with ladybird_wasm_free().
    auto utf8 = json.to_utf8();
    auto* bytes = static_cast<char*>(calloc(1, utf8.length() + 1));
    if (!bytes)
        return nullptr;
    memcpy(bytes, utf8.characters_without_null_termination(), utf8.length());
    return bytes;
}

static char const* return_ok(Utf16View value)
{
    Utf16StringBuilder builder;
    builder.append(R"({"ok":true,"value":)"_utf16);
    builder.append_quoted_escaped_for_json(value);
    builder.append("}"_utf16);
    return return_json(builder.to_string());
}

static char const* return_error(Utf16View message)
{
    Utf16StringBuilder builder;
    builder.append(R"({"ok":false,"error":)"_utf16);
    builder.append_quoted_escaped_for_json(message);
    builder.append("}"_utf16);
    return return_json(builder.to_string());
}

} // namespace

extern "C" {

// The version of the engine, which the page shows.
EMSCRIPTEN_KEEPALIVE char const* ladybird_wasm_version()
{
    return "Ladybird WebAssembly";
}

// Evaluates JavaScript in the engine, and returns the JSON of the result.
//
// The source is UTF-8, and NUL-terminated. The result is a JSON object with an "ok" member, which
// tells whether the evaluation succeeded. A successful evaluation has a "value" member, which is
// the result of the evaluation as a string. A failed one has an "error" member, which is the
// message of the error.
EMSCRIPTEN_KEEPALIVE char const* ladybird_wasm_eval_js(char const* source)
{
    auto& engine = ::engine();
    auto& vm = *engine.vm;

    auto source_text = Utf16String::from_utf8(StringView { source });

    auto script = JS::Script::parse(source_text, engine.realm(), "console.js"sv);
    if (script.is_error()) {
        Utf16StringBuilder message;
        message.append("SyntaxError: "_utf16);
        bool first = true;
        for (auto const& error : script.error()) {
            if (!first)
                message.append("; "_utf16);
            first = false;
            message.append(error.message);
        }
        return return_error(message.to_string());
    }

    auto completion = vm.run(*script.value());
    if (completion.is_throw_completion()) {
        auto thrown = completion.release_error().release_value();
        if (auto message = thrown.to_utf16_string(vm); message.is_value())
            return return_error(message.value());
        return return_error("Uncaught error"_utf16);
    }

    auto value = completion.release_value();
    if (auto text = value.to_utf16_string(vm); text.is_value())
        return return_ok(text.value());
    return return_error("Uncaught error"_utf16);
}

// Frees a string that the module returned.
EMSCRIPTEN_KEEPALIVE void ladybird_wasm_free(char* pointer)
{
    free(pointer);
}

}
