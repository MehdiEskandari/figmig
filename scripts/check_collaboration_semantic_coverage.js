#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_COMPLETION_AUDIT = "trash/collaboration-audit/completion-audit.json";
const DEFAULT_OUTPUT = "trash/collaboration-audit/completion-semantic-coverage.json";

function portablePath(repoRoot, file) {
  const relative = path.relative(repoRoot, file);
  return relative && !relative.startsWith("..")
    ? relative.replaceAll(path.sep, "/")
    : relative;
}

function resolveReference(repoRoot, sourceFile, reference) {
  if (typeof reference !== "string" || !reference.trim()) return null;
  const candidates = path.isAbsolute(reference)
    ? [path.normalize(reference)]
    : [
      path.resolve(path.dirname(sourceFile), reference),
      path.resolve(repoRoot, reference),
    ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function addMismatch(mismatches, field, expected, actual) {
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    mismatches.push({ field, expected, actual });
  }
}

function auditCompletionSemanticCoverage(options = {}) {
  const repoRoot = path.resolve(options.repoRoot || process.cwd());
  const completionFile = path.resolve(repoRoot, options.completionPath || DEFAULT_COMPLETION_AUDIT);
  const outputFile = path.resolve(repoRoot, options.outputPath || DEFAULT_OUTPUT);
  const structuralErrors = [];
  const summaryMismatches = [];
  const missingChecks = [];
  const failedChecks = [];
  const completion = readJson(completionFile);
  const summaryFile = resolveReference(repoRoot, completionFile, completion.authoritativeCurrentRun);

  if (!summaryFile) {
    structuralErrors.push({
      field: "authoritativeCurrentRun",
      reason: "missing-matrix-summary",
      reference: completion.authoritativeCurrentRun ?? null,
    });
  }

  const matrix = summaryFile ? readJson(summaryFile) : { engines: [] };
  if (!Array.isArray(matrix.engines) || matrix.engines.length === 0) {
    structuralErrors.push({ field: "engines", reason: "missing-engine-results" });
  }

  const engineReports = [];
  const seenEngineNames = new Set();
  for (const entry of Array.isArray(matrix.engines) ? matrix.engines : []) {
    const engine = typeof entry?.engine === "string" ? entry.engine.trim() : "";
    if (!engine) {
      structuralErrors.push({ field: "engine", reason: "missing-engine-name" });
      continue;
    }
    if (seenEngineNames.has(engine)) {
      structuralErrors.push({ field: "engine", reason: "duplicate-engine-name", engine });
      continue;
    }
    seenEngineNames.add(engine);
    const resultFile = summaryFile
      ? resolveReference(repoRoot, summaryFile, entry.result)
      : null;
    if (!resultFile) {
      structuralErrors.push({
        field: "result",
        reason: "missing-engine-result",
        engine,
        reference: entry.result ?? null,
      });
      continue;
    }
    const result = readJson(resultFile);
    if (!result.checks || typeof result.checks !== "object" || Array.isArray(result.checks)) {
      structuralErrors.push({ field: "checks", reason: "invalid-check-map", engine });
      continue;
    }
    const values = Object.values(result.checks);
    engineReports.push({
      engine,
      resultFile,
      checks: result.checks,
      checkCount: values.length,
      allChecksPassed: values.every((value) => value === true),
      browserErrors: Array.isArray(result.browserErrors) ? result.browserErrors.length : 0,
      httpFailures: Array.isArray(result.httpFailures) ? result.httpFailures.length : 0,
    });
  }

  const requirements = Array.isArray(completion.requirements) ? completion.requirements : [];
  if (requirements.length === 0) {
    structuralErrors.push({ field: "requirements", reason: "missing-requirements" });
  }
  const claimedChecks = new Set();
  const requirementCoverage = [];
  let declaredCheckMappings = 0;
  for (const requirement of requirements) {
    const requirementId = typeof requirement?.id === "string" ? requirement.id : "";
    const executableChecks = Array.isArray(requirement?.executableChecks)
      ? requirement.executableChecks
      : [];
    if (!requirementId) {
      structuralErrors.push({ field: "requirements.id", reason: "missing-requirement-id" });
    }
    if (new Set(executableChecks).size !== executableChecks.length) {
      structuralErrors.push({
        field: "requirements.executableChecks",
        reason: "duplicate-check-within-requirement",
        requirement: requirementId || null,
      });
    }
    for (const check of executableChecks) {
      if (typeof check !== "string" || !check.trim()) {
        structuralErrors.push({
          field: "requirements.executableChecks",
          reason: "invalid-check-name",
          requirement: requirementId || null,
        });
        continue;
      }
      declaredCheckMappings += 1;
      claimedChecks.add(check);
      const engines = {};
      for (const report of engineReports) {
        const exists = Object.prototype.hasOwnProperty.call(report.checks, check);
        const value = exists ? report.checks[check] : null;
        engines[report.engine] = exists ? value : "missing";
        if (!exists) {
          missingChecks.push({ requirement: requirementId, check, engine: report.engine });
        } else if (value !== true) {
          failedChecks.push({ requirement: requirementId, check, engine: report.engine, actual: value });
        }
      }
      requirementCoverage.push({
        requirement: requirementId,
        check,
        engines,
        allEnginesPassed: engineReports.length > 0
          && Object.values(engines).every((value) => value === true),
      });
    }
  }

  const actualCheckCounts = engineReports.map((report) => report.checkCount);
  const actualAggregateChecks = actualCheckCounts.reduce((total, count) => total + count, 0);
  const actualAllChecksPassed = engineReports.length > 0
    && engineReports.every((report) => report.allChecksPassed);
  const actualBrowserErrors = engineReports.reduce((total, report) => total + report.browserErrors, 0);
  const actualHttpFailures = engineReports.reduce((total, report) => total + report.httpFailures, 0);
  const expectedChecksPerEngine = actualCheckCounts.length > 0
    && actualCheckCounts.every((count) => count === actualCheckCounts[0])
    ? actualCheckCounts[0]
    : actualCheckCounts;

  addMismatch(summaryMismatches, "checksPerEngine", expectedChecksPerEngine, matrix.checksPerEngine);
  addMismatch(summaryMismatches, "aggregateChecks", actualAggregateChecks, matrix.aggregateChecks);
  addMismatch(summaryMismatches, "allChecksPassed", actualAllChecksPassed, matrix.allChecksPassed);
  addMismatch(summaryMismatches, "unexpectedBrowserErrors", actualBrowserErrors, matrix.unexpectedBrowserErrors);
  addMismatch(summaryMismatches, "unexpectedHttpFailures", actualHttpFailures, matrix.unexpectedHttpFailures);

  const matrixChecks = new Set(engineReports.flatMap((report) => Object.keys(report.checks)));
  const unclaimedMatrixChecks = [...matrixChecks].filter((check) => !claimedChecks.has(check)).sort();
  const status = structuralErrors.length === 0
    && summaryMismatches.length === 0
    && missingChecks.length === 0
    && failedChecks.length === 0
    ? "passed"
    : "failed";
  const report = {
    schemaVersion: 1,
    auditedAt: options.now || new Date().toISOString(),
    scope: "Semantic mapping from declared collaboration requirements to the authoritative cross-engine result maps",
    boundary: "A pass proves that every declared executable check exists and is true in each recorded engine result, and that the matrix summary matches those files. It does not independently replay browser behavior or qualify external production systems.",
    status,
    source: portablePath(repoRoot, completionFile),
    matrixSummary: summaryFile ? portablePath(repoRoot, summaryFile) : completion.authoritativeCurrentRun ?? null,
    summary: {
      requirements: requirements.length,
      declaredCheckMappings,
      uniqueDeclaredChecks: claimedChecks.size,
      engines: engineReports.length,
      checksPerEngine: expectedChecksPerEngine,
      aggregateChecks: actualAggregateChecks,
      missingChecks: missingChecks.length,
      failedChecks: failedChecks.length,
      summaryMismatches: summaryMismatches.length,
      structuralErrors: structuralErrors.length,
      unclaimedMatrixChecks: unclaimedMatrixChecks.length,
    },
    engineResults: engineReports.map((report) => ({
      engine: report.engine,
      resultPath: portablePath(repoRoot, report.resultFile),
      checkCount: report.checkCount,
      allChecksPassed: report.allChecksPassed,
      browserErrors: report.browserErrors,
      httpFailures: report.httpFailures,
    })),
    structuralErrors,
    summaryMismatches,
    missingChecks,
    failedChecks,
    unclaimedMatrixChecks,
    requirementCoverage,
  };

  if (options.write !== false) {
    fs.mkdirSync(path.dirname(outputFile), { recursive: true });
    fs.writeFileSync(outputFile, `${JSON.stringify(report, null, 2)}\n`);
  }
  return report;
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--completion") options.completionPath = argv[++index];
    else if (argument === "--output") options.outputPath = argv[++index];
    else if (argument === "--no-write") options.write = false;
    else throw new Error(`Unknown argument: ${argument}`);
  }
  return options;
}

if (require.main === module) {
  try {
    const report = auditCompletionSemanticCoverage(parseArgs(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.status === "passed" ? 0 : 1;
  } catch (error) {
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  auditCompletionSemanticCoverage,
  resolveReference,
};
