import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  filterAndSortFiles,
  normalizeDataset,
  paginateFiles,
  summarizeFiles,
} = require('./parity-coverage-model.js');

function file(id, overrides = {}) {
  return {
    id,
    name: `Community file ${id}`,
    pages: 2,
    frames: 10,
    features: {
      supported: 8,
      partial: 2,
      unsupported: 0,
      unknown: 3,
    },
    visual: {
      status: 'pass',
      diffSeverity: 'low',
      comparedFrames: 2,
    },
    evidence: {
      state: 'imported',
      updatedAt: '2026-07-25T00:00:00Z',
    },
    ...overrides,
  };
}

test('calculates weighted support coverage while excluding unknown features', () => {
  const dataset = normalizeDataset({ files: [file('a')] });
  const record = dataset.files[0];

  assert.equal(record.features.coveragePercent, 90);
  assert.equal(record.features.known, 10);
  assert.equal(record.features.total, 13);
  assert.equal(record.supportStatus, 'partial');
});

test('keeps capability gaps separate from regressions in claimed support', () => {
  const dataset = normalizeDataset({
    files: [
      file('gap', {
        features: { supported: 8, partial: 0, unsupported: 2, unknown: 0 },
        visual: { status: 'watch', diffSeverity: 'medium', comparedFrames: 2 },
      }),
      file('regression', {
        features: { supported: 10, partial: 0, unsupported: 0, unknown: 0 },
        visual: {
          status: 'regression',
          regressionKind: 'claimed',
          diffSeverity: 'high',
          comparedFrames: 3,
        },
      }),
      file('both', {
        features: { supported: 8, partial: 0, unsupported: 2, unknown: 0 },
        visual: {
          status: 'regression',
          regressionKind: 'claimed',
          diffSeverity: 'critical',
          comparedFrames: 3,
        },
      }),
    ],
  });

  assert.deepEqual(
    Object.fromEntries(dataset.files.map((record) => [record.id, record.attentionType])),
    { gap: 'capability_gap', regression: 'regression', both: 'both' },
  );
  assert.deepEqual(
    filterAndSortFiles(dataset.files, { attention: 'regression' }).map((record) => record.id),
    ['both', 'regression'],
  );
  assert.deepEqual(
    filterAndSortFiles(dataset.files, { attention: 'capability_gap' }).map((record) => record.id),
    ['both', 'gap'],
  );
});

test('summarizes corpus and visual-evidence coverage independently', () => {
  const dataset = normalizeDataset({
    files: [
      file('ready'),
      file('missing', {
        features: { supported: 0, partial: 0, unsupported: 0, unknown: 12 },
        visual: { status: 'unverified', diffSeverity: 'unknown', comparedFrames: 0 },
        evidence: { state: 'not_imported' },
      }),
    ],
  });
  const summary = summarizeFiles(dataset.files);

  assert.equal(summary.files, 2);
  assert.equal(summary.visualEvidenceFiles, 1);
  assert.equal(summary.visualEvidencePercent, 50);
  assert.equal(summary.featureTotals.unknown, 15);
  assert.equal(summary.averageCoverage, 90);
  assert.deepEqual(summary.processingCounts, {
    queued: 0,
    processing: 0,
    ready: 2,
    failed: 0,
  });
});

test('paginates a 200-file corpus deterministically', () => {
  const files = normalizeDataset({
    files: Array.from({ length: 200 }, (_, index) => file(`file-${String(index + 1).padStart(3, '0')}`)),
  }).files;
  const sorted = filterAndSortFiles(files, { sort: 'name' });
  const page = paginateFiles(sorted, 8, 25);

  assert.equal(page.total, 200);
  assert.equal(page.pageCount, 8);
  assert.equal(page.start, 176);
  assert.equal(page.end, 200);
  assert.equal(page.items[0].id, 'file-176');
  assert.equal(page.items.at(-1).id, 'file-200');
});

test('accepts an empty adapter and rejects duplicate file ids', () => {
  assert.deepEqual(normalizeDataset({ files: [] }).files, []);
  assert.throws(
    () => normalizeDataset({ files: [file('duplicate'), file('duplicate')] }),
    /duplicate file id "duplicate"/,
  );
});

