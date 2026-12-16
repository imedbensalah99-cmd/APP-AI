#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { evaluateRelease } from "./index.mjs";

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  process.stderr.write("Usage: node cli.mjs <input.json> <output.json>\\n");
  process.exit(2);
}
try {
  const raw = await readFile(inputPath, "utf8");
  if (Buffer.byteLength(raw) > 16 * 1024) throw new Error("input exceeds 16 KiB");
  const report = evaluateRelease(JSON.parse(raw));
  await writeFile(outputPath, JSON.stringify(report, null, 2) + "\\n", { flag: "wx", mode: 0o600 });
  process.exitCode = report.readiness === "ready" ? 0 : 1;
} catch (error) {
  process.stderr.write(`release-readiness: ${error.message}\\n`);
  process.exitCode = 2;
}
