import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_REGISTRY_PATH = 'docs/parity/coverage-registry.json';
const DEFAULT_CATALOG_PATH = 'apps/admin_app/product-maturity.json';

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
}

function percent(numerator, denominator) {
  return denominator > 0 ? round((numerator / denominator) * 100) : 0;
}

function timestamp(value, endOfDay = false) {
  if (!value) return null;
  const raw = String(value);
  const parsed = Date.parse(
    endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(raw)
      ? `${raw}T23:59:59.999Z`
      : raw,
  );
  return Number.isFinite(parsed) ? parsed : null;
}

function ageMs(value, nowMs, endOfDay = false) {
  const parsed = timestamp(value, endOfDay);
  return parsed == null ? null : Math.max(0, nowMs - parsed);
}

function isFresh(value, maximumAgeMs, nowMs, endOfDay = false) {
  const age = ageMs(value, nowMs, endOfDay);
  return age != null && age <= maximumAgeMs;
}

function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function resolveInside(repoRoot, relativePath) {
  const resolved = path.resolve(repoRoot, String(relativePath || ''));
  const relative = path.relative(repoRoot, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Parity measurement path escapes the repository: ${relativePath}`);
  }
  return resolved;
}

export function parseParityMatrix(content, options = {}) {
  const lines = String(content || '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length < 2) throw new Error('Parity matrix must include a header and at least one row.');
  const columns = lines[0].split('\t');
  const overallIndex = columns.indexOf('overall');
  if (overallIndex < 0) throw new Error('Parity matrix is missing the overall column.');
  const rows = lines.slice(1).map((line, index) => {
    const values = line.split('\t');
    if (values.length !== columns.length) {
      throw new Error(`Parity matrix row ${index + 2} has ${values.length} columns; expected ${columns.length}.`);
    }
    return Object.fromEntries(columns.map((column, columnIndex) => [column, values[columnIndex]]));
  });
  const counts = {};
  rows.forEach((row) => {
    const status = String(row.overall || 'unknown');
    counts[status] = (counts[status] || 0) + 1;
  });
  return {
    capabilityId: options.capabilityId || '',
    path: options.path || '',
    checkedAt: options.checkedAt || null,
    totalRows: rows.length,
    verifiedRows: counts.verified || 0,
    counts,
  };
}

export function loadParityMeasurementInputs(repoRoot) {
  const catalogPath = resolveInside(repoRoot, DEFAULT_CATALOG_PATH);
  const registryPath = resolveInside(repoRoot, DEFAULT_REGISTRY_PATH);
  const catalog = readJson(catalogPath, {});
  const registry = readJson(registryPath, {
    schemaVersion: 1,
    goalId: 'figma',
    domains: [],
    requiredDimensions: [],
    measurementPolicy: {},
  });
  const matrices = [];
  for (const domain of registry.domains || []) {
    if (!domain?.matrixPath) continue;
    try {
      const matrixPath = resolveInside(repoRoot, domain.matrixPath);
      const metadata = domain.metadataPath
        ? readJson(resolveInside(repoRoot, domain.metadataPath), {})
        : {};
      matrices.push(parseParityMatrix(fs.readFileSync(matrixPath, 'utf8'), {
        capabilityId: domain.capabilityId,
        path: domain.matrixPath,
        checkedAt: metadata.checkedAt || domain.checkedAt || null,
      }));
    } catch (error) {
      matrices.push({
        capabilityId: domain.capabilityId,
        path: domain.matrixPath,
        checkedAt: null,
        totalRows: 0,
        verifiedRows: 0,
        counts: {},
        error: error.message,
      });
    }
  }
  return { catalog, registry, matrices };
}

function validationSummary(evidenceSnapshot, policy, nowMs) {
  const checks = Array.isArray(evidenceSnapshot?.checks) ? evidenceSnapshot.checks : [];
  const maximumAgeMs = Math.max(1, Number(policy.validationMaxAgeMinutes) || 30) * 60_000;
  const decorated = checks.map((check) => {
    const verifiedAt = check.verifiedAtTime || check.verifiedAt || null;
    const fresh = check.source === 'automatic'
      && isFresh(verifiedAt, maximumAgeMs, nowMs, !check.verifiedAtTime);
    return { ...check, verifiedAt, fresh };
  });
  const recordedPassing = decorated.filter((check) => check.status === 'passing').length;
  const freshChecks = decorated.filter((check) => check.fresh);
  const freshPassing = freshChecks.filter((check) => check.status === 'passing').length;
  const freshFailing = freshChecks.filter((check) => ['failing', 'blocked'].includes(check.status)).length;
  const freshWarning = freshChecks.filter((check) => check.status === 'warning').length;
  const total = decorated.length;
  const reviewCapabilityIds = Array.isArray(evidenceSnapshot?.reviewCapabilityIds)
    ? evidenceSnapshot.reviewCapabilityIds
    : [];
  let state = 'unavailable';
  if (evidenceSnapshot?.running) state = 'running';
  else if (total && freshChecks.length < total) state = 'stale';
  else if (freshFailing) state = 'failing';
  else if (freshWarning) state = 'warning';
  else if (total && freshPassing === total) state = 'passing';
  return {
    available: evidenceSnapshot?.available !== false && total > 0,
    running: !!evidenceSnapshot?.running,
    state,
    total,
    recordedPassing,
    recordedFailing: decorated.filter((check) => check.status === 'failing').length,
    recordedBlocked: decorated.filter((check) => check.status === 'blocked').length,
    recordedWarning: decorated.filter((check) => check.status === 'warning').length,
    recordedPassPercent: percent(recordedPassing, total),
    freshCheckCount: freshChecks.length,
    freshPassing,
    freshFailing,
    freshWarning,
    freshCoveragePercent: percent(freshChecks.length, total),
    allFreshPassing: total > 0 && freshPassing === total,
    stale: total === 0 || freshChecks.length < total,
    freshnessWindowMinutes: maximumAgeMs / 60_000,
    lastRunCompletedAt: evidenceSnapshot?.lastRunCompletedAt || null,
    reviewRequired: !!evidenceSnapshot?.reviewRequired,
    reviewCapabilityIds,
    reviewCapabilityCount: reviewCapabilityIds.length,
    error: evidenceSnapshot?.error || null,
  };
}

function assessmentSummary(catalog, goalId, policy, nowMs) {
  const capabilities = Array.isArray(catalog?.capabilities) ? catalog.capabilities : [];
  const statusScale = catalog?.statusScale || {};
  const weighted = capabilities
    .map((capability) => ({
      capability,
      weight: Math.max(0, Number(capability?.weights?.[goalId]) || 0),
      score: Math.max(0, Number(statusScale?.[capability?.status]?.score) || 0),
    }))
    .filter((entry) => entry.weight > 0);
  const totalWeight = weighted.reduce((sum, entry) => sum + entry.weight, 0);
  const weightedScore = weighted.reduce((sum, entry) => sum + (entry.weight * entry.score), 0);
  const maximumAgeMs = Math.max(1, Number(policy.assessmentMaxAgeDays) || 7) * 86_400_000;
  const lastVerified = catalog?.lastVerified || null;
  return {
    available: totalWeight > 0,
    goalId,
    score: totalWeight > 0 ? round(weightedScore / totalWeight) : null,
    totalWeight,
    capabilityCount: weighted.length,
    lastVerified,
    stale: !isFresh(lastVerified, maximumAgeMs, nowMs, true),
    freshnessWindowDays: maximumAgeMs / 86_400_000,
    label: 'Audited implementation maturity',
    isMeasuredParity: false,
  };
}

export function calculateParityMeasurement(options = {}) {
  const catalog = options.catalog || {};
  const registry = options.registry || {};
  const matrices = Array.isArray(options.matrices) ? options.matrices : [];
  const dashboard = options.dashboard || {};
  const evidenceSnapshot = options.evidenceSnapshot || null;
  const nowDate = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
  const nowMs = Number.isFinite(nowDate.getTime()) ? nowDate.getTime() : Date.now();
  const measuredAt = new Date(nowMs).toISOString();
  const policy = registry.measurementPolicy || {};
  const goalId = registry.goalId || 'figma';
  const requiredDimensions = Array.isArray(registry.requiredDimensions)
    ? registry.requiredDimensions
    : [];
  const registryByCapability = new Map(
    (registry.domains || []).map((domain) => [domain.capabilityId, domain]),
  );
  const matrixByCapability = new Map(matrices.map((matrix) => [matrix.capabilityId, matrix]));
  const weightedCapabilities = (catalog.capabilities || [])
    .map((capability) => ({
      id: capability.id,
      weight: Math.max(0, Number(capability?.weights?.[goalId]) || 0),
    }))
    .filter((capability) => capability.weight > 0);
  const totalWeight = weightedCapabilities.reduce((sum, capability) => sum + capability.weight, 0);
  const matrixMaximumAgeMs = Math.max(1, Number(policy.matrixMaxAgeDays) || 7) * 86_400_000;

  const domains = weightedCapabilities.map((capability) => {
    const registration = registryByCapability.get(capability.id) || {};
    const matrix = matrixByCapability.get(capability.id) || null;
    const hasLedger = !!matrix && !matrix.error && matrix.totalRows > 0;
    const availableDimensions = Array.isArray(registration.availableDimensions)
      ? registration.availableDimensions
      : [];
    const dimensionsComplete = requiredDimensions.length > 0
      && requiredDimensions.every((dimension) => availableDimensions.includes(dimension));
    const measurementReady = hasLedger
      && registration.measurementReady === true
      && dimensionsComplete;
    const fresh = hasLedger
      && isFresh(matrix.checkedAt, matrixMaximumAgeMs, nowMs, true);
    const verifiedFraction = hasLedger ? matrix.verifiedRows / matrix.totalRows : 0;
    const weightedContribution = totalWeight > 0
      ? (capability.weight / totalWeight) * 100 * verifiedFraction
      : 0;
    return {
      capabilityId: capability.id,
      weight: capability.weight,
      matrixPath: registration.matrixPath || null,
      hasLedger,
      measurementReady,
      availableDimensions,
      missingDimensions: requiredDimensions.filter((dimension) => !availableDimensions.includes(dimension)),
      fresh,
      checkedAt: matrix?.checkedAt || null,
      totalRows: matrix?.totalRows || 0,
      verifiedRows: matrix?.verifiedRows || 0,
      counts: matrix?.counts || {},
      error: matrix?.error || null,
      weightedContribution: round(weightedContribution, 2),
    };
  });

  const ledgerDomains = domains.filter((domain) => domain.hasLedger);
  const readyDomains = domains.filter((domain) => domain.measurementReady);
  const freshReadyDomains = readyDomains.filter((domain) => domain.fresh);
  const ledgerWeight = ledgerDomains.reduce((sum, domain) => sum + domain.weight, 0);
  const readyWeight = readyDomains.reduce((sum, domain) => sum + domain.weight, 0);
  const freshReadyWeight = freshReadyDomains.reduce((sum, domain) => sum + domain.weight, 0);
  const historicalRecordedProofPercent = round(
    ledgerDomains.reduce((sum, domain) => sum + domain.weightedContribution, 0),
    2,
  );
  const currentRecordedProofPercent = round(
    ledgerDomains.filter((domain) => domain.fresh)
      .reduce((sum, domain) => sum + domain.weightedContribution, 0),
    2,
  );
  const validation = validationSummary(evidenceSnapshot, policy, nowMs);
  const assessment = assessmentSummary(catalog, goalId, policy, nowMs);
  const inventory = {
    totalDomains: domains.length,
    registeredDomains: domains.filter((domain) => registryByCapability.has(domain.capabilityId)).length,
    ledgerDomains: ledgerDomains.length,
    measurementReadyDomains: readyDomains.length,
    totalWeight,
    ledgerWeight,
    measurementReadyWeight: readyWeight,
    ledgerCoveragePercent: percent(ledgerWeight, totalWeight),
    measurementReadyCoveragePercent: percent(readyWeight, totalWeight),
    missingCapabilityIds: domains.filter((domain) => !domain.hasLedger).map((domain) => domain.capabilityId),
    unreadyCapabilityIds: domains.filter((domain) => !domain.measurementReady).map((domain) => domain.capabilityId),
    requiredDimensions,
  };
  const proof = {
    totalRows: ledgerDomains.reduce((sum, domain) => sum + domain.totalRows, 0),
    verifiedRows: ledgerDomains.reduce((sum, domain) => sum + domain.verifiedRows, 0),
    historicalRecordedProofPercent,
    currentRecordedProofPercent,
    staleMatrixCount: ledgerDomains.filter((domain) => !domain.fresh).length,
    matrixFreshnessWindowDays: matrixMaximumAgeMs / 86_400_000,
    domains: ledgerDomains,
  };

  const inventoryReady = totalWeight > 0 && readyWeight >= totalWeight;
  const matricesFresh = inventoryReady && freshReadyWeight >= totalWeight;
  const exactReasons = [];
  if (!inventoryReady) {
    exactReasons.push(
      `Full-spectrum atomic evidence covers ${inventory.measurementReadyCoveragePercent}% of the weighted Figma surface.`,
    );
  }
  if (inventoryReady && !matricesFresh) exactReasons.push('One or more complete target matrices are stale.');
  if (!validation.allFreshPassing) exactReasons.push('The complete automated validation set is not fresh and passing.');
  if (validation.reviewRequired) {
    exactReasons.push(`${validation.reviewCapabilityCount} capability domain(s) have unpublished source changes.`);
  }
  const exactAvailable = inventoryReady
    && matricesFresh
    && validation.allFreshPassing
    && !validation.reviewRequired;
  const exactScore = round(
    readyDomains.reduce((sum, domain) => sum + domain.weightedContribution, 0),
    2,
  );
  const exactParity = {
    value: exactAvailable ? exactScore : null,
    display: exactAvailable ? `${exactScore}%` : 'Not scored',
    available: exactAvailable,
    state: exactAvailable
      ? 'measured'
      : (!inventoryReady ? 'inventory-incomplete' : 'evidence-not-current'),
    reason: exactAvailable
      ? 'Every weighted domain has a fresh full-spectrum atomic ledger and the validation gate is passing.'
      : exactReasons.join(' '),
    scoringRule: 'Verified rows score 1. Partial, unknown, blocked, unsupported, and stale rows score 0.',
  };
  const summary = dashboard.summary || {};
  const workflow = {
    progress: Number(summary.progress) || 0,
    parityGap: Number(summary.parityGap) || 0,
    evidenceGap: Number(summary.evidenceGap) || 0,
    tasks: Number(summary.tasks) || 0,
    completedTasks: Number(summary.completedTasks) || 0,
    activeAgents: Number(summary.activeAgents) || 0,
    pendingDecisions: Number(summary.pendingDecisions) || 0,
    pendingDirectives: Number(summary.pendingDirectives) || 0,
    label: 'Execution workflow progress',
    isMeasuredParity: false,
  };
  return {
    schemaVersion: 1,
    measuredAt,
    goalId,
    exactParity,
    inventory,
    proof,
    validation,
    assessment,
    workflow,
    domains,
  };
}

export function buildParityMeasurement(options = {}) {
  const inputs = loadParityMeasurementInputs(options.repoRoot || process.cwd());
  return calculateParityMeasurement({
    ...inputs,
    dashboard: options.dashboard,
    evidenceSnapshot: options.evidenceSnapshot,
    now: options.now,
  });
}
