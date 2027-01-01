#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const versionRoot = path.join(
  root,
  'docs',
  'parity',
  'prototype-coverage',
  'v1.0.0',
);
const matrixPath = path.join(versionRoot, 'matrix.tsv');
const sourcesPath = path.join(versionRoot, 'sources.json');

const expectedColumns = [
  'id',
  'category',
  'capability',
  'plan',
  'source_ids',
  'decoder_import',
  'inspector_authoring',
  'canvas_wire_chrome',
  'runtime_playback',
  'persistence_reload',
  'fixture_evidence',
  'tests',
  'overall',
  'priority',
  'owner_notes',
  'remaining_gate',
];
const laneColumns = [
  'decoder_import',
  'inspector_authoring',
  'canvas_wire_chrome',
  'runtime_playback',
  'persistence_reload',
];
const laneStatuses = new Set([
  'verified',
  'implemented-tested',
  'implemented-unverified',
  'partial',
  'unsupported',
  'blocked',
  'not-applicable',
]);
const overallStatuses = new Set([
  'verified',
  'partial',
  'unverified',
  'unsupported',
  'blocked',
]);
const planTags = new Set([
  'all',
  'paid',
  'paid-video',
  'paid-prototype-link',
  'enterprise',
  'platform-mobile',
]);
const priorities = new Set(['P0', 'P1', 'P2', 'P3']);

const sourceDocument = JSON.parse(fs.readFileSync(sourcesPath, 'utf8'));
assert.equal(sourceDocument.version, '1.0.0');
assert.match(sourceDocument.checkedAt, /^\d{4}-\d{2}-\d{2}$/);
assert.ok(Array.isArray(sourceDocument.sources) && sourceDocument.sources.length > 0);

const sourceIds = new Set();
for (const source of sourceDocument.sources) {
  assert.ok(source?.id, 'Every official source needs an id');
  assert.ok(!sourceIds.has(source.id), `Duplicate source id: ${source.id}`);
  sourceIds.add(source.id);
  const url = new URL(source.url);
  assert.equal(url.hostname, 'help.figma.com', `Non-official source: ${source.url}`);
}

const lines = fs.readFileSync(matrixPath, 'utf8')
  .split(/\r?\n/)
  .filter((line) => line.trim().length > 0);
assert.ok(lines.length > 1, 'Coverage matrix must include rows');

const header = lines[0].split('\t');
assert.deepEqual(header, expectedColumns, 'Coverage matrix columns changed');

const rows = lines.slice(1).map((line, index) => {
  const values = line.split('\t');
  assert.equal(
    values.length,
    expectedColumns.length,
    `Row ${index + 2} has ${values.length} columns instead of ${expectedColumns.length}`,
  );
  return Object.fromEntries(expectedColumns.map((column, columnIndex) => [
    column,
    values[columnIndex],
  ]));
});

const rowIds = new Set();
for (const row of rows) {
  assert.match(row.id, /^[A-Z0-9]+-\d{3}$/);
  assert.ok(!rowIds.has(row.id), `Duplicate capability id: ${row.id}`);
  rowIds.add(row.id);
  assert.ok(row.category, `${row.id}: missing category`);
  assert.ok(row.capability, `${row.id}: missing capability`);
  assert.ok(planTags.has(row.plan), `${row.id}: unsupported plan tag ${row.plan}`);
  assert.ok(priorities.has(row.priority), `${row.id}: invalid priority ${row.priority}`);
  assert.ok(overallStatuses.has(row.overall), `${row.id}: invalid overall ${row.overall}`);
  assert.ok(row.fixture_evidence, `${row.id}: missing fixture/evidence mapping`);
  assert.ok(row.tests, `${row.id}: missing test mapping`);
  assert.ok(row.owner_notes, `${row.id}: missing owner mapping`);
  assert.ok(row.remaining_gate, `${row.id}: missing remaining gate`);

  const officialSources = row.source_ids.split(',').map((value) => value.trim()).filter(Boolean);
  assert.ok(officialSources.length > 0, `${row.id}: missing official source`);
  for (const sourceId of officialSources) {
    assert.ok(sourceIds.has(sourceId), `${row.id}: unknown source ${sourceId}`);
  }

  for (const lane of laneColumns) {
    assert.ok(laneStatuses.has(row[lane]), `${row.id}: invalid ${lane} status ${row[lane]}`);
  }

  const applicableLanes = laneColumns.filter((lane) => row[lane] !== 'not-applicable');
  if (row.overall === 'verified') {
    assert.ok(applicableLanes.length > 0, `${row.id}: verified row has no applicable lanes`);
    assert.ok(
      applicableLanes.every((lane) => row[lane] === 'verified'),
      `${row.id}: verified overall requires every applicable lane to be verified`,
    );
    assert.notEqual(row.fixture_evidence, 'none', `${row.id}: verified row needs live evidence`);
    assert.notEqual(row.tests, 'none', `${row.id}: verified row needs a focused test`);
  }
  if (row.overall === 'unsupported') {
    assert.ok(
      applicableLanes.some((lane) => row[lane] === 'unsupported'),
      `${row.id}: unsupported overall must identify an unsupported lane`,
    );
  }
  if (row.overall === 'blocked') {
    assert.ok(
      applicableLanes.some((lane) => row[lane] === 'blocked' || row[lane] === 'unsupported'),
      `${row.id}: blocked overall must identify the blocking lane`,
    );
  }
}

const byOverall = Object.fromEntries(
  [...overallStatuses].sort().map((status) => [
    status,
    rows.filter((row) => row.overall === status).length,
  ]),
);
const byPriority = Object.fromEntries(
  [...priorities].sort().map((priority) => [
    priority,
    rows.filter((row) => row.priority === priority).length,
  ]),
);
const planGatedRows = rows.filter((row) => row.plan !== 'all').length;

console.log(JSON.stringify({
  ok: true,
  version: sourceDocument.version,
  checkedAt: sourceDocument.checkedAt,
  officialSources: sourceIds.size,
  capabilityRows: rows.length,
  planGatedRows,
  byOverall,
  byPriority,
}, null, 2));
