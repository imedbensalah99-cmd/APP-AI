#!/usr/bin/env node
import { analyzeFile } from './index.mjs';
const path = process.argv[2];
if (!path || process.argv.length !== 3) {
  process.stderr.write('Usage: node cli.mjs <render-config-export.json>\\n');
  process.exit(2);
}
try {
  const report = await analyzeFile(path);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\\n`);
  process.exitCode = report.counts.critical ? 1 : 0;
} catch (error) {
  process.stderr.write(`${error.message}\\n`);
  process.exitCode = 2;
}
