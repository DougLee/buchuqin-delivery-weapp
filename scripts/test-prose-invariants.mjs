import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "src");

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|vue|scss|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

test("ADR-0004: no test-login or mock-login backdoors in delivery-weapp src", () => {
  for (const file of walk(SRC)) {
    const code = stripComments(fs.readFileSync(file, "utf8"));
    assert.doesNotMatch(
      code,
      /['"`]\/?auth\/(?:test-login|mock-login)|ALLOW_TEST_LOGIN/,
      `Forbidden demo/mock endpoint in ${path.relative(ROOT, file)}`,
    );
  }
});

test("ADR-0005: request layer enforces typed ApiError classification", () => {
  const reqFile = fs.readFileSync(path.join(SRC, "api/request.ts"), "utf8");
  assert.match(reqFile, /export\s+type\s+ApiErrorKind\s*=\s*["']business["']\s*\|\s*["']network["']\s*\|\s*["']server["']/);
  assert.match(reqFile, /export\s+class\s+ApiError\s+extends\s+Error/);
});

test("Night role invariant: nightMode and newOrderPoller gate night features via building-manager", () => {
  const nightMode = stripComments(fs.readFileSync(path.join(SRC, "utils/nightMode.ts"), "utf8"));
  assert.match(nightMode, /staffRole\s*===\s*['"]building-manager['"]/);
  assert.doesNotMatch(nightMode, /intern-building-manager/);

  const poller = stripComments(fs.readFileSync(path.join(SRC, "utils/newOrderPoller.ts"), "utf8"));
  assert.match(poller, /canViewNightHistory\(/);
});

test("Night refund status invariant: aftersales checks 'succeeded' (backend enum)", () => {
  const aftersales = fs.readFileSync(path.join(SRC, "pages/night/aftersales.vue"), "utf8");
  assert.match(aftersales, /["']succeeded["']/);
});

test("Night theme invariant: no stale auto-generated indigo MASTER.md palette in night pages", () => {
  const nightDir = path.join(SRC, "pages/night");
  for (const file of walk(nightDir)) {
    const raw = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(
      raw,
      /#4F46E5|#EEF2FF|design-system\/.*MASTER\.md/i,
      `Stale auto-generated MASTER.md token found in ${path.relative(ROOT, file)}`,
    );
  }
});
