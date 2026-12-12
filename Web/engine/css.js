// Ladybird Web: a CSS parser for the browser in the browser.
//
// It parses a stylesheet into the rules the engine applies to the tree the HTML parser built: the rules
// of the stylesheet itself, and the rules of the blocks of @media, whose conditions the layout of the
// page evaluates.
//
// The parser never throws. Anything it cannot make sense of is skipped, so that a broken stylesheet
// still yields the rules around the broken part.

const WHITESPACE = new Set([" ", "\t", "\n", "\r", "\f"]);
const HEX_DIGITS = "0123456789abcdefABCDEF";

// The operators of an attribute selector, longest first, so that "=" does not eat the "=" of "~=".
const ATTRIBUTE_OPERATORS = ["~=", "|=", "^=", "$=", "*=", "="];

// The pseudo-elements that CSS once wrote with a single colon.
const LEGACY_PSEUDO_ELEMENTS = new Set(["before", "after", "first-line", "first-letter"]);

// Parses a stylesheet. Returns { rules, mediaRules }.
export function parseStylesheet(text) {
    const rules = [];
    const mediaRules = [];

    if (typeof text !== "string" || text.length === 0)
        return { rules, mediaRules };

    parseRuleList(text, 0, text.length, rules, mediaRules);

    return { rules, mediaRules };
}

// Parses the rules of a stretch of a stylesheet. The rules go into "rules", and the blocks of @media
// go into "mediaRules", so that a @media inside a @media is flattened into the same list.
function parseRuleList(text, start, end, rules, mediaRules) {
    let i = start;

    while (i < end) {
        i = skipTrivia(text, i, end);
        if (i >= end)
            break;

        if (text[i] === "}") {
            ++i;
            continue;
        }

        if (text[i] === "@") {
            i = parseAtRule(text, i, end, rules, mediaRules);
            continue;
        }

        const block = findRuleBlock(text, i, end);
        if (!block)
            break;

        // The selector is what is between where the rule starts and the brace that opens it.
        const selectorText = text.slice(block.preludeStart, block.preludeEnd);
        const selectors = [];

        for (const piece of splitTopLevel(selectorText, ",")) {
            const trimmed = piece.trim();
            if (trimmed.length === 0)
                continue;
            selectors.push(parseSelector(trimmed));
        }

        if (selectors.length > 0) {
            const body = text.slice(block.bodyStart, block.bodyEnd);
            rules.push({ selectors, declarations: parseDeclarations(body) });
        }

        i = block.next;
    }
}

// Parses an at-rule. The @media is kept, with the rules inside it. Every other at-rule is skipped,
// whether it carries a block or ends with a semicolon.
function parseAtRule(text, i, end, rules, mediaRules) {
    const name = readName(text, i + 1);
    const lower = name.value.toLowerCase();

    let j = skipTrivia(text, name.next, end);
    let k = j;

    while (k < end) {
        const c = text[k];
        if (c === "/" && text[k + 1] === "*") {
            k = skipComment(text, k);
            continue;
        }
        if (c === "\"" || c === "'") {
            k = skipString(text, k);
            continue;
        }
        if (c === "(") {
            k = skipParens(text, k);
            continue;
        }
        if (c === "{" || c === ";" || c === "}")
            break;
        ++k;
    }

    if (k >= end || text[k] !== "{") {
        // A statement at-rule such as @import, or a broken one. Either way it is skipped.
        return k < end ? k + 1 : end;
    }

    const close = skipBlock(text, k);
    const body = text.slice(k + 1, close);

    if (lower === "media") {
        const condition = removeComments(text.slice(j, k)).trim();
        const innerRules = [];
        const innerMediaRules = [];

        parseRuleList(body, 0, body.length, innerRules, innerMediaRules);

        mediaRules.push({ media: condition, rules: innerRules });
        for (const inner of innerMediaRules)
            mediaRules.push(inner);
    }

    return close + 1;
}

// Parses the declarations of the body of a rule.
function parseDeclarations(body) {
    const declarations = [];

    for (const chunk of splitTopLevel(body, ";")) {
        const declaration = parseDeclaration(chunk);
        if (declaration)
            declarations.push(declaration);
    }

    return declarations;
}

// Parses one declaration. Returns null when the chunk is not a declaration at all.
function parseDeclaration(chunk) {
    const cleaned = removeComments(chunk).trim();
    if (cleaned.length === 0)
        return null;

    const colon = findTopLevelColon(cleaned);
    if (colon < 0)
        return null;

    const property = cleaned.slice(0, colon).trim().toLowerCase();
    if (property.length === 0)
        return null;

    let value = cleaned.slice(colon + 1).trim();
    let important = false;

    const bang = findImportant(value);
    if (bang >= 0) {
        important = true;
        value = value.slice(0, bang).trim();
    }

    return { property, value, important };
}

