import { readFile } from "node:fs/promises";
import { buildApplicationBundle } from "./index.mjs";

const MAX_INPUT_BYTES = 64 * 1024;
const path = process.argv[2];
if (!path || process.argv.length !== 3) {
  process.stderr.write("Usage: node tools/application-bundle/cli.mjs <input.json>\n");
  process.exitCode = 2;
} else {
  try {
    const bytes = await readFile(path);
    if (bytes.byteLength > MAX_INPUT_BYTES) throw new Error("Input exceeds 64 KiB limit");
    const input = JSON.parse(bytes.toString("utf8"));
    const result = buildApplicationBundle(input);
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    process.exitCode = result.status === "ready_for_human_review" ? 0 : 1;
  } catch (error) {
    process.stderr.write(`Application bundle failed: ${error.message}\n`);
    process.exitCode = 2;
  }
}
