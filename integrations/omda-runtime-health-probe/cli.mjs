#!/usr/bin/env node
import { probeRuntime } from './probe.mjs';

const baseUrl = process.argv[2] || process.env.OMDA_RUNTIME_URL;
if (!baseUrl) {
  process.stderr.write('Usage: node cli.mjs <https://runtime.example>\n');
  process.exitCode = 2;
} else {
  try {
    const result = await probeRuntime(baseUrl);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(JSON.stringify({ ok: false, error: error.message }) + '\n');
    process.exitCode = 2;
  }
}
