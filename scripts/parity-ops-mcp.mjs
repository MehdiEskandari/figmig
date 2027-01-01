#!/usr/bin/env node

import crypto from 'node:crypto';
import path from 'node:path';
import readline from 'node:readline';

import { seedFromMaturityCatalog } from './parity-ops/seed.mjs';
import { ParityOpsStore } from './parity-ops/store.mjs';

const store = new ParityOpsStore({
  repoRoot: path.resolve(process.env.FIGMA_PARITY_OPS_REPO_ROOT || process.cwd()),
  recoverInterruptedAgents: false,
});
const probeMode = process.env.FIGMA_PARITY_OPS_PROBE === '1';
if (!probeMode && process.env.FIGMA_PARITY_OPS_SEED !== '0') seedFromMaturityCatalog(store);
const clientId = `client_mcp_${process.pid}_${crypto.randomUUID()}`;
let clientRegistered = false;
let shuttingDown = false;

function ensureClient(metadata = null) {
  if (probeMode) return;
  if (!clientRegistered) {
    store.registerClient({
      id: clientId,
      kind: 'mcp',
      name: 'Codex · parity_ops',
      pid: process.pid,
      metadata: metadata || {},
    });
    clientRegistered = true;
    return;
  }
  store.touchClient(clientId, metadata);
}

const clientHeartbeat = setInterval(() => {
  if (!clientRegistered) return;
  try {
    store.touchClient(clientId);
  } catch {
    // The client will be recreated on the next initialize if its row is removed.
    clientRegistered = false;
  }
}, 5_000);
clientHeartbeat.unref();

