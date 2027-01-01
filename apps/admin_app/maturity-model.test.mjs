import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  blockersForGoal,
  calculateMaturity,
  validateCatalog,
} = require('./maturity-model.js');

function fixture(overrides = {}) {
  return {
    schemaVersion: 1,
    assessmentId: 'fixture',
    lastVerified: '2026-07-13',
    statusScale: {
      operational: { label: 'Operational', score: 100 },
      partial: { label: 'Partial', score: 40 },
      unverified: { label: 'Unverified', score: 0 },
    },
    confidenceScale: {
      high: { label: 'High', score: 100 },
      low: { label: 'Low', score: 40 },
    },
    goals: [
      { id: 'goal', label: 'Goal', expectedRange: [50, 80] },
    ],
    capabilities: [
      {
        id: 'complete',
        name: 'Complete',
        status: 'operational',
        confidence: 'low',
        weights: { goal: 1 },
        blockers: [],
      },
      {
        id: 'partial',
        name: 'Partial',
        status: 'partial',
        confidence: 'high',
        weights: { goal: 3 },
        blockers: [
          { title: 'Important gap', severity: 'high' },
        ],
      },
    ],
    ...overrides,
  };
}

test('calculates normalized weighted scores and confidence independently', () => {
  const report = calculateMaturity(fixture(), { now: new Date('2026-07-20T00:00:00Z') });
  const goal = report.goals[0];

  assert.equal(goal.score, 55);
  assert.equal(goal.confidence, 85);
  assert.equal(goal.totalWeight, 4);
  assert.equal(goal.withinExpectedRange, true);
  assert.equal(report.freshness.days, 7);
});

test('treats unverified capability weight as uncovered evidence', () => {
  const catalog = fixture();
  catalog.capabilities[1].status = 'unverified';

  const goal = calculateMaturity(catalog).goals[0];
  assert.equal(goal.score, 25);
  assert.equal(goal.coverage, 25);
});

test('orders blockers by severity multiplied by selected-goal weight', () => {
  const catalog = fixture();
  catalog.capabilities[0].blockers = [
    { title: 'Critical but light', severity: 'critical' },
  ];
  catalog.capabilities[1].blockers = [
    { title: 'High and heavy', severity: 'high' },
  ];

  const blockers = blockersForGoal(calculateMaturity(catalog), 'goal');
  assert.deepEqual(blockers.map((blocker) => blocker.title), [
    'High and heavy',
    'Critical but light',
  ]);
});

test('rejects unknown status references', () => {
  const catalog = fixture();
  catalog.capabilities[0].status = 'invented';

  assert.throws(
    () => validateCatalog(catalog),
    /unknown status "invented"/,
  );
});

test('locks the July 23 checked-in scores and audited ranges', async () => {
  const raw = await readFile(new URL('./product-maturity.json', import.meta.url), 'utf8');
  const report = calculateMaturity(JSON.parse(raw), {
    now: new Date('2026-07-23T12:00:00Z'),
  });
  const scores = Object.fromEntries(report.goals.map((goal) => [goal.id, goal.roundedScore]));

  assert.deepEqual(scores, {
    editor: 72,
    figma: 58,
    replacement: 52,
  });
  assert.deepEqual(
    Object.fromEntries(report.goals.map((goal) => [goal.id, goal.withinExpectedRange])),
    { editor: false, figma: true, replacement: true },
  );
  assert.equal(report.validation.counts.passing, 10);
  assert.equal(report.validation.counts.failing, 0);
  assert.equal(report.validation.counts.blocked, 0);
});