test('normalizes persisted corpus processing states and filters failed imports', () => {
  const dataset = normalizeDataset({
    displayMode: 'imported',
    files: [
      file('queued', {
        status: 'queued',
        evidence: { state: 'queued', label: 'Queued for manifest analysis' },
      }),
      file('failed', {
        status: 'failed',
        error: 'Unsupported .fig file format.',
        evidence: { state: 'failed', label: 'Manifest analysis failed' },
      }),
      file('ready', { status: 'ready', sizeBytes: 4096 }),
    ],
  });
  const summary = summarizeFiles(dataset.files);
  assert.equal(dataset.schemaVersion, 1);
  assert.equal(dataset.files[1].processing.error, 'Unsupported .fig file format.');
  assert.equal(dataset.files[2].processing.sizeBytes, 4096);
  assert.equal(dataset.files[2].processing.sourceRetained, false);
  assert.deepEqual(summary.processingCounts, {
    queued: 1,
    processing: 0,
    ready: 1,
    failed: 1,
  });
  assert.deepEqual(
    filterAndSortFiles(dataset.files, { processing: 'failed' }).map((record) => record.id),
    ['failed'],
  );
});

test('keeps conversion compatibility distinct from manifest schema compatibility', () => {
  const dataset = normalizeDataset({
    files: [
      file('legacy', {
        conversionCompatibility: {
          status: 'reconversion_recommended',
          producerStatus: 'unversioned',
          issues: [{
            code: 'variable_alias_target_missing',
            count: 36,
            detail: 'Alias target identity is absent.',
          }],
          recommendedAction: 'reconvert_to_new_job',
          summary: '36 variable alias records lack target identity.',
        },
      }),
      file('current', {
        conversionCompatibility: {
          status: 'current',
          producerStatus: 'versioned',
          conversionContractVersion: 1,
          converterVersion: 'sha256:converter',
          parserVersion: 'sha256:parser',
          capabilities: ['variable-alias-asset-ref-v1'],
          issues: [],
        },
      }),
    ],
  });

  assert.equal(dataset.files[0].conversionCompatibility.status, 'reconversion_recommended');
  assert.equal(dataset.files[0].conversionCompatibility.issues[0].count, 36);
  assert.equal(dataset.files[0].conversionCompatibility.recommendedAction, 'reconvert_to_new_job');
  assert.equal(dataset.files[1].conversionCompatibility.status, 'current');
  assert.equal(dataset.files[1].conversionCompatibility.conversionContractVersion, 1);
  assert.deepEqual(
    dataset.files[1].conversionCompatibility.capabilities,
    ['variable-alias-asset-ref-v1'],
  );
});

test('keeps corpus ingestion discoverable without exposing a live parity run action', async () => {
  const [indexHtml, dashboardSource] = await Promise.all([
    readFile(new URL('./index.html', import.meta.url), 'utf8'),
    readFile(new URL('./parity-coverage-dashboard.js', import.meta.url), 'utf8'),
  ]);

  assert.match(
    indexHtml,
    /class="admin-nav-item" type="button" data-admin-view="coverage">[\s\S]*?Parity \/ Coverage/,
  );
  assert.match(indexHtml, /data-admin-view-panel="coverage"/);
  assert.match(dashboardSource, /Add \.fig files/);
  assert.match(dashboardSource, /\/api\/admin\/parity-corpus/);
  assert.match(dashboardSource, /Download \.fig/);
  assert.match(dashboardSource, /\/source/);
  assert.match(dashboardSource, /MAX_CLIENT_FILE_BYTES = 750 \* 1024 \* 1024/);
  assert.match(dashboardSource, /750 MiB max per file/);
  assert.match(dashboardSource, /Conversion compatibility|renderConversionCompatibility/);
  assert.match(dashboardSource, /Read-only report/);
  assert.doesNotMatch(dashboardSource, /parity-coverage-data\.json/);
  assert.doesNotMatch(dashboardSource, /512 MiB/);
  assert.doesNotMatch(dashboardSource, /data-coverage-action="(?:run|launch|start)/);
});
