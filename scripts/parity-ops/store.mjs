import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ACTIVE_TASK_STATUSES = new Set(['todo', 'in_progress', 'blocked']);
const TASK_STATUSES = new Set([...ACTIVE_TASK_STATUSES, 'review', 'done', 'cancelled']);
const GOAL_STATUSES = new Set(['active', 'paused', 'completed', 'cancelled']);
const PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3']);
const EVIDENCE_KINDS = new Set([
  'live_reference',
  'local_before',
  'local_after',
  'validation',
  'owner_path',
  'note',
]);
const AGENT_STATUSES = new Set(['active', 'waiting', 'blocked', 'completed', 'failed', 'stopped']);
const CLIENT_STATUSES = new Set(['connected', 'disconnected']);
const AGENT_DIRECTIVE_KINDS = new Set(['instruction', 'pause', 'resume', 'stop']);
const AGENT_DIRECTIVE_STATUSES = new Set(['pending', 'completed', 'rejected', 'cancelled']);
const DECISION_STATUSES = new Set(['pending', 'resolved', 'cancelled']);
const EVENT_LIMIT = 200;
const HANDOFF_LIMIT = 40;
const AGENT_CONTROL_LIMIT = 80;
const DEFAULT_HANDOFF_TTL_SECONDS = 30 * 60;
const CLIENT_STALE_AFTER_MS = 20_000;

function nowIso() {
  return new Date().toISOString();
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function addSecondsIso(seconds) {
  return new Date(Date.now() + (seconds * 1000)).toISOString();
}

function formatDirectiveKind(value) {
  return `${String(value || '').slice(0, 1).toUpperCase()}${String(value || '').slice(1)} directive`;
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function cleanText(value, name, options = {}) {
  const text = String(value ?? '').trim();
  if (!options.allowEmpty && !text) throw new Error(`${name} is required.`);
  const maximum = options.maximum ?? 500;
  if (text.length > maximum) throw new Error(`${name} must be ${maximum} characters or fewer.`);
  return text;
}

function optionalText(value, name, maximum = 2000) {
  if (value == null || String(value).trim() === '') return '';
  return cleanText(value, name, { maximum });
}

function optionalId(value, name) {
  if (value == null || String(value).trim() === '') return null;
  return cleanText(value, name, { maximum: 160 });
}

function parseJson(value, fallback) {
  if (value == null || value === '') return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function stringifyJson(value) {
  return JSON.stringify(value ?? null);
}

function booleanInt(value) {
  return value ? 1 : 0;
}

function asBoolean(value) {
  return Number(value || 0) === 1;
}

function clampPercent(value, name) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100) {
    throw new Error(`${name} must be between 0 and 100.`);
  }
  return Math.round(number * 10) / 10;
}

function nonNegativeInteger(value, name) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) {
    throw new Error(`${name} must be a non-negative integer.`);
  }
  return number;
}

function normalizePath(repoRoot, value, name) {
  const text = cleanText(value, name, { maximum: 1200 });
  if (text.startsWith('http://') || text.startsWith('https://')) return text;
  const absolute = path.resolve(repoRoot, text);
  const relative = path.relative(repoRoot, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`${name} must stay inside the repository.`);
  }
  return relative || '.';
}

function replaceFrontmatterField(content, field, value) {
  if (!content.startsWith('---\n')) return content;
  const end = content.indexOf('\n---', 4);
  if (end < 0) return content;
  const frontmatter = content.slice(0, end);
  const rest = content.slice(end);
  const pattern = new RegExp(`^${field}:.*$`, 'm');
  if (pattern.test(frontmatter)) {
    return `${frontmatter.replace(pattern, `${field}: ${value}`)}${rest}`;
  }
  return `${frontmatter}\n${field}: ${value}${rest}`;
}

function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, filePath);
}

function prepareAtomicFileWrites(entries) {
  const prepared = entries.map(({ filePath, content }) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const token = `${process.pid}-${Date.now()}-${crypto.randomUUID()}`;
    const temporary = `${filePath}.tmp-${token}`;
    const backup = `${filePath}.bak-${token}`;
    fs.writeFileSync(temporary, content);
    return {
      filePath,
      temporary,
      backup,
      existed: fs.existsSync(filePath),
      backupMoved: false,
      temporaryMoved: false,
    };
  });
  const rollback = () => {
    [...prepared].reverse().forEach((entry) => {
      if (entry.temporaryMoved && fs.existsSync(entry.filePath)) {
        fs.rmSync(entry.filePath, { force: true });
      }
      entry.temporaryMoved = false;
      if (entry.backupMoved && fs.existsSync(entry.backup)) {
        fs.renameSync(entry.backup, entry.filePath);
      }
      entry.backupMoved = false;
      if (fs.existsSync(entry.temporary)) fs.rmSync(entry.temporary, { force: true });
    });
  };
  return {
    apply() {
      prepared.forEach((entry) => {
        if (!entry.existed) return;
        fs.renameSync(entry.filePath, entry.backup);
        entry.backupMoved = true;
      });
      prepared.forEach((entry) => {
        fs.renameSync(entry.temporary, entry.filePath);
        entry.temporaryMoved = true;
      });
    },
    commit() {
      prepared.forEach((entry) => {
        if (fs.existsSync(entry.backup)) fs.rmSync(entry.backup, { force: true });
        if (fs.existsSync(entry.temporary)) fs.rmSync(entry.temporary, { force: true });
      });
    },
    rollback,
  };
}

function runInTransaction(database, callback) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

export function defaultStateDir(repoRoot) {
  if (process.env.FIGMA_PARITY_OPS_STATE_DIR) {
    return path.resolve(process.env.FIGMA_PARITY_OPS_STATE_DIR);
  }
  // The converter launcher already uses the per-user Application Support
  // state root on macOS. Give standalone sidecars and the MCP process the
  // same deterministic default so they cannot publish into an unrelated
  // /tmp database while the dashboard reads another one.
  if (process.platform === 'darwin') {
    return path.join(
      os.homedir(),
      'Library',
      'Application Support',
      'figma-viewer-stack',
      'state',
      'parity-ops',
    );
  }
  return path.join(os.tmpdir(), 'figma-viewer-stack', 'state', 'parity-ops');
}

export class ParityOpsStore {
  constructor(options = {}) {
    this.repoRoot = path.resolve(options.repoRoot || process.cwd());
    this.stateDir = path.resolve(options.stateDir || defaultStateDir(this.repoRoot));
    this.databasePath = path.resolve(options.databasePath || path.join(this.stateDir, 'parity-ops.sqlite'));
    this.reportPath = path.resolve(
      options.reportPath
        || process.env.FIGMA_PARITY_OPS_REPORT_PATH
        || path.join(this.repoRoot, 'docs', 'operations', 'parity-ops-progress.md'),
    );
    fs.mkdirSync(path.dirname(this.databasePath), { recursive: true });
    this.database = new DatabaseSync(this.databasePath);
    this.database.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    this.migrate();
    if (options.recoverInterruptedAgents !== false) this.recoverInterruptedAgents();
  }

  close() {
    this.database.close();
  }

