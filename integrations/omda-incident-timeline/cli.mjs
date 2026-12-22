#!/usr/bin/env node
import { readFile, open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildIncidentTimeline } from './timeline.mjs';

const MAX_INPUT_BYTES = 1_048_576;
const [inputArg, outputArg, sinceArg, untilArg] = process.argv.slice(2);
if (!inputArg || !outputArg || process.argv.length > 6) {
  console.error('Usage: node cli.mjs <input.json> <output.json> [since-ms] [until-ms]');
  process.exitCode = 2;
} else {
  try {
    const inputPath = resolve(inputArg);
    const outputPath = resolve(outputArg);
    if (inputPath === outputPath) throw new Error('Input and output paths must differ');
    const raw = await readFile(inputPath);
    if (raw.byteLength > MAX_INPUT_BYTES) throw new Error('Input exceeds 1 MiB limit');
    const parsed = JSON.parse(raw.toString('utf8'));
    const sinceMs = sinceArg === undefined ? 0 : Number(sinceArg);
    const untilMs = untilArg === undefined ? Number.MAX_SAFE_INTEGER : Number(untilArg);
    const report = buildIncidentTimeline(parsed, { sinceMs, untilMs });
    const handle = await open(outputPath, 'wx', 0o600);
    try {
      await handle.writeFile(JSON.stringify(report, null, 2) + '\n', 'utf8');
    } finally {
      await handle.close();
    }
    console.log(JSON.stringify({ written: true, entries: report.summary.total, uniqueRequests: report.summary.uniqueRequests }));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Unable to build incident timeline');
    process.exitCode = 1;
  }
}
