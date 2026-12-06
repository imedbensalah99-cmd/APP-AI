const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function xmlEscape(value) {
  return String(value ?? "").replace(XML_INVALID, "").replace(/&/g, "&amp;")
    .replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function toJUnitXml(result) {
  if (!result || !Array.isArray(result.checks) || result.checks.length === 0) {
    throw new TypeError("invalid_probe_result");
  }
  for (const check of result.checks) {
    if (!check || typeof check.name !== "string" ||
        !["pass", "fail"].includes(check.status)) {
      throw new TypeError("invalid_probe_check");
    }
  }

  const failures = result.checks.filter(check => check.status === "fail");
  const cases = result.checks.map(check => {
    const name = xmlEscape(check.name);
    if (check.status === "pass") return `    <testcase classname="omda.runtime" name="${name}"/>`;
    const message = xmlEscape(check.reason || "unhealthy");
    const status = Number.isInteger(check.httpStatus) ? ` HTTP ${check.httpStatus}` : "";
    return `    <testcase classname="omda.runtime" name="${name}">\n      <failure message="${message}">${message}${status}</failure>\n    </testcase>`;
  }).join("\n");
  const timestamp = Number.isFinite(Date.parse(result.checkedAt))
    ? new Date(result.checkedAt).toISOString() : new Date(0).toISOString();

  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="OMDA Runtime Health" tests="${result.checks.length}" failures="${failures.length}" errors="0" skipped="0" timestamp="${timestamp}">\n${cases}\n</testsuite>\n`;
}
