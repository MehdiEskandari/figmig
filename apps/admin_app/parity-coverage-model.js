(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.ParityCoverageModel = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SUPPORT_KEYS = Object.freeze(['supported', 'partial', 'unsupported', 'unknown']);
  const VISUAL_STATUSES = new Set(['pass', 'watch', 'regression', 'unverified']);
  const PROCESSING_STATUSES = new Set(['queued', 'processing', 'ready', 'failed']);
  const COMPATIBILITY_STATUSES = new Set([
    'current',
    'unversioned',
    'reconversion_recommended',
    'blocked',
    'pending',
  ]);
  const DIFF_SEVERITIES = new Set(['none', 'low', 'medium', 'high', 'critical', 'unknown']);
  const SEVERITY_RANK = Object.freeze({
    unknown: 0,
    none: 0,
    low: 1,
    medium: 2,
    high: 3,
    critical: 4,
  });

  function round(value, precision = 1) {
    const factor = 10 ** precision;
    return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
  }

  function text(value, fallback = '') {
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
  }

  function count(value) {
    const result = Number(value);
    return Number.isFinite(result) && result > 0 ? Math.floor(result) : 0;
  }

  function optionalNumber(value) {
    if (value == null || value === '') return null;
    const result = Number(value);
    return Number.isFinite(result) ? result : null;
  }

  function stringList(value) {
    return Array.isArray(value)
      ? value.map((item) => text(item)).filter(Boolean)
      : [];
  }

  function normalizeFeatureCounts(raw = {}) {
    const features = raw && typeof raw === 'object' ? raw : {};
    const normalized = Object.fromEntries(SUPPORT_KEYS.map((key) => [key, count(features[key])]));
    const declaredTotal = count(features.total);
    const countedTotal = SUPPORT_KEYS.reduce((sum, key) => sum + normalized[key], 0);
    if (declaredTotal > countedTotal) {
      normalized.unknown += declaredTotal - countedTotal;
    }
    normalized.total = Math.max(declaredTotal, countedTotal);
    normalized.known = normalized.supported + normalized.partial + normalized.unsupported;
    normalized.coveragePercent = normalized.known
      ? round(((normalized.supported + (normalized.partial * 0.5)) / normalized.known) * 100, 1)
      : null;
    normalized.supportedNames = stringList(features.supportedNames);
    normalized.partialNames = stringList(features.partialNames);
    normalized.unsupportedNames = stringList(features.unsupportedNames);
    normalized.unknownNames = stringList(features.unknownNames);
    return normalized;
  }

  function normalizeVisual(raw = {}, frameCount = 0) {
    const visual = raw && typeof raw === 'object' ? raw : {};
    const status = VISUAL_STATUSES.has(visual.status) ? visual.status : 'unverified';
    const diffSeverity = DIFF_SEVERITIES.has(visual.diffSeverity)
      ? visual.diffSeverity
      : status === 'pass'
        ? 'none'
        : 'unknown';
    const comparedFrames = Math.min(count(visual.comparedFrames), Math.max(frameCount, count(visual.comparedFrames)));
    return {
      status,
      diffSeverity,
      diffPercent: optionalNumber(visual.diffPercent),
      comparedFrames,
      regressionKind: visual.regressionKind === 'claimed' ? 'claimed' : '',
      summary: text(visual.summary),
    };
  }

  function normalizeEvidence(raw = {}) {
    const evidence = raw && typeof raw === 'object' ? raw : {};
    return {
      state: text(evidence.state, 'missing'),
      updatedAt: text(evidence.updatedAt),
      label: text(evidence.label),
      source: text(evidence.source),
      artifacts: Array.isArray(evidence.artifacts)
        ? evidence.artifacts.map((artifact) => ({
          label: text(artifact && artifact.label, 'Evidence'),
          path: text(artifact && artifact.path),
          kind: text(artifact && artifact.kind, 'artifact'),
        })).filter((artifact) => artifact.path)
        : [],
    };
  }

  function normalizeProcessing(raw = {}) {
    const value = raw && typeof raw === 'object' ? raw : {};
    const status = PROCESSING_STATUSES.has(value.status) ? value.status : 'ready';
    return {
      status,
      error: text(value.error),
      sizeBytes: count(value.sizeBytes),
      createdAt: text(value.createdAt),
      startedAt: text(value.startedAt),
      finishedAt: text(value.finishedAt),
      manifestUrl: text(value.manifestUrl),
      viewerUrl: text(value.viewerUrl),
      inventoryUrl: text(value.inventoryUrl),
      sourceRetained: value.sourceRetained === true,
    };
  }

  function normalizeConversionCompatibility(raw = {}) {
    const value = raw && typeof raw === 'object' ? raw : {};
    const status = COMPATIBILITY_STATUSES.has(value.status)
      ? value.status
      : 'unversioned';
    const issues = Array.isArray(value.issues)
      ? value.issues.map((issue) => ({
        code: text(issue && issue.code),
        count: count(issue && issue.count),
        detail: text(issue && issue.detail),
      })).filter((issue) => issue.code)
      : [];
    return {
      status,
      producerStatus: ['versioned', 'unversioned', 'unknown'].includes(value.producerStatus)
        ? value.producerStatus
        : 'unknown',
      conversionContractVersion: optionalNumber(value.conversionContractVersion),
      converterVersion: text(value.converterVersion),
      parserVersion: text(value.parserVersion),
      capabilities: stringList(value.capabilities),
      issues,
      recommendedAction: text(value.recommendedAction, 'none'),
      summary: text(
        value.summary,
        'Converter/parser provenance has not been reported for this manifest.',
      ),
    };
  }

  function supportStatus(features) {
    if (features.unsupported > 0) return 'unsupported';
    if (features.partial > 0) return 'partial';
    if (features.unknown > 0 || features.known === 0) return 'unknown';
    return 'supported';
  }

  function normalizeFile(raw, index = 0) {
    const value = raw && typeof raw === 'object' ? raw : {};
    const id = text(value.id, `file-${index + 1}`);
    const name = text(value.name, `Untitled file ${index + 1}`);
    const pages = count(value.pages);
    const frames = count(value.frames);
    const features = normalizeFeatureCounts(value.features);
    const visual = normalizeVisual(value.visual, frames);
    const evidence = normalizeEvidence(value.evidence);
    const processing = normalizeProcessing(value);
    const conversionCompatibility = normalizeConversionCompatibility(
      value.conversionCompatibility,
    );
    const hasVisualEvidence = visual.status !== 'unverified'
      && !['missing', 'queued', 'not_imported'].includes(evidence.state);
    const claimedRegression = visual.status === 'regression'
      || visual.regressionKind === 'claimed';
    const capabilityGap = features.unsupported > 0;
    const attentionType = claimedRegression && capabilityGap
      ? 'both'
      : claimedRegression
        ? 'regression'
        : capabilityGap
          ? 'capability_gap'
          : !hasVisualEvidence
            ? 'waiting'
            : 'clean';

    return {
      id,
      name,
      sourceUrl: text(value.sourceUrl),
      sourceLabel: text(value.sourceLabel, 'Figma Community'),
      pages,
      frames,
      features,
      visual,
      evidence,
      processing,
      conversionCompatibility,
      supportStatus: supportStatus(features),
      hasVisualEvidence,
      claimedRegression,
      capabilityGap,
      attentionType,
      searchText: [
        id,
        name,
        value.sourceLabel,
        visual.summary,
        evidence.label,
        processing.status,
        processing.error,
        conversionCompatibility.status,
        conversionCompatibility.summary,
        ...conversionCompatibility.issues.map((issue) => issue.code),
        ...features.partialNames,
        ...features.unsupportedNames,
      ].map((item) => String(item || '').toLowerCase()).join(' '),
    };
  }

  function normalizeDataset(raw = {}) {
    const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const corpus = value.corpus && typeof value.corpus === 'object' ? value.corpus : {};
    const files = Array.isArray(value.files) ? value.files.map(normalizeFile) : [];
    const seen = new Set();
    files.forEach((file) => {
      if (seen.has(file.id)) {
        throw new Error(`Parity coverage data contains duplicate file id "${file.id}".`);
      }
      seen.add(file.id);
    });
    return {
      schemaVersion: count(value.schemaVersion) || 1,
      generatedAt: text(value.generatedAt),
      displayMode: text(value.displayMode, files.length ? 'imported' : 'empty'),
      corpus: {
        id: text(corpus.id, 'figma-community'),
        name: text(corpus.name, 'Local Figma parity corpus'),
        description: text(corpus.description),
        source: text(corpus.source, 'local converter corpus'),
      },
      files,
    };
  }

  function summarizeFiles(files) {
    const list = Array.isArray(files) ? files : [];
    const featureTotals = {
      supported: 0,
      partial: 0,
      unsupported: 0,
      unknown: 0,
      total: 0,
    };
    let coverageSum = 0;
    let coverageCount = 0;
    let visualEvidenceFiles = 0;
    let claimedRegressions = 0;
    let capabilityGapFiles = 0;
    const processingCounts = {
      queued: 0,
      processing: 0,
      ready: 0,
      failed: 0,
    };

    list.forEach((file) => {
      SUPPORT_KEYS.forEach((key) => {
        featureTotals[key] += file.features[key];
      });
      featureTotals.total += file.features.total;
      if (file.features.coveragePercent != null) {
        coverageSum += file.features.coveragePercent;
        coverageCount += 1;
      }
      if (file.hasVisualEvidence) visualEvidenceFiles += 1;
      if (file.claimedRegression) claimedRegressions += 1;
      if (file.capabilityGap) capabilityGapFiles += 1;
      processingCounts[file.processing.status] += 1;
    });

    return {
      files: list.length,
      pages: list.reduce((sum, file) => sum + file.pages, 0),
      frames: list.reduce((sum, file) => sum + file.frames, 0),
      averageCoverage: coverageCount ? round(coverageSum / coverageCount, 1) : null,
      visualEvidenceFiles,
      visualEvidencePercent: list.length ? round((visualEvidenceFiles / list.length) * 100, 1) : 0,
      claimedRegressions,
      capabilityGapFiles,
      processingCounts,
      featureTotals,
    };
  }

  function matchesAttention(file, value) {
    if (!value || value === 'all') return true;
    if (value === 'regression') return file.claimedRegression;
    if (value === 'capability_gap') return file.capabilityGap;
    if (value === 'clean') return file.attentionType === 'clean';
    if (value === 'waiting') return file.attentionType === 'waiting';
    return true;
  }

  function matchesSupport(file, value) {
    return !value || value === 'all' || file.supportStatus === value;
  }

  function matchesVisual(file, value) {
    return !value || value === 'all' || file.visual.status === value;
  }

  function matchesProcessing(file, value) {
    return !value || value === 'all' || file.processing.status === value;
  }

  function attentionScore(file) {
    return (file.claimedRegression ? 1000 : 0)
      + (SEVERITY_RANK[file.visual.diffSeverity] * 100)
      + (file.features.unsupported * 10)
      + file.features.partial
      + (file.processing.status === 'failed' ? 500 : 0)
      + (file.processing.status === 'processing' ? 50 : 0)
      + (file.processing.status === 'queued' ? 25 : 0);
  }

  function compareDateDescending(a, b) {
    const aTime = Date.parse(a.evidence.updatedAt) || 0;
    const bTime = Date.parse(b.evidence.updatedAt) || 0;
    return bTime - aTime;
  }

  function filterAndSortFiles(files, filters = {}) {
    const query = text(filters.query).toLowerCase();
    const result = (Array.isArray(files) ? files : []).filter((file) => (
      (!query || file.searchText.includes(query))
      && matchesAttention(file, filters.attention)
      && matchesSupport(file, filters.support)
      && matchesVisual(file, filters.visual)
      && matchesProcessing(file, filters.processing)
    ));

    const sort = text(filters.sort, 'attention');
    return result
      .map((file, index) => ({ file, index }))
      .sort((left, right) => {
        const a = left.file;
        const b = right.file;
        let order = 0;
        if (sort === 'coverage_asc') {
          order = (a.features.coveragePercent ?? 101) - (b.features.coveragePercent ?? 101);
        } else if (sort === 'coverage_desc') {
          order = (b.features.coveragePercent ?? -1) - (a.features.coveragePercent ?? -1);
        } else if (sort === 'severity') {
          order = SEVERITY_RANK[b.visual.diffSeverity] - SEVERITY_RANK[a.visual.diffSeverity];
        } else if (sort === 'evidence') {
          order = compareDateDescending(a, b);
        } else if (sort === 'status') {
          const rank = { failed: 4, processing: 3, queued: 2, ready: 1 };
          order = (rank[b.processing.status] || 0) - (rank[a.processing.status] || 0);
        } else if (sort === 'name') {
          order = a.name.localeCompare(b.name);
        } else {
          order = attentionScore(b) - attentionScore(a);
        }
        return order || a.name.localeCompare(b.name) || left.index - right.index;
      })
      .map((entry) => entry.file);
  }

  function paginateFiles(files, page = 1, pageSize = 25) {
    const safePageSize = Math.max(1, count(pageSize) || 25);
    const pageCount = Math.max(1, Math.ceil(files.length / safePageSize));
    const safePage = Math.min(Math.max(1, count(page) || 1), pageCount);
    const start = (safePage - 1) * safePageSize;
    return {
      items: files.slice(start, start + safePageSize),
      page: safePage,
      pageSize: safePageSize,
      pageCount,
      total: files.length,
      start: files.length ? start + 1 : 0,
      end: Math.min(start + safePageSize, files.length),
    };
  }

  return {
    COMPATIBILITY_STATUSES,
    DIFF_SEVERITIES,
    PROCESSING_STATUSES,
    SEVERITY_RANK,
    SUPPORT_KEYS,
    VISUAL_STATUSES,
    filterAndSortFiles,
    normalizeDataset,
    normalizeFeatureCounts,
    paginateFiles,
    summarizeFiles,
  };
});