// Parses a selector into its parts, and counts its specificity.
function parseSelector(text) {
    const parts = [];
    let i = 0;
    let current = null;
    let pendingCombinator = null;

    // Ends the compound selector that is being read, and gives it the combinator that links it to the
    // compound selector before it.
    const flush = () => {
        if (!current)
            return;
        current.combinator = pendingCombinator === null ? "descendant" : pendingCombinator;
        parts.push(current);
        current = null;
        pendingCombinator = null;
    };

    while (i < text.length) {
        const c = text[i];

        if (WHITESPACE.has(c)) {
            let j = i;
            while (j < text.length && WHITESPACE.has(text[j]))
                ++j;

            if (j >= text.length) {
                i = j;
                break;
            }

            const next = text[j];
            if (next === ">" || next === "+" || next === "~") {
                // The combinator that follows decides, so the space does not.
                i = j;
                continue;
            }

            if (current) {
                flush();
                pendingCombinator = "descendant";
            }
            i = j;
            continue;
        }

        if (c === ">" || c === "+" || c === "~") {
            if (current)
                flush();
            pendingCombinator = c === ">" ? "child" : c === "+" ? "adjacent" : "sibling";
            ++i;
            continue;
        }

        if (!current)
            current = newPart();

        const next = parseSimpleSelector(text, i, current);
        if (next <= i) {
            // Something this parser does not know. Step over it, so that the parse still goes on.
            ++i;
            continue;
        }
        i = next;
    }

    flush();

    return { parts, specificity: computeSpecificity(parts) };
}

// A compound selector, such as "div#id.cls[attr]:hover".
function newPart() {
    return {
        combinator: "descendant",
        tag: null,
        id: null,
        classes: [],
        attributes: [],
        pseudos: [],
        pseudoElement: null
    };
}

// Parses one simple selector, such as "#id" or ".cls", into the compound selector it belongs to.
// Returns the position after it, or the position it started at when nothing was parsed.
function parseSimpleSelector(text, i, part) {
    const c = text[i];

    if (c === "#") {
        const name = readName(text, i + 1);
        if (name.value.length === 0)
            return i;
        part.id = name.value;
        return name.next;
    }

    if (c === ".") {
        const name = readName(text, i + 1);
        if (name.value.length === 0)
            return i;
        part.classes.push(name.value);
        return name.next;
    }

    if (c === "[") {
        const attribute = parseAttribute(text, i);
        if (!attribute)
            return i;
        part.attributes.push(attribute.attribute);
        return attribute.next;
    }

    if (c === ":")
        return parsePseudo(text, i, part);

    if (c === "*") {
        // The universal selector. It adds nothing to the compound selector, since a missing type is
        // the same as any type.
        return i + 1;
    }

    const name = readName(text, i, true);
    if (name.value.length === 0)
        return i;

    let tag = name.value;
    if (tag.includes("|"))
        tag = tag.slice(tag.lastIndexOf("|") + 1);
    if (tag.length === 0)
        return i;

    part.tag = tag.toLowerCase();
    return name.next;
}

// Parses an attribute selector, such as "[href^=\"http\"]".
function parseAttribute(text, i) {
    let j = i + 1;

    while (j < text.length && WHITESPACE.has(text[j]))
        ++j;

    const name = readName(text, j, true);
    j = name.next;

    let attributeName = name.value;
    if (attributeName.includes("|"))
        attributeName = attributeName.slice(attributeName.lastIndexOf("|") + 1);
    if (attributeName.length === 0)
        return null;

    while (j < text.length && WHITESPACE.has(text[j]))
        ++j;

    let op = null;
    for (const candidate of ATTRIBUTE_OPERATORS) {
        if (text.startsWith(candidate, j)) {
            op = candidate;
            j += candidate.length;
            break;
        }
    }

    let value = null;
    if (op) {
        while (j < text.length && WHITESPACE.has(text[j]))
            ++j;

        const c = text[j];
        if (c === "\"" || c === "'") {
            const end = skipString(text, j);
            value = unescape(text.slice(j + 1, end - 1));
            j = end;
        } else {
            const raw = readName(text, j);
            value = raw.value;
            j = raw.next;
        }

        while (j < text.length && WHITESPACE.has(text[j]))
            ++j;
    }

    if (text[j] === "]")
        ++j;

    return { attribute: { name: attributeName, op, value }, next: j };
}