  migrate() {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS goals (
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

      CREATE TABLE IF NOT EXISTS tasks (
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

      CREATE TABLE IF NOT EXISTS todos (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS evidence (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        path TEXT NOT NULL DEFAULT '',
        command TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS validations (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        command TEXT NOT NULL,
        status TEXT NOT NULL,
        exit_code INTEGER,
        output_excerpt TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        goal_id TEXT REFERENCES goals(id) ON DELETE SET NULL,
        task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
        parent_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
        client_id TEXT REFERENCES runtime_clients(id) ON DELETE SET NULL,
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

      CREATE TABLE IF NOT EXISTS handoffs (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
        agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
        status TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'admin',
        claim_token_hash TEXT NOT NULL,
        requested_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        opened_at TEXT,
        claimed_at TEXT,
        cancelled_at TEXT,
        launch_count INTEGER NOT NULL DEFAULT 0,
        prompt_version INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS runtime_clients (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL,
        pid INTEGER,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        connected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        disconnected_at TEXT
      );

      CREATE TABLE IF NOT EXISTS agent_directives (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        goal_id TEXT REFERENCES goals(id) ON DELETE CASCADE,
        task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        message TEXT NOT NULL DEFAULT '',
        actor TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        acknowledged_at TEXT,
        completed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS decision_requests (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        goal_id TEXT REFERENCES goals(id) ON DELETE CASCADE,
        task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
        question TEXT NOT NULL,
        context TEXT NOT NULL DEFAULT '',
        options_json TEXT NOT NULL DEFAULT '[]',
        recommended_option TEXT NOT NULL DEFAULT '',
        blocking INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL,
        response TEXT NOT NULL DEFAULT '',
        actor TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        resolved_at TEXT
      );

      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id TEXT REFERENCES goals(id) ON DELETE CASCADE,
        task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
        agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
        type TEXT NOT NULL,
        message TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS publications (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        capability_id TEXT NOT NULL,
        previous_status TEXT NOT NULL,
        next_status TEXT NOT NULL,
        summary TEXT NOT NULL,
        next_milestone TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        actor TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_goal_position ON tasks(goal_id, position, created_at);
      CREATE INDEX IF NOT EXISTS idx_todos_task_position ON todos(task_id, position, created_at);
      CREATE INDEX IF NOT EXISTS idx_evidence_task_created ON evidence(task_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_validations_task_created ON validations(task_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agents_status_updated ON agents(status, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_handoffs_status_requested ON handoffs(status, requested_at DESC);
      CREATE INDEX IF NOT EXISTS idx_handoffs_goal_task ON handoffs(goal_id, task_id, requested_at DESC);
      CREATE INDEX IF NOT EXISTS idx_runtime_clients_updated ON runtime_clients(status, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_directives_agent_status
      ON agent_directives(agent_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_decision_requests_agent_status
      ON decision_requests(agent_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at DESC);
    `);
    const agentColumns = new Set(
      this.database.prepare('PRAGMA table_info(agents)').all().map((column) => column.name),
    );
    if (!agentColumns.has('client_id')) {
      this.database.exec(`
        ALTER TABLE agents
        ADD COLUMN client_id TEXT REFERENCES runtime_clients(id) ON DELETE SET NULL;
      `);
    }
    this.database.exec(`
      CREATE INDEX IF NOT EXISTS idx_agents_client_status
      ON agents(client_id, status, updated_at DESC);
    `);
  }

  recoverInterruptedAgents() {
    const timestamp = nowIso();
    const staleBefore = new Date(Date.now() - CLIENT_STALE_AFTER_MS).toISOString();
    const result = this.database.prepare(`
      UPDATE agents
      SET status = 'stopped',
          last_message = CASE
            WHEN last_message = '' THEN 'Parity Ops restarted before this agent reported a terminal state.'
            ELSE last_message
          END,
          updated_at = ?,
          finished_at = COALESCE(finished_at, ?)
      WHERE status IN ('active', 'waiting', 'blocked')
        AND (
          client_id IS NULL
          OR NOT EXISTS (
            SELECT 1
            FROM runtime_clients
            WHERE runtime_clients.id = agents.client_id
              AND runtime_clients.status = 'connected'
              AND runtime_clients.updated_at >= ?
          )
        )
    `).run(timestamp, timestamp, staleBefore);
    if (Number(result.changes || 0) > 0) {
      this.recordEvent({
        type: 'system.recovered',
        message: `${result.changes} interrupted agent session(s) marked stopped after restart.`,
      });
    }
  }

  recordEvent({ goalId = null, taskId = null, agentId = null, type, message, payload = {} }) {
    const eventType = cleanText(type, 'event type', { maximum: 120 });
    const eventMessage = cleanText(message, 'event message', { maximum: 2000 });
    this.database.prepare(`
      INSERT INTO events (goal_id, task_id, agent_id, type, message, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(goalId, taskId, agentId, eventType, eventMessage, stringifyJson(payload), nowIso());
  }

  getEventCursor() {
    return Number(this.database.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM events').get().id || 0);
  }

  createGoal(input = {}, options = {}) {
    const timestamp = nowIso();
    const id = input.id ? cleanText(input.id, 'goal id', { maximum: 160 }) : makeId('goal');
    const title = cleanText(input.title, 'goal title', { maximum: 240 });
    const description = optionalText(input.description, 'goal description', 4000);
    const capabilityId = optionalId(input.capabilityId ?? input.capability_id, 'capability id');
    const priority = String(input.priority || 'P1').toUpperCase();
    if (!PRIORITIES.has(priority)) throw new Error('goal priority must be P0, P1, P2, or P3.');
    const status = String(input.status || 'active');
    if (!GOAL_STATUSES.has(status)) throw new Error('invalid goal status.');
    const owner = optionalText(input.owner, 'goal owner', 240);
    const targetUrl = optionalText(input.targetUrl ?? input.target_url, 'target URL', 1200);
    const localUrl = optionalText(input.localUrl ?? input.local_url, 'local URL', 1200);
    this.database.prepare(`
      INSERT INTO goals (
        id, title, description, capability_id, status, priority, owner,
        target_url, local_url, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      title,
      description,
      capabilityId,
      status,
      priority,
      owner,
      targetUrl,
      localUrl,
      timestamp,
      timestamp,
    );
    this.recordEvent({
      goalId: id,
      type: 'goal.created',
      message: `Goal created: ${title}`,
      payload: { priority, capabilityId },
    });
    if (options.writeReport !== false) this.writeProgressReport();
    return this.getGoal(id);
  }

  createMission(input = {}) {
    if (!input.goal || typeof input.goal !== 'object') throw new Error('mission goal is required.');
    if (!input.task || typeof input.task !== 'object') throw new Error('mission task is required.');
    let createdGoalId = '';
    let createdTaskId = '';
    runInTransaction(this.database, () => {
      const goal = this.createGoal(input.goal, { writeReport: false });
      const task = this.createTask({
        ...input.task,
        goalId: goal.id,
      }, { writeReport: false });
      createdGoalId = goal.id;
      createdTaskId = task.id;
      this.recordEvent({
        goalId: goal.id,
        taskId: task.id,
        type: 'mission.created',
        message: `Mission composed: ${goal.title} · ${task.title}`,
        payload: { goalId: goal.id, taskId: task.id },
      });
    });
    this.writeProgressReport();
    return {
      goal: this.getGoal(createdGoalId),
      task: this.getTask(createdTaskId),
    };
  }

  updateGoal(goalId, input = {}) {
    const current = this.requireGoal(goalId);
    const title = input.title == null ? current.title : cleanText(input.title, 'goal title', { maximum: 240 });
    const description = input.description == null
      ? current.description
      : optionalText(input.description, 'goal description', 4000);
    const capabilityId = input.capabilityId == null && input.capability_id == null
      ? current.capability_id
      : optionalId(input.capabilityId ?? input.capability_id, 'capability id');
    const priority = input.priority == null ? current.priority : String(input.priority).toUpperCase();
    if (!PRIORITIES.has(priority)) throw new Error('goal priority must be P0, P1, P2, or P3.');
    const status = input.status == null ? current.status : String(input.status);
    if (!GOAL_STATUSES.has(status)) throw new Error('invalid goal status.');
    const owner = input.owner == null ? current.owner : optionalText(input.owner, 'goal owner', 240);
    const targetUrl = input.targetUrl == null && input.target_url == null
      ? current.target_url
      : optionalText(input.targetUrl ?? input.target_url, 'target URL', 1200);
    const localUrl = input.localUrl == null && input.local_url == null
      ? current.local_url
      : optionalText(input.localUrl ?? input.local_url, 'local URL', 1200);
    const timestamp = nowIso();
    const completedAt = status === 'completed'
      ? (current.completed_at || timestamp)
      : status === current.status
        ? current.completed_at
        : null;
    this.database.prepare(`
      UPDATE goals
      SET title = ?, description = ?, capability_id = ?, status = ?, priority = ?,
          owner = ?, target_url = ?, local_url = ?, updated_at = ?, completed_at = ?
      WHERE id = ?
    `).run(
      title,
      description,
      capabilityId,
      status,
      priority,
      owner,
      targetUrl,
      localUrl,
      timestamp,
      completedAt,
      current.id,
    );
    this.recordEvent({
      goalId: current.id,
      type: 'goal.updated',
      message: `Goal updated: ${title}`,
      payload: { status, priority },
    });
    this.writeProgressReport();
    return this.getGoal(current.id);
  }

  createTask(input = {}, options = {}) {
    const goalId = cleanText(input.goalId ?? input.goal_id, 'goal id', { maximum: 160 });
    this.requireGoal(goalId);
    const timestamp = nowIso();
    const id = input.id ? cleanText(input.id, 'task id', { maximum: 160 }) : makeId('task');
    const title = cleanText(input.title, 'task title', { maximum: 280 });
    const description = optionalText(input.description, 'task description', 6000);
    const priority = String(input.priority || 'P1').toUpperCase();
    if (!PRIORITIES.has(priority)) throw new Error('task priority must be P0, P1, P2, or P3.');
    const position = input.position == null
      ? Number(this.database.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM tasks WHERE goal_id = ?').get(goalId).next)
      : nonNegativeInteger(input.position, 'task position');
    const status = String(input.status || 'todo');
    if (!TASK_STATUSES.has(status)) throw new Error('invalid task status.');
    if (status === 'done') throw new Error('use completeTask after satisfying the completion gate.');
    const acceptance = optionalText(input.acceptance, 'task acceptance', 8000);
    const ownerPaths = Array.isArray(input.ownerPaths ?? input.owner_paths)
      ? (input.ownerPaths ?? input.owner_paths).map((value) => normalizePath(this.repoRoot, value, 'owner path'))
      : [];
    const validationCommands = Array.isArray(input.validationCommands ?? input.validation_commands)
      ? (input.validationCommands ?? input.validation_commands).map((value) =>
        cleanText(value, 'validation command', { maximum: 1200 }))
      : [];
    const assignee = optionalText(input.assignee, 'task assignee', 240);
    this.database.prepare(`
      INSERT INTO tasks (
        id, goal_id, title, description, status, priority, position, progress,
        parity_gap, evidence_gap, acceptance, owner_paths_json,
        validation_commands_json, assignee, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      goalId,
      title,
      description,
      status,
      priority,
      position,
      status === 'done' ? 100 : 0,
      status === 'done' ? 0 : 100,
      status === 'done' ? 0 : 100,
      acceptance,
      stringifyJson(ownerPaths),
      stringifyJson(validationCommands),
      assignee,
      timestamp,
      timestamp,
    );
    const todos = Array.isArray(input.todos) ? input.todos : [];
    todos.forEach((todo, index) => {
      const todoText = typeof todo === 'string' ? todo : todo.text;
      const done = typeof todo === 'object' && Boolean(todo.done);
      this.createTodo({ taskId: id, text: todoText, done, position: index }, { writeReport: false });
    });
    this.recordEvent({
      goalId,
      taskId: id,
      type: 'task.created',
      message: `Task created: ${title}`,
      payload: { priority, position },
    });
    this.recalculateTask(id, { writeReport: false, emitEvent: false });
    if (options.writeReport !== false) this.writeProgressReport();
    return this.getTask(id);
  }

  updateTask(taskId, input = {}) {
    const current = this.mapTask(this.requireTask(taskId));
    const title = input.title == null ? current.title : cleanText(input.title, 'task title', { maximum: 280 });
    const description = input.description == null
      ? current.description
      : optionalText(input.description, 'task description', 6000);
    const priority = input.priority == null ? current.priority : String(input.priority).toUpperCase();
    if (!PRIORITIES.has(priority)) throw new Error('task priority must be P0, P1, P2, or P3.');
    const requestedStatus = input.status == null ? current.status : String(input.status);
    if (!TASK_STATUSES.has(requestedStatus)) throw new Error('invalid task status.');
    const position = input.position == null ? current.position : nonNegativeInteger(input.position, 'task position');
    const acceptance = input.acceptance == null
      ? current.acceptance
      : optionalText(input.acceptance, 'task acceptance', 8000);
    const assignee = input.assignee == null ? current.assignee : optionalText(input.assignee, 'task assignee', 240);
    const blocker = input.blocker == null ? current.blocker : optionalText(input.blocker, 'task blocker', 3000);
    const resultSummary = input.resultSummary == null && input.result_summary == null
      ? current.result_summary
      : optionalText(input.resultSummary ?? input.result_summary, 'task result summary', 6000);
    const ownerPaths = input.ownerPaths == null && input.owner_paths == null
      ? current.owner_paths
      : (input.ownerPaths ?? input.owner_paths).map((value) => normalizePath(this.repoRoot, value, 'owner path'));
    const validationCommands = input.validationCommands == null && input.validation_commands == null
      ? current.validation_commands
      : (input.validationCommands ?? input.validation_commands).map((value) =>
        cleanText(value, 'validation command', { maximum: 1200 }));
    const timestamp = nowIso();
    const completedAt = requestedStatus === 'done'
      ? (current.completed_at || timestamp)
      : requestedStatus === current.status
        ? current.completed_at
        : null;
    this.database.prepare(`
      UPDATE tasks
      SET title = ?, description = ?, status = ?, priority = ?, position = ?,
          acceptance = ?, owner_paths_json = ?, validation_commands_json = ?,
          result_summary = ?, blocker = ?, assignee = ?, updated_at = ?, completed_at = ?
      WHERE id = ?
    `).run(
      title,
      description,
      requestedStatus,
      priority,
      position,
      acceptance,
      stringifyJson(ownerPaths),
      stringifyJson(validationCommands),
      resultSummary,
      blocker,
      assignee,
      timestamp,
      completedAt,
      current.id,
    );
    this.recordEvent({
      goalId: current.goal_id,
      taskId: current.id,
      type: 'task.updated',
      message: `Task updated: ${title}`,
      payload: { status: requestedStatus, priority },
    });
    if (requestedStatus === 'done') {
      const gate = this.evaluateTaskGate(current.id);
      if (!gate.canComplete) {
        this.database.prepare(`
          UPDATE tasks
          SET status = 'review', completed_at = NULL, updated_at = ?
          WHERE id = ?
        `).run(nowIso(), current.id);
        this.recordEvent({
          goalId: current.goal_id,
          taskId: current.id,
          type: 'task.completion_rejected',
          message: `Task moved to review because completion gates failed: ${gate.failures.join('; ')}`,
          payload: gate,
        });
      }
    }
    this.recalculateTask(current.id, { writeReport: false, emitEvent: false });
    this.writeProgressReport();
    return this.getTask(current.id);
  }

  createTodo(input = {}, options = {}) {
    const taskId = cleanText(input.taskId ?? input.task_id, 'task id', { maximum: 160 });
    const task = this.requireTask(taskId);
    const timestamp = nowIso();
    const id = input.id ? cleanText(input.id, 'todo id', { maximum: 160 }) : makeId('todo');
    const text = cleanText(input.text, 'todo text', { maximum: 1000 });
    const position = input.position == null
      ? Number(this.database.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM todos WHERE task_id = ?').get(taskId).next)
      : nonNegativeInteger(input.position, 'todo position');
    const done = Boolean(input.done);
    this.database.prepare(`
      INSERT INTO todos (id, task_id, text, done, position, created_at, updated_at, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, taskId, text, booleanInt(done), position, timestamp, timestamp, done ? timestamp : null);
    this.recordEvent({
      goalId: task.goal_id,
      taskId,
      type: 'todo.created',
      message: `Todo added: ${text}`,
      payload: { todoId: id, done },
    });
    this.recalculateTask(taskId, { writeReport: false });
    if (options.writeReport !== false) this.writeProgressReport();
    return this.getTodo(id);
  }

  updateTodo(todoId, input = {}) {
    const current = this.requireTodo(todoId);
    const task = this.requireTask(current.task_id);
    const text = input.text == null ? current.text : cleanText(input.text, 'todo text', { maximum: 1000 });
    const done = input.done == null ? current.done : Boolean(input.done);
    const position = input.position == null ? current.position : nonNegativeInteger(input.position, 'todo position');
    const timestamp = nowIso();
    this.database.prepare(`
      UPDATE todos
      SET text = ?, done = ?, position = ?, updated_at = ?, completed_at = ?
      WHERE id = ?
    `).run(text, booleanInt(done), position, timestamp, done ? (current.completed_at || timestamp) : null, current.id);
    this.recordEvent({
      goalId: task.goal_id,
      taskId: task.id,
      type: done ? 'todo.completed' : 'todo.updated',
      message: done ? `Todo completed: ${text}` : `Todo updated: ${text}`,
      payload: { todoId: current.id, done },
    });
    this.recalculateTask(task.id, { writeReport: false });
    this.writeProgressReport();
    return this.getTodo(current.id);
  }

  deleteTodo(todoId) {
    const current = this.requireTodo(todoId);
    const task = this.requireTask(current.task_id);
    this.database.prepare('DELETE FROM todos WHERE id = ?').run(current.id);
    this.recordEvent({
      goalId: task.goal_id,
      taskId: task.id,
      type: 'todo.deleted',
      message: `Todo removed: ${current.text}`,
      payload: { todoId: current.id },
    });
    this.recalculateTask(task.id, { writeReport: false });
    this.writeProgressReport();
    return { ok: true };
  }

  addEvidence(input = {}) {
    const taskId = cleanText(input.taskId ?? input.task_id, 'task id', { maximum: 160 });
    const task = this.requireTask(taskId);
    const kind = String(input.kind || 'note');
    if (!EVIDENCE_KINDS.has(kind)) throw new Error('invalid evidence kind.');
    const id = input.id ? cleanText(input.id, 'evidence id', { maximum: 160 }) : makeId('evidence');
    let evidencePath = optionalText(input.path, 'evidence path', 1200);
    if (evidencePath) evidencePath = normalizePath(this.repoRoot, evidencePath, 'evidence path');
    const command = optionalText(input.command, 'evidence command', 1200);
    const status = optionalText(input.status, 'evidence status', 120);
    const notes = optionalText(input.notes, 'evidence notes', 4000);
    if (!evidencePath && !command && !notes) {
      throw new Error('evidence requires a path, command, or notes.');
    }
    this.database.prepare(`
      INSERT INTO evidence (id, task_id, kind, path, command, status, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, taskId, kind, evidencePath, command, status, notes, nowIso());
    this.recordEvent({
      goalId: task.goal_id,
      taskId,
      type: 'evidence.added',
      message: `Evidence added: ${kind}${evidencePath ? ` · ${evidencePath}` : ''}`,
      payload: { evidenceId: id, kind, path: evidencePath, command, status },
    });
    this.recalculateTask(taskId, { writeReport: false });
    this.writeProgressReport();
    return this.database.prepare('SELECT * FROM evidence WHERE id = ?').get(id);
  }

  recordValidation(input = {}) {
    const taskId = cleanText(input.taskId ?? input.task_id, 'task id', { maximum: 160 });
    const task = this.requireTask(taskId);
    const id = input.id ? cleanText(input.id, 'validation id', { maximum: 160 }) : makeId('validation');
    const command = cleanText(input.command, 'validation command', { maximum: 1200 });
    const status = String(input.status || '').trim().toLowerCase();
    if (!['passing', 'failing', 'blocked'].includes(status)) {
      throw new Error('validation status must be passing, failing, or blocked.');
    }
    const exitCode = input.exitCode == null && input.exit_code == null
      ? null
      : Number(input.exitCode ?? input.exit_code);
    if (exitCode != null && !Number.isInteger(exitCode)) throw new Error('validation exit code must be an integer.');
    if (status === 'passing' && exitCode != null && exitCode !== 0) {
      throw new Error('passing validation must use exit code 0 when an exit code is recorded.');
    }
    const outputExcerpt = optionalText(input.outputExcerpt ?? input.output_excerpt, 'validation output', 8000);
    const timestamp = nowIso();
    this.database.prepare(`
      INSERT INTO validations (id, task_id, command, status, exit_code, output_excerpt, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, taskId, command, status, exitCode, outputExcerpt, timestamp);
    this.database.prepare(`
      INSERT INTO evidence (id, task_id, kind, command, status, notes, created_at)
      VALUES (?, ?, 'validation', ?, ?, ?, ?)
    `).run(makeId('evidence'), taskId, command, status, outputExcerpt.slice(0, 4000), timestamp);
    this.recordEvent({
      goalId: task.goal_id,
      taskId,
      type: 'validation.recorded',
      message: `Validation ${status}: ${command}`,
      payload: { validationId: id, command, status, exitCode },
    });
    this.recalculateTask(taskId, { writeReport: false });
    this.writeProgressReport();
    return this.database.prepare('SELECT * FROM validations WHERE id = ?').get(id);
  }

  setTaskAssessment(input = {}) {
    const taskId = cleanText(input.taskId ?? input.task_id, 'task id', { maximum: 160 });
    const task = this.requireTask(taskId);
    const parityGap = clampPercent(input.parityGap ?? input.parity_gap, 'parity gap');
    const evidenceGap = clampPercent(input.evidenceGap ?? input.evidence_gap, 'evidence gap');
    const resultSummary = optionalText(input.resultSummary ?? input.result_summary, 'result summary', 6000);
    this.database.prepare(`
      UPDATE tasks
      SET parity_gap = ?, evidence_gap = ?, result_summary = ?, updated_at = ?
      WHERE id = ?
    `).run(parityGap, evidenceGap, resultSummary, nowIso(), taskId);
    this.recordEvent({
      goalId: task.goal_id,
      taskId,
      type: 'task.assessed',
      message: `Task assessment updated: parity gap ${parityGap}%, evidence gap ${evidenceGap}%.`,
      payload: { parityGap, evidenceGap },
    });
    this.recalculateTask(taskId, { writeReport: false });
    this.writeProgressReport();
    return this.getTask(taskId);
  }

  completeTask(input = {}) {
    const taskId = cleanText(input.taskId ?? input.task_id, 'task id', { maximum: 160 });
    const current = this.requireTask(taskId);
    if (input.parityGap != null || input.parity_gap != null || input.evidenceGap != null || input.evidence_gap != null) {
      this.setTaskAssessment({
        taskId,
        parityGap: input.parityGap ?? input.parity_gap ?? current.parity_gap,
        evidenceGap: input.evidenceGap ?? input.evidence_gap ?? current.evidence_gap,
        resultSummary: input.resultSummary ?? input.result_summary ?? current.result_summary,
      });
    } else if (input.resultSummary != null || input.result_summary != null) {
      this.updateTask(taskId, {
        resultSummary: input.resultSummary ?? input.result_summary,
      });
    }
    const gate = this.evaluateTaskGate(taskId);
    if (!gate.canComplete) {
      this.database.prepare(`
        UPDATE tasks
        SET status = 'review', completed_at = NULL, updated_at = ?
        WHERE id = ?
      `).run(nowIso(), taskId);
      this.recordEvent({
        goalId: current.goal_id,
        taskId,
        type: 'task.completion_rejected',
        message: `Completion gates failed: ${gate.failures.join('; ')}`,
        payload: gate,
      });
      this.recalculateTask(taskId, { writeReport: false });
      this.writeProgressReport();
      return { completed: false, gate, task: this.getTask(taskId) };
    }
    const timestamp = nowIso();
    this.database.prepare(`
      UPDATE tasks
      SET status = 'done', progress = 100, completed_at = ?, updated_at = ?
      WHERE id = ?
    `).run(timestamp, timestamp, taskId);
    this.recordEvent({
      goalId: current.goal_id,
      taskId,
      type: 'task.completed',
      message: `Task completed with zero parity and evidence gaps: ${current.title}`,
      payload: gate,
    });
    this.writeProgressReport();
    return { completed: true, gate, task: this.getTask(taskId) };
  }

  evaluateTaskGate(taskId) {
    const task = this.getTask(taskId);
    const failures = [];
    if (!task.todos.length) failures.push('at least one todo is required');
    if (task.todos.some((todo) => !todo.done)) failures.push('all todos must be complete');
    if (task.parity_gap !== 0) failures.push('parity gap must be zero');
    if (task.evidence_gap !== 0) failures.push('evidence gap must be zero');
    if (!task.acceptance.trim()) failures.push('acceptance criteria are required');
    if (!task.result_summary.trim()) failures.push('a result summary is required');
    if (!task.owner_paths.length) failures.push('at least one owner path is required');
    const requiredKinds = ['live_reference', 'local_after'];
    requiredKinds.forEach((kind) => {
      if (!task.evidence.some((entry) => entry.kind === kind && entry.path)) {
        failures.push(`${kind.replace('_', ' ')} evidence is required`);
      }
    });
    task.evidence.filter((entry) => entry.path && !/^https?:\/\//.test(entry.path)).forEach((entry) => {
      if (!fs.existsSync(path.join(this.repoRoot, entry.path))) {
        failures.push(`evidence path does not exist: ${entry.path}`);
      }
    });
    task.owner_paths.forEach((ownerPath) => {
      if (!fs.existsSync(path.join(this.repoRoot, ownerPath))) {
        failures.push(`owner path does not exist: ${ownerPath}`);
      }
    });
    const latestValidationByCommand = new Map();
    task.validations.forEach((validation) => {
      if (!latestValidationByCommand.has(validation.command)) {
        latestValidationByCommand.set(validation.command, validation);
      }
    });
    task.validation_commands.forEach((command) => {
      const validation = latestValidationByCommand.get(command);
      if (!validation) failures.push(`validation not recorded: ${command}`);
      else if (validation.status !== 'passing') failures.push(`validation is not passing: ${command}`);
      else if (validation.exit_code != null && Number(validation.exit_code) !== 0) {
        failures.push(`validation has a non-zero exit code: ${command}`);
      }
    });
    if (!task.validation_commands.length) failures.push('at least one validation command is required');
    return {
      canComplete: failures.length === 0,
      failures: Array.from(new Set(failures)),
      parityGap: task.parity_gap,
      evidenceGap: task.evidence_gap,
      todoCoverage: task.todos.length
        ? Math.round((task.todos.filter((todo) => todo.done).length / task.todos.length) * 100)
        : 0,
      evidenceCount: task.evidence.length,
      validationCount: task.validations.length,
    };
  }

  recalculateTask(taskId, options = {}) {
    const task = this.getTask(taskId);
    const todoCoverage = task.todos.length
      ? (task.todos.filter((todo) => todo.done).length / task.todos.length) * 100
      : 0;
    const parityCoverage = 100 - task.parity_gap;
    const evidenceCoverage = 100 - task.evidence_gap;
    let progress = Math.round((todoCoverage * 0.5) + (parityCoverage * 0.3) + (evidenceCoverage * 0.2));
    if (task.status === 'done') progress = 100;
    if (task.status === 'cancelled') progress = 0;
    const nextStatus = task.status === 'done' || task.status === 'cancelled'
      ? task.status
      : task.blocker
        ? 'blocked'
        : progress > 0 && task.status === 'todo'
          ? 'in_progress'
          : task.status;
    this.database.prepare(`
      UPDATE tasks
      SET progress = ?, status = ?, updated_at = ?
      WHERE id = ?
    `).run(progress, nextStatus, nowIso(), taskId);
    if (options.emitEvent !== false && progress !== task.progress) {
      this.recordEvent({
        goalId: task.goal_id,
        taskId,
        type: 'task.progress',
        message: `Task progress recalculated to ${progress}%.`,
        payload: { progress, todoCoverage, parityCoverage, evidenceCoverage },
      });
    }
    if (options.writeReport !== false) this.writeProgressReport();
    return this.getTask(taskId);
  }

  startAgent(input = {}, options = {}) {
    const goalId = optionalId(input.goalId ?? input.goal_id, 'goal id');
    const taskId = optionalId(input.taskId ?? input.task_id, 'task id');
    if (goalId) this.requireGoal(goalId);
    const task = taskId ? this.requireTask(taskId) : null;
    if (task && goalId && task.goal_id !== goalId) throw new Error('task does not belong to the selected goal.');
    const resolvedGoalId = goalId || task?.goal_id || null;
    const parentAgentId = optionalId(input.parentAgentId ?? input.parent_agent_id, 'parent agent id');
    if (parentAgentId) this.requireAgent(parentAgentId);
    const clientId = optionalId(input.clientId ?? input.client_id, 'client id');
    if (clientId) this.requireClient(clientId);
    const id = input.id ? cleanText(input.id, 'agent id', { maximum: 160 }) : makeId('agent');
    const name = cleanText(input.name || 'ChatGPT agent', 'agent name', { maximum: 240 });
    const kind = optionalText(input.kind || 'agent', 'agent kind', 120);
    const source = optionalText(input.source || 'mcp', 'agent source', 120);
    const threadId = optionalText(input.threadId ?? input.thread_id, 'thread id', 240);
    const currentStep = optionalText(input.currentStep ?? input.current_step, 'current step', 2000);
    const timestamp = nowIso();
    this.database.prepare(`
      INSERT INTO agents (
        id, goal_id, task_id, parent_agent_id, client_id, name, kind, source, thread_id,
        status, current_step, started_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
    `).run(
      id,
      resolvedGoalId,
      taskId,
      parentAgentId,
      clientId,
      name,
      kind,
      source,
      threadId,
      currentStep,
      timestamp,
      timestamp,
    );
    this.recordEvent({
      goalId: resolvedGoalId,
      taskId,
      agentId: id,
      type: 'agent.started',
      message: `${name} connected to Parity Ops.`,
      payload: { kind, source, threadId, parentAgentId, clientId },
    });
    if (options.writeReport !== false) this.writeProgressReport();
    return this.getAgent(id);
  }

  updateAgent(agentId, input = {}) {
    const current = this.requireAgent(agentId);
    const status = input.status == null ? current.status : String(input.status);
    if (!AGENT_STATUSES.has(status)) throw new Error('invalid agent status.');
    const currentStep = input.currentStep == null && input.current_step == null
      ? current.current_step
      : optionalText(input.currentStep ?? input.current_step, 'agent current step', 2000);
    const lastMessage = input.lastMessage == null && input.last_message == null
      ? current.last_message
      : optionalText(input.lastMessage ?? input.last_message, 'agent last message', 4000);
    const goalId = input.goalId == null && input.goal_id == null
      ? current.goal_id
      : optionalId(input.goalId ?? input.goal_id, 'goal id');
    const taskId = input.taskId == null && input.task_id == null
      ? current.task_id
      : optionalId(input.taskId ?? input.task_id, 'task id');
    const requestedClientId = input.clientId == null && input.client_id == null
      ? current.client_id
      : optionalId(input.clientId ?? input.client_id, 'client id');
    if (current.client_id && requestedClientId && current.client_id !== requestedClientId) {
      throw new Error('agent belongs to another runtime client.');
    }
    if (requestedClientId) this.requireClient(requestedClientId);
    if (goalId) this.requireGoal(goalId);
    const task = taskId ? this.requireTask(taskId) : null;
    if (task && goalId && task.goal_id !== goalId) throw new Error('task does not belong to the selected goal.');
    const timestamp = nowIso();
    const finishedAt = ['completed', 'failed', 'stopped'].includes(status)
      ? (current.finished_at || timestamp)
      : null;
    this.database.prepare(`
      UPDATE agents
      SET goal_id = ?, task_id = ?, client_id = ?, status = ?, current_step = ?, last_message = ?,
          updated_at = ?, finished_at = ?
      WHERE id = ?
    `).run(
      goalId || task?.goal_id || null,
      taskId,
      requestedClientId,
      status,
      currentStep,
      lastMessage,
      timestamp,
      finishedAt,
      current.id,
    );
    this.recordEvent({
      goalId: goalId || task?.goal_id || null,
      taskId,
      agentId: current.id,
      type: 'agent.updated',
      message: `${current.name}: ${status}${currentStep ? ` · ${currentStep}` : ''}`,
      payload: { status, currentStep, lastMessage, clientId: requestedClientId },
    });
    this.writeProgressReport();
    return this.getAgent(current.id);
  }

  heartbeatAgent(agentId, input = {}) {
    return this.updateAgent(agentId, {
      status: input.status || 'active',
      currentStep: input.currentStep ?? input.current_step,
      lastMessage: input.lastMessage ?? input.last_message,
      goalId: input.goalId ?? input.goal_id,
      taskId: input.taskId ?? input.task_id,
      clientId: input.clientId ?? input.client_id,
    });
  }

  createAgentDirective(input = {}) {
    const agentId = cleanText(input.agentId ?? input.agent_id, 'agent id', { maximum: 160 });
    const agent = this.requireAgent(agentId);
    if (['completed', 'failed', 'stopped'].includes(agent.status)) {
      throw new Error(`cannot direct a ${agent.status} agent.`);
    }
    const kind = String(input.kind || '').trim().toLowerCase();
    if (!AGENT_DIRECTIVE_KINDS.has(kind)) throw new Error('invalid agent directive kind.');
    if (kind === 'pause' && agent.status === 'waiting') throw new Error('agent is already waiting.');
    if (kind === 'resume' && !['waiting', 'blocked'].includes(agent.status)) {
      throw new Error('only a waiting or blocked agent can be resumed.');
    }
    const existing = kind === 'instruction'
      ? null
      : this.database.prepare(`
        SELECT * FROM agent_directives
        WHERE agent_id = ? AND kind = ? AND status = 'pending'
        ORDER BY created_at DESC
        LIMIT 1
      `).get(agent.id, kind);
    if (existing) return this.mapAgentDirective(existing);
    const defaultMessage = {
      pause: 'Pause at the next safe checkpoint and wait for a resume directive.',
      resume: 'Resume the assigned mission from the latest recorded checkpoint.',
      stop: 'Stop at the next safe checkpoint and report the final state.',
    }[kind] || '';
    const message = kind === 'instruction'
      ? cleanText(input.message, 'directive message', { maximum: 4000 })
      : optionalText(input.message || defaultMessage, 'directive message', 4000);
    const actor = optionalText(input.actor || 'local operator', 'directive actor', 240);
    const id = input.id
      ? cleanText(input.id, 'directive id', { maximum: 160 })
      : makeId('directive');
    const timestamp = nowIso();
    this.database.prepare(`
      INSERT INTO agent_directives (
        id, agent_id, goal_id, task_id, kind, status, message, actor,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
    `).run(
      id,
      agent.id,
      agent.goal_id,
      agent.task_id,
      kind,
      message,
      actor,
      timestamp,
      timestamp,
    );
    this.recordEvent({
      goalId: agent.goal_id,
      taskId: agent.task_id,
      agentId: agent.id,
      type: 'agent.directive_queued',
      message: `${formatDirectiveKind(kind)} queued for ${agent.name}.`,
      payload: { directiveId: id, kind, actor },
    });
    return this.getAgentDirective(id);
  }

  acknowledgeAgentDirective(input = {}) {
    const directiveId = cleanText(
      input.directiveId ?? input.directive_id,
      'directive id',
      { maximum: 160 },
    );
    const directive = this.requireAgentDirective(directiveId);
    const agentId = optionalId(input.agentId ?? input.agent_id, 'agent id') || directive.agent_id;
    if (agentId !== directive.agent_id) throw new Error('directive does not belong to this agent.');
    const agent = this.requireAgent(agentId);
    const clientId = optionalId(input.clientId ?? input.client_id, 'client id');
    if (clientId && agent.client_id && agent.client_id !== clientId) {
      throw new Error('agent belongs to another runtime client.');
    }
    if (directive.status !== 'pending') {
      return {
        directive: this.mapAgentDirective(directive),
        agent,
        idempotent: true,
      };
    }
    const status = String(input.status || 'completed').trim().toLowerCase();
    if (!['completed', 'rejected'].includes(status)) {
      throw new Error('directive acknowledgement must be completed or rejected.');
    }
    const note = optionalText(input.note, 'directive note', 4000);
    const timestamp = nowIso();
    runInTransaction(this.database, () => {
      this.database.prepare(`
        UPDATE agent_directives
        SET status = ?, note = ?, updated_at = ?, acknowledged_at = ?,
            completed_at = ?
        WHERE id = ?
      `).run(status, note, timestamp, timestamp, timestamp, directive.id);
      if (status === 'completed') {
        const nextStatus = directive.kind === 'pause'
          ? 'waiting'
          : directive.kind === 'resume'
            ? 'active'
            : directive.kind === 'stop'
              ? 'stopped'
              : agent.status;
        const nextStep = directive.kind === 'pause'
          ? 'Paused by the local operator.'
          : directive.kind === 'resume'
            ? 'Resumed by the local operator.'
            : directive.kind === 'stop'
              ? 'Stopped by the local operator.'
              : agent.current_step;
        const finishedAt = nextStatus === 'stopped' ? timestamp : null;
        this.database.prepare(`
          UPDATE agents
          SET status = ?, current_step = ?, last_message = ?,
              updated_at = ?, finished_at = ?
          WHERE id = ?
        `).run(
          nextStatus,
          nextStep,
          note || directive.message || agent.last_message,
          timestamp,
          finishedAt,
          agent.id,
        );
      }
      this.recordEvent({
        goalId: directive.goal_id,
        taskId: directive.task_id,
        agentId: directive.agent_id,
        type: `agent.directive_${status}`,
        message: `${agent.name} ${status} the ${formatDirectiveKind(directive.kind).toLowerCase()}.`,
        payload: { directiveId: directive.id, kind: directive.kind, note },
      });
    });
    this.writeProgressReport();
    return {
      directive: this.getAgentDirective(directive.id),
      agent: this.getAgent(agent.id),
      idempotent: false,
    };
  }

  requestDecision(input = {}) {
    const agentId = cleanText(input.agentId ?? input.agent_id, 'agent id', { maximum: 160 });
    const agent = this.requireAgent(agentId);
    const clientId = optionalId(input.clientId ?? input.client_id, 'client id');
    if (clientId && agent.client_id && agent.client_id !== clientId) {
      throw new Error('agent belongs to another runtime client.');
    }
    if (['completed', 'failed', 'stopped'].includes(agent.status)) {
      throw new Error(`a ${agent.status} agent cannot request a decision.`);
    }
    const question = cleanText(input.question, 'decision question', { maximum: 4000 });
    const context = optionalText(input.context, 'decision context', 6000);
    const options = Array.isArray(input.options)
      ? input.options.map((entry) => cleanText(entry, 'decision option', { maximum: 500 }))
      : [];
    if (options.length > 8) throw new Error('decision requests support at most 8 options.');
    const recommendedOption = optionalText(
      input.recommendedOption ?? input.recommended_option,
      'recommended option',
      500,
    );
    if (recommendedOption && options.length && !options.includes(recommendedOption)) {
      throw new Error('recommended option must match one of the decision options.');
    }
    const blocking = input.blocking == null ? true : Boolean(input.blocking);
    const id = input.id
      ? cleanText(input.id, 'decision id', { maximum: 160 })
      : makeId('decision');
    const timestamp = nowIso();
    runInTransaction(this.database, () => {
      this.database.prepare(`
        INSERT INTO decision_requests (
          id, agent_id, goal_id, task_id, question, context, options_json,
          recommended_option, blocking, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      `).run(
        id,
        agent.id,
        agent.goal_id,
        agent.task_id,
        question,
        context,
        stringifyJson(options),
        recommendedOption,
        booleanInt(blocking),
        timestamp,
        timestamp,
      );
      if (blocking) {
        this.database.prepare(`
          UPDATE agents
          SET status = 'waiting',
              current_step = 'Waiting for a local operator decision.',
              last_message = ?,
              updated_at = ?,
              finished_at = NULL
          WHERE id = ?
        `).run(question, timestamp, agent.id);
      }
      this.recordEvent({
        goalId: agent.goal_id,
        taskId: agent.task_id,
        agentId: agent.id,
        type: 'decision.requested',
        message: `${agent.name} requested a local operator decision.`,
        payload: { decisionId: id, blocking, recommendedOption },
      });
    });
    this.writeProgressReport();
    return this.getDecisionRequest(id);
  }

  resolveDecision(input = {}) {
    const decisionId = cleanText(
      input.decisionId ?? input.decision_id,
      'decision id',
      { maximum: 160 },
    );
    const decision = this.requireDecisionRequest(decisionId);
    if (decision.status === 'resolved') return this.mapDecisionRequest(decision);
    if (decision.status !== 'pending') throw new Error(`decision is ${decision.status}.`);
    const response = cleanText(input.response, 'decision response', { maximum: 6000 });
    const actor = optionalText(input.actor || 'local operator', 'decision actor', 240);
    const timestamp = nowIso();
    this.database.prepare(`
      UPDATE decision_requests
      SET status = 'resolved', response = ?, actor = ?, updated_at = ?, resolved_at = ?
      WHERE id = ?
    `).run(response, actor, timestamp, timestamp, decision.id);
    const agent = this.requireAgent(decision.agent_id);
    this.recordEvent({
      goalId: decision.goal_id,
      taskId: decision.task_id,
      agentId: decision.agent_id,
      type: 'decision.resolved',
      message: `Local operator answered ${agent.name}: ${response}`,
      payload: { decisionId: decision.id, actor },
    });
    return this.getDecisionRequest(decision.id);
  }

  getAgentInbox(agentId, options = {}) {
    const agent = this.requireAgent(agentId);
    const clientId = optionalId(options.clientId ?? options.client_id, 'client id');
    if (clientId && agent.client_id && agent.client_id !== clientId) {
      throw new Error('agent belongs to another runtime client.');
    }
    const directives = this.listAgentDirectives({ agentId: agent.id });
    const decisions = this.listDecisionRequests({ agentId: agent.id });
    return {
      agent,
      pending_directives: directives.filter((entry) => entry.status === 'pending'),
      pending_decisions: decisions.filter((entry) => entry.status === 'pending'),
      resolved_decisions: decisions.filter((entry) => entry.status === 'resolved').slice(0, 20),
      checked_at: nowIso(),
    };
  }

  createHandoff(input = {}) {
    const goalId = cleanText(input.goalId ?? input.goal_id, 'goal id', { maximum: 160 });
    const goal = this.getGoal(goalId);
    if (['completed', 'cancelled'].includes(goal.status)) {
      throw new Error(`cannot launch a ${goal.status} goal.`);
    }
    const requestedTaskId = optionalId(input.taskId ?? input.task_id, 'task id');
    const task = requestedTaskId
      ? this.getTask(requestedTaskId)
      : goal.tasks.find((entry) => ACTIVE_TASK_STATUSES.has(entry.status))
        || goal.tasks.find((entry) => entry.status === 'review')
        || null;
    if (!task) throw new Error('goal has no active task to launch.');
    if (task.goal_id !== goal.id) throw new Error('task does not belong to the selected goal.');
    if (['done', 'cancelled'].includes(task.status)) {
      throw new Error(`cannot launch a ${task.status} task.`);
    }
    const activeAgents = this.listAgents({ taskId: task.id, activeOnly: true });
    if (activeAgents.length) {
      throw new Error(`task is already assigned to ${activeAgents[0].name}.`);
    }
    const source = optionalText(input.source || 'admin', 'handoff source', 120);
    const requestedTtl = input.ttlSeconds ?? input.ttl_seconds ?? DEFAULT_HANDOFF_TTL_SECONDS;
    const ttlSeconds = nonNegativeInteger(Number(requestedTtl), 'handoff TTL');
    if (ttlSeconds < 60 || ttlSeconds > 60 * 60) {
      throw new Error('handoff TTL must be between 60 and 3600 seconds.');
    }
    const id = input.id || input.handoffId || input.handoff_id
      ? cleanText(input.id ?? input.handoffId ?? input.handoff_id, 'handoff id', { maximum: 160 })
      : makeId('handoff');
    const claimToken = input.claimToken || input.claim_token
      ? cleanText(input.claimToken ?? input.claim_token, 'claim token', { maximum: 240 })
      : crypto.randomBytes(24).toString('base64url');
    if (claimToken.length < 24) throw new Error('claim token must be at least 24 characters.');
    const requestedAt = nowIso();
    const expiresAt = addSecondsIso(ttlSeconds);
    runInTransaction(this.database, () => {
      const superseded = this.database.prepare(`
        SELECT id FROM handoffs
        WHERE goal_id = ? AND task_id = ? AND status = 'queued'
      `).all(goal.id, task.id);
      if (superseded.length) {
        this.database.prepare(`
          UPDATE handoffs
          SET status = 'cancelled', cancelled_at = ?
          WHERE goal_id = ? AND task_id = ? AND status = 'queued'
        `).run(requestedAt, goal.id, task.id);
        this.recordEvent({
          goalId: goal.id,
          taskId: task.id,
          type: 'handoff.superseded',
          message: `${superseded.length} older Codex handoff(s) were replaced for ${task.title}.`,
          payload: { handoffIds: superseded.map((entry) => entry.id) },
        });
      }
      this.database.prepare(`
        INSERT INTO handoffs (
          id, goal_id, task_id, status, source, claim_token_hash,
          requested_at, expires_at
        ) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?)
      `).run(id, goal.id, task.id, source, sha256(claimToken), requestedAt, expiresAt);
      this.recordEvent({
        goalId: goal.id,
        taskId: task.id,
        type: 'handoff.queued',
        message: `Codex handoff queued: ${goal.title} · ${task.title}`,
        payload: { handoffId: id, source, expiresAt },
      });
    });
    const handoff = this.getHandoff(id);
    const prompt = this.buildHandoffPrompt(handoff, claimToken, goal, task);
    const deepLink = `codex://threads/new?path=${encodeURIComponent(this.repoRoot)}&prompt=${encodeURIComponent(prompt)}`;
    return {
      ...handoff,
      claim_token: claimToken,
      prompt,
      deep_link: deepLink,
      requires_send: true,
    };
  }

  buildHandoffPrompt(handoff, claimToken, goal, task) {
    return `@Chrome Start Parity Ops autopilot for this exact local engineering task.

Repository: ${this.repoRoot}
Goal: ${goal.title}
Task: ${task.title}
Handoff ID: ${handoff.id}
Claim token: ${claimToken}

Immediately use the project MCP server named parity_ops and call parity_claim_handoff with the handoff ID and claim token. Use a clear agent name such as "Codex · ${goal.title}".

After the claim:
- work only on the claimed goal and task
- read AGENTS.md and the returned task acceptance, owner paths, todos, and validation commands
- use @Chrome for the connected live Figma reference and localhost comparison when the task needs visual or behavioral parity evidence
- send parity_agent_heartbeat whenever the step, blocker, assignment, or result changes
- poll parity_agent_inbox at safe checkpoints and before starting a new irreversible step
- acknowledge pause, resume, stop, and instruction directives with parity_ack_directive
- use parity_request_decision for a focused choice that cannot be inferred safely, then wait when the request is blocking
- keep todos, evidence, validation, and remaining gaps honest and current
- continue autonomously until the task is complete or a real blocker requires the user
- never publish the product-maturity assessment without explicit user approval

Do not ask me to restate the goal. Claim the handoff first and begin.`;
  }

  markHandoffOpened(handoffId) {
    const handoff = this.requireHandoff(handoffId);
    if (handoff.status !== 'queued') return this.mapHandoff(handoff);
    const timestamp = nowIso();
    this.database.prepare(`
      UPDATE handoffs
      SET opened_at = COALESCE(opened_at, ?),
          launch_count = launch_count + 1
      WHERE id = ?
    `).run(timestamp, handoff.id);
    this.recordEvent({
      goalId: handoff.goal_id,
      taskId: handoff.task_id,
      type: 'handoff.opened',
      message: 'Codex task composer opened for the queued handoff.',
      payload: { handoffId: handoff.id },
    });
    return this.getHandoff(handoff.id);
  }

  cancelHandoff(handoffId) {
    const handoff = this.requireHandoff(handoffId);
    if (handoff.status === 'claimed') throw new Error('claimed handoffs cannot be cancelled.');
    if (handoff.status === 'cancelled') return this.mapHandoff(handoff);
    const timestamp = nowIso();
    this.database.prepare(`
      UPDATE handoffs
      SET status = 'cancelled', cancelled_at = ?
      WHERE id = ?
    `).run(timestamp, handoff.id);
    this.recordEvent({
      goalId: handoff.goal_id,
      taskId: handoff.task_id,
      type: 'handoff.cancelled',
      message: 'Queued Codex handoff cancelled.',
      payload: { handoffId: handoff.id },
    });
    return this.getHandoff(handoff.id);
  }

  claimHandoff(input = {}) {
    const handoffId = cleanText(input.handoffId ?? input.handoff_id, 'handoff id', { maximum: 160 });
    const claimToken = cleanText(input.claimToken ?? input.claim_token, 'claim token', { maximum: 240 });
    const agentName = optionalText(input.name || 'Codex autopilot', 'agent name', 240);
    const threadId = optionalText(input.threadId ?? input.thread_id, 'thread id', 240);
    const parentAgentId = optionalId(input.parentAgentId ?? input.parent_agent_id, 'parent agent id');
    const clientId = optionalId(input.clientId ?? input.client_id, 'client id');
    if (clientId) this.requireClient(clientId);
    this.reconcileRuntimeState({ writeReport: false });
    const result = runInTransaction(this.database, () => {
      const handoff = this.requireHandoff(handoffId);
      const expected = Buffer.from(handoff.claim_token_hash, 'hex');
      const received = Buffer.from(sha256(claimToken), 'hex');
      if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
        throw new Error('handoff claim token does not match.');
      }
      if (handoff.status === 'claimed') {
        let agent = handoff.agent_id ? this.getAgent(handoff.agent_id) : null;
        if (agent && clientId && agent.status === 'stopped') {
          const timestamp = nowIso();
          this.database.prepare(`
            UPDATE agents
            SET client_id = ?,
                status = 'active',
                current_step = 'Reconnected to the claimed dashboard handoff.',
                last_message = '',
                updated_at = ?,
                finished_at = NULL
            WHERE id = ?
          `).run(clientId, timestamp, agent.id);
          this.recordEvent({
            goalId: agent.goal_id,
            taskId: agent.task_id,
            agentId: agent.id,
            type: 'agent.reconnected',
            message: `${agent.name} reconnected to its claimed handoff.`,
            payload: { handoffId: handoff.id, clientId },
          });
          agent = this.getAgent(agent.id);
          return {
            claimed: true,
            idempotent: true,
            resumed: true,
            handoff: this.mapHandoff(handoff),
            agent,
          };
        }
        if (
          agent
          && clientId
          && agent.client_id
          && agent.client_id !== clientId
          && ['active', 'waiting', 'blocked'].includes(agent.status)
        ) {
          throw new Error('handoff is already claimed by another connected runtime.');
        }
        return {
          claimed: true,
          idempotent: true,
          handoff: this.mapHandoff(handoff),
          agent,
        };
      }
      if (handoff.status !== 'queued') throw new Error(`handoff is ${handoff.status}.`);
      if (Date.parse(handoff.expires_at) <= Date.now()) throw new Error('handoff has expired.');
      const task = handoff.task_id ? this.getTask(handoff.task_id) : null;
      if (!task) throw new Error('handoff task is missing.');
      if (['done', 'cancelled'].includes(task.status)) {
        throw new Error(`handoff task is already ${task.status}.`);
      }
      const agent = this.startAgent({
        name: agentName,
        kind: 'autopilot',
        source: 'codex-handoff',
        threadId,
        goalId: handoff.goal_id,
        taskId: handoff.task_id,
        parentAgentId,
        clientId,
        currentStep: 'Claimed the dashboard handoff and is reading the task contract.',
      }, { writeReport: false });
      const timestamp = nowIso();
      this.database.prepare(`
        UPDATE handoffs
        SET status = 'claimed', agent_id = ?, claimed_at = ?
        WHERE id = ?
      `).run(agent.id, timestamp, handoff.id);
      this.database.prepare(`
        UPDATE tasks
        SET status = 'in_progress',
            assignee = CASE WHEN assignee = '' THEN ? ELSE assignee END,
            updated_at = ?
        WHERE id = ? AND status NOT IN ('done', 'cancelled')
      `).run(agent.name, timestamp, task.id);
      this.recordEvent({
        goalId: handoff.goal_id,
        taskId: handoff.task_id,
        agentId: agent.id,
        type: 'handoff.claimed',
        message: `${agent.name} claimed ${task.title}.`,
        payload: { handoffId: handoff.id, agentId: agent.id, threadId, clientId },
      });
      return {
        claimed: true,
        idempotent: false,
        handoff: this.getHandoff(handoff.id),
        agent: this.getAgent(agent.id),
      };
    });
    this.writeProgressReport();
    const goal = this.getGoal(result.handoff.goal_id);
    const task = this.getTask(result.handoff.task_id);
    return {
      ...result,
      goal,
      task,
      workflow: {
        next: 'Read the task contract, heartbeat the current step, poll the agent inbox, then execute todos in order.',
        heartbeatTool: 'parity_agent_heartbeat',
        inboxTool: 'parity_agent_inbox',
        decisionTool: 'parity_request_decision',
        directiveAcknowledgementTool: 'parity_ack_directive',
        completionTool: 'parity_complete_task',
        publicationRequiresExplicitApproval: true,
      },
    };
  }

  registerClient(input = {}) {
    const id = input.id ? cleanText(input.id, 'client id', { maximum: 160 }) : makeId('client');
    const kind = optionalText(input.kind || 'mcp', 'client kind', 120);
    const name = optionalText(input.name || 'Codex client', 'client name', 240);
    const status = String(input.status || 'connected');
    if (!CLIENT_STATUSES.has(status)) throw new Error('invalid runtime client status.');
    const pid = input.pid == null ? null : Number(input.pid);
    if (pid != null && !Number.isInteger(pid)) throw new Error('client pid must be an integer.');
    const timestamp = nowIso();
    this.database.prepare(`
      INSERT INTO runtime_clients (
        id, kind, name, status, pid, metadata_json, connected_at, updated_at, disconnected_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        kind = excluded.kind,
        name = excluded.name,
        status = excluded.status,
        pid = excluded.pid,
        metadata_json = excluded.metadata_json,
        updated_at = excluded.updated_at,
        disconnected_at = excluded.disconnected_at
    `).run(
      id,
      kind,
      name,
      status,
      pid,
      stringifyJson(input.metadata || {}),
      timestamp,
      timestamp,
      status === 'disconnected' ? timestamp : null,
    );
    this.recordEvent({
      type: status === 'connected' ? 'client.connected' : 'client.disconnected',
      message: `${name} ${status}.`,
      payload: { clientId: id, kind, pid },
    });
    return this.getClient(id);
  }

  touchClient(clientId, metadata = null) {
    const current = this.requireClient(clientId);
    this.database.prepare(`
      UPDATE runtime_clients
      SET status = 'connected',
          metadata_json = ?,
          updated_at = ?,
          disconnected_at = NULL
      WHERE id = ?
    `).run(
      metadata == null ? current.metadata_json : stringifyJson(metadata),
      nowIso(),
      current.id,
    );
    return this.getClient(current.id);
  }

  disconnectClient(clientId) {
    const current = this.requireClient(clientId);
    if (current.status === 'disconnected') return {
      client: this.mapClient(current),
      stoppedAgents: [],
    };
    const timestamp = nowIso();
    this.database.prepare(`
      UPDATE runtime_clients
      SET status = 'disconnected', updated_at = ?, disconnected_at = ?
      WHERE id = ?
    `).run(timestamp, timestamp, current.id);
    this.recordEvent({
      type: 'client.disconnected',
      message: `${current.name} disconnected.`,
      payload: { clientId: current.id, kind: current.kind, pid: current.pid },
    });
    const stoppedAgents = this.stopAgentsForClient(current.id, {
      reason: 'The owning MCP runtime disconnected before this agent reported a terminal state.',
      writeReport: false,
    });
    if (stoppedAgents.length) this.writeProgressReport();
    return {
      client: this.getClient(current.id),
      stoppedAgents,
    };
  }

  stopAgentsForClient(clientId, options = {}) {
    const id = cleanText(clientId, 'client id', { maximum: 160 });
    const agents = this.database.prepare(`
      SELECT * FROM agents
      WHERE client_id = ?
        AND status IN ('active', 'waiting', 'blocked')
      ORDER BY updated_at DESC
    `).all(id);
    if (!agents.length) return [];
    const reason = optionalText(
      options.reason || 'The owning runtime is no longer connected.',
      'agent stop reason',
      4000,
    );
    const timestamp = nowIso();
    this.database.prepare(`
      UPDATE agents
      SET status = 'stopped',
          last_message = ?,
          updated_at = ?,
          finished_at = COALESCE(finished_at, ?)
      WHERE client_id = ?
        AND status IN ('active', 'waiting', 'blocked')
    `).run(reason, timestamp, timestamp, id);
    agents.forEach((agent) => {
      this.recordEvent({
        goalId: agent.goal_id,
        taskId: agent.task_id,
        agentId: agent.id,
        type: 'agent.runtime_stopped',
        message: `${agent.name} stopped because its MCP runtime disconnected.`,
        payload: { clientId: id, previousStatus: agent.status },
      });
    });
    if (options.writeReport !== false) this.writeProgressReport();
    return agents.map((agent) => this.getAgent(agent.id));
  }

  reconcileRuntimeState(options = {}) {
    const timestamp = nowIso();
    const staleBefore = new Date(Date.now() - CLIENT_STALE_AFTER_MS).toISOString();
    const staleClients = this.database.prepare(`
      SELECT * FROM runtime_clients
      WHERE status = 'connected'
        AND updated_at < ?
    `).all(staleBefore);
    const expiredHandoffs = this.database.prepare(`
      SELECT * FROM handoffs
      WHERE status = 'queued'
        AND expires_at <= ?
    `).all(timestamp);
    let changed = false;

    staleClients.forEach((client) => {
      this.database.prepare(`
        UPDATE runtime_clients
        SET status = 'disconnected',
            updated_at = ?,
            disconnected_at = COALESCE(disconnected_at, ?)
        WHERE id = ?
          AND status = 'connected'
      `).run(timestamp, timestamp, client.id);
      this.recordEvent({
        type: 'client.stale',
        message: `${client.name} stopped heartbeating and was disconnected.`,
        payload: { clientId: client.id, kind: client.kind, pid: client.pid },
      });
      this.stopAgentsForClient(client.id, {
        reason: 'The owning MCP runtime stopped heartbeating.',
        writeReport: false,
      });
      changed = true;
    });

    expiredHandoffs.forEach((handoff) => {
      this.database.prepare(`
        UPDATE handoffs
        SET status = 'expired'
        WHERE id = ?
          AND status = 'queued'
      `).run(handoff.id);
      this.recordEvent({
        goalId: handoff.goal_id,
        taskId: handoff.task_id,
        type: 'handoff.expired',
        message: 'A queued Codex handoff expired before it was claimed.',
        payload: { handoffId: handoff.id, expiresAt: handoff.expires_at },
      });
      changed = true;
    });

    if (changed && options.writeReport !== false) this.writeProgressReport();
    return {
      changed,
      staleClients: staleClients.map((client) => client.id),
      expiredHandoffs: expiredHandoffs.map((handoff) => handoff.id),
    };
  }

  evaluateGoalGate(goalId) {
    const goal = this.getGoal(goalId);
    const failures = [];
    if (!goal.capability_id) failures.push('goal must map to a product-maturity capability');
    if (!goal.tasks.length) failures.push('goal must contain at least one task');
    goal.tasks.forEach((task) => {
      const gate = this.evaluateTaskGate(task.id);
      if (task.status !== 'done') failures.push(`task is not done: ${task.title}`);
      gate.failures.forEach((failure) => failures.push(`${task.title}: ${failure}`));
    });
    const activeAgents = this.listAgents({ goalId, activeOnly: true });
    if (activeAgents.length) failures.push(`${activeAgents.length} agent session(s) are still active`);
    return {
      canPublish: failures.length === 0,
      failures: Array.from(new Set(failures)),
      goalProgress: goal.progress,
      parityGap: goal.parity_gap,
      evidenceGap: goal.evidence_gap,
      taskCount: goal.tasks.length,
      doneTaskCount: goal.tasks.filter((task) => task.status === 'done').length,
    };
  }

  publishAssessment(input = {}) {
    const goalId = cleanText(input.goalId ?? input.goal_id, 'goal id', { maximum: 160 });
    const goal = this.getGoal(goalId);
    const gate = this.evaluateGoalGate(goalId);
    if (!gate.canPublish) {
      this.recordEvent({
        goalId,
        type: 'assessment.publish_rejected',
        message: `Assessment publication rejected: ${gate.failures.join('; ')}`,
        payload: gate,
      });
      return { published: false, gate };
    }
    const requestedCapability = optionalId(input.capabilityId ?? input.capability_id, 'capability id');
    const capabilityId = requestedCapability || goal.capability_id;
    if (requestedCapability && goal.capability_id && requestedCapability !== goal.capability_id) {
      throw new Error('requested capability does not match the goal capability.');
    }
    const nextStatus = cleanText(input.status, 'capability status', { maximum: 80 });
    const summary = cleanText(input.summary, 'capability summary', { maximum: 4000 });
    const nextMilestone = cleanText(
      input.nextMilestone ?? input.next_milestone,
      'next milestone',
      { maximum: 4000 },
    );
    const actor = optionalText(input.actor || 'local parity ops', 'publication actor', 240);
    const evidence = Array.isArray(input.evidence) && input.evidence.length
      ? input.evidence.map((entry) => ({
        label: cleanText(entry.label, 'evidence label', { maximum: 240 }),
        path: normalizePath(this.repoRoot, entry.path, 'evidence path'),
      }))
      : this.buildPublicationEvidence(goal);
    const catalogPath = path.join(this.repoRoot, 'apps', 'admin_app', 'product-maturity.json');
    const maturityPath = path.join(this.repoRoot, 'docs', 'reference', 'product-maturity.md');
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    const capability = catalog.capabilities.find((entry) => entry.id === capabilityId);
    if (!capability) throw new Error(`product-maturity capability not found: ${capabilityId}`);
    if (!catalog.statusScale[nextStatus]) throw new Error(`unknown product-maturity status: ${nextStatus}`);
    const previousStatus = capability.status;
    const verificationDate = todayUtc();
    capability.status = nextStatus;
    capability.summary = summary;
    capability.nextMilestone = nextMilestone;
    capability.evidence = evidence;
    capability.blockers = Array.isArray(input.blockers) ? input.blockers : capability.blockers;
    catalog.lastVerified = verificationDate;
    if (!catalog.validation || typeof catalog.validation !== 'object') {
      catalog.validation = { label: 'Recorded validation snapshot', checks: [] };
    }
    if (!Array.isArray(catalog.validation.checks)) catalog.validation.checks = [];
    const validationId = `parity-ops-${capabilityId}`;
    const validationCommands = Array.from(new Set(
      goal.tasks.flatMap((task) => task.validation_commands),
    ));
    if (!validationCommands.length) {
      throw new Error('assessment publication requires at least one configured validation command.');
    }
    const validationWatchPaths = Array.from(new Set(
      goal.tasks.flatMap((task) => task.owner_paths),
    ));
    const validationEntry = {
      id: validationId,
      label: `${capability.name} parity gate`,
      status: 'passing',
      command: validationCommands.map((command) => `(${command})`).join(' && '),
      watchPaths: validationWatchPaths,
      timeoutMs: 600000,
      detail: `All ${goal.tasks.length} task(s) passed zero parity gap, zero evidence gap, evidence, ownership, and validation gates.`,
      verifiedAt: verificationDate,
    };
    const existingValidationIndex = catalog.validation.checks.findIndex((entry) => entry.id === validationId);
    if (existingValidationIndex >= 0) catalog.validation.checks[existingValidationIndex] = validationEntry;
    else catalog.validation.checks.push(validationEntry);
    const publicationId = makeId('publication');
    const publication = {
      id: publicationId,
      goalId,
      capabilityId,
      previousStatus,
      nextStatus,
      summary,
      nextMilestone,
      evidence,
      actor,
      createdAt: nowIso(),
    };
    const publicationPath = path.join(
      this.repoRoot,
      'docs',
      'operations',
      'parity-ops-publications',
      `${verificationDate}-${publicationId}.md`,
    );
    const publicationMarkdown = this.renderPublication(publication, goal, gate);
    let maturityContent = fs.readFileSync(maturityPath, 'utf8');
    maturityContent = replaceFrontmatterField(maturityContent, 'last_verified', verificationDate);
    const evidenceSummary = evidence.length
      ? `${summary} Evidence: ${evidence.slice(0, 3).map((entry) => `\`${entry.path}\``).join(', ')}.`
      : summary;
    const blockerSummary = Array.isArray(capability.blockers) && capability.blockers.length
      ? `${nextMilestone} Remaining tracked contract: ${capability.blockers.map((blocker) => blocker.title).join('; ')}.`
      : nextMilestone;
    const tableRow = `| ${capability.name} | \`${catalog.statusScale[nextStatus].label}\` | ${evidenceSummary.replaceAll('|', '\\|')} | ${blockerSummary.replaceAll('|', '\\|')} |`;
    const tableRowPattern = new RegExp(`^\\| ${capability.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\|.*$`, 'm');
    if (!tableRowPattern.test(maturityContent)) {
      throw new Error(`product maturity table row not found for capability: ${capability.name}`);
    }
    maturityContent = maturityContent.replace(tableRowPattern, tableRow);
    const publicationSection = `\n\n## Parity Ops Publications\n\nLatest gated assessment publication:\n\n- ${verificationDate}: [${goal.title}](../operations/parity-ops-publications/${path.basename(publicationPath)}) updated \`${capabilityId}\` from \`${previousStatus}\` to \`${nextStatus}\`.\n`;
    if (maturityContent.includes('\n## Parity Ops Publications\n')) {
      maturityContent = maturityContent.replace(
        /\n## Parity Ops Publications\n[\s\S]*$/,
        publicationSection,
      );
    } else {
      maturityContent = `${maturityContent.trimEnd()}${publicationSection}`;
    }
    const fileWrites = prepareAtomicFileWrites([
      { filePath: catalogPath, content: `${JSON.stringify(catalog, null, 2)}\n` },
      { filePath: publicationPath, content: publicationMarkdown },
      { filePath: maturityPath, content: maturityContent },
    ]);
    try {
      runInTransaction(this.database, () => {
        fileWrites.apply();
        this.database.prepare(`
          INSERT INTO publications (
            id, goal_id, capability_id, previous_status, next_status, summary,
            next_milestone, evidence_json, actor, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          publicationId,
          goalId,
          capabilityId,
          previousStatus,
          nextStatus,
          summary,
          nextMilestone,
          stringifyJson(evidence),
          actor,
          publication.createdAt,
        );
        this.database.prepare(`
          UPDATE goals
          SET status = 'completed', completed_at = ?, updated_at = ?
          WHERE id = ?
        `).run(publication.createdAt, publication.createdAt, goalId);
      });
    } catch (error) {
      fileWrites.rollback();
      throw new Error(`assessment publication rolled back: ${error.message}`);
    }
    fileWrites.commit();
    this.recordEvent({
      goalId,
      type: 'assessment.published',
      message: `Product maturity updated for ${capabilityId}: ${previousStatus} → ${nextStatus}.`,
      payload: { publicationId, capabilityId, previousStatus, nextStatus, publicationPath: path.relative(this.repoRoot, publicationPath) },
    });
    this.writeProgressReport();
    return {
      published: true,
      gate,
      publication,
      paths: {
        catalog: path.relative(this.repoRoot, catalogPath),
        maturity: path.relative(this.repoRoot, maturityPath),
        publication: path.relative(this.repoRoot, publicationPath),
        progress: path.relative(this.repoRoot, this.reportPath),
      },
    };
  }

  buildPublicationEvidence(goal) {
    const unique = new Map();
    goal.tasks.forEach((task) => {
      task.evidence.forEach((entry) => {
        if (!entry.path || /^https?:\/\//.test(entry.path)) return;
        const key = `${entry.kind}:${entry.path}`;
        if (!unique.has(key)) {
          unique.set(key, {
            label: `${task.title} · ${entry.kind.replaceAll('_', ' ')}`,
            path: entry.path,
          });
        }
      });
      task.owner_paths.forEach((ownerPath) => {
        const key = `owner:${ownerPath}`;
        if (!unique.has(key)) unique.set(key, { label: `${task.title} · owner`, path: ownerPath });
      });
    });
    return Array.from(unique.values()).slice(0, 12);
  }

  renderPublication(publication, goal, gate) {
    const taskRows = goal.tasks.map((task) =>
      `| ${task.title.replaceAll('|', '\\|')} | ${task.status} | ${task.progress}% | ${task.parity_gap}% | ${task.evidence_gap}% |`,
    ).join('\n');
    const evidenceRows = publication.evidence.map((entry) => `- \`${entry.path}\` — ${entry.label}`).join('\n');
    return `---
id: parity-ops-publication-${publication.id}
type: evidence
surface: ${publication.capabilityId}
status: published
last_verified: ${publication.createdAt.slice(0, 10)}
---

# ${goal.title}

This assessment publication was generated by the local-only Parity Ops gate.

## Change

- Capability: \`${publication.capabilityId}\`
- Previous status: \`${publication.previousStatus}\`
- New status: \`${publication.nextStatus}\`
- Actor: ${publication.actor}
- Published: ${publication.createdAt}

## Summary

${publication.summary}

## Next Milestone

${publication.nextMilestone}

## Completion Gate

- Goal progress: ${gate.goalProgress}%
- Goal parity gap: ${gate.parityGap}%
- Goal evidence gap: ${gate.evidenceGap}%
- Completed tasks: ${gate.doneTaskCount}/${gate.taskCount}

| Task | Status | Progress | Parity gap | Evidence gap |
| --- | --- | ---: | ---: | ---: |
${taskRows}

## Evidence

${evidenceRows || '- No file evidence was recorded.'}
`;
  }

  getDashboard() {
    const goals = this.listGoals({ includeTasks: true });
    const agents = this.listAgents();
    const handoffs = this.listHandoffs();
    const clients = this.listClients();
    const directives = this.listAgentDirectives();
    const decisions = this.listDecisionRequests();
    const catalogPath = path.join(this.repoRoot, 'apps', 'admin_app', 'product-maturity.json');
    let capabilities = [];
    try {
      const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      capabilities = (catalog.capabilities || []).map((capability) => ({
        id: capability.id,
        name: capability.name,
        status: capability.status,
        confidence: capability.confidence,
        summary: capability.summary,
        nextMilestone: capability.nextMilestone,
      }));
    } catch {
      capabilities = [];
    }
    const events = this.database.prepare(`
      SELECT * FROM events
      ORDER BY id DESC
      LIMIT ?
    `).all(EVENT_LIMIT).map((row) => ({
      ...row,
      payload: parseJson(row.payload_json, {}),
    }));
    const taskRows = goals.flatMap((goal) => goal.tasks);
    const activeTasks = taskRows.filter((task) => ACTIVE_TASK_STATUSES.has(task.status) || task.status === 'review');
    const doneTasks = taskRows.filter((task) => task.status === 'done');
    const overallProgress = taskRows.length
      ? Math.round(taskRows.reduce((sum, task) => sum + task.progress, 0) / taskRows.length)
      : 0;
    const parityGap = taskRows.length
      ? Math.round((taskRows.reduce((sum, task) => sum + task.parity_gap, 0) / taskRows.length) * 10) / 10
      : 100;
    const evidenceGap = taskRows.length
      ? Math.round((taskRows.reduce((sum, task) => sum + task.evidence_gap, 0) / taskRows.length) * 10) / 10
      : 100;
    return {
      eventCursor: this.getEventCursor(),
      service: {
        version: '0.6.0',
        mode: 'local-staging',
        localOnly: true,
        repoRoot: this.repoRoot,
        databasePath: this.databasePath,
        reportPath: path.relative(this.repoRoot, this.reportPath),
        updatedAt: nowIso(),
      },
      summary: {
        goals: goals.length,
        activeGoals: goals.filter((goal) => goal.status === 'active').length,
        tasks: taskRows.length,
        activeTasks: activeTasks.length,
        completedTasks: doneTasks.length,
        progress: overallProgress,
        parityGap,
        evidenceGap,
        activeAgents: agents.filter((agent) => ['active', 'waiting', 'blocked'].includes(agent.status)).length,
        queuedHandoffs: handoffs.filter((handoff) => handoff.effective_status === 'queued').length,
        connectedMcpClients: clients.filter((client) =>
          client.kind === 'mcp' && client.effective_status === 'connected').length,
        pendingDirectives: directives.filter((directive) => directive.status === 'pending').length,
        pendingDecisions: decisions.filter((decision) => decision.status === 'pending').length,
        publishReadyGoals: goals.filter((goal) => this.evaluateGoalGate(goal.id).canPublish).length,
      },
      goals,
      capabilities,
      agents,
      handoffs,
      clients,
      directives,
      decisions,
      events,
    };
  }

  listGoals(options = {}) {
    const rows = this.database.prepare(`
      SELECT * FROM goals
      ORDER BY
        CASE priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 ELSE 3 END,
        CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END,
        updated_at DESC
    `).all();
    return rows.map((row) => options.includeTasks === false ? this.mapGoal(row) : this.getGoal(row.id));
  }

  getGoal(goalId) {
    const row = this.requireGoal(goalId);
    const goal = this.mapGoal(row);
    const tasks = this.database.prepare(`
      SELECT id FROM tasks WHERE goal_id = ? ORDER BY position, created_at
    `).all(goal.id).map((entry) => this.getTask(entry.id));
    const progress = tasks.length
      ? Math.round(tasks.reduce((sum, task) => sum + task.progress, 0) / tasks.length)
      : 0;
    const parityGap = tasks.length
      ? Math.round((tasks.reduce((sum, task) => sum + task.parity_gap, 0) / tasks.length) * 10) / 10
      : 100;
    const evidenceGap = tasks.length
      ? Math.round((tasks.reduce((sum, task) => sum + task.evidence_gap, 0) / tasks.length) * 10) / 10
      : 100;
    return {
      ...goal,
      tasks,
      progress,
      parity_gap: parityGap,
      evidence_gap: evidenceGap,
      gate: this.evaluateGoalGateShallow(goal, tasks),
    };
  }

  evaluateGoalGateShallow(goal, tasks) {
    const failures = [];
    if (!goal.capability_id) failures.push('goal must map to a product-maturity capability');
    if (!tasks.length) failures.push('goal must contain at least one task');
    tasks.forEach((task) => {
      if (task.status !== 'done') failures.push(`task is not done: ${task.title}`);
      task.gate.failures.forEach((failure) => failures.push(`${task.title}: ${failure}`));
    });
    const activeAgents = this.listAgents({ goalId: goal.id, activeOnly: true });
    if (activeAgents.length) failures.push(`${activeAgents.length} agent session(s) are still active`);
    return {
      canPublish: failures.length === 0,
      failures: Array.from(new Set(failures)),
    };
  }

  getTask(taskId) {
    const row = this.requireTask(taskId);
    const todos = this.database.prepare(`
      SELECT * FROM todos WHERE task_id = ? ORDER BY position, created_at
    `).all(taskId).map((todo) => this.mapTodo(todo));
    const evidence = this.database.prepare(`
      SELECT * FROM evidence WHERE task_id = ? ORDER BY created_at DESC
    `).all(taskId);
    const validations = this.database.prepare(`
      SELECT * FROM validations WHERE task_id = ? ORDER BY created_at DESC
    `).all(taskId);
    const task = {
      ...this.mapTask(row),
      todos,
      evidence,
      validations,
    };
    task.gate = this.evaluateTaskGateFromTask(task);
    return task;
  }

  evaluateTaskGateFromTask(task) {
    const failures = [];
    if (!task.todos.length) failures.push('at least one todo is required');
    if (task.todos.some((todo) => !todo.done)) failures.push('all todos must be complete');
    if (task.parity_gap !== 0) failures.push('parity gap must be zero');
    if (task.evidence_gap !== 0) failures.push('evidence gap must be zero');
    if (!task.acceptance.trim()) failures.push('acceptance criteria are required');
    if (!task.result_summary.trim()) failures.push('a result summary is required');
    if (!task.owner_paths.length) failures.push('at least one owner path is required');
    ['live_reference', 'local_after'].forEach((kind) => {
      if (!task.evidence.some((entry) => entry.kind === kind && entry.path)) {
        failures.push(`${kind.replace('_', ' ')} evidence is required`);
      }
    });
    task.evidence.filter((entry) => entry.path && !/^https?:\/\//.test(entry.path)).forEach((entry) => {
      if (!fs.existsSync(path.join(this.repoRoot, entry.path))) {
        failures.push(`evidence path does not exist: ${entry.path}`);
      }
    });
    task.owner_paths.forEach((ownerPath) => {
      if (!fs.existsSync(path.join(this.repoRoot, ownerPath))) {
        failures.push(`owner path does not exist: ${ownerPath}`);
      }
    });
    const latestValidationByCommand = new Map();
    task.validations.forEach((validation) => {
      if (!latestValidationByCommand.has(validation.command)) latestValidationByCommand.set(validation.command, validation);
    });
    task.validation_commands.forEach((command) => {
      const validation = latestValidationByCommand.get(command);
      if (!validation) failures.push(`validation not recorded: ${command}`);
      else if (validation.status !== 'passing') failures.push(`validation is not passing: ${command}`);
      else if (validation.exit_code != null && Number(validation.exit_code) !== 0) {
        failures.push(`validation has a non-zero exit code: ${command}`);
      }
    });
    if (!task.validation_commands.length) failures.push('at least one validation command is required');
    return {
      canComplete: failures.length === 0,
      failures,
    };
  }

  listAgents(options = {}) {
    const conditions = [];
    const values = [];
    if (options.goalId) {
      conditions.push('goal_id = ?');
      values.push(options.goalId);
    }
    if (options.taskId) {
      conditions.push('task_id = ?');
      values.push(options.taskId);
    }
    if (options.activeOnly) {
      conditions.push("status IN ('active', 'waiting', 'blocked')");
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    return this.database.prepare(`
      SELECT * FROM agents
      ${where}
      ORDER BY
        CASE status WHEN 'active' THEN 0 WHEN 'blocked' THEN 1 WHEN 'waiting' THEN 2 ELSE 3 END,
        updated_at DESC
    `).all(...values);
  }

  listHandoffs(options = {}) {
    const conditions = [];
    const values = [];
    if (options.goalId) {
      conditions.push('goal_id = ?');
      values.push(options.goalId);
    }
    if (options.taskId) {
      conditions.push('task_id = ?');
      values.push(options.taskId);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = options.limit == null ? HANDOFF_LIMIT : nonNegativeInteger(options.limit, 'handoff limit');
    return this.database.prepare(`
      SELECT * FROM handoffs
      ${where}
      ORDER BY requested_at DESC
      LIMIT ?
    `).all(...values, limit).map((row) => this.mapHandoff(row));
  }

  getHandoff(handoffId) {
    return this.mapHandoff(this.requireHandoff(handoffId));
  }

  listAgentDirectives(options = {}) {
    const conditions = [];
    const values = [];
    if (options.agentId) {
      conditions.push('agent_id = ?');
      values.push(options.agentId);
    }
    if (options.goalId) {
      conditions.push('goal_id = ?');
      values.push(options.goalId);
    }
    if (options.taskId) {
      conditions.push('task_id = ?');
      values.push(options.taskId);
    }
    if (options.status) {
      const status = String(options.status);
      if (!AGENT_DIRECTIVE_STATUSES.has(status)) throw new Error('invalid agent directive status.');
      conditions.push('status = ?');
      values.push(status);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = options.limit == null
      ? AGENT_CONTROL_LIMIT
      : nonNegativeInteger(options.limit, 'directive limit');
    return this.database.prepare(`
      SELECT * FROM agent_directives
      ${where}
      ORDER BY created_at DESC
      LIMIT ?
    `).all(...values, limit).map((row) => this.mapAgentDirective(row));
  }

  getAgentDirective(directiveId) {
    return this.mapAgentDirective(this.requireAgentDirective(directiveId));
  }

  listDecisionRequests(options = {}) {
    const conditions = [];
    const values = [];
    if (options.agentId) {
      conditions.push('agent_id = ?');
      values.push(options.agentId);
    }
    if (options.goalId) {
      conditions.push('goal_id = ?');
      values.push(options.goalId);
    }
    if (options.taskId) {
      conditions.push('task_id = ?');
      values.push(options.taskId);
    }
    if (options.status) {
      const status = String(options.status);
      if (!DECISION_STATUSES.has(status)) throw new Error('invalid decision status.');
      conditions.push('status = ?');
      values.push(status);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = options.limit == null
      ? AGENT_CONTROL_LIMIT
      : nonNegativeInteger(options.limit, 'decision limit');
    return this.database.prepare(`
      SELECT * FROM decision_requests
      ${where}
      ORDER BY created_at DESC
      LIMIT ?
    `).all(...values, limit).map((row) => this.mapDecisionRequest(row));
  }

  getDecisionRequest(decisionId) {
    return this.mapDecisionRequest(this.requireDecisionRequest(decisionId));
  }

  listClients() {
    return this.database.prepare(`
      SELECT * FROM runtime_clients
      ORDER BY updated_at DESC
      LIMIT 40
    `).all().map((row) => this.mapClient(row));
  }

  getClient(clientId) {
    return this.mapClient(this.requireClient(clientId));
  }

  getAgent(agentId) {
    return this.requireAgent(agentId);
  }

  getTodo(todoId) {
    return this.mapTodo(this.requireTodo(todoId));
  }

  requireGoal(goalId) {
    const id = cleanText(goalId, 'goal id', { maximum: 160 });
    const row = this.database.prepare('SELECT * FROM goals WHERE id = ?').get(id);
    if (!row) throw new Error(`goal not found: ${id}`);
    return row;
  }

  requireTask(taskId) {
    const id = cleanText(taskId, 'task id', { maximum: 160 });
    const row = this.database.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!row) throw new Error(`task not found: ${id}`);
    return row;
  }

  requireTodo(todoId) {
    const id = cleanText(todoId, 'todo id', { maximum: 160 });
    const row = this.database.prepare('SELECT * FROM todos WHERE id = ?').get(id);
    if (!row) throw new Error(`todo not found: ${id}`);
    return row;
  }

  requireAgent(agentId) {
    const id = cleanText(agentId, 'agent id', { maximum: 160 });
    const row = this.database.prepare('SELECT * FROM agents WHERE id = ?').get(id);
    if (!row) throw new Error(`agent not found: ${id}`);
    return row;
  }

  requireAgentDirective(directiveId) {
    const id = cleanText(directiveId, 'directive id', { maximum: 160 });
    const row = this.database.prepare('SELECT * FROM agent_directives WHERE id = ?').get(id);
    if (!row) throw new Error(`agent directive not found: ${id}`);
    return row;
  }

  requireDecisionRequest(decisionId) {
    const id = cleanText(decisionId, 'decision id', { maximum: 160 });
    const row = this.database.prepare('SELECT * FROM decision_requests WHERE id = ?').get(id);
    if (!row) throw new Error(`decision request not found: ${id}`);
    return row;
  }

  requireHandoff(handoffId) {
    const id = cleanText(handoffId, 'handoff id', { maximum: 160 });
    const row = this.database.prepare('SELECT * FROM handoffs WHERE id = ?').get(id);
    if (!row) throw new Error(`handoff not found: ${id}`);
    return row;
  }

  requireClient(clientId) {
    const id = cleanText(clientId, 'client id', { maximum: 160 });
    const row = this.database.prepare('SELECT * FROM runtime_clients WHERE id = ?').get(id);
    if (!row) throw new Error(`runtime client not found: ${id}`);
    return row;
  }

  mapGoal(row) {
    return { ...row };
  }

  mapTask(row) {
    return {
      ...row,
      position: Number(row.position),
      progress: Number(row.progress),
      parity_gap: Number(row.parity_gap),
      evidence_gap: Number(row.evidence_gap),
      owner_paths: parseJson(row.owner_paths_json, []),
      validation_commands: parseJson(row.validation_commands_json, []),
    };
  }

  mapTodo(row) {
    return {
      ...row,
      done: asBoolean(row.done),
      position: Number(row.position),
    };
  }

  mapHandoff(row) {
    const expired = row.status === 'queued' && Date.parse(row.expires_at) <= Date.now();
    return {
      id: row.id,
      goal_id: row.goal_id,
      task_id: row.task_id,
      agent_id: row.agent_id,
      status: row.status,
      effective_status: expired ? 'expired' : row.status,
      source: row.source,
      requested_at: row.requested_at,
      expires_at: row.expires_at,
      opened_at: row.opened_at,
      claimed_at: row.claimed_at,
      cancelled_at: row.cancelled_at,
      launch_count: Number(row.launch_count || 0),
      prompt_version: Number(row.prompt_version || 1),
    };
  }

  mapAgentDirective(row) {
    return { ...row };
  }

  mapDecisionRequest(row) {
    return {
      ...row,
      options: parseJson(row.options_json, []),
      blocking: asBoolean(row.blocking),
    };
  }

  mapClient(row) {
    const stale = row.status === 'connected'
      && Date.now() - Date.parse(row.updated_at) > CLIENT_STALE_AFTER_MS;
    return {
      id: row.id,
      kind: row.kind,
      name: row.name,
      status: row.status,
      effective_status: stale ? 'stale' : row.status,
      pid: row.pid == null ? null : Number(row.pid),
      metadata: parseJson(row.metadata_json, {}),
      connected_at: row.connected_at,
      updated_at: row.updated_at,
      disconnected_at: row.disconnected_at,
    };
  }

  writeProgressReport() {
    const dashboard = this.getDashboard();
    const goalSections = dashboard.goals.map((goal) => {
      const taskRows = goal.tasks.length
        ? goal.tasks.map((task) =>
          `| ${task.title.replaceAll('|', '\\|')} | ${task.status} | ${task.progress}% | ${task.parity_gap}% | ${task.evidence_gap}% | ${task.gate.canComplete ? 'ready' : task.gate.failures[0] || 'not ready'} |`,
        ).join('\n')
        : '| No tasks | — | 0% | 100% | 100% | Add a task |';
      return `## ${goal.title}

- Goal ID: \`${goal.id}\`
- Status: \`${goal.status}\`
- Priority: \`${goal.priority}\`
- Product capability: ${goal.capability_id ? `\`${goal.capability_id}\`` : 'not mapped'}
- Progress: ${goal.progress}%
- Parity gap: ${goal.parity_gap}%
- Evidence gap: ${goal.evidence_gap}%
- Assessment publication: ${goal.gate.canPublish ? 'ready' : `blocked — ${goal.gate.failures[0] || 'unknown gate'}`}

| Task | Status | Progress | Parity gap | Evidence gap | Completion gate |
| --- | --- | ---: | ---: | ---: | --- |
${taskRows}
`;
    }).join('\n');
    const content = `---
id: operations-parity-ops-progress
type: generated-status
surface: Local parity operations
status: generated
last_verified: ${todayUtc()}
---

# Parity Ops Progress

> Generated by the localhost-only Parity Ops service. Do not edit this file by hand.

Updated: ${dashboard.service.updatedAt}

## Summary

| Metric | Value |
| --- | ---: |
| Goals | ${dashboard.summary.goals} |
| Active goals | ${dashboard.summary.activeGoals} |
| Tasks | ${dashboard.summary.tasks} |
| Completed tasks | ${dashboard.summary.completedTasks} |
| Overall progress | ${dashboard.summary.progress}% |
| Remaining parity gap | ${dashboard.summary.parityGap}% |
| Remaining evidence gap | ${dashboard.summary.evidenceGap}% |
| Active agents | ${dashboard.summary.activeAgents} |
| Publish-ready goals | ${dashboard.summary.publishReadyGoals} |

${goalSections || '## No Goals\n\nCreate a goal from the Parity Ops dashboard or MCP tools.\n'}
`;
    writeFileAtomic(this.reportPath, content);
    return path.relative(this.repoRoot, this.reportPath);
  }
}
