import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { seedFromMaturityCatalog } from './seed.mjs';
import { defaultStateDir, ParityOpsStore } from './store.mjs';

function writeFile(root, relativePath, content = '') {
  const filePath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
  return relativePath;
}

function createFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-parity-ops-store-'));
  writeFile(root, 'src/owner.js', 'export const owner = true;\n');
  writeFile(root, 'evidence/live.txt', 'live reference\n');
  writeFile(root, 'evidence/local-after.txt', 'local after\n');
  writeFile(root, 'apps/admin_app/product-maturity.json', `${JSON.stringify({
    lastVerified: '2026-01-01',
    statusScale: {
      operational: { label: 'Operational', score: 100 },
      substantial: { label: 'Substantial', score: 80 },
      partial: { label: 'Partial', score: 55 },
      shell: { label: 'Shell', score: 25 },
      unavailable: { label: 'Unavailable', score: 0 },
      unverified: { label: 'Unverified', score: 0 },
    },
    validation: {
      label: 'Fixture validation',
      checks: [],
    },
    capabilities: [{
      id: 'canvas',
      name: 'Canvas parity',
      status: 'partial',
      summary: 'Fixture summary before publication.',
      nextMilestone: 'Fixture milestone before publication.',
      evidence: [],
      blockers: [],
    }],
  }, null, 2)}\n`);
  writeFile(root, 'docs/reference/product-maturity.md', `---
id: fixture-product-maturity
last_verified: 2026-01-01
---

# Product Maturity

| Product pillar | Status | Current evidence | Main distance from Figma |
| --- | --- | --- | --- |
| Canvas parity | \`Partial\` | Before publication. | Before publication. |
`);
  const stateDir = path.join(root, '.state');
  const reportPath = path.join(root, 'docs/operations/parity-ops-progress.md');
  const store = new ParityOpsStore({ repoRoot: root, stateDir, reportPath });
  t.after(() => {
    try {
      store.close();
    } catch {
      // Tests that reopen the database close this instance themselves.
    }
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, stateDir, reportPath, store };
}

function createGoalAndTask(store, options = {}) {
  const goal = store.createGoal({
    title: options.goalTitle || 'Close canvas parity gap',
    capabilityId: options.capabilityId === undefined ? 'canvas' : options.capabilityId,
    priority: 'P1',
    owner: 'local parity test',
    targetUrl: 'https://www.figma.com/design/fixture',
    localUrl: 'http://127.0.0.1:8123/design/',
  });
  const task = store.createTask({
    goalId: goal.id,
    title: options.taskTitle || 'Verify selection parity',
    description: 'Exercise the strict local parity completion contract.',
    acceptance: options.acceptance === undefined
      ? 'Live and local states match, required artifacts exist, and validation passes.'
      : options.acceptance,
    ownerPaths: options.ownerPaths === undefined ? ['src/owner.js'] : options.ownerPaths,
    validationCommands: options.validationCommands === undefined
      ? ['node --check src/owner.js']
      : options.validationCommands,
    todos: options.todos === undefined ? ['Trace owner', 'Verify result'] : options.todos,
  });
  return { goal, task };
}

function satisfyTaskGate(store, taskId) {
  const task = store.getTask(taskId);
  task.todos.forEach((todo) => store.updateTodo(todo.id, { done: true }));
  store.addEvidence({
    taskId,
    kind: 'live_reference',
    path: 'evidence/live.txt',
    notes: 'Same-state live Figma reference.',
  });
  store.addEvidence({
    taskId,
    kind: 'local_after',
    path: 'evidence/local-after.txt',
    notes: 'Local state after implementation.',
  });
  store.recordValidation({
    taskId,
    command: 'node --check src/owner.js',
    status: 'passing',
    exitCode: 0,
    outputExcerpt: 'Syntax check passed.',
  });
  store.setTaskAssessment({
    taskId,
    parityGap: 0,
    evidenceGap: 0,
    resultSummary: 'The scoped live and local states match with recorded validation.',
  });
  return store.completeTask({
    taskId,
    resultSummary: 'The scoped live and local states match with recorded validation.',
  });
}