// Parses a pseudo-class or a pseudo-element, such as ":hover", ":nth-child(2n+1)" or "::before".
function parsePseudo(text, i, part) {
    let j = i + 1;
    let isElement = false;

    if (text[j] === ":") {
        isElement = true;
        ++j;
    }

    const name = readName(text, j);
    if (name.value.length === 0)
        return i + 1;

    let next = name.next;
    let argument = null;

    if (text[next] === "(") {
        const end = skipParens(text, next);
        argument = text.slice(next + 1, Math.max(next + 1, end - 1));
        next = end;
    }

    const lower = name.value.toLowerCase();

    if (isElement || LEGACY_PSEUDO_ELEMENTS.has(lower)) {
        part.pseudoElement = lower;
        return next;
    }

    part.pseudos.push(lower);

    if (lower === "not" && argument !== null)
        part.notSelector = parseNotArgument(argument);

    return next;
}

// Parses the argument of ":not()". A simple compound selector is kept, so that the engine can tell
// what it excludes. Anything more complicated is left out.
function parseNotArgument(argument) {
    if (splitTopLevel(argument, ",").length > 1)
        return undefined;

    const inner = parseSelector(argument.trim());
    if (inner.parts.length !== 1)
        return undefined;

    const part = inner.parts[0];
    return {
        tag: part.tag,
        id: part.id,
        classes: part.classes.slice(),
        attributes: part.attributes,
        pseudos: part.pseudos.slice()
    };
}

// Counts the specificity of the parts of a selector: an id is worth 10000, a class, an attribute or a
// pseudo-class is worth 100, and a type or a pseudo-element is worth 1.
function computeSpecificity(parts) {
    let specificity = 0;

    for (const part of parts) {
        if (part.id !== null)
            specificity += 10000;

        specificity += part.classes.length * 100;
        specificity += part.attributes.length * 100;
        specificity += part.pseudos.length * 100;

        if (part.tag !== null)
            specificity += 1;
        if (part.pseudoElement !== null)
            specificity += 1;
    }

    return specificity;
}

// Reads a name, such as a tag, a class or an id. The name may carry escapes.
function readName(text, i, allowPipe = false) {
    let value = "";

    while (i < text.length) {
        const c = text[i];

        if (c === "\\") {
            const escape = readEscape(text, i);
            value += escape.value;
            i = escape.next;
            continue;
        }

        if (isNameChar(c)) {
            value += c;
            ++i;
            continue;
        }

        if (allowPipe && c === "|") {
            value += c;
            ++i;
            continue;
        }

        break;
    }

    return { value, next: i };
}

// Whether a character may be part of a name.
function isNameChar(c) {
    return (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "-";
}

// Reads an escape sequence, and the character it stands for. A backslash followed by a newline stands
// for nothing at all.
function readEscape(text, i) {
    let j = i + 1;

    if (j >= text.length)
        return { value: "", next: j };

    const c = text[j];

    if (c === "\n")
        return { value: "", next: j + 1 };

    if (HEX_DIGITS.includes(c)) {
        let digits = "";

        while (j < text.length && digits.length < 6 && HEX_DIGITS.includes(text[j])) {
            digits += text[j];
            ++j;
        }

        if (j < text.length && WHITESPACE.has(text[j]))
            ++j;

        let code = parseInt(digits, 16);
        if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff))
            code = 0xfffd;

        return { value: String.fromCodePoint(code), next: j };
    }

    return { value: c, next: j + 1 };
}

// Removes the escape sequences of a string, leaving the characters they stand for.
function unescape(text) {
    let value = "";
    let i = 0;

    while (i < text.length) {
        if (text[i] === "\\") {
            const escape = readEscape(text, i);
            value += escape.value;
            i = escape.next;
            continue;
        }
        value += text[i];
        ++i;
    }

    return value;
}

// Finds the rule that starts at "i", and where its body ends.
function findRuleBlock(text, i, end) {
    const preludeStart = i;

    while (i < end) {
        const c = text[i];

        if (c === "/" && text[i + 1] === "*") {
            i = skipComment(text, i);
            continue;
        }
        if (c === "\"" || c === "'") {
            i = skipString(text, i);
            continue;
        }
        if (c === "(") {
            i = skipParens(text, i);
            continue;
        }
        if (c === "{" || c === ";" || c === "}")
            break;
        ++i;
    }

    if (i >= end || text[i] !== "{")
        return null;

    const close = skipBlock(text, i);

    return {
        preludeStart,
        preludeEnd: i,
        bodyStart: i + 1,
        bodyEnd: close,
        next: close + 1
    };
}

// Skips the whitespace and the comments of a stretch of text.
function skipTrivia(text, i, end = text.length) {
    while (i < end) {
        const c = text[i];

        if (WHITESPACE.has(c)) {
            ++i;
            continue;
        }
        if (c === "/" && text[i + 1] === "*") {
            i = skipComment(text, i);
            continue;
        }
        break;
    }

    return i;
}

