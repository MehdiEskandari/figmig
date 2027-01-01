import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { MaturityEvidenceService, runMaturityCommand } from './maturity-evidence.mjs';

test('maturity command timeout terminates descendant processes and resolves', async () => {
  const startedAt = Date.now();
  const result = await runMaturityCommand({
    command: "/bin/sh -c 'sleep 30 & wait'",
    cwd: process.cwd(),
    timeoutMs: 1_000,
  });

  assert.equal(result.timedOut, true);
  assert.ok(Date.now() - startedAt < 5_000, 'timed out process tree should close promptly');
});

function writeCatalog(root) {
  const catalogPath = path.join(root, 'apps/admin_app/product-maturity.json');
  fs.mkdirSync(path.dirname(catalogPath), { recursive: true });
  fs.writeFileSync(catalogPath, `${JSON.stringify({
    lastVerified: '2026-07-15',
    automation: {
      capabilityOwners: {
        canvas: ['src/canvas.js'],
        collaboration: ['src/realtime.js'],
        platform: ['apps/admin_app'],
      },
    },
    goals: [
      {
        id: 'editor',
        label: 'Core editor',
        expectedRange: [55, 70],
      },
    ],
    validation: {
      checks: [
        {
          id: 'focused',
          label: 'Focused suite',
          status: 'warning',
          command: 'focused command',
          watchPaths: ['src/canvas.js'],
          verifiedAt: '2026-07-15',
        },
        {
          id: 'fixture',
          label: 'Fixture suite',
          status: 'warning',
          command: 'fixture command',
          watchPaths: ['src/realtime.js'],
          verifiedAt: '2026-07-15',
        },
      ],
    },
    capabilities: [
      {
        id: 'canvas',
        status: 'partial',
        confidence: 'high',
        weights: { editor: 10, figma: 8, replacement: 4 },
        summary: 'Canvas',
        nextMilestone: 'More canvas',
        evidence: [{ label: 'Canvas evidence', detail: 'Measured canvas behavior.' }],
        blockers: [{ title: 'Canvas gap', detail: 'A remaining canvas gap.' }],
      },
      { id: 'collaboration', status: 'partial', summary: 'Realtime', nextMilestone: 'More realtime' },
      { id: 'platform', status: 'partial', summary: 'Platform', nextMilestone: 'More platform' },
    ],
  }, null, 2)}\n`);
  return catalogPath;
}

function createFixture(t, commandRunner, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maturity-evidence-'));
  const stateDir = path.join(root, '.state');
  writeCatalog(root);
  const service = new MaturityEvidenceService({
    repoRoot: root,
    stateDir,
    commandRunner,
    watch: false,
    startupRun: false,
    debounceMs: 25,
    periodicMs: 60_000,
    ...options,
  });
  service.start();
  t.after(() => {
    service.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, stateDir, service };
}

test('a changed Git revision restores missed owner changes after restart', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maturity-evidence-revision-'));
  const stateDir = path.join(root, '.state');
  writeCatalog(root);
  const seed = new MaturityEvidenceService({
    repoRoot: root,
    stateDir,
    watch: false,
    startupRun: false,
    sourceRevisionProvider: () => 'revision-one',
  });
  seed.state.lastRunCompletedAt = new Date().toISOString();
  seed.persist();
  seed.stop();

  const calls = [];
  const service = new MaturityEvidenceService({
    repoRoot: root,
    stateDir,
    watch: false,
    startupRun: true,
    debounceMs: 25,
    periodicMs: 60_000,
    sourceRevisionProvider: () => 'revision-two',
    revisionChangedPathsProvider: (previousRevision, currentRevision) => {
      assert.equal(previousRevision, 'revision-one');
      assert.equal(currentRevision, 'revision-two');
      return ['src/canvas.js', 'unowned/readme.md'];
    },
    commandRunner: async ({ check }) => {
      calls.push(check.id);
      return {
        exitCode: 0,
        stdout: '# tests 1\n# pass 1\n# fail 0\n',
        stderr: '',
        durationMs: 5,
      };
    },
  });
  service.start();
  t.after(() => {
    service.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });

  let snapshot = service.getSnapshot();
  assert.equal(snapshot.sourceRevision, 'revision-two');
  assert.equal(snapshot.reviewRequired, true);
  assert.deepEqual(snapshot.reviewCapabilityIds, ['canvas']);
  assert.deepEqual(snapshot.changedPaths, ['src/canvas.js']);

  await new Promise((resolve) => setTimeout(resolve, 350));
  snapshot = service.getSnapshot();
  assert.deepEqual(calls, ['focused']);
  assert.equal(snapshot.checks.find((check) => check.id === 'focused').status, 'passing');
});

