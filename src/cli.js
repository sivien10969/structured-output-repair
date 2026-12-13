#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { repairJson } from "./index.js";

const args = process.argv.slice(2);
const report = args.includes("--report");
const pretty = args.includes("--pretty") || report;
const file = args.find((arg) => !arg.startsWith("--"));

if (args.includes("--help") || args.includes("-h")) {
  console.log(`Usage: structured-output-repair [--report] [--pretty] [file]

Reads LLM output from a file, or stdin when no file (or "-") is given.
Prints the repaired JSON to stdout. Repairs and warnings go to stderr,
unless --report is used, in which case a JSON envelope with
{ ok, value, text, actions, warnings } is printed instead.

Exit codes: 0 = repaired (or already valid), 1 = could not repair, 2 = usage/IO error.`);
  process.exit(0);
}

let input;
try {
  input =
    file && file !== "-"
      ? await readFile(file, "utf8")
      : await new Promise((resolve, reject) => {
          let data = "";
          process.stdin.setEncoding("utf8");
          process.stdin.on("data", (chunk) => (data += chunk));
          process.stdin.on("end", () => resolve(data));
          process.stdin.on("error", reject);
        });
} catch (err) {
  console.error(`error: ${err.message}`);
  process.exit(2);
}

const result = repairJson(input);

if (report) {
  console.log(JSON.stringify(result, null, 2));
} else if (result.ok) {
  console.log(JSON.stringify(result.value, null, pretty ? 2 : 0));
  for (const a of result.actions) {
    console.error(`repair: ${a.type}${a.detail !== undefined ? ` (${a.detail})` : ""}`);
  }
  for (const w of result.warnings) console.error(`warning: ${w}`);
} else {
  console.error(`error: ${result.error}`);
  for (const w of result.warnings) console.error(`warning: ${w}`);
}

process.exit(result.ok ? 0 : 1);