// Skips a comment, and returns the position after it.
function skipComment(text, i) {
    const end = text.indexOf("*/", i + 2);
    return end < 0 ? text.length : end + 2;
}

// Skips a string literal, and returns the position after it.
function skipString(text, i) {
    const quote = text[i];
    let j = i + 1;

    while (j < text.length) {
        const c = text[j];
        if (c === "\\") {
            j += 2;
            continue;
        }
        if (c === quote)
            return j + 1;
        ++j;
    }

    return text.length;
}

// Skips a parenthesised stretch of text, and returns the position after it.
function skipParens(text, i) {
    let depth = 0;
    let j = i;

    while (j < text.length) {
        const c = text[j];

        if (c === "/" && text[j + 1] === "*") {
            j = skipComment(text, j);
            continue;
        }
        if (c === "\"" || c === "'") {
            j = skipString(text, j);
            continue;
        }
        if (c === "(") {
            ++depth;
            ++j;
            continue;
        }
        if (c === ")") {
            --depth;
            ++j;
            if (depth === 0)
                return j;
            continue;
        }
        ++j;
    }

    return text.length;
}

// Skips a block that a brace opens, and returns the position of the brace that closes it.
function skipBlock(text, i) {
    let depth = 0;
    let j = i;

    while (j < text.length) {
        const c = text[j];

        if (c === "/" && text[j + 1] === "*") {
            j = skipComment(text, j);
            continue;
        }
        if (c === "\"" || c === "'") {
            j = skipString(text, j);
            continue;
        }
        if (c === "{") {
            ++depth;
            ++j;
            continue;
        }
        if (c === "}") {
            --depth;
            ++j;
            if (depth === 0)
                return j - 1;
            continue;
        }
        ++j;
    }

    return text.length;
}

// Splits text at the separators that are not inside a string, a parenthesis or a bracket.
function splitTopLevel(text, separator) {
    const pieces = [];
    let current = "";
    let parens = 0;
    let brackets = 0;
    let i = 0;

    while (i < text.length) {
        const c = text[i];

        if (c === "/" && text[i + 1] === "*") {
            current += " ";
            i = skipComment(text, i);
            continue;
        }
        if (c === "\"" || c === "'") {
            const end = skipString(text, i);
            current += text.slice(i, end);
            i = end;
            continue;
        }
        if (c === "(") {
            ++parens;
            current += c;
            ++i;
            continue;
        }
        if (c === ")") {
            --parens;
            current += c;
            ++i;
            continue;
        }
        if (c === "[") {
            ++brackets;
            current += c;
            ++i;
            continue;
        }
        if (c === "]") {
            --brackets;
            current += c;
            ++i;
            continue;
        }
        if (c === separator && parens === 0 && brackets === 0) {
            pieces.push(current);
            current = "";
            ++i;
            continue;
        }

        current += c;
        ++i;
    }

    pieces.push(current);

    return pieces;
}

// Removes the comments of a stretch of text. The strings are left as they are.
function removeComments(text) {
    let value = "";
    let i = 0;

    while (i < text.length) {
        const c = text[i];

        if (c === "/" && text[i + 1] === "*") {
            i = skipComment(text, i);
            continue;
        }
        if (c === "\"" || c === "'") {
            const end = skipString(text, i);
            value += text.slice(i, end);
            i = end;
            continue;
        }

        value += c;
        ++i;
    }

    return value;
}

// Finds the colon that separates the property of a declaration from its value.
function findTopLevelColon(text) {
    let parens = 0;
    let brackets = 0;
    let i = 0;

    while (i < text.length) {
        const c = text[i];

        if (c === "\"" || c === "'") {
            i = skipString(text, i);
            continue;
        }
        if (c === "(") {
            ++parens;
            ++i;
            continue;
        }
        if (c === ")") {
            --parens;
            ++i;
            continue;
        }
        if (c === "[") {
            ++brackets;
            ++i;
            continue;
        }
        if (c === "]") {
            --brackets;
            ++i;
            continue;
        }
        if (c === ":" && parens === 0 && brackets === 0)
            return i;

        ++i;
    }

    return -1;
}

// Finds the "!important" that ends a value, and returns the position of the "!". It returns -1 when the
// value does not carry one.
function findImportant(value) {
    let bang = -1;
    let i = 0;

    while (i < value.length) {
        const c = value[i];

        if (c === "\"" || c === "'") {
            i = skipString(value, i);
            continue;
        }
        if (c === "!") {
            bang = i;
            ++i;
            continue;
        }

        ++i;
    }

    if (bang < 0)
        return -1;

    if (!/^\s*important\s*$/i.test(value.slice(bang + 1)))
        return -1;

    return bang;
}