test('automatic evidence records passing and blocked commands with persisted timestamps', async (t) => {
  const fixture = createFixture(t, async ({ check }) => {
    if (check.id === 'focused') {
      return {
        exitCode: 0,
        stdout: '# tests 2\n# pass 2\n# fail 0\n# tests 3\n# pass 3\n# fail 0\n',
        stderr: '',
        durationMs: 42,
      };
    }
    return {
      exitCode: 1,
      stdout: 'DUXFLIX.fig: ok (nodes=10)\n',
      stderr: 'raise FileNotFoundError(f"Missing fixture: {fig_path}")\nFileNotFoundError: Missing fixture: /fixture/airbnb.fig\n',
      durationMs: 18,
    };
  });

  const result = await fixture.service.run({ full: true, reason: 'test' });
  const focusedCheck = result.checks.find((check) => check.id === 'focused');
  assert.equal(result.counts.passing, 1);
  assert.equal(result.counts.blocked, 1);
  assert.match(focusedCheck.detail, /5\/5 tests/);
  assert.match(focusedCheck.outputExcerpt, /# tests 3/);
  assert.match(result.checks.find((check) => check.id === 'fixture').detail, /airbnb\.fig/);
  assert.equal(result.checks.every((check) => check.source === 'automatic'), true);
  assert.equal(fs.existsSync(path.join(fixture.stateDir, 'maturity-evidence.json')), true);
});

test('a failed gate remains explicit when all preceding reported tests passed', async (t) => {
  const fixture = createFixture(t, async () => ({
    exitCode: 1,
    stdout: '# tests 907\n# pass 907\n# fail 0\n# duration_ms 1834.906584\n',
    stderr: 'Text render-owner regression check failed:\n- imported editors preserve decoded narrow widths and the resting DOM baseline residual\n',
    durationMs: 10_400,
  }));

  const result = await fixture.service.run({ checkIds: ['focused'], reason: 'post-script-failure' });
  const check = result.checks.find((entry) => entry.id === 'focused');
  assert.equal(check.status, 'failing');
  assert.equal(check.exitCode, 1);
  assert.match(check.detail, /^Automatic rerun failed/);
  assert.match(check.detail, /exit code 1/);
  assert.match(check.detail, /907\/907 reported tests passed/);
  assert.match(check.detail, /Text render-owner regression check failed/);
  assert.match(check.detail, /10\.4s/);
  const persisted = JSON.parse(fs.readFileSync(path.join(fixture.stateDir, 'maturity-evidence.json'), 'utf8'));
  assert.equal(persisted.checks.find((entry) => entry.id === 'focused').detail, check.detail);
});

test('a nonzero exit cannot be hidden by passing totals without a diagnostic', async (t) => {
  const fixture = createFixture(t, async () => ({
    exitCode: 2,
    stdout: '# tests 3\n# pass 3\n# fail 0\n',
    stderr: '',
    durationMs: 12,
  }));

  const result = await fixture.service.run({ checkIds: ['focused'] });
  const check = result.checks.find((entry) => entry.id === 'focused');
  assert.equal(check.status, 'failing');
  assert.match(check.detail, /^Automatic rerun failed/);
  assert.match(check.detail, /exit code 2/);
  assert.match(check.detail, /3\/3 reported tests passed/);
});

test('failed reported tests retain their counts and first failure diagnostic', async (t) => {
  const fixture = createFixture(t, async () => ({
    exitCode: 1,
    stdout: 'not ok 7 - history restores the current page\n# tests 8\n# pass 7\n# fail 1\n',
    stderr: '',
    durationMs: 20,
  }));

  const result = await fixture.service.run({ checkIds: ['focused'] });
  const check = result.checks.find((entry) => entry.id === 'focused');
  assert.equal(check.status, 'failing');
  assert.match(check.detail, /^Automatic rerun failed/);
  assert.match(check.detail, /7\/8 reported tests passed; 1 failed/);
  assert.match(check.detail, /not ok 7 - history restores the current page/);
});

test('full refresh runs heavyweight catalog commands sequentially', async (t) => {
  let active = 0;
  let maximumActive = 0;
  const fixture = createFixture(t, async () => {
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    await new Promise((resolve) => setTimeout(resolve, 15));
    active -= 1;
    return {
      exitCode: 0,
      stdout: '# tests 1\n# pass 1\n# fail 0\n',
      stderr: '',
      durationMs: 15,
    };
  });

  const result = await fixture.service.run({ full: true, reason: 'sequential-proof' });
  assert.equal(result.counts.passing, 2);
  assert.equal(maximumActive, 1);
});

test('watched owner changes mark only affected capabilities and debounce their checks', async (t) => {
  const calls = [];
  const fixture = createFixture(t, async ({ check }) => {
    calls.push(check.id);
    return {
      exitCode: 0,
      stdout: '# tests 1\n# pass 1\n# fail 0\n',
      stderr: '',
      durationMs: 5,
    };
  });

  assert.equal(fixture.service.notifyChange('src/canvas.js'), true);
  let snapshot = fixture.service.getSnapshot();
  assert.equal(snapshot.reviewRequired, true);
  assert.deepEqual(snapshot.reviewCapabilityIds, ['canvas']);
  assert.deepEqual(snapshot.changedPaths, ['src/canvas.js']);

  await new Promise((resolve) => setTimeout(resolve, 90));
  snapshot = fixture.service.getSnapshot();
  assert.deepEqual(calls, ['focused']);
  assert.equal(snapshot.checks.find((check) => check.id === 'focused').status, 'passing');
  assert.notEqual(snapshot.checks.find((check) => check.id === 'fixture').source, 'automatic');

  fixture.service.catalogPublished('canvas');
  assert.equal(fixture.service.getSnapshot().reviewRequired, false);
});

test('catalog atomic-write siblings never create review work or validation reruns', async (t) => {
  const calls = [];
  const fixture = createFixture(t, async ({ check }) => {
    calls.push(check.id);
    return {
      exitCode: 0,
      stdout: '',
      stderr: '',
      durationMs: 1,
    };
  });

  assert.equal(
    fixture.service.notifyChange('apps/admin_app/product-maturity.json.tmp-35812-172106885'),
    false,
  );
  assert.equal(
    fixture.service.notifyChange('apps/admin_app/product-maturity.json.bak-35812-172106885'),
    false,
  );
  assert.equal(
    fixture.service.notifyChange('apps/converter_app/__pycache__/server.cpython-312.pyc'),
    false,
  );
  assert.equal(fixture.service.notifyChange('.DS_Store'), false);
  await new Promise((resolve) => setTimeout(resolve, 70));

  const snapshot = fixture.service.getSnapshot();
  assert.equal(snapshot.reviewRequired, false);
  assert.deepEqual(snapshot.reviewCapabilityIds, []);
  assert.deepEqual(snapshot.changedPaths, []);
  assert.deepEqual(calls, []);
});

test('startup prunes persisted catalog atomic paths and clears their stale review timestamp', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maturity-evidence-stale-'));
  const stateDir = path.join(root, '.state');
  writeCatalog(root);
  const seed = new MaturityEvidenceService({
    repoRoot: root,
    stateDir,
    watch: false,
    startupRun: false,
  });
  const statePath = path.join(stateDir, 'maturity-evidence.json');
  fs.writeFileSync(statePath, `${JSON.stringify({
    ...seed.state,
    catalogSignature: seed.catalogSignature(),
    reviewCapabilityIds: ['platform'],
    changedPaths: [
      'apps/admin_app/product-maturity.json.tmp-35812-172106885',
      'apps/admin_app/product-maturity.json.bak-35812-172106885',
    ],
    evidenceChangedAt: '2026-07-15T10:00:00.000Z',
  }, null, 2)}\n`);

  const service = new MaturityEvidenceService({
    repoRoot: root,
    stateDir,
    watch: false,
    startupRun: false,
  });
  t.after(() => {
    service.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const snapshot = service.getSnapshot();
  assert.equal(snapshot.reviewRequired, false);
  assert.deepEqual(snapshot.reviewCapabilityIds, []);
  assert.deepEqual(snapshot.changedPaths, []);
  assert.equal(snapshot.evidenceChangedAt, null);
  const persisted = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  assert.deepEqual(persisted.reviewCapabilityIds, []);
  assert.deepEqual(persisted.changedPaths, []);
  assert.equal(persisted.evidenceChangedAt, '');
});

test('startup pruning preserves real review paths beside stale atomic paths', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maturity-evidence-mixed-'));
  const stateDir = path.join(root, '.state');
  writeCatalog(root);
  const seed = new MaturityEvidenceService({
    repoRoot: root,
    stateDir,
    watch: false,
    startupRun: false,
  });
  fs.writeFileSync(seed.statePath, `${JSON.stringify({
    ...seed.state,
    catalogSignature: seed.catalogSignature(),
    reviewCapabilityIds: ['canvas', 'platform'],
    changedPaths: [
      'apps/admin_app/product-maturity.json.tmp-35812-172106885',
      'src/canvas.js',
    ],
    evidenceChangedAt: '2026-07-15T10:00:00.000Z',
  }, null, 2)}\n`);

  const service = new MaturityEvidenceService({
    repoRoot: root,
    stateDir,
    watch: false,
    startupRun: false,
  });
  t.after(() => {
    service.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const snapshot = service.getSnapshot();
  assert.equal(snapshot.reviewRequired, true);
  assert.deepEqual(snapshot.reviewCapabilityIds, ['canvas']);
  assert.deepEqual(snapshot.changedPaths, ['src/canvas.js']);
  assert.equal(snapshot.evidenceChangedAt, '2026-07-15T10:00:00.000Z');
});

test('catalog signature covers every assessment and validation input', (t) => {
  const fixture = createFixture(t, async () => ({
    exitCode: 0,
    stdout: '',
    stderr: '',
    durationMs: 1,
  }));
  const baseline = structuredClone(fixture.service.catalog);
  const baselineSignature = fixture.service.catalogSignature();
  const mutations = [
    ['goal range', (catalog) => { catalog.goals[0].expectedRange[1] += 1; }],
    ['capability confidence', (catalog) => { catalog.capabilities[0].confidence = 'medium'; }],
    ['capability weight', (catalog) => { catalog.capabilities[0].weights.editor += 1; }],
    ['capability evidence', (catalog) => { catalog.capabilities[0].evidence[0].detail += ' Updated.'; }],
    ['capability blocker', (catalog) => { catalog.capabilities[0].blockers[0].detail += ' Updated.'; }],
    ['validation status', (catalog) => { catalog.validation.checks[0].status = 'passing'; }],
    ['validation command', (catalog) => { catalog.validation.checks[0].command += ' --changed'; }],
    ['validation watch path', (catalog) => { catalog.validation.checks[0].watchPaths.push('src/extra.js'); }],
  ];

  mutations.forEach(([label, mutate]) => {
    fixture.service.catalog = structuredClone(baseline);
    mutate(fixture.service.catalog);
    assert.notEqual(fixture.service.catalogSignature(), baselineSignature, label);
  });
  fixture.service.catalog = baseline;
});
