import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';

import { ParityOpsStore } from './store.mjs';

function writeFile(root, relativePath, content = '') {
  const filePath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function createFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-parity-ops-mcp-'));
  writeFile(root, 'src/owner.js', 'export const owner = true;\n');
  writeFile(root, 'apps/admin_app/product-maturity.json', `${JSON.stringify({
    lastVerified: '2026-01-01',
    statusScale: {},
    validation: { label: 'Fixture', checks: [] },
    capabilities: [],
  }, null, 2)}\n`);
  const stateDir = path.join(root, '.state');
  const reportPath = path.join(root, 'docs/operations/parity-ops-progress.md');
  const store = new ParityOpsStore({ repoRoot: root, stateDir, reportPath });
  t.after(() => {
    try {
      store.close();
    } catch {
      // The test owns this store.
    }
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, stateDir, reportPath, store };
}

function startMcp(t, fixture) {
  const scriptPath = path.resolve(import.meta.dirname, '..', 'parity-ops-mcp.mjs');
  const child = spawn(process.execPath, [scriptPath], {
    cwd: fixture.root,
    env: {
      ...process.env,
      FIGMA_PARITY_OPS_STATE_DIR: fixture.stateDir,
      FIGMA_PARITY_OPS_REPORT_PATH: fixture.reportPath,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const reader = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  const messages = [];
  const waiters = [];
  reader.on('line', (line) => {
    const message = JSON.parse(line);
    messages.push(message);
    waiters.splice(0).forEach((resolve) => resolve());
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  t.after(async () => {
    if (child.exitCode === null) child.kill('SIGTERM');
    await new Promise((resolve) => {
      if (child.exitCode !== null) resolve();
      else child.once('exit', resolve);
    });
  });
  let nextId = 1;
  async function call(method, params = {}) {
    const id = nextId++;
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    const startedAt = Date.now();
    while (Date.now() - startedAt < 5000) {
      const message = messages.find((entry) => entry.id === id);
      if (message) {
        if (message.error) throw new Error(message.error.message);
        return message.result;
      }
      await new Promise((resolve) => waiters.push(resolve));
    }
    throw new Error(`MCP response timed out for ${method}\n${stderr}`);
  }
  return { child, call };
}

test('MCP advertises and claims exact dashboard handoffs', async (t) => {
  const fixture = createFixture(t);
  const goal = fixture.store.createGoal({
    title: 'MCP fixture goal',
    priority: 'P1',
  });
  const task = fixture.store.createTask({
    goalId: goal.id,
    title: 'MCP fixture task',
    acceptance: 'Claim the exact task.',
    ownerPaths: ['src/owner.js'],
    todos: ['Claim the handoff'],
  });
  const claimToken = 'mcp-fixture-claim-token-with-enough-entropy';
  const handoff = fixture.store.createHandoff({
    id: 'handoff_mcp_fixture',
    goalId: goal.id,
    taskId: task.id,
    claimToken,
  });
  const mcp = startMcp(t, fixture);

  const initialized = await mcp.call('initialize', {
    protocolVersion: '2024-11-05',
    clientInfo: { name: 'mcp-test', version: '1.0.0' },
  });
  assert.equal(initialized.serverInfo.name, 'figma-viewer-parity-ops');
  mcp.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

  const listed = await mcp.call('tools/list');
  assert.equal(listed.tools.length, 19);
  assert.ok(listed.tools.some((tool) => tool.name === 'parity_claim_handoff'));
  const result = await mcp.call('tools/call', {
    name: 'parity_claim_handoff',
    arguments: {
      handoff_id: handoff.id,
      claim_token: claimToken,
      name: 'Codex MCP fixture',
      thread_id: 'thread_mcp_fixture',
    },
  });
  const payload = JSON.parse(result.content[0].text);
  assert.equal(payload.claimed, true);
  assert.equal(payload.task.id, task.id);
  assert.equal(payload.agent.name, 'Codex MCP fixture');
  assert.equal(fixture.store.getHandoff(handoff.id).status, 'claimed');
  assert.equal(fixture.store.getDashboard().summary.connectedMcpClients, 1);

  const subagentResult = await mcp.call('tools/call', {
    name: 'parity_start_agent',
    arguments: {
      name: 'Codex MCP subagent',
      goal_id: goal.id,
      task_id: task.id,
      parent_agent_id: payload.agent.id,
      current_step: 'Checking the scoped visual state.',
    },
  });
  const subagent = JSON.parse(subagentResult.content[0].text);
  assert.equal(subagent.parent_agent_id, payload.agent.id);
  assert.equal(subagent.client_id, payload.agent.client_id);

  const decisionResult = await mcp.call('tools/call', {
    name: 'parity_request_decision',
    arguments: {
      agent_id: subagent.id,
      question: 'Use the compact or expanded selected state?',
      options: ['Compact', 'Expanded'],
      recommended_option: 'Compact',
      blocking: true,
    },
  });
  const decision = JSON.parse(decisionResult.content[0].text);
  assert.equal(decision.status, 'pending');
  fixture.store.resolveDecision({
    decisionId: decision.id,
    response: 'Compact',
    actor: 'MCP fixture operator',
  });

  const inboxResult = await mcp.call('tools/call', {
    name: 'parity_agent_inbox',
    arguments: { agent_id: subagent.id },
  });
  const inbox = JSON.parse(inboxResult.content[0].text);
  assert.equal(inbox.resolved_decisions[0].response, 'Compact');

  const directive = fixture.store.createAgentDirective({
    agentId: subagent.id,
    kind: 'resume',
    actor: 'MCP fixture operator',
  });
  const acknowledgementResult = await mcp.call('tools/call', {
    name: 'parity_ack_directive',
    arguments: {
      agent_id: subagent.id,
      directive_id: directive.id,
      status: 'completed',
      note: 'Resuming with the compact state.',
    },
  });
  const acknowledgement = JSON.parse(acknowledgementResult.content[0].text);
  assert.equal(acknowledgement.agent.status, 'active');
});
