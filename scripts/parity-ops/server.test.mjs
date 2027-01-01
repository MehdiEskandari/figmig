import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import { createParityOpsServer } from './server.mjs';
import { MaturityEvidenceService } from './maturity-evidence.mjs';
import { calculateParityMeasurement } from './parity-measurement.mjs';
import { ParityOpsStore } from './store.mjs';

const execFileAsync = promisify(execFile);

function createFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-parity-ops-server-'));
  const stateDir = path.join(root, '.state');
  const reportPath = path.join(root, 'docs/operations/parity-ops-progress.md');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, stateDir, reportPath };
}

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function close(server) {
  if (!server.listening) return;
  await new Promise((resolve) => server.close(resolve));
}

async function getFreePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close((error) => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
}

test('parity measurement withholds exact parity when inventory and evidence are incomplete', () => {
  const measurement = calculateParityMeasurement({
    now: '2026-08-10T12:00:00.000Z',
    catalog: {
      lastVerified: '2026-07-23',
      statusScale: {
        operational: { score: 100 },
        partial: { score: 35 },
      },
      capabilities: [
        { id: 'canvas', status: 'operational', weights: { figma: 90 } },
        { id: 'prototyping', status: 'partial', weights: { figma: 10 } },
      ],
    },
    registry: {
      goalId: 'figma',
      measurementPolicy: {
        validationMaxAgeMinutes: 30,
        assessmentMaxAgeDays: 7,
        matrixMaxAgeDays: 7,
      },
      requiredDimensions: ['visual', 'behavior'],
      domains: [
        { capabilityId: 'canvas', matrixPath: null, measurementReady: false },
        {
          capabilityId: 'prototyping',
          matrixPath: 'prototype.tsv',
          measurementReady: false,
          availableDimensions: ['behavior'],
        },
      ],
    },
    matrices: [{
      capabilityId: 'prototyping',
      checkedAt: '2026-07-28',
      totalRows: 4,
      verifiedRows: 2,
      counts: { verified: 2, partial: 2 },
    }],
    evidenceSnapshot: {
      available: true,
      running: false,
      lastRunCompletedAt: '2026-08-09T10:00:00.000Z',
      reviewRequired: true,
      reviewCapabilityIds: ['canvas'],
      checks: [
        {
          id: 'one',
          status: 'passing',
          source: 'automatic',
          verifiedAtTime: '2026-08-09T10:00:00.000Z',
        },
        {
          id: 'two',
          status: 'failing',
          source: 'automatic',
          verifiedAtTime: '2026-08-09T10:00:00.000Z',
        },
      ],
    },
    dashboard: {
      summary: {
        progress: 40,
        parityGap: 25,
        evidenceGap: 50,
        tasks: 2,
        completedTasks: 1,
      },
    },
  });

  assert.equal(measurement.exactParity.value, null);
  assert.equal(measurement.exactParity.state, 'inventory-incomplete');
  assert.equal(measurement.inventory.ledgerCoveragePercent, 10);
  assert.equal(measurement.inventory.measurementReadyCoveragePercent, 0);
  assert.equal(measurement.proof.historicalRecordedProofPercent, 5);
  assert.equal(measurement.proof.currentRecordedProofPercent, 0);
  assert.equal(measurement.validation.recordedPassing, 1);
  assert.equal(measurement.validation.freshCheckCount, 0);
  assert.equal(measurement.validation.state, 'stale');
  assert.equal(measurement.assessment.score, 93.5);
  assert.equal(measurement.assessment.isMeasuredParity, false);
  assert.equal(measurement.workflow.progress, 40);
});