const tools = [
  {
    name: 'parity_dashboard',
    description: 'Read the local Parity Ops goals, tasks, progress, gaps, agents, and recent events.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'parity_get_goal',
    description: 'Read one Parity Ops goal including tasks, todos, evidence, validation, and publication gate failures.',
    inputSchema: {
      type: 'object',
      properties: { goal_id: { type: 'string' } },
      required: ['goal_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_create_goal',
    description: 'Create a local parity goal. Map capability_id when the goal may later update the maturity assessment.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        capability_id: { type: 'string' },
        priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] },
        owner: { type: 'string' },
        target_url: { type: 'string' },
        local_url: { type: 'string' },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_update_goal',
    description: 'Update a local parity goal status, scope, priority, URLs, or maturity capability mapping.',
    inputSchema: {
      type: 'object',
      properties: {
        goal_id: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        capability_id: { type: 'string' },
        status: { type: 'string', enum: ['active', 'paused', 'completed', 'cancelled'] },
        priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] },
        owner: { type: 'string' },
        target_url: { type: 'string' },
        local_url: { type: 'string' },
      },
      required: ['goal_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_create_task',
    description: 'Create a goal task with acceptance criteria, owner paths, validation commands, and a mini todo list.',
    inputSchema: {
      type: 'object',
      properties: {
        goal_id: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] },
        acceptance: { type: 'string' },
        owner_paths: { type: 'array', items: { type: 'string' } },
        validation_commands: { type: 'array', items: { type: 'string' } },
        todos: { type: 'array', items: { type: 'string' } },
        assignee: { type: 'string' },
      },
      required: ['goal_id', 'title', 'acceptance', 'owner_paths', 'todos'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_update_task',
    description: 'Update task scope, workflow status, blocker, assignee, acceptance criteria, owner paths, or validation commands.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        status: { type: 'string', enum: ['todo', 'in_progress', 'blocked', 'review', 'cancelled'] },
        priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] },
        acceptance: { type: 'string' },
        owner_paths: { type: 'array', items: { type: 'string' } },
        validation_commands: { type: 'array', items: { type: 'string' } },
        result_summary: { type: 'string' },
        blocker: { type: 'string' },
        assignee: { type: 'string' },
      },
      required: ['task_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_add_todo',
    description: 'Add one checklist item to a parity task.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        text: { type: 'string' },
        done: { type: 'boolean' },
      },
      required: ['task_id', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_update_todo',
    description: 'Update or complete a parity task checklist item. Progress recalculates immediately.',
    inputSchema: {
      type: 'object',
      properties: {
        todo_id: { type: 'string' },
        text: { type: 'string' },
        done: { type: 'boolean' },
      },
      required: ['todo_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_add_evidence',
    description: 'Record live Figma, local-before, local-after, validation, owner-path, or note evidence for a task.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        kind: {
          type: 'string',
          enum: ['live_reference', 'local_before', 'local_after', 'validation', 'owner_path', 'note'],
        },
        path: { type: 'string' },
        command: { type: 'string' },
        status: { type: 'string' },
        notes: { type: 'string' },
      },
      required: ['task_id', 'kind'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_record_validation',
    description: 'Record a focused validation result for a task. Completion requires every configured command to pass.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        command: { type: 'string' },
        status: { type: 'string', enum: ['passing', 'failing', 'blocked'] },
        exit_code: { type: 'integer' },
        output_excerpt: { type: 'string' },
      },
      required: ['task_id', 'command', 'status'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_set_task_assessment',
    description: 'Set the remaining visual/behavior parity gap and evidence gap for a task. Use zero only after direct proof.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        parity_gap: { type: 'number', minimum: 0, maximum: 100 },
        evidence_gap: { type: 'number', minimum: 0, maximum: 100 },
        result_summary: { type: 'string' },
      },
      required: ['task_id', 'parity_gap', 'evidence_gap', 'result_summary'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_complete_task',
    description: 'Attempt task completion. It succeeds only with all todos done, zero gaps, required evidence, owner paths, and passing validation.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        result_summary: { type: 'string' },
      },
      required: ['task_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_start_agent',
    description: 'Register the current ChatGPT/Codex agent or subagent against a goal/task so the local dashboard can monitor it.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        kind: { type: 'string' },
        source: { type: 'string' },
        thread_id: { type: 'string' },
        goal_id: { type: 'string' },
        task_id: { type: 'string' },
        parent_agent_id: { type: 'string' },
        current_step: { type: 'string' },
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_claim_handoff',
    description: 'Atomically claim the exact one-time handoff launched from the local admin dashboard. This registers the Codex agent, binds the goal/task, and returns the complete work contract.',
    inputSchema: {
      type: 'object',
      properties: {
        handoff_id: { type: 'string' },
        claim_token: { type: 'string' },
        name: { type: 'string' },
        thread_id: { type: 'string' },
        parent_agent_id: { type: 'string' },
      },
      required: ['handoff_id', 'claim_token', 'name'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_agent_heartbeat',
    description: 'Update an agent or subagent current step, state, task assignment, and latest progress message.',
    inputSchema: {
      type: 'object',
      properties: {
        agent_id: { type: 'string' },
        status: { type: 'string', enum: ['active', 'waiting', 'blocked', 'completed', 'failed', 'stopped'] },
        goal_id: { type: 'string' },
        task_id: { type: 'string' },
        current_step: { type: 'string' },
        last_message: { type: 'string' },
      },
      required: ['agent_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_agent_inbox',
    description: 'Read pending local-operator directives and decision responses for one agent or subagent.',
    inputSchema: {
      type: 'object',
      properties: {
        agent_id: { type: 'string' },
      },
      required: ['agent_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_request_decision',
    description: 'Ask the local operator a focused blocking or non-blocking question that appears in the dashboard approval inbox.',
    inputSchema: {
      type: 'object',
      properties: {
        agent_id: { type: 'string' },
        question: { type: 'string' },
        context: { type: 'string' },
        options: { type: 'array', items: { type: 'string' }, maxItems: 8 },
        recommended_option: { type: 'string' },
        blocking: { type: 'boolean' },
      },
      required: ['agent_id', 'question'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_ack_directive',
    description: 'Acknowledge a dashboard instruction, pause, resume, or stop directive after reaching a safe checkpoint.',
    inputSchema: {
      type: 'object',
      properties: {
        agent_id: { type: 'string' },
        directive_id: { type: 'string' },
        status: { type: 'string', enum: ['completed', 'rejected'] },
        note: { type: 'string' },
      },
      required: ['agent_id', 'directive_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'parity_publish_assessment',
    description: 'Explicitly publish a completed goal into product-maturity.json and generated docs. Rejected unless every task passes strict zero-gap gates.',
    inputSchema: {
      type: 'object',
      properties: {
        goal_id: { type: 'string' },
        capability_id: { type: 'string' },
        status: {
          type: 'string',
          enum: ['operational', 'substantial', 'partial', 'shell', 'unavailable', 'unverified'],
        },
        summary: { type: 'string' },
        next_milestone: { type: 'string' },
        actor: { type: 'string' },
        evidence: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              path: { type: 'string' },
            },
            required: ['label', 'path'],
            additionalProperties: false,
          },
        },
      },
      required: ['goal_id', 'status', 'summary', 'next_milestone'],
      additionalProperties: false,
    },
  },
];

function textResult(value) {
  return {
    content: [{
      type: 'text',
      text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
    }],
  };
}

function handleTool(name, args = {}) {
  if (name === 'parity_dashboard') return textResult(store.getDashboard());
  if (name === 'parity_get_goal') return textResult(store.getGoal(args.goal_id));
  if (name === 'parity_create_goal') return textResult(store.createGoal(args));
  if (name === 'parity_update_goal') return textResult(store.updateGoal(args.goal_id, args));
  if (name === 'parity_create_task') return textResult(store.createTask(args));
  if (name === 'parity_update_task') return textResult(store.updateTask(args.task_id, args));
  if (name === 'parity_add_todo') return textResult(store.createTodo(args));
  if (name === 'parity_update_todo') return textResult(store.updateTodo(args.todo_id, args));
  if (name === 'parity_add_evidence') return textResult(store.addEvidence(args));
  if (name === 'parity_record_validation') return textResult(store.recordValidation(args));
  if (name === 'parity_set_task_assessment') return textResult(store.setTaskAssessment(args));
  if (name === 'parity_complete_task') return textResult(store.completeTask(args));
  if (name === 'parity_start_agent') {
    return textResult(store.startAgent(probeMode ? args : { ...args, client_id: clientId }));
  }
  if (name === 'parity_claim_handoff') {
    return textResult(store.claimHandoff(probeMode ? args : { ...args, client_id: clientId }));
  }
  if (name === 'parity_agent_heartbeat') {
    return textResult(store.heartbeatAgent(
      args.agent_id,
      probeMode ? args : { ...args, client_id: clientId },
    ));
  }
  if (name === 'parity_agent_inbox') {
    return textResult(store.getAgentInbox(
      args.agent_id,
      probeMode ? {} : { client_id: clientId },
    ));
  }
  if (name === 'parity_request_decision') {
    return textResult(store.requestDecision(
      probeMode ? args : { ...args, client_id: clientId },
    ));
  }
  if (name === 'parity_ack_directive') {
    return textResult(store.acknowledgeAgentDirective(
      probeMode ? args : { ...args, client_id: clientId },
    ));
  }
  if (name === 'parity_publish_assessment') return textResult(store.publishAssessment(args));
  throw new Error(`Unknown tool: ${name}`);
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

const reader = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
reader.on('line', (line) => {
  if (!line.trim()) return;
  let request;
  try {
    request = JSON.parse(line);
  } catch (error) {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: error.message } });
    return;
  }
  const id = request.id;
  try {
    if (request.method === 'initialize') {
      ensureClient({
        protocolVersion: request.params?.protocolVersion || '',
        clientInfo: request.params?.clientInfo || {},
      });
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'figma-viewer-parity-ops', version: '0.5.0' },
          instructions: 'Local-staging only. When a prompt includes a dashboard handoff, call parity_claim_handoff before doing any work. Keep task progress and agent heartbeats current, poll parity_agent_inbox at safe checkpoints, honor dashboard directives cooperatively, request focused decisions when operator input is required, use Chrome for live Figma evidence when needed, and never publish maturity without explicit user approval.',
        },
      });
      return;
    }
    if (request.method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools } });
      return;
    }
    if (request.method === 'tools/call') {
      ensureClient();
      send({
        jsonrpc: '2.0',
        id,
        result: handleTool(request.params?.name, request.params?.arguments || {}),
      });
      return;
    }
    if (request.method === 'notifications/initialized') return;
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${request.method}` } });
  } catch (error) {
    send({ jsonrpc: '2.0', id, error: { code: -32000, message: error.message } });
  }
});

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(clientHeartbeat);
  if (clientRegistered && !probeMode) {
    try {
      store.disconnectClient(clientId);
    } catch {
      // The database may already be closing.
    }
  }
  store.close();
}

reader.on('close', shutdown);
process.on('SIGINT', () => {
  shutdown();
  process.exit(0);
});
process.on('SIGTERM', () => {
  shutdown();
  process.exit(0);
});
