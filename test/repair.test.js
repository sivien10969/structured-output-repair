import assert from "node:assert/strict";
import test from "node:test";
import { repairJson } from "../src/index.js";

const types = (result) => result.actions.map((a) => a.type);

test("valid JSON passes through with no repairs reported", () => {
  const result = repairJson('{"a": 1, "b": [true, null]}');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { a: 1, b: [true, null] });
  assert.deepEqual(result.actions, []);
  assert.deepEqual(result.warnings, []);
});

test("extracts JSON from a markdown code fence", () => {
  const result = repairJson("Here you go:\n```json\n{\"a\": 1}\n```\nHope that helps!");
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { a: 1 });
  assert.ok(types(result).includes("extract-code-fence"));
});

test("drops prose before and after the JSON value", () => {
  const result = repairJson('The answer is {"a": [1, 2]} as requested.');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { a: [1, 2] });
  assert.ok(types(result).includes("drop-prose-before-json"));
  assert.ok(types(result).includes("drop-prose-after-json"));
});

test("brackets inside strings do not confuse prose extraction", () => {
  const result = repairJson('result: {"note": "use } and ] carefully"} done');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { note: "use } and ] carefully" });
});

test("removes trailing commas in objects and arrays", () => {
  const result = repairJson('{"a": [1, 2,], "b": 3,}');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { a: [1, 2], b: 3 });
  assert.ok(types(result).includes("remove-trailing-commas"));
});

test("converts single-quoted strings and warns about ambiguity", () => {
  const result = repairJson("{'name': 'Umi', 'note': 'it\\'s fine'}");
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { name: "Umi", note: "it's fine" });
  assert.ok(types(result).includes("convert-single-quoted-strings"));
  assert.ok(result.warnings.length > 0);
});

test("escapes raw newlines and tabs inside strings", () => {
  const result = repairJson('{"text": "line one\nline two\tend"}');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { text: "line one\nline two\tend" });
  assert.ok(types(result).includes("escape-control-characters-in-strings"));
});

test("quotes unquoted keys and normalizes Python literals", () => {
  const result = repairJson("{ok: True, missing: None, items: [False]}");
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { ok: true, missing: null, items: [false] });
  assert.ok(types(result).includes("quote-unquoted-keys"));
  assert.ok(types(result).includes("normalize-python-literals"));
});

test("closes truncated containers without inventing values", () => {
  const result = repairJson('{"users": [{"id": 1}, {"id": 2}');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { users: [{ id: 1 }, { id: 2 }] });
  assert.ok(types(result).includes("close-truncated-containers"));
  assert.ok(result.warnings.some((w) => w.includes("truncated")));
});

test("closes a truncated string as-is and warns it may be cut off", () => {
  const result = repairJson('{"summary": "the model stopped mid-senten');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { summary: "the model stopped mid-senten" });
  assert.ok(types(result).includes("close-truncated-string"));
  assert.ok(result.warnings.some((w) => w.includes("cut off")));
});

test("completes an unambiguous partial literal", () => {
  const result = repairJson('{"ok": tru');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { ok: true });
  assert.ok(types(result).includes("complete-partial-literal"));
});

test("inserts explicit null for a missing value and warns", () => {
  const result = repairJson('{"score":');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { score: null });
  assert.ok(types(result).includes("insert-null-for-missing-value"));
  assert.ok(result.warnings.some((w) => w.includes("null was inserted")));
});

test("inserts explicit null after a bare truncated key", () => {
  const result = repairJson('{"name": "Umi", "score"');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { name: "Umi", score: null });
  assert.ok(result.warnings.some((w) => w.includes("null was inserted")));
});

test("removes a dangling comma at truncation point", () => {
  const result = repairJson("[1, 2, 3,");
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, [1, 2, 3]);
});

test("handles a combined messy LLM response", () => {
  const input = [
    "Sure! Here is the extracted data:",
    "```json",
    "{",
    "  'title': 'Weekly report',",
    '  "body": "first line',
    'second line",',
    "  'tags': ['ai', 'json',],",
    "  'published': True,",
    "}",
    "```",
  ].join("\n");
  const result = repairJson(input);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {
    title: "Weekly report",
    body: "first line\nsecond line",
    tags: ["ai", "json"],
    published: true,
  });
  assert.ok(result.actions.length >= 4);
});

test("unrepairable input returns ok:false with an error, never a guessed value", () => {
  const result = repairJson("no json here at all");
  assert.equal(result.ok, false);
  assert.equal(result.value, null);
  assert.ok(result.error);
});

test("empty input is an error", () => {
  const result = repairJson("   ");
  assert.equal(result.ok, false);
  assert.match(result.error, /empty/);
});

test("non-string input throws", () => {
  assert.throws(() => repairJson(42), TypeError);
});
