/**
 * structured-output-repair
 *
 * Repairs common ways LLM output deviates from strict JSON, while reporting
 * every change it makes. It never silently changes semantics: each repair is
 * listed in `actions`, and anything ambiguous or lossy is also listed in
 * `warnings`.
 */

const OPEN_TO_CLOSE = { "{": "}", "[": "]" };
const CLOSE_TO_OPEN = { "}": "{", "]": "[" };

function action(actions, type, detail) {
  actions.push(detail === undefined ? { type } : { type, detail });
}

/** Remove a UTF-8 BOM and surrounding whitespace. */
function stripEnvelope(text, actions) {
  let out = text;
  if (out.charCodeAt(0) === 0xfeff) {
    out = out.slice(1);
    action(actions, "strip-bom");
  }
  const trimmed = out.trim();
  if (trimmed !== out) action(actions, "trim-whitespace");
  return trimmed;
}

/** Extract the contents of a Markdown code fence, if one wraps the payload. */
function extractFence(text, actions) {
  const match = text.match(/```[a-zA-Z0-9_-]*[ \t]*\r?\n([\s\S]*?)(?:\r?\n[ \t]*```|$)/);
  if (!match) return text;
  const before = text.slice(0, match.index).trim();
  const after = text.slice(match.index + match[0].length).trim();
  action(actions, "extract-code-fence");
  if (before) action(actions, "drop-prose-before-json", before.slice(0, 80));
  if (after) action(actions, "drop-prose-after-json", after.slice(0, 80));
  return match[1].trim();
}

/**
 * Find the first JSON object/array in surrounding prose. Scans with string
 * awareness so brackets inside strings do not affect balancing. If the value
 * is truncated, everything from its start to the end of input is returned so
 * the completion step can close it.
 */
function extractJsonSpan(text, actions) {
  const start = text.search(/[{[]/);
  if (start === -1) return text;

  const stack = [];
  let inString = false;
  let quote = '"';
  let escaped = false;
  let end = -1;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      quote = ch;
    } else if (ch === "{" || ch === "[") {
      stack.push(ch);
    } else if (ch === "}" || ch === "]") {
      if (stack.length && stack[stack.length - 1] === CLOSE_TO_OPEN[ch]) {
        stack.pop();
        if (stack.length === 0) {
          end = i + 1;
          break;
        }
      }
    }
  }

  if (end === -1) end = text.length; // truncated: keep the rest for completion
  const before = text.slice(0, start).trim();
  const after = text.slice(end).trim();
  if (before) action(actions, "drop-prose-before-json", before.slice(0, 80));
  if (after) action(actions, "drop-prose-after-json", after.slice(0, 80));
  return text.slice(start, end);
}

/**
 * Single pass over the payload, outside/inside string aware, that:
 *  - converts single-quoted strings to double-quoted strings
 *  - escapes raw control characters (including newlines) inside strings
 *  - removes trailing commas before } or ]
 *  - quotes unquoted object keys
 *  - normalizes Python-style True/False/None literals
 */
function normalizeSyntax(text, actions, warnings) {
  let out = "";
  let i = 0;
  const n = text.length;
  let convertedSingleQuotes = 0;
  let escapedControls = 0;
  let removedTrailingCommas = 0;
  let quotedKeys = 0;
  let normalizedLiterals = 0;

  const isWs = (c) => c === " " || c === "\t" || c === "\n" || c === "\r";

  while (i < n) {
    const ch = text[i];

    // Double-quoted string: copy, escaping raw control characters.
    if (ch === '"') {
      out += '"';
      i++;
      while (i < n) {
        const c = text[i];
        if (c === "\\") {
          out += text.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (c === '"') {
          out += '"';
          i++;
          break;
        }
        if (c === "\n") { out += "\\n"; escapedControls++; i++; continue; }
        if (c === "\r") { out += "\\r"; escapedControls++; i++; continue; }
        if (c === "\t") { out += "\\t"; escapedControls++; i++; continue; }
        if (c < " ") {
          out += "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0");
          escapedControls++;
          i++;
          continue;
        }
        out += c;
        i++;
      }
      continue;
    }

    // Single-quoted string: convert to a JSON string.
    if (ch === "'") {
      let value = "";
      i++;
      let closed = false;
      while (i < n) {
        const c = text[i];
        if (c === "\\" && i + 1 < n) {
          const next = text[i + 1];
          if (next === "'") value += "'";
          else if (next === "n") value += "\n";
          else if (next === "r") value += "\r";
          else if (next === "t") value += "\t";
          else if (next === "\\") value += "\\";
          else value += "\\" + next;
          i += 2;
          continue;
        }
        if (c === "'") { closed = true; i++; break; }
        value += c;
        i++;
      }
      out += JSON.stringify(value);
      convertedSingleQuotes++;
      if (!closed) warnings.push("single-quoted string was not closed; treated end of input as its end");
      continue;
    }

    // Trailing comma: a comma whose next non-whitespace char closes a container.
    if (ch === ",") {
      let j = i + 1;
      while (j < n && isWs(text[j])) j++;
      if (j < n && (text[j] === "}" || text[j] === "]")) {
        removedTrailingCommas++;
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    // Bare word: unquoted key, or Python-style literal.
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(text[j])) j++;
      const word = text.slice(i, j);
      let k = j;
      while (k < n && isWs(text[k])) k++;
      if (text[k] === ":") {
        out += JSON.stringify(word);
        quotedKeys++;
      } else if (word === "True") { out += "true"; normalizedLiterals++; }
      else if (word === "False") { out += "false"; normalizedLiterals++; }
      else if (word === "None") { out += "null"; normalizedLiterals++; }
      else out += word;
      i = j;
      continue;
    }

    out += ch;
    i++;
  }

  if (convertedSingleQuotes) {
    action(actions, "convert-single-quoted-strings", convertedSingleQuotes);
    warnings.push(
      "single-quoted strings were converted; if an apostrophe was meant as literal text inside an unquoted value, check the result",
    );
  }
  if (escapedControls) action(actions, "escape-control-characters-in-strings", escapedControls);
  if (removedTrailingCommas) action(actions, "remove-trailing-commas", removedTrailingCommas);
  if (quotedKeys) action(actions, "quote-unquoted-keys", quotedKeys);
  if (normalizedLiterals) action(actions, "normalize-python-literals", normalizedLiterals);
  return out;
}

