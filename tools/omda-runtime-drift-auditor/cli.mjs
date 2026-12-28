#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { compareSnapshots, formatReport, readSnapshot } from './index.mjs';

const args = process.argv.slice(2);
if (args.length < 2 || args.length > 5 || args[0] === '--help') {
  console.log('Usage: node tools/omda-runtime-drift-auditor/cli.mjs <baseline.json> <current.json> [--json|--markdown] [--out report-file]');
  process.exit(args[0] === '--help' ? 0 : 1);
}
const [baselinePath, currentPath, ...flags] = args;
let format = 'markdown';
let outputPath;
for (let i = 0; i < flags.length; i++) {
  if (flags[i] === '--json') format = 'json';
  else if (flags[i] === '--markdown') format = 'markdown';
  else if (flags[i] === '--out' && flags[i + 1]) outputPath = flags[++i];
  else {
    console.error(`Unknown or incomplete option: ${flags[i]}`);
    process.exit(1);
  }
}
try {
  const [baseline, current] = await Promise.all([readSnapshot(baselinePath), readSnapshot(currentPath)]);
  const report = compareSnapshots(baseline, current);
  const content = format === 'json' ? JSON.stringify(report, null, 2) + '\n' : formatReport(report);
  if (outputPath) await writeFile(outputPath, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  else process.stdout.write(content);
  process.exitCode = report.decision === 'regression' ? 2 : report.decision === 'hold' ? 3 : 0;
} catch (error) {
  console.error(`Drift audit failed: ${error.message}`);
  process.exitCode = 1;
}
