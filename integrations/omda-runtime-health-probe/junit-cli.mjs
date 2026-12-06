#!/usr/bin/env node
import { probeRuntime } from "./probe.mjs";
import { toJUnitXml } from "./junit.mjs";

const baseUrl = process.argv[2] || process.env.OMDA_RUNTIME_URL;
if (!baseUrl) {
  process.stderr.write("Usage: node junit-cli.mjs <https://runtime.example>\\n");
  process.exitCode = 2;
} else {
  try {
    const result = await probeRuntime(baseUrl);
    process.stdout.write(toJUnitXml(result));
    if (!result.ok) process.exitCode = 1;
  } catch {
    process.stderr.write("OMDA runtime probe could not produce a report. Check the URL and runtime configuration.\\n");
    process.exitCode = 2;
  }
}