test('parity measurement produces an exact score only with complete fresh proof', () => {
  const measurement = calculateParityMeasurement({
    now: '2026-08-10T12:00:00.000Z',
    catalog: {
      lastVerified: '2026-08-10',
      statusScale: { operational: { score: 100 } },
      capabilities: [
        { id: 'canvas', status: 'operational', weights: { figma: 60 } },
        { id: 'prototyping', status: 'operational', weights: { figma: 40 } },
      ],
    },
    registry: {
      goalId: 'figma',
      measurementPolicy: {
        validationMaxAgeMinutes: 30,
        matrixMaxAgeDays: 7,
      },
      requiredDimensions: ['visual', 'behavior'],
      domains: [
        {
          capabilityId: 'canvas',
          matrixPath: 'canvas.tsv',
          measurementReady: true,
          availableDimensions: ['visual', 'behavior'],
        },
        {
          capabilityId: 'prototyping',
          matrixPath: 'prototype.tsv',
          measurementReady: true,
          availableDimensions: ['visual', 'behavior'],
        },
      ],
    },
    matrices: [
      {
        capabilityId: 'canvas',
        checkedAt: '2026-08-10',
        totalRows: 2,
        verifiedRows: 1,
        counts: { verified: 1, partial: 1 },
      },
      {
        capabilityId: 'prototyping',
        checkedAt: '2026-08-10',
        totalRows: 1,
        verifiedRows: 1,
        counts: { verified: 1 },
      },
    ],
    evidenceSnapshot: {
      available: true,
      running: false,
      reviewRequired: false,
      checks: [
        {
          id: 'one',
          status: 'passing',
          source: 'automatic',
          verifiedAtTime: '2026-08-10T11:50:00.000Z',
        },
        {
          id: 'two',
          status: 'passing',
          source: 'automatic',
          verifiedAtTime: '2026-08-10T11:51:00.000Z',
        },
      ],
    },
  });

  assert.equal(measurement.inventory.measurementReadyCoveragePercent, 100);
  assert.equal(measurement.validation.allFreshPassing, true);
  assert.equal(measurement.exactParity.available, true);
  assert.equal(measurement.exactParity.value, 70);
});

test('sidecar serves loopback origins and rejects online origins', async (t) => {
  const fixture = createFixture(t);
  const instance = createParityOpsServer({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
    seed: false,
  });
  t.after(() => close(instance.server));
  const baseUrl = await listen(instance.server);

  const health = await fetch(`${baseUrl}/healthz`, {
    headers: { Origin: 'http://localhost:8123' },
  });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('access-control-allow-origin'), 'http://localhost:8123');
  const payload = await health.json();
  assert.equal(payload.mode, 'local-staging');
  assert.equal(payload.local_only, true);

  const online = await fetch(`${baseUrl}/healthz`, {
    headers: { Origin: 'https://admin.example.com' },
  });
  assert.equal(online.status, 403);
  assert.equal(online.headers.get('access-control-allow-origin'), null);
  assert.deepEqual(await online.json(), { error: 'Origin is not allowed.' });
});

