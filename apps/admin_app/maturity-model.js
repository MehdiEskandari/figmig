(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.ProductMaturityModel = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DAY_MS = 24 * 60 * 60 * 1000;
  const SEVERITY_SCORES = Object.freeze({
    critical: 4,
    high: 3,
    medium: 2,
    low: 1,
  });

  function round(value, precision = 1) {
    const factor = 10 ** precision;
    return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
  }

  function requireObject(value, path) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`${path} must be an object.`);
    }
    return value;
  }

  function requireArray(value, path) {
    if (!Array.isArray(value)) {
      throw new Error(`${path} must be an array.`);
    }
    return value;
  }

  function requireText(value, path) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`${path} must be a non-empty string.`);
    }
    return value.trim();
  }

  function requireScore(value, path) {
    const score = Number(value);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      throw new Error(`${path} must be a number from 0 to 100.`);
    }
    return score;
  }

  function requireWeight(value, path) {
    const weight = Number(value);
    if (!Number.isFinite(weight) || weight < 0) {
      throw new Error(`${path} must be a non-negative number.`);
    }
    return weight;
  }

  function assertUnique(items, getId, path) {
    const seen = new Set();
    items.forEach((item, index) => {
      const id = requireText(getId(item), `${path}[${index}].id`);
      if (seen.has(id)) {
        throw new Error(`${path} contains duplicate id "${id}".`);
      }
      seen.add(id);
    });
  }

  function validateScale(scale, path) {
    requireObject(scale, path);
    const entries = Object.entries(scale);
    if (!entries.length) {
      throw new Error(`${path} must contain at least one entry.`);
    }
    entries.forEach(([id, entry]) => {
      requireObject(entry, `${path}.${id}`);
      requireText(entry.label, `${path}.${id}.label`);
      requireScore(entry.score, `${path}.${id}.score`);
    });
  }

  function validateCatalog(catalog) {
    requireObject(catalog, 'catalog');
    requireText(catalog.assessmentId, 'catalog.assessmentId');
    requireText(catalog.lastVerified, 'catalog.lastVerified');
    validateScale(catalog.statusScale, 'catalog.statusScale');
    validateScale(catalog.confidenceScale, 'catalog.confidenceScale');

    const goals = requireArray(catalog.goals, 'catalog.goals');
    const capabilities = requireArray(catalog.capabilities, 'catalog.capabilities');
    if (!goals.length) throw new Error('catalog.goals must not be empty.');
    if (!capabilities.length) throw new Error('catalog.capabilities must not be empty.');
    assertUnique(goals, (goal) => goal && goal.id, 'catalog.goals');
    assertUnique(capabilities, (capability) => capability && capability.id, 'catalog.capabilities');

    goals.forEach((goal, goalIndex) => {
      requireObject(goal, `catalog.goals[${goalIndex}]`);
      requireText(goal.label, `catalog.goals[${goalIndex}].label`);
      if (goal.expectedRange != null) {
        const range = requireArray(goal.expectedRange, `catalog.goals[${goalIndex}].expectedRange`);
        if (range.length !== 2) {
          throw new Error(`catalog.goals[${goalIndex}].expectedRange must contain two scores.`);
        }
        const minimum = requireScore(range[0], `catalog.goals[${goalIndex}].expectedRange[0]`);
        const maximum = requireScore(range[1], `catalog.goals[${goalIndex}].expectedRange[1]`);
        if (minimum > maximum) {
          throw new Error(`catalog.goals[${goalIndex}].expectedRange must be ascending.`);
        }
      }
    });

    capabilities.forEach((capability, capabilityIndex) => {
      const path = `catalog.capabilities[${capabilityIndex}]`;
      requireObject(capability, path);
      requireText(capability.name, `${path}.name`);
      const status = requireText(capability.status, `${path}.status`);
      const confidence = requireText(capability.confidence, `${path}.confidence`);
      if (!catalog.statusScale[status]) {
        throw new Error(`${path}.status references unknown status "${status}".`);
      }
      if (!catalog.confidenceScale[confidence]) {
        throw new Error(`${path}.confidence references unknown confidence "${confidence}".`);
      }
      const weights = requireObject(capability.weights, `${path}.weights`);
      goals.forEach((goal) => {
        requireWeight(weights[goal.id] ?? 0, `${path}.weights.${goal.id}`);
      });
      if (capability.blockers != null) {
        requireArray(capability.blockers, `${path}.blockers`).forEach((blocker, blockerIndex) => {
          const blockerPath = `${path}.blockers[${blockerIndex}]`;
          requireObject(blocker, blockerPath);
          requireText(blocker.title, `${blockerPath}.title`);
          const severity = requireText(blocker.severity || 'medium', `${blockerPath}.severity`);
          if (!SEVERITY_SCORES[severity]) {
            throw new Error(`${blockerPath}.severity references unknown severity "${severity}".`);
          }
        });
      }
    });

    return true;
  }

  function validationSummary(validation) {
    const checks = validation && Array.isArray(validation.checks) ? validation.checks : [];
    const counts = {
      passing: 0,
      failing: 0,
      blocked: 0,
      warning: 0,
      unknown: 0,
    };
    checks.forEach((check) => {
      const status = check && typeof check.status === 'string' ? check.status : 'unknown';
      if (Object.prototype.hasOwnProperty.call(counts, status)) {
        counts[status] += 1;
      } else {
        counts.unknown += 1;
      }
    });
    return {
      checks,
      counts,
      total: checks.length,
      passingRate: checks.length ? round((counts.passing / checks.length) * 100, 1) : 0,
      isGreen: checks.length > 0 && counts.passing === checks.length,
    };
  }

  function calculateMaturity(catalog, options = {}) {
    validateCatalog(catalog);
    const nowValue = options.now instanceof Date ? options.now.getTime() : Number(options.now || Date.now());
    const verifiedAt = new Date(`${catalog.lastVerified}T00:00:00Z`);
    const freshnessDays = Number.isNaN(verifiedAt.getTime())
      ? null
      : Math.max(0, Math.floor((nowValue - verifiedAt.getTime()) / DAY_MS));

    const capabilities = catalog.capabilities.map((capability) => {
      const status = catalog.statusScale[capability.status];
      const confidence = catalog.confidenceScale[capability.confidence];
      const weights = {};
      catalog.goals.forEach((goal) => {
        weights[goal.id] = requireWeight(capability.weights[goal.id] ?? 0, `weights.${goal.id}`);
      });
      return {
        ...capability,
        statusMeta: {
          id: capability.status,
          ...status,
          score: requireScore(status.score, `statusScale.${capability.status}.score`),
        },
        confidenceMeta: {
          id: capability.confidence,
          ...confidence,
          score: requireScore(confidence.score, `confidenceScale.${capability.confidence}.score`),
        },
        weights,
        blockers: Array.isArray(capability.blockers) ? capability.blockers : [],
      };
    });

    const goals = catalog.goals.map((goal) => {
      const weightedCapabilities = capabilities
        .map((capability) => ({
          capability,
          weight: capability.weights[goal.id] || 0,
        }))
        .filter((entry) => entry.weight > 0);
      const totalWeight = weightedCapabilities.reduce((sum, entry) => sum + entry.weight, 0);
      if (!totalWeight) {
        throw new Error(`Goal "${goal.id}" has no positive capability weights.`);
      }

      const weightedScore = weightedCapabilities.reduce(
        (sum, entry) => sum + (entry.capability.statusMeta.score * entry.weight),
        0,
      );
      const weightedConfidence = weightedCapabilities.reduce(
        (sum, entry) => sum + (entry.capability.confidenceMeta.score * entry.weight),
        0,
      );
      const verifiedWeight = weightedCapabilities.reduce(
        (sum, entry) => sum + (entry.capability.statusMeta.id === 'unverified' ? 0 : entry.weight),
        0,
      );
      const statusDistribution = {};
      weightedCapabilities.forEach((entry) => {
        const statusId = entry.capability.statusMeta.id;
        statusDistribution[statusId] = (statusDistribution[statusId] || 0) + entry.weight;
      });
      Object.keys(statusDistribution).forEach((statusId) => {
        statusDistribution[statusId] = round((statusDistribution[statusId] / totalWeight) * 100, 1);
      });

      const score = round(weightedScore / totalWeight, 1);
      const confidence = round(weightedConfidence / totalWeight, 1);
      const coverage = round((verifiedWeight / totalWeight) * 100, 1);
      const expectedRange = Array.isArray(goal.expectedRange) ? goal.expectedRange.map(Number) : null;

      return {
        ...goal,
        score,
        roundedScore: Math.round(score),
        confidence,
        roundedConfidence: Math.round(confidence),
        coverage,
        totalWeight: round(totalWeight, 2),
        statusDistribution,
        distance: round(100 - score, 1),
        expectedRange,
        withinExpectedRange: expectedRange
          ? score >= expectedRange[0] && score <= expectedRange[1]
          : null,
        capabilityCount: weightedCapabilities.length,
        blockerCount: weightedCapabilities.reduce(
          (sum, entry) => sum + entry.capability.blockers.length,
          0,
        ),
      };
    });

    return {
      assessmentId: catalog.assessmentId,
      schemaVersion: Number(catalog.schemaVersion || 1),
      title: catalog.title,
      summary: catalog.summary,
      lastVerified: catalog.lastVerified,
      freshness: {
        days: freshnessDays,
        isStale: freshnessDays == null || freshnessDays > 30,
      },
      sources: Array.isArray(catalog.sources) ? catalog.sources : [],
      methodology: catalog.methodology || {},
      statusScale: catalog.statusScale,
      confidenceScale: catalog.confidenceScale,
      capabilities,
      goals,
      validation: validationSummary(catalog.validation),
      refreshIntervalMs: Number(catalog.refreshIntervalMs || 15000),
      healthRefreshIntervalMs: Number(catalog.healthRefreshIntervalMs || 30000),
    };
  }

  function blockersForGoal(report, goalId, limit = Infinity) {
    if (!report || !Array.isArray(report.capabilities)) return [];
    const blockers = [];
    report.capabilities.forEach((capability) => {
      const weight = Number(capability.weights && capability.weights[goalId]) || 0;
      if (weight <= 0) return;
      capability.blockers.forEach((blocker) => {
        const severity = blocker.severity || 'medium';
        const severityScore = SEVERITY_SCORES[severity] || SEVERITY_SCORES.medium;
        blockers.push({
          ...blocker,
          severity,
          severityScore,
          capabilityId: capability.id,
          capabilityName: capability.name,
          capabilityStatus: capability.statusMeta.id,
          goalWeight: weight,
          impact: round(severityScore * weight, 1),
        });
      });
    });
    blockers.sort((left, right) => (
      right.impact - left.impact
      || right.severityScore - left.severityScore
      || right.goalWeight - left.goalWeight
      || left.capabilityName.localeCompare(right.capabilityName)
    ));
    return blockers.slice(0, Math.max(0, Number(limit) || 0));
  }

  return Object.freeze({
    SEVERITY_SCORES,
    blockersForGoal,
    calculateMaturity,
    validateCatalog,
  });
});
