"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { auditEvidenceGraph } = require("./check_collaboration_evidence_graph.js");

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

function fixture() {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "figmig-evidence-graph-"));
  fs.mkdirSync(path.join(repoRoot, "trash", "audit", "nested"), { recursive: true });
  return repoRoot;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

test("recursively resolves evidence and verifies declared bytes and dimensions", (t) => {
  const repoRoot = fixture();
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const image = path.join(repoRoot, "trash", "audit", "nested", "proof.png");
  fs.writeFileSync(image, ONE_PIXEL_PNG);
  const hash = crypto.createHash("sha256").update(ONE_PIXEL_PNG).digest("hex");
  writeJson(path.join(repoRoot, "trash", "audit", "root.json"), {
    artifact: "nested/child.json",
  });
  writeJson(path.join(repoRoot, "trash", "audit", "nested", "child.json"), {
    proof: {
      evidenceRef: "proof.png",
      evidenceSha256: hash,
    },
    screenshot: {
      path: "proof.png",
      width: 1,
      height: 1,
      sha256: hash,
    },
  });

  const report = auditEvidenceGraph({
    repoRoot,
    roots: ["trash/audit/root.json"],
    write: false,
    now: "2026-07-19T00:00:00Z",
  });
  assert.equal(report.status, "passed");
  assert.equal(report.summary.jsonArtifactsParsed, 2);
  assert.equal(report.summary.missingReferences, 0);
  assert.equal(report.summary.integrityChecks, 3);
  assert.equal(report.summary.failedIntegrityChecks, 0);
});

test("fails a broken nested reference", (t) => {
  const repoRoot = fixture();
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  writeJson(path.join(repoRoot, "trash", "audit", "root.json"), {
    evidenceRef: "missing.png",
  });

  const report = auditEvidenceGraph({
    repoRoot,
    roots: ["trash/audit/root.json"],
    write: false,
  });
  assert.equal(report.status, "failed");
  assert.equal(report.summary.missingReferences, 1);
  assert.equal(report.missingReferences[0].reference, "missing.png");
});

test("reports example paths as non-qualifying placeholders", (t) => {
  const repoRoot = fixture();
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  writeJson(path.join(repoRoot, "trash", "audit", "root.json"), {
    template: "../../config/evidence.example.json",
  });
  writeJson(path.join(repoRoot, "config", "evidence.example.json"), {
    resultPath: "../trash/external/result.json",
  });

  const report = auditEvidenceGraph({
    repoRoot,
    roots: ["trash/audit/root.json"],
    write: false,
  });
  assert.equal(report.status, "passed");
  assert.equal(report.summary.templatePlaceholders, 1);
  assert.equal(report.summary.missingReferences, 0);
});

test("fails tampered hashes and declared PNG dimensions", (t) => {
  const repoRoot = fixture();
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const image = path.join(repoRoot, "trash", "audit", "proof.png");
  fs.writeFileSync(image, ONE_PIXEL_PNG);
  writeJson(path.join(repoRoot, "trash", "audit", "root.json"), {
    screenshot: {
      path: "proof.png",
      width: 2,
      height: 1,
      sha256: "0".repeat(64),
    },
  });

  const report = auditEvidenceGraph({
    repoRoot,
    roots: ["trash/audit/root.json"],
    write: false,
  });
  assert.equal(report.status, "failed");
  assert.equal(report.summary.failedIntegrityChecks, 2);
});

test("rejects evidence references outside the repository", (t) => {
  const repoRoot = fixture();
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const outside = path.join(os.tmpdir(), `figmig-outside-${process.pid}.txt`);
  fs.writeFileSync(outside, "outside");
  t.after(() => fs.rmSync(outside, { force: true }));
  writeJson(path.join(repoRoot, "trash", "audit", "root.json"), {
    evidenceRef: outside,
  });

  const report = auditEvidenceGraph({
    repoRoot,
    roots: ["trash/audit/root.json"],
    write: false,
  });
  assert.equal(report.status, "failed");
  assert.equal(report.summary.outsideRepository, 1);
});
