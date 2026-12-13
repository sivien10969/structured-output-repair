# structured-output-repair

Repair common LLM JSON output mistakes — Markdown code fences, surrounding
prose, trailing commas, single-quoted strings, raw newlines inside strings,
unquoted keys, Python-style literals, and truncated arrays/objects — while
reporting **every** change it makes.

Zero dependencies. Node.js 20+. Library and CLI.

## Why

Models asked for "JSON only" still return fenced blocks, explanations,
trailing commas, and half-finished arrays when they hit a token limit. Most
repair tools silently guess. This one returns the repaired value **plus** an
`actions` list of exactly what was changed and `warnings` for anything
ambiguous or lossy, so your pipeline can log, alert, or reject instead of
quietly ingesting altered data.

## Install

Not yet published to npm — install from source (Node.js 20+, zero runtime dependencies):

```bash
git clone https://github.com/sivien10969/structured-output-repair.git
cd structured-output-repair
npm test
npm run example
```

Then import from `./src/index.js`, or vendor the folder into your project.
The examples below use the package name as it will appear once published to npm.

## Library usage

```js
import { repairJson } from "structured-output-repair";

const result = repairJson(modelOutput);

if (result.ok) {
  use(result.value);
  if (result.warnings.length) log.warn(result.warnings);
} else {
  log.error(result.error);
}
```

`repairJson(input)` returns:

| Field      | Meaning                                                                 |
| ---------- | ----------------------------------------------------------------------- |
| `ok`       | Whether valid JSON was produced.                                        |
| `value`    | Parsed JSON value, or `null` when `ok` is false. Never a guessed value. |
| `text`     | The repaired JSON text (best attempt when `ok` is false).               |
| `actions`  | Every repair applied, e.g. `remove-trailing-commas`.                    |
| `warnings` | Ambiguous or lossy repairs that deserve a second look.                  |
| `error`    | Present only when `ok` is false.                                        |

Already-valid JSON passes through untouched with empty `actions`/`warnings`.

### Repairs performed

- Strip BOM; extract ```` ```json ```` code fences
- Drop prose before/after the JSON value (string-aware bracket matching)
- Remove trailing commas
- Convert single-quoted strings (with a warning: apostrophes are ambiguous)
- Escape raw newlines/tabs/control characters inside strings
- Quote unquoted object keys; normalize `True`/`False`/`None`
- Complete truncation safely: close open strings as-is, close open
  containers in order, complete unambiguous partial literals (`tru` → `true`),
  and insert an **explicit, warned-about** `null` only when a value is
  entirely missing. It never invents content.

## CLI usage

```bash
# From a file
npx structured-output-repair response.txt

# From stdin, with the full repair report
cat response.txt | npx structured-output-repair --report

# Pretty-print the repaired JSON (repairs/warnings go to stderr)
npx structured-output-repair --pretty response.txt
```

Exit codes: `0` repaired or already valid, `1` could not repair, `2` usage/IO error.

## Examples

```bash
npm run example          # CLI --report on examples/messy-output.txt
node examples/basic.mjs  # library API on a truncated response
```

## Development

```bash
npm test
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md).

## License

Apache-2.0. See [LICENSE](LICENSE).
