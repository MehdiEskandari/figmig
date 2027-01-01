"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { auditCompletionSemanticCoverage } = require("./check_collaboration_semantic_coverage.js");

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function fixture() {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "figmig-semantic-coverage-"));
  const auditDir = path.join(repoRoot, "trash", "audit");
  fs.mkdirSync(auditDir, { recursive: true });
  writeJson(path.join(auditDir, "completion.json"), {
    authoritativeCurrentRun: "matrix.json",
    requirements: [
      { id: "awareness", executableChecks: ["presence", "identityDeduplication"] },
    ],
  });
  writeJson(path.join(auditDir, "matrix.json"), {
    checksPerEngine: 2,
    aggregateChecks: 4,
    allChecksPassed: true,
    unexpectedBrowserErrors: 0,
    unexpectedHttpFailures: 0,
    engines: [
      { engine: "chromium", result: "chromium.json" },
      { engine: "safari", result: "safari.json" },
    ],
  });
  for (const engine of ["chromium", "safari"]) {
    writeJson(path.join(auditDir, `${engine}.json`), {
      checks: { presence: true, identityDeduplication: true },
      browserErrors: [],
      httpFailures: [],
    });
  }
  return { repoRoot, auditDir };
}

function run(repoRoot) {
  return auditCompletionSemanticCoverage({
    repoRoot,
    completionPath: "trash/audit/completion.json",
    write: false,
    now: "2026-07-19T00:00:00Z",
  });
}

test("maps every declared requirement check to every engine result", (t) => {
  const { repoRoot } = fixture();
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const report = run(repoRoot);
  assert.equal(report.status, "passed");
  assert.equal(report.summary.declaredCheckMappings, 2);
  assert.equal(report.summary.uniqueDeclaredChecks, 2);
  assert.equal(report.summary.engines, 2);
  assert.equal(report.summary.aggregateChecks, 4);
  assert.equal(report.summary.missingChecks, 0);
  assert.equal(report.requirementCoverage.every((row) => row.allEnginesPassed), true);
});

test("fails when one engine omits a declared check", (t) => {
  const { repoRoot, auditDir } = fixture();
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  writeJson(path.join(auditDir, "safari.json"), {
    checks: { presence: true },
    browserErrors: [],
    httpFailures: [],
  });
  const report = run(repoRoot);
  assert.equal(report.status, "failed");
  assert.deepEqual(report.missingChecks, [
    { requirement: "awareness", check: "identityDeduplication", engine: "safari" },
  ]);
});

test("fails when a declared check is present but not true", (t) => {
  const { repoRoot, auditDir } = fixture();
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  writeJson(path.join(auditDir, "safari.json"), {
    checks: { presence: true, identityDeduplication: false },
    browserErrors: [],
    httpFailures: [],
  });
  const report = run(repoRoot);
  assert.equal(report.status, "failed");
  assert.equal(report.summary.failedChecks, 1);
  assert.deepEqual(report.failedChecks[0], {
    requirement: "awareness",
    check: "identityDeduplication",
    engine: "safari",
    actual: false,
  });
});

test("fails when summary totals drift from the engine result files", (t) => {
  const { repoRoot, auditDir } = fixture();
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const matrixFile = path.join(auditDir, "matrix.json");
  const matrix = JSON.parse(fs.readFileSync(matrixFile, "utf8"));
  matrix.aggregateChecks = 99;
  writeJson(matrixFile, matrix);
  const report = run(repoRoot);
  assert.equal(report.status, "failed");
  assert.deepEqual(report.summaryMismatches, [
    { field: "aggregateChecks", expected: 4, actual: 99 },
  ]);
});
