#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { compareVacancySkills } from "./index.mjs";

const MAX_INPUT_BYTES = 24 * 1024;
const path = process.argv[2];
if (!path || process.argv.length !== 3) {
  console.error("Usage: node tools/vacancy-fit-checker/cli.mjs <input.json>");
  process.exit(2);
}

try {
  const bytes = await readFile(path);
  if (bytes.byteLength > MAX_INPUT_BYTES) throw new RangeError("Input exceeds 24 KiB");
  const input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  const result = compareVacancySkills(input);
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid JSON input" : error.message || "Comparison failed");
  process.exitCode = 2;
}
