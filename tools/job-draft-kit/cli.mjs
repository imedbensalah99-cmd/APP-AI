#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { buildJobDraft } from "./index.mjs";

const MAX_INPUT_BYTES = 32 * 1024;
const path = process.argv[2];
if (!path || process.argv.length !== 3) {
  console.error("Usage: node tools/job-draft-kit/cli.mjs <input.json>");
  process.exit(2);
}
try {
  const raw = await readFile(path);
  if (raw.byteLength > MAX_INPUT_BYTES) throw new Error("Input exceeds 32 KiB");
  const input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  const result = buildJobDraft(input);
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  if (result.status === "needs_review") process.exitCode = 1;
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid JSON input" : error.message || "Draft generation failed");
  process.exitCode = 2;
}