test('default state directory matches the full-stack and MCP local contract', () => {
  const previous = process.env.FIGMA_PARITY_OPS_STATE_DIR;
  delete process.env.FIGMA_PARITY_OPS_STATE_DIR;
  try {
    assert.equal(
      defaultStateDir('/repo/ignored'),
      process.platform === 'darwin'
        ? path.join(
          os.homedir(),
          'Library',
          'Application Support',
          'figma-viewer-stack',
          'state',
          'parity-ops',
        )
        : path.join(os.tmpdir(), 'figma-viewer-stack', 'state', 'parity-ops'),
    );
  } finally {
    if (previous == null) delete process.env.FIGMA_PARITY_OPS_STATE_DIR;
    else process.env.FIGMA_PARITY_OPS_STATE_DIR = previous;
  }
});

test('maturity seeding bounds generated task titles without aborting startup', (t) => {
  const { root, store } = createFixture(t);
  const catalogPath = path.join(root, 'apps/admin_app/product-maturity.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  catalog.capabilities[0].nextMilestone = 'Complete the full collaboration parity workflow. '.repeat(12).trim();
  fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`);

  const result = seedFromMaturityCatalog(store);
  assert.equal(result.seeded, true);
  const task = store.getTask('task_maturity_canvas');
  assert.equal(task.title.length, 280);
  assert.match(task.title, /…$/);
});

test('store migrates the pre-runtime-ownership agents table without losing rows', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-parity-ops-legacy-'));
  const stateDir = path.join(root, '.state');
  const reportPath = path.join(root, 'docs/operations/parity-ops-progress.md');
  fs.mkdirSync(stateDir, { recursive: true });
  writeFile(root, 'apps/admin_app/product-maturity.json', '{"capabilities":[]}\n');
  const database = new DatabaseSync(path.join(stateDir, 'parity-ops.sqlite'));
  database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE goals (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      capability_id TEXT,
      status TEXT NOT NULL,
      priority TEXT NOT NULL,
      owner TEXT NOT NULL DEFAULT '',
      target_url TEXT NOT NULL DEFAULT '',
      local_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      priority TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      progress INTEGER NOT NULL DEFAULT 0,
      parity_gap INTEGER NOT NULL DEFAULT 100,
      evidence_gap INTEGER NOT NULL DEFAULT 100,
      acceptance TEXT NOT NULL DEFAULT '',
      owner_paths_json TEXT NOT NULL DEFAULT '[]',
      validation_commands_json TEXT NOT NULL DEFAULT '[]',
      result_summary TEXT NOT NULL DEFAULT '',
      blocker TEXT NOT NULL DEFAULT '',
      assignee TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE TABLE agents (
      id TEXT PRIMARY KEY,
      goal_id TEXT REFERENCES goals(id) ON DELETE SET NULL,
      task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
      parent_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'agent',
      source TEXT NOT NULL DEFAULT 'mcp',
      thread_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      current_step TEXT NOT NULL DEFAULT '',
      last_message TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT
    );
    INSERT INTO agents (
      id, name, status, started_at, updated_at
    ) VALUES (
      'agent_legacy', 'Legacy agent', 'completed',
      '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'
    );
  `);
  database.close();

  const store = new ParityOpsStore({ repoRoot: root, stateDir, reportPath });
  t.after(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const columns = store.database.prepare('PRAGMA table_info(agents)').all();
  assert.ok(columns.some((column) => column.name === 'client_id'));
  assert.equal(store.getAgent('agent_legacy').name, 'Legacy agent');
  assert.equal(store.getAgent('agent_legacy').client_id, null);
});

test('task progress uses 50% todos, 30% parity coverage, and 20% evidence coverage', (t) => {
  const { store, reportPath } = createFixture(t);
  const { task } = createGoalAndTask(store);

  assert.equal(store.getTask(task.id).progress, 0);

  const [firstTodo] = store.getTask(task.id).todos;
  store.updateTodo(firstTodo.id, { done: true });
  assert.equal(store.getTask(task.id).progress, 25);

  store.setTaskAssessment({
    taskId: task.id,
    parityGap: 50,
    evidenceGap: 50,
    resultSummary: 'Half of the scoped proof remains.',
  });
  const updated = store.getTask(task.id);
  assert.equal(updated.progress, 50);
  assert.equal(updated.status, 'in_progress');
  assert.match(fs.readFileSync(reportPath, 'utf8'), /Overall progress \| 50%/);
});

test('completion is rejected until todos, zero gaps, artifacts, ownership, and validation all pass', (t) => {
  const { store } = createFixture(t);
  const { task } = createGoalAndTask(store);

  assert.throws(() => {
    store.recordValidation({
      taskId: task.id,
      command: 'node --check src/owner.js',
      status: 'passing',
      exitCode: 1,
    });
  }, /passing validation must use exit code 0/);

  store.setTaskAssessment({
    taskId: task.id,
    parityGap: 0,
    evidenceGap: 0,
    resultSummary: 'Assessment without proof must not complete.',
  });
  const result = store.completeTask({ taskId: task.id });

  assert.equal(result.completed, false);
  assert.equal(result.task.status, 'review');
  assert.ok(result.gate.failures.includes('all todos must be complete'));
  assert.ok(result.gate.failures.includes('live reference evidence is required'));
  assert.ok(result.gate.failures.includes('local after evidence is required'));
  assert.ok(result.gate.failures.includes('validation not recorded: node --check src/owner.js'));
});

test('successful completion reaches 100% and active agents keep publication blocked', (t) => {
  const { store } = createFixture(t);
  const { goal, task } = createGoalAndTask(store);
  const completed = satisfyTaskGate(store, task.id);

  assert.equal(completed.completed, true);
  assert.equal(completed.task.status, 'done');
  assert.equal(completed.task.progress, 100);
  assert.equal(completed.task.gate.canComplete, true);

  const agent = store.startAgent({
    name: 'Parity worker',
    goalId: goal.id,
    taskId: task.id,
    currentStep: 'Reviewing completion evidence',
  });
  const blockedGoal = store.getGoal(goal.id);
  assert.equal(blockedGoal.gate.canPublish, false);
  assert.ok(blockedGoal.gate.failures.includes('1 agent session(s) are still active'));
  assert.equal(store.evaluateGoalGate(goal.id).canPublish, false);

  store.heartbeatAgent(agent.id, {
    status: 'completed',
    currentStep: 'Evidence review complete',
    lastMessage: 'No remaining scoped drift.',
  });
  assert.equal(store.getGoal(goal.id).gate.canPublish, true);
  assert.equal(store.evaluateGoalGate(goal.id).canPublish, true);
});

test('reopening the store marks interrupted active and waiting agents as stopped', (t) => {
  const fixture = createFixture(t);
  const { goal, task } = createGoalAndTask(fixture.store);
  const active = fixture.store.startAgent({
    name: 'Active worker',
    goalId: goal.id,
    taskId: task.id,
  });
  const waiting = fixture.store.startAgent({
    name: 'Waiting worker',
    goalId: goal.id,
    taskId: task.id,
  });
  fixture.store.heartbeatAgent(waiting.id, {
    status: 'waiting',
    currentStep: 'Waiting for a live browser state',
  });
  fixture.store.close();

  const reopened = new ParityOpsStore({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
  });
  t.after(() => reopened.close());

  assert.equal(reopened.getAgent(active.id).status, 'stopped');
  assert.equal(reopened.getAgent(waiting.id).status, 'stopped');
  const recovery = reopened.getDashboard().events.find((event) => event.type === 'system.recovered');
  assert.ok(recovery);
  assert.match(recovery.message, /2 interrupted agent session/);
});

test('reopening only the sidecar preserves agents owned by a healthy MCP runtime', (t) => {
  const fixture = createFixture(t);
  const { goal, task } = createGoalAndTask(fixture.store);
  const client = fixture.store.registerClient({
    id: 'client_live_restart',
    kind: 'mcp',
    name: 'Healthy MCP runtime',
  });
  const agent = fixture.store.startAgent({
    name: 'Restart-safe worker',
    goalId: goal.id,
    taskId: task.id,
    clientId: client.id,
  });
  fixture.store.close();

  const reopened = new ParityOpsStore({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
  });
  t.after(() => reopened.close());

  assert.equal(reopened.getAgent(agent.id).status, 'active');
  assert.equal(
    reopened.getDashboard().events.some((event) =>
      event.type === 'system.recovered' && event.message.includes('1 interrupted')),
    false,
  );
});

test('a non-owning MCP store does not stop agents created by the sidecar store', (t) => {
  const fixture = createFixture(t);
  const { goal, task } = createGoalAndTask(fixture.store);
  const agent = fixture.store.startAgent({
    name: 'Sidecar-owned worker',
    goalId: goal.id,
    taskId: task.id,
  });

  const mcpStore = new ParityOpsStore({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
    recoverInterruptedAgents: false,
  });
  t.after(() => mcpStore.close());

  assert.equal(mcpStore.getAgent(agent.id).status, 'active');
  assert.equal(fixture.store.getAgent(agent.id).status, 'active');
});

test('dashboard handoffs bind one exact task and claim it atomically', (t) => {
  const { root, store } = createFixture(t);
  const { goal, task } = createGoalAndTask(store);
  const claimToken = 'fixture-claim-token-with-enough-entropy';
  const handoff = store.createHandoff({
    id: 'handoff_fixture',
    goalId: goal.id,
    taskId: task.id,
    claimToken,
    source: 'store-test',
  });

  assert.equal(handoff.status, 'queued');
  assert.equal(handoff.effective_status, 'queued');
  assert.match(handoff.deep_link, /^codex:\/\/threads\/new\?/);
  assert.match(handoff.prompt, /@Chrome Start Parity Ops autopilot/);
  assert.match(handoff.prompt, /parity_claim_handoff/);
  assert.match(handoff.prompt, /handoff_fixture/);
  assert.match(handoff.prompt, new RegExp(root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.throws(() => {
    store.claimHandoff({
      handoffId: handoff.id,
      claimToken: 'wrong-claim-token-with-enough-entropy',
      name: 'Wrong worker',
    });
  }, /claim token does not match/);

  const claimed = store.claimHandoff({
    handoffId: handoff.id,
    claimToken,
    name: 'Codex fixture worker',
    threadId: 'thread_fixture',
  });
  assert.equal(claimed.claimed, true);
  assert.equal(claimed.idempotent, false);
  assert.equal(claimed.handoff.status, 'claimed');
  assert.equal(claimed.agent.task_id, task.id);
  assert.equal(claimed.agent.goal_id, goal.id);
  assert.equal(claimed.agent.status, 'active');
  assert.equal(claimed.task.status, 'in_progress');
  assert.equal(claimed.task.assignee, 'Codex fixture worker');
  assert.equal(store.getDashboard().summary.activeAgents, 1);

  const repeated = store.claimHandoff({
    handoffId: handoff.id,
    claimToken,
    name: 'Codex fixture worker',
  });
  assert.equal(repeated.idempotent, true);
  assert.equal(repeated.agent.id, claimed.agent.id);
  assert.equal(store.listAgents({ taskId: task.id, activeOnly: true }).length, 1);
  assert.throws(() => {
    store.createHandoff({
      goalId: goal.id,
      taskId: task.id,
    });
  }, /already assigned/);
});

test('mission composition creates one executable goal and first task atomically', (t) => {
  const { store } = createFixture(t);
  const mission = store.createMission({
    goal: {
      title: 'Agentic selection mission',
      description: 'Close one exact live/local selection workflow.',
      capabilityId: 'canvas',
      priority: 'P0',
      targetUrl: 'https://www.figma.com/design/fixture',
      localUrl: 'http://127.0.0.1:8123/design/',
    },
    task: {
      title: 'Audit and close selection drift',
      description: 'Trace, implement, prove, and validate the scoped behavior.',
      acceptance: 'The same selected node matches live Figma with recorded proof.',
      ownerPaths: ['src/owner.js'],
      validationCommands: ['node --check src/owner.js'],
      todos: ['Trace owner', 'Capture live state', 'Implement', 'Validate'],
    },
  });

  assert.equal(mission.goal.title, 'Agentic selection mission');
  assert.equal(mission.goal.tasks.length, 1);
  assert.equal(mission.task.goal_id, mission.goal.id);
  assert.equal(mission.task.todos.length, 4);
  assert.ok(store.getDashboard().events.some((event) => event.type === 'mission.created'));

  assert.throws(() => {
    store.createMission({
      goal: { title: 'Incomplete mission' },
      task: {
        title: 'Invalid owner path',
        ownerPaths: ['../outside'],
        todos: ['Cannot persist'],
      },
    });
  }, /must stay inside the repository/);
  assert.equal(store.listGoals().filter((goal) => goal.title === 'Incomplete mission').length, 0);
});

test('subagents, decisions, and cooperative directives form a two-way operator loop', (t) => {
  const { store } = createFixture(t);
  const { goal, task } = createGoalAndTask(store);
  const client = store.registerClient({
    id: 'client_operator_loop',
    kind: 'mcp',
    name: 'Operator loop MCP',
  });
  const primary = store.startAgent({
    name: 'Primary worker',
    goalId: goal.id,
    taskId: task.id,
    clientId: client.id,
    currentStep: 'Coordinating the mission.',
  });
  const subagent = store.startAgent({
    name: 'Visual audit subagent',
    goalId: goal.id,
    taskId: task.id,
    parentAgentId: primary.id,
    clientId: client.id,
    currentStep: 'Inspecting live and local states.',
  });
  assert.equal(store.getAgent(subagent.id).parent_agent_id, primary.id);

  const decision = store.requestDecision({
    agentId: subagent.id,
    clientId: client.id,
    question: 'Which selected-state variant should be treated as authoritative?',
    context: 'The compact and expanded references differ.',
    options: ['Compact selected shell', 'Expanded inspector'],
    recommendedOption: 'Compact selected shell',
    blocking: true,
  });
  assert.equal(decision.status, 'pending');
  assert.equal(store.getAgent(subagent.id).status, 'waiting');
  assert.equal(store.getDashboard().summary.pendingDecisions, 1);

  const resolved = store.resolveDecision({
    decisionId: decision.id,
    response: 'Compact selected shell',
    actor: 'fixture operator',
  });
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.response, 'Compact selected shell');

  const inbox = store.getAgentInbox(subagent.id, { clientId: client.id });
  assert.equal(inbox.pending_decisions.length, 0);
  assert.equal(inbox.resolved_decisions[0].id, decision.id);

  const resume = store.createAgentDirective({
    agentId: subagent.id,
    kind: 'resume',
    actor: 'fixture operator',
  });
  assert.equal(resume.status, 'pending');
  assert.equal(store.getDashboard().summary.pendingDirectives, 1);
  const resumed = store.acknowledgeAgentDirective({
    agentId: subagent.id,
    directiveId: resume.id,
    clientId: client.id,
    status: 'completed',
    note: 'Continuing with the compact selected shell.',
  });
  assert.equal(resumed.agent.status, 'active');

  const instruction = store.createAgentDirective({
    agentId: primary.id,
    kind: 'instruction',
    message: 'Have the visual subagent capture the final screenshot before completion.',
    actor: 'fixture operator',
  });
  assert.equal(
    store.getAgentInbox(primary.id, { clientId: client.id }).pending_directives[0].id,
    instruction.id,
  );
  store.acknowledgeAgentDirective({
    agentId: primary.id,
    directiveId: instruction.id,
    clientId: client.id,
    status: 'completed',
    note: 'Delegated to the visual audit subagent.',
  });

  const stop = store.createAgentDirective({
    agentId: subagent.id,
    kind: 'stop',
    actor: 'fixture operator',
  });
  const stopped = store.acknowledgeAgentDirective({
    agentId: subagent.id,
    directiveId: stop.id,
    clientId: client.id,
    status: 'completed',
    note: 'Visual audit is complete.',
  });
  assert.equal(stopped.agent.status, 'stopped');
  assert.ok(store.getDashboard().events.some((event) => event.type === 'decision.requested'));
  assert.ok(store.getDashboard().events.some((event) => event.type === 'decision.resolved'));
  assert.ok(store.getDashboard().events.some((event) => event.type === 'agent.directive_completed'));
});

test('runtime client presence distinguishes connected MCP clients from stale or disconnected rows', (t) => {
  const { store } = createFixture(t);
  const client = store.registerClient({
    id: 'client_fixture',
    kind: 'mcp',
    name: 'Codex fixture MCP',
    pid: 123,
  });
  assert.equal(client.effective_status, 'connected');
  assert.equal(store.getDashboard().summary.connectedMcpClients, 1);

  store.database.prepare(`
    UPDATE runtime_clients
    SET updated_at = ?
    WHERE id = ?
  `).run(new Date(Date.now() - 60_000).toISOString(), client.id);
  assert.equal(store.getClient(client.id).effective_status, 'stale');
  assert.equal(store.getDashboard().summary.connectedMcpClients, 0);

  store.touchClient(client.id, { version: 'fixture' });
  assert.equal(store.getClient(client.id).effective_status, 'connected');
  store.disconnectClient(client.id);
  assert.equal(store.getClient(client.id).effective_status, 'disconnected');
  assert.equal(store.getDashboard().summary.connectedMcpClients, 0);
});

test('runtime reconciliation stops only agents owned by stale clients and expires queued handoffs', (t) => {
  const { store } = createFixture(t);
  const { goal, task } = createGoalAndTask(store);
  const staleClient = store.registerClient({
    id: 'client_stale_owner',
    kind: 'mcp',
    name: 'Stale MCP',
  });
  const activeClient = store.registerClient({
    id: 'client_live_owner',
    kind: 'mcp',
    name: 'Live MCP',
  });
  const handoff = store.createHandoff({
    goalId: goal.id,
    taskId: task.id,
    claimToken: 'expiring-handoff-token-with-enough-entropy',
  });
  const staleAgent = store.startAgent({
    name: 'Stale worker',
    goalId: goal.id,
    taskId: task.id,
    clientId: staleClient.id,
  });
  const liveAgent = store.startAgent({
    name: 'Live worker',
    goalId: goal.id,
    taskId: task.id,
    clientId: activeClient.id,
  });
  store.database.prepare('UPDATE runtime_clients SET updated_at = ? WHERE id = ?').run(
    new Date(Date.now() - 60_000).toISOString(),
    staleClient.id,
  );
  store.database.prepare('UPDATE handoffs SET expires_at = ? WHERE id = ?').run(
    new Date(Date.now() - 1000).toISOString(),
    handoff.id,
  );

  const result = store.reconcileRuntimeState();
  assert.equal(result.changed, true);
  assert.deepEqual(result.staleClients, [staleClient.id]);
  assert.deepEqual(result.expiredHandoffs, [handoff.id]);
  assert.equal(store.getClient(staleClient.id).effective_status, 'disconnected');
  assert.equal(store.getAgent(staleAgent.id).status, 'stopped');
  assert.equal(store.getAgent(liveAgent.id).status, 'active');
  assert.equal(store.getHandoff(handoff.id).effective_status, 'expired');
  assert.ok(store.getDashboard().events.some((event) => event.type === 'client.stale'));
  assert.ok(store.getDashboard().events.some((event) => event.type === 'handoff.expired'));
});

test('disconnecting an MCP runtime stops its owned agents and a repeated claim resumes the same one', (t) => {
  const { store } = createFixture(t);
  const { goal, task } = createGoalAndTask(store);
  const claimToken = 'runtime-resume-token-with-enough-entropy';
  const handoff = store.createHandoff({
    goalId: goal.id,
    taskId: task.id,
    claimToken,
  });
  const firstClient = store.registerClient({
    id: 'client_first_claim',
    kind: 'mcp',
    name: 'First MCP',
  });
  const claimed = store.claimHandoff({
    handoffId: handoff.id,
    claimToken,
    name: 'Resumable worker',
    clientId: firstClient.id,
  });
  const disconnected = store.disconnectClient(firstClient.id);
  assert.equal(disconnected.client.effective_status, 'disconnected');
  assert.equal(disconnected.stoppedAgents.length, 1);
  assert.equal(store.getAgent(claimed.agent.id).status, 'stopped');

  const secondClient = store.registerClient({
    id: 'client_second_claim',
    kind: 'mcp',
    name: 'Second MCP',
  });
  const resumed = store.claimHandoff({
    handoffId: handoff.id,
    claimToken,
    name: 'Resumable worker',
    clientId: secondClient.id,
  });
  assert.equal(resumed.idempotent, true);
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.agent.id, claimed.agent.id);
  assert.equal(resumed.agent.client_id, secondClient.id);
  assert.equal(resumed.agent.status, 'active');
  assert.ok(store.getDashboard().events.some((event) => event.type === 'agent.reconnected'));
});

test('gated publication updates only the fixture catalog and documentation', (t) => {
  const { root, store } = createFixture(t);
  const { goal, task } = createGoalAndTask(store);
  satisfyTaskGate(store, task.id);

  const result = store.publishAssessment({
    goalId: goal.id,
    status: 'substantial',
    summary: 'Canvas parity is now substantial for the audited fixture scope.',
    nextMilestone: 'Expand the audit to multi-selection transforms.',
    actor: 'store test',
  });

  assert.equal(result.published, true);
  assert.equal(store.getGoal(goal.id).status, 'completed');
  const catalog = JSON.parse(fs.readFileSync(path.join(root, result.paths.catalog), 'utf8'));
  const capability = catalog.capabilities.find((entry) => entry.id === 'canvas');
  assert.equal(capability.status, 'substantial');
  assert.equal(capability.summary, 'Canvas parity is now substantial for the audited fixture scope.');
  const validation = catalog.validation.checks.find((entry) => entry.id === 'parity-ops-canvas');
  assert.equal(validation.command, '(node --check src/owner.js)');
  assert.deepEqual(validation.watchPaths, ['src/owner.js']);
  assert.equal(validation.timeoutMs, 600000);

  const maturity = fs.readFileSync(path.join(root, result.paths.maturity), 'utf8');
  assert.match(maturity, /\| Canvas parity \| `Substantial` \|/);
  assert.match(maturity, /## Parity Ops Publications/);
  assert.equal(fs.existsSync(path.join(root, result.paths.publication)), true);
  assert.equal(Number(store.database.prepare('SELECT COUNT(*) AS count FROM publications').get().count), 1);
});

test('publication rejects ad-hoc validation evidence without a configured command', (t) => {
  const { store } = createFixture(t);
  const { goal, task } = createGoalAndTask(store, { validationCommands: [] });
  task.todos.forEach((todo) => store.updateTodo(todo.id, { done: true }));
  store.addEvidence({ taskId: task.id, kind: 'live_reference', path: 'evidence/live.txt' });
  store.addEvidence({ taskId: task.id, kind: 'local_after', path: 'evidence/local-after.txt' });
  store.recordValidation({
    taskId: task.id,
    command: 'descriptive validation label',
    status: 'passing',
    exitCode: 0,
  });
  store.setTaskAssessment({
    taskId: task.id,
    parityGap: 0,
    evidenceGap: 0,
    resultSummary: 'Ad-hoc evidence alone must not make a publication executable.',
  });

  const result = store.completeTask({
    taskId: task.id,
    resultSummary: 'Ad-hoc evidence alone must not make a publication executable.',
  });
  assert.equal(result.completed, false);
  assert.match(result.gate.failures.join('\n'), /at least one validation command is required/);
  assert.equal(store.evaluateGoalGate(goal.id).canPublish, false);
});

test('publication restores files when the SQLite publication transaction fails', (t) => {
  const { root, store } = createFixture(t);
  const { goal, task } = createGoalAndTask(store);
  satisfyTaskGate(store, task.id);
  const catalogPath = path.join(root, 'apps/admin_app/product-maturity.json');
  const maturityPath = path.join(root, 'docs/reference/product-maturity.md');
  const originalCatalog = fs.readFileSync(catalogPath, 'utf8');
  const originalMaturity = fs.readFileSync(maturityPath, 'utf8');

  store.database.exec(`
    CREATE TRIGGER reject_publication
    BEFORE INSERT ON publications
    BEGIN
      SELECT RAISE(ABORT, 'forced publication failure');
    END;
  `);

  assert.throws(() => {
    store.publishAssessment({
      goalId: goal.id,
      status: 'substantial',
      summary: 'This publication must be rolled back.',
      nextMilestone: 'No change should remain.',
    });
  }, /assessment publication rolled back: forced publication failure/);

  assert.equal(fs.readFileSync(catalogPath, 'utf8'), originalCatalog);
  assert.equal(fs.readFileSync(maturityPath, 'utf8'), originalMaturity);
  assert.equal(store.getGoal(goal.id).status, 'active');
  assert.equal(Number(store.database.prepare('SELECT COUNT(*) AS count FROM publications').get().count), 0);
  const publicationDir = path.join(root, 'docs/operations/parity-ops-publications');
  const publicationFiles = fs.existsSync(publicationDir) ? fs.readdirSync(publicationDir) : [];
  assert.deepEqual(publicationFiles, []);
});