test('invalid async mutations return an error without stopping the sidecar', async (t) => {
  const fixture = createFixture(t);
  const instance = createParityOpsServer({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
    seed: false,
  });
  t.after(() => close(instance.server));
  const baseUrl = await listen(instance.server);

  const invalidHandoff = await fetch(`${baseUrl}/api/handoffs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://127.0.0.1:8123',
    },
    body: '{}',
  });
  assert.equal(invalidHandoff.status, 400);
  assert.deepEqual(await invalidHandoff.json(), { error: 'goal id is required.' });

  const health = await fetch(`${baseUrl}/healthz`, {
    headers: { Origin: 'http://127.0.0.1:8123' },
  });
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, 'ok');
});

test('dashboard exposes cached project preflight and supports an explicit refresh', async (t) => {
  const fixture = createFixture(t);
  let preflightRuns = 0;
  const instance = createParityOpsServer({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
    seed: false,
    preflightRunner: async () => {
      preflightRuns += 1;
      return {
        ready: true,
        checkedAt: new Date().toISOString(),
        checks: [{
          id: 'fixture',
          label: 'Fixture preflight',
          status: 'passing',
          detail: `run ${preflightRuns}`,
        }],
        problems: [],
        protocol: { ok: true, toolCount: 19, tools: [], missingTools: [] },
      };
    },
  });
  t.after(() => close(instance.server));
  const baseUrl = await listen(instance.server);

  const dashboard = await fetch(`${baseUrl}/api/dashboard`).then((response) => response.json());
  assert.equal(dashboard.preflight.ready, true);
  assert.equal(dashboard.preflight.checks[0].detail, 'run 1');
  assert.equal(dashboard.measurement.exactParity.value, null);
  assert.equal(dashboard.measurement.workflow.isMeasuredParity, false);
  assert.equal(preflightRuns, 1);

  const refreshed = await fetch(`${baseUrl}/api/preflight?refresh=1`).then((response) => response.json());
  assert.equal(refreshed.ready, true);
  assert.equal(refreshed.checks[0].detail, 'run 2');
  assert.equal(preflightRuns, 2);
});

test('sidecar exposes automatic maturity evidence and starts an explicit refresh', async (t) => {
  const fixture = createFixture(t);
  const catalogPath = path.join(fixture.root, 'apps/admin_app/product-maturity.json');
  fs.mkdirSync(path.dirname(catalogPath), { recursive: true });
  fs.writeFileSync(catalogPath, `${JSON.stringify({
    lastVerified: '2026-07-15',
    validation: {
      checks: [{
        id: 'focused',
        label: 'Focused evidence',
        status: 'warning',
        command: 'focused command',
        watchPaths: ['src'],
        verifiedAt: '2026-07-15',
      }],
    },
    automation: { capabilityOwners: { canvas: ['src'] } },
    capabilities: [{
      id: 'canvas',
      status: 'partial',
      summary: 'Canvas fixture',
      nextMilestone: 'Complete fixture',
    }],
  }, null, 2)}\n`);
  const maturityEvidenceService = new MaturityEvidenceService({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    watch: false,
    startupRun: false,
    commandRunner: async () => ({
      exitCode: 0,
      stdout: '# tests 3\n# pass 3\n# fail 0\n',
      stderr: '',
      durationMs: 12,
    }),
  });
  const instance = createParityOpsServer({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
    seed: false,
    maturityEvidenceService,
  });
  t.after(() => close(instance.server));
  const baseUrl = await listen(instance.server);
  const headers = { Origin: 'http://127.0.0.1:8123' };

  const initial = await fetch(`${baseUrl}/api/maturity/evidence`, { headers });
  assert.equal(initial.status, 200);
  assert.equal((await initial.json()).checks.length, 1);

  const refresh = await fetch(`${baseUrl}/api/maturity/evidence/refresh`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(refresh.status, 202);

  let evidence = null;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    evidence = await fetch(`${baseUrl}/api/maturity/evidence`, { headers }).then((response) => response.json());
    if (!evidence.running && evidence.checks[0].source === 'automatic') break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(evidence.counts.passing, 1);
  assert.match(evidence.checks[0].detail, /3\/3 tests/);
  const dashboard = await fetch(`${baseUrl}/api/dashboard`, { headers }).then((response) => response.json());
  assert.equal(dashboard.measurement.validation.recordedPassing, 1);
  assert.equal(dashboard.measurement.validation.freshPassing, 1);
  assert.equal(dashboard.measurement.exactParity.value, null);
});

test('CLI refuses a non-loopback bind address', async () => {
  await assert.rejects(
    execFileAsync(
      process.execPath,
      ['scripts/parity-ops/server.mjs', '--host', '0.0.0.0', '--no-seed'],
      { cwd: path.resolve(import.meta.dirname, '..', '..') },
    ),
    (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /Parity Ops may only bind to a loopback host/);
      return true;
    },
  );
});

test('event stream invalidates when a separate MCP store mutates the shared database', async (t) => {
  const fixture = createFixture(t);
  const instance = createParityOpsServer({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
    seed: false,
  });
  t.after(() => close(instance.server));
  const baseUrl = await listen(instance.server);
  const controller = new AbortController();
  const response = await fetch(`${baseUrl}/api/events`, {
    signal: controller.signal,
    headers: { Origin: 'http://127.0.0.1:8123' },
  });
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  async function readUntil(pattern, timeoutMs = 5000) {
    const timeout = new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`timed out waiting for ${pattern}`)), timeoutMs);
    });
    const read = (async () => {
      while (!pattern.test(buffer)) {
        const result = await reader.read();
        if (result.done) break;
        buffer += decoder.decode(result.value, { stream: true });
      }
      assert.match(buffer, pattern);
    })();
    return Promise.race([read, timeout]);
  }

  await readUntil(/event: connected/);
  buffer = '';
  const mcpStore = new ParityOpsStore({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
    recoverInterruptedAgents: false,
  });
  t.after(() => mcpStore.close());
  mcpStore.recordEvent({
    type: 'mcp.fixture',
    message: 'External MCP mutation reached the shared database.',
  });

  await readUntil(/event: dashboard\.updated/);
  assert.match(buffer, /"eventCursor":\d+/);
  controller.abort();
  await reader.cancel().catch(() => {});
});

test('sidecar exposes mission composition and local operator controls', async (t) => {
  const fixture = createFixture(t);
  fs.mkdirSync(path.join(fixture.root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(fixture.root, 'src/owner.js'), 'export const owner = true;\n');
  const instance = createParityOpsServer({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
    seed: false,
  });
  t.after(() => close(instance.server));
  const baseUrl = await listen(instance.server);
  const headers = {
    'Content-Type': 'application/json',
    Origin: 'http://127.0.0.1:8123',
  };
  const missionResponse = await fetch(`${baseUrl}/api/missions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      goal: {
        title: 'Server mission',
        description: 'Exercise operator controls.',
      },
      task: {
        title: 'Server task',
        description: 'Exercise the API.',
        acceptance: 'The API persists control state.',
        owner_paths: ['src/owner.js'],
        todos: ['Create controls'],
      },
    }),
  });
  assert.equal(missionResponse.status, 201);
  const mission = await missionResponse.json();
  const agent = instance.store.startAgent({
    name: 'Server agent',
    goalId: mission.goal.id,
    taskId: mission.task.id,
  });
  const directiveResponse = await fetch(`${baseUrl}/api/agents/${agent.id}/directives`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ kind: 'pause', actor: 'server test' }),
  });
  assert.equal(directiveResponse.status, 201);
  assert.equal((await directiveResponse.json()).kind, 'pause');

  const decision = instance.store.requestDecision({
    agentId: agent.id,
    question: 'Continue the server fixture?',
    options: ['Continue', 'Stop'],
    recommendedOption: 'Continue',
  });
  const resolveResponse = await fetch(`${baseUrl}/api/decisions/${decision.id}/resolve`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ response: 'Continue', actor: 'server test' }),
  });
  assert.equal(resolveResponse.status, 200);
  assert.equal((await resolveResponse.json()).response, 'Continue');
});

