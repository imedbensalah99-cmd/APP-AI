#!/usr/bin/env node
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {inspectAuditExport} from './inspect.mjs';

const args = process.argv.slice(2);
if (args.length !== 1 || args[0].startsWith('-')) {
  process.stderr.write('Usage: node cli.mjs <audit-export.json>\n');
  process.exitCode = 2;
} else {
  try {
    const path = resolve(args[0]);
    const input = await readFile(path, 'utf8');
    const report = inspectAuditExport(input);
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (!report.valid) process.exitCode = 1;
  } catch (error) {
    process.stderr.write((error?.message ?? 'Audit inspection failed') + '\n');
    process.exitCode = 2;
  }
}