/**
 * Close a truncated payload without inventing content:
 *  - an open string is closed as-is (warning: it may be cut mid-value)
 *  - a dangling escape is dropped
 *  - a partial true/false/null literal is completed only when unambiguous
 *  - a key or colon with no value gets an explicit null (warning)
 *  - open containers are closed in stack order
 */
function completeTruncation(text, actions, warnings) {
  const stack = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") {
      if (stack.length && stack[stack.length - 1] === CLOSE_TO_OPEN[ch]) stack.pop();
    }
  }

  if (!inString && stack.length === 0) return text;

  let out = text;
  if (inString) {
    if (escaped) {
      out = out.slice(0, -1);
      action(actions, "drop-dangling-escape");
    }
    out += '"';
    action(actions, "close-truncated-string");
    warnings.push("input ended inside a string; the string was closed as-is and may be cut off mid-value");
  }

  const trimmed = out.replace(/\s+$/, "");

  // Partial literal at the end, e.g. {"ok": tru
  const partial = trimmed.match(/(?:^|[\s:\[,])(tru|fals|nul)$/);
  if (partial) {
    const completion = { tru: "e", fals: "e", nul: "l" }[partial[1]];
    out = trimmed + completion;
    action(actions, "complete-partial-literal", partial[1] + completion);
    warnings.push(`partial literal "${partial[1]}" was completed to "${partial[1] + completion}"`);
  } else if (/:\s*$/.test(trimmed)) {
    out = trimmed + "null";
    action(actions, "insert-null-for-missing-value");
    warnings.push("input ended after ':'; null was inserted for the missing value");
  } else if (/,\s*$/.test(trimmed)) {
    out = trimmed.slice(0, -1);
    action(actions, "remove-dangling-comma");
  } else if (stack[stack.length - 1] === "{" && /"[^"]*"\s*$/.test(trimmed) && !/:\s*"[^"]*"\s*$/.test(trimmed)) {
    // Ends with a bare key and no colon/value, e.g. {"name"
    const beforeKey = trimmed.slice(0, trimmed.lastIndexOf('"', trimmed.length - 2));
    if (/[{,]\s*$/.test(beforeKey)) {
      out = trimmed + ":null";
      action(actions, "insert-null-for-missing-value");
      warnings.push("input ended after an object key; null was inserted for the missing value");
    }
  }

  if (stack.length) {
    const closers = stack.reverse().map((open) => OPEN_TO_CLOSE[open]).join("");
    out += closers;
    action(actions, "close-truncated-containers", closers);
    warnings.push(`input was truncated; closed ${closers.length} open container(s) with "${closers}"`);
  }
  return out;
}

/**
 * Repair LLM-produced JSON-ish text.
 *
 * @param {string} input Raw model output.
 * @returns {{ok: boolean, value: any, text: string,
 *            actions: Array<{type: string, detail?: any}>,
 *            warnings: string[], error?: string}}
 *   `value` is the parsed JSON value when `ok` is true, otherwise null.
 *   `text` is the repaired JSON text (or the best attempt when not ok).
 */
export function repairJson(input) {
  if (typeof input !== "string") {
    throw new TypeError("repairJson expects a string");
  }
  const actions = [];
  const warnings = [];

  let text = stripEnvelope(input, actions);
  if (text === "") {
    return { ok: false, value: null, text, actions, warnings, error: "input is empty" };
  }

  // Fast path: already valid JSON. Report no repairs.
  try {
    const value = JSON.parse(text);
    return { ok: true, value, text, actions: [], warnings: [] };
  } catch {
    // fall through to repair
  }

  text = extractFence(text, actions);
  text = extractJsonSpan(text, actions);
  text = normalizeSyntax(text, actions, warnings);
  text = completeTruncation(text, actions, warnings);

  try {
    const value = JSON.parse(text);
    return { ok: true, value, text, actions, warnings };
  } catch (err) {
    return {
      ok: false,
      value: null,
      text,
      actions,
      warnings,
      error: `could not repair into valid JSON: ${err.message}`,
    };
  }
}

export default repairJson;