test('CLI exits promptly on SIGTERM while an SSE client is connected', async (t) => {
  const fixture = createFixture(t);
  const port = await getFreePort();
  const child = spawn(process.execPath, [
    'scripts/parity-ops/server.mjs',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--state-dir',
    fixture.stateDir,
    '--report-path',
    fixture.reportPath,
    '--no-seed',
  ], {
    cwd: path.resolve(import.meta.dirname, '..', '..'),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGKILL');
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const startedAt = Date.now();
  while (Date.now() - startedAt < 5000) {
    if (child.exitCode !== null) throw new Error(`sidecar exited early\n${stderr}`);
    try {
      const health = await fetch(`${baseUrl}/healthz`);
      if (health.ok) break;
    } catch {
      // Retry until the listener is ready.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  const controller = new AbortController();
  const stream = await fetch(`${baseUrl}/api/events`, {
    signal: controller.signal,
    headers: { Origin: 'http://127.0.0.1:8123' },
  });
  assert.equal(stream.status, 200);

  child.kill('SIGTERM');
  const exit = await Promise.race([
    new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal }))),
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error('sidecar did not exit after SIGTERM with an open SSE client')), 3000);
    }),
  ]);
  controller.abort();
  await stream.body.cancel().catch(() => {});
  assert.equal(exit.code, 0);
  assert.equal(exit.signal, null);
});
