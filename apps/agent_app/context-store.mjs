import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const STATE_VERSION = 1;
const MAX_RECORDS = 100;
const MAX_COMMANDS = 100;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 120_000;
const VIEWER_IDLE_MS = 90_000;
const MiB = 1024 * 1024;
const MAX_RESULT_BYTES = 7 * MiB;
const MAX_COMMAND_BYTES = 64 * MiB;
const COMMAND_TYPES = new Set(['capture_evidence', 'apply_operations', 'read_design']);

function emptyState() {
  return {
    version: STATE_VERSION,
    updatedAt: 0,
    latestClientId: '',
    contexts: {},
    threads: {},
    writeReceipts: [],
  };
}

function cleanString(value, maxLength = 500) {
  return String(value || '').trim().slice(0, maxLength);
}

function cleanNode(value) {
  if (!value || typeof value !== 'object') return null;
  const id = identity(value.id ?? '', 'node id', 300, true);
  const name = cleanString(value.name, 500);
  const type = cleanString(value.type, 100);
  if (!id && !name && !type) return null;
  const node = { id, name, type };
  const finiteFields = ['x', 'y', 'width', 'height', 'opacity'];
  finiteFields.forEach((field) => {
    const numeric = Number(value[field]);
    if (Number.isFinite(numeric)) node[field] = numeric;
  });
  if (typeof value.visible === 'boolean') node.visible = value.visible;
  if (typeof value.text === 'string') node.text = value.text.slice(0, 20_000);
  if (typeof value.fill === 'string') node.fill = value.fill.slice(0, 200);
  return node;
}

function cleanPaint(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const paint = {
    type: cleanString(value.type, 80),
    color: cleanString(value.color, 200),
  };
  const opacity = Number(value.opacity);
  if (Number.isFinite(opacity)) paint.opacity = opacity;
  if (typeof value.visible === 'boolean') paint.visible = value.visible;
  if (value.blendMode) paint.blendMode = cleanString(value.blendMode, 80);
  return paint;
}

function cleanEffect(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const effect = {
    type: cleanString(value.type, 80),
    color: cleanString(value.color, 200),
  };
  ['radius', 'spread', 'offsetX', 'offsetY'].forEach((field) => {
    const numeric = Number(value[field]);
    if (Number.isFinite(numeric)) effect[field] = numeric;
  });
  if (typeof value.visible === 'boolean') effect.visible = value.visible;
  return effect;
}

function cleanSceneNode(value) {
  const node = cleanNode(value);
  if (!node) return null;
  if (typeof node.text === 'string') node.text = node.text.slice(0, 2_000);
  node.parentId = cleanString(value.parentId, 300);
  const stringFields = [
    'blendMode', 'layoutMode', 'layoutWrap', 'layoutSizingHorizontal',
    'layoutSizingVertical', 'primaryAxisSizingMode', 'counterAxisSizingMode',
    'layoutAlign', 'primaryAxisAlignItems', 'counterAxisAlignItems',
    'fontFamily', 'fontStyle', 'fontWeight',
    'textAlignHorizontal', 'textAlignVertical',
  ];
  stringFields.forEach((field) => {
    if (value[field] !== undefined && value[field] !== null) {
      node[field] = cleanString(value[field], 300);
    }
  });
  const numericFields = [
    'rotation', 'cornerRadius', 'strokeWidth', 'fontSize', 'lineHeight',
    'letterSpacing', 'layoutGrow', 'itemSpacing', 'counterAxisSpacing', 'paddingTop', 'paddingRight',
    'paddingBottom', 'paddingLeft',
  ];
  numericFields.forEach((field) => {
    const numeric = Number(value[field]);
    if (Number.isFinite(numeric)) node[field] = numeric;
  });
  ['locked', 'clipsContent'].forEach((field) => {
    if (typeof value[field] === 'boolean') node[field] = value[field];
  });
  node.children = Array.isArray(value.children)
    ? value.children.map((id) => cleanString(id, 300)).filter(Boolean).slice(0, 80)
    : [];
  node.fills = Array.isArray(value.fills) ? value.fills.map(cleanPaint).filter(Boolean).slice(0, 8) : [];
  node.strokes = Array.isArray(value.strokes) ? value.strokes.map(cleanPaint).filter(Boolean).slice(0, 8) : [];
  node.effects = Array.isArray(value.effects) ? value.effects.map(cleanEffect).filter(Boolean).slice(0, 8) : [];
  return node;
}

function cleanFrequencyRows(value, limit = 6) {
  return Array.isArray(value)
    ? value.slice(0, limit).map((row) => ({
        value: cleanString(row?.value, 300),
        count: Math.max(Math.min(Math.trunc(Number(row?.count) || 0), 10_000), 0),
      })).filter((row) => row.value)
    : [];
}

function cleanFileEvidence(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.pages)) return null;
  const pages = value.pages.slice(0, 16).map((page) => {
    if (!page || typeof page !== 'object') return null;
    const signals = page.signals && typeof page.signals === 'object' ? page.signals : {};
    return {
      id: cleanString(page.id, 300),
      name: cleanString(page.name, 300),
      current: page.current === true,
      nodeCount: Math.max(Math.min(Math.trunc(Number(page.nodeCount) || 0), 100_000), 0),
      topLevel: Array.isArray(page.topLevel) ? page.topLevel.slice(0, 8).map((node) => ({
        id: cleanString(node?.id, 300),
        name: cleanString(node?.name, 300),
        type: cleanString(node?.type, 80),
        width: Math.max(Number(node?.width) || 0, 0),
        height: Math.max(Number(node?.height) || 0, 0),
        layoutMode: cleanString(node?.layoutMode, 80),
      })).filter((node) => node.id || node.name) : [],
      signals: {
        colors: cleanFrequencyRows(signals.colors, 6),
        fonts: cleanFrequencyRows(signals.fonts, 4),
        cornerRadii: cleanFrequencyRows(signals.cornerRadii, 5),
        spacing: cleanFrequencyRows(signals.spacing, 6),
        textSamples: Array.isArray(signals.textSamples)
          ? signals.textSamples.map((sample) => cleanString(sample, 240)).filter(Boolean).slice(0, 5)
          : [],
      },
    };
  }).filter(Boolean);
  return {
    currentPageId: cleanString(value.currentPageId, 300),
    pageCount: Math.max(Math.min(Math.trunc(Number(value.pageCount) || pages.length), 10_000), pages.length),
    pages,
  };
}

export function normalizeAgentContext(value) {
  const context = value && typeof value === 'object' ? value : {};
  const normalized = {
    file: identity(context.file ?? '', 'file', 1_000, true),
    page: cleanNode(context.page),
    selection: cleanNode(context.selection),
    scene: Array.isArray(context.scene)
      ? context.scene.slice(0, 180).map(cleanSceneNode).filter(Boolean)
      : [],
  };
  if (context.fileId) normalized.fileId = identity(context.fileId, 'fileId', 300);
  if (context.revision) normalized.revision = identity(context.revision, 'revision', 300);
  if (context.sceneTruncated === true || (Array.isArray(context.scene) && context.scene.length > 180)) {
    normalized.sceneTruncated = true;
  }
  const fileEvidence = cleanFileEvidence(context.fileEvidence);
  if (fileEvidence) normalized.fileEvidence = fileEvidence;
  return normalized;
}

function trimNewest(records) {
  return Object.fromEntries(
    Object.entries(records)
      .sort(([, left], [, right]) => Number(right?.updatedAt || 0) - Number(left?.updatedAt || 0))
      .slice(0, MAX_RECORDS),
  );
}

function problem(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

// An id must never silently alias another client or document after truncation.
function identity(value, field, limit = 200, allowEmpty = false) {
  if (typeof value !== 'string' || value.length > limit || (!allowEmpty && !value.trim())) {
    throw problem(400, `Invalid ${field}. Expected a string of at most ${limit} characters.`);
  }
  return value.trim();
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function jsonSize(value, limit, label) {
  let size;
  try {
    size = Buffer.byteLength(JSON.stringify(value));
  } catch {
    throw problem(400, `${label} must be JSON serializable.`);
  }
  if (size > limit) throw problem(413, `${label} is too large.`);
  return size;
}

function metadata(node) {
  if (!node) return null;
  const { id, name, type } = node;
  return { id, name, type };
}

function contextIdentity(context) {
  return {
    file: context.file,
    ...(context.fileId ? { fileId: context.fileId } : {}),
    pageId: context.page?.id || '',
    selectionId: context.selection?.id || '',
    ...(context.revision ? { revision: context.revision } : {}),
  };
}

function checkExpected(context, expected) {
  if (!context) return 'Viewer context is no longer available.';
  const current = contextIdentity(context);
  for (const key of ['file', 'fileId', 'pageId', 'selectionId', 'revision']) {
    if (Object.hasOwn(expected, key) && expected[key] !== (current[key] ?? '')) {
      return `Figmig ${key} changed. Read the viewer context again.`;
    }
  }
  return '';
}

function failed(command, message, now) {
  const unknown = command.type === 'apply_operations' && command.status === 'running';
  command.status = 'failed';
  command.updatedAt = now;
  command.error = unknown
    ? `${message} The write outcome is unknown. Inspect the canvas before retrying.`
    : message;
  command.outcomeUnknown = unknown;
  command.result = null;
}

function terminal(command) {
  return command.status === 'complete' || command.status === 'failed';
}

export class AgentContextStore {
  constructor(filePath) {
    this.filePath = path.resolve(filePath);
    this.state = emptyState();
    this.loading = null;
    this.writeQueue = Promise.resolve();
    this.commands = new Map();
    this.commandSizes = new Map();
    this.lastSeen = new Map();
  }

  async load() {
    // All callers wait for the same read. A concurrent first POST must not
    // overwrite persisted threads with the initial empty state.
    this.loading ??= this.readState();
    await this.loading;
    return this.state;
  }

  async readState() {
    let source;
    try {
      source = await fs.readFile(this.filePath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    let parsed;
    try {
      parsed = JSON.parse(source);
    } catch {
      throw new Error('Unreadable Figmig agent state. Preserving the original file.');
    }
    if (parsed?.version !== STATE_VERSION || !isRecord(parsed.contexts) || !isRecord(parsed.threads)
      || (parsed.writeReceipts !== undefined && !Array.isArray(parsed.writeReceipts))) {
      throw new Error('Unsupported or invalid Figmig agent state file. Preserving the original file.');
    }
    this.state = { ...emptyState(), ...parsed };
  }

  async serialize(operation) {
    await this.load();
    const pending = this.writeQueue.then(operation);
    // A transient filesystem error belongs to this caller only.
    this.writeQueue = pending.catch(() => {});
    return pending;
  }

  async persist(next) {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporaryPath, JSON.stringify(next, null, 2) + '\n', {
        encoding: 'utf8', mode: 0o600, flag: 'wx',
      });
      await fs.rename(temporaryPath, this.filePath);
      this.state = next;
    } catch (error) {
      await fs.rm(temporaryPath, { force: true }).catch(() => {});
      throw error;
    }
  }

  async setContext(clientId, context) {
    const id = identity(clientId, 'clientId');
    if (!isRecord(context)) throw problem(400, 'A viewer context object is required.');
    jsonSize(context, 2 * MiB, 'Viewer context');
    const normalized = normalizeAgentContext(context);
    return this.serialize(async () => {
      const updatedAt = Math.max(Date.now(), this.state.updatedAt + 1);
      const record = { clientId: id, updatedAt, context: normalized };
      const contexts = trimNewest({ ...this.state.contexts, [id]: record });
      await this.persist({ ...this.state, latestClientId: id, updatedAt, contexts });
      for (const key of this.lastSeen.keys()) {
        if (!Object.hasOwn(contexts, key)) this.lastSeen.delete(key);
      }
      this.lastSeen.set(id, Date.now());
      this.sweep();
      return record;
    });
  }

  active(id, now = Date.now()) {
    return Object.hasOwn(this.state.contexts, id)
      && this.lastSeen.has(id) && now - this.lastSeen.get(id) < VIEWER_IDLE_MS;
  }

  async listContexts() {
    await this.load();
    const now = Date.now();
    return Object.values(this.state.contexts)
      .filter(record => this.active(record.clientId, now))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ clientId, updatedAt, context }) => ({
        clientId, updatedAt, lastSeenAt: this.lastSeen.get(clientId),
        file: context.file,
        ...(context.fileId ? { fileId: context.fileId } : {}),
        page: metadata(context.page),
        selection: metadata(context.selection),
      }));
  }

  async getContext(clientId = '') {
    await this.load();
    const id = clientId === '' ? (await this.listContexts())[0]?.clientId || this.state.latestClientId
      : identity(clientId, 'clientId');
    if (!id || !Object.hasOwn(this.state.contexts, id)) return null;
    return { ...this.state.contexts[id], active: this.active(id), lastSeenAt: this.lastSeen.get(id) || 0 };
  }

  async setThread(clientThreadId, codexThreadId) {
    const clientId = identity(clientThreadId, 'clientThreadId');
    const codexId = identity(codexThreadId, 'codexThreadId', 300);
    return this.serialize(async () => {
      const updatedAt = Math.max(Date.now(), this.state.updatedAt + 1);
      const record = { clientThreadId: clientId, codexThreadId: codexId, updatedAt };
      const threads = trimNewest({ ...this.state.threads, [clientId]: record });
      await this.persist({ ...this.state, updatedAt, threads });
      return record;
    });
  }

  async getThread(clientThreadId) {
    await this.load();
    const id = identity(clientThreadId, 'clientThreadId');
    return Object.hasOwn(this.state.threads, id) ? this.state.threads[id] : null;
  }

  sweep(now = Date.now()) {
    for (const command of this.commands.values()) {
      if (terminal(command)) {
        if (now - command.updatedAt >= MAX_TIMEOUT_MS) this.remove(command);
        continue;
      }
      if (now >= command.expiresAt) {
        failed(command, command.status === 'pending'
          ? 'Command expired before dispatch. Nothing was executed.'
          : 'Command timed out after dispatch.', now);
      } else if (command.status === 'pending') {
        const mismatch = checkExpected(this.state.contexts[command.clientId]?.context, command.expectedContext);
        if (mismatch) failed(command, mismatch, now);
      }
    }
  }

  remove(command) {
    this.commands.delete(command.id);
    this.commandSizes.delete(command.id);
  }

  reserveSpace(bytes, count) {
    let size = Array.from(this.commandSizes.values()).reduce((sum, n) => sum + n, 0);
    const completed = [...this.commands.values()].filter(terminal).sort((a, b) => a.updatedAt - b.updatedAt);
    while (this.commands.size + count > MAX_COMMANDS || size + bytes > MAX_COMMAND_BYTES) {
      const oldest = completed.shift();
      if (!oldest) throw problem(429, 'Figmig command queue is full. Wait for in-flight commands to finish.');
      size -= this.commandSizes.get(oldest.id);
      this.remove(oldest);
    }
  }

  async enqueueCommand({ clientId, type, payload = {}, expectedContext = {}, timeoutMs = DEFAULT_TIMEOUT_MS, requestId } = {}) {
    const id = identity(clientId, 'clientId');
    if (!COMMAND_TYPES.has(type)) throw problem(400, 'Unsupported Figmig command type.');
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw problem(400, 'timeoutMs must be a positive integer.');
    if (!isRecord(payload) || !isRecord(expectedContext)) throw problem(400, 'Invalid command payload or expectedContext.');
    if (requestId !== undefined) requestId = identity(requestId, 'requestId');
    if (type === 'apply_operations'
      && (!Array.isArray(payload.actions) || !payload.actions.length || payload.actions.length > 96)) {
      throw problem(400, 'apply_operations requires between 1 and 96 actions.');
    }
    const bytes = jsonSize(payload, MiB, 'Command payload');
    jsonSize(expectedContext, 128 * 1024, 'Expected context');
    const createdAt = Date.now();
    const expiresAt = createdAt + Math.min(timeoutMs, MAX_TIMEOUT_MS);
    return this.serialize(async () => {
      this.sweep();
      if (requestId) {
        const prior = this.findRequest(id, requestId);
        if (prior) {
          const conflict = prior.type !== type || (prior.payload && (
            !isDeepStrictEqual(payload, prior.payload)
            || ['file', 'fileId', 'pageId', 'selectionId'].some(key =>
              Object.hasOwn(expectedContext, key) && expectedContext[key] !== prior.expectedContext[key])
          ));
          if (conflict) throw problem(409, `requestId is already in use for command ${prior.id}.`);
          return structuredClone(prior);
        }
      }
      if (!this.active(id)) throw problem(409, 'No active Figmig viewer is available. Publish a fresh context.');
      const current = this.state.contexts[id].context;
      const mismatch = checkExpected(current, expectedContext);
      if (mismatch) throw problem(409, mismatch);
      if (type === 'apply_operations' && (!current.selection?.id || payload.createOnEmptyPage === true)) {
        const required = contextIdentity(current);
        if (payload.createOnEmptyPage !== true || current.selection || current.scene.length
          || !current.page?.id || !current.fileId || !current.revision
          || payload.actions[0]?.type !== 'create_node' || payload.actions[0].parentId !== current.page.id
          || !Object.keys(required).every(key => expectedContext[key] === required[key])) {
          throw problem(409, 'Empty-page creation requires an explicit matching file, page, revision and empty selection.');
        }
      }
      const command = {
        id: `command-${randomUUID()}`, clientId: id, type, requestId,
        payload: structuredClone(payload),
        expectedContext: {
          ...contextIdentity(current),
          ...(Number.isSafeInteger(expectedContext.contextUpdatedAt) ? { contextUpdatedAt: expectedContext.contextUpdatedAt } : {}),
        },
        status: 'pending', createdAt, expiresAt, updatedAt: createdAt, leaseAt: 0, result: null, error: '',
      };
      this.reserveSpace(bytes, 1);
      if (type === 'apply_operations') {
        // Record only identifiers before dispatch. Never persist operations,
        // screenshots or a replayable queue. Lost replies must not cause a retry.
        const receipt = { id: command.id, clientId: id, requestId, type, createdAt, expiresAt };
        const writeReceipts = [receipt, ...this.state.writeReceipts].slice(0, MAX_COMMANDS);
        await this.persist({ ...this.state, writeReceipts });
      }
      this.commands.set(command.id, command);
      this.commandSizes.set(command.id, bytes);
      this.sweep();
      return structuredClone(command);
    });
  }

  async poll(clientId) {
    await this.load();
    const id = identity(clientId, 'clientId');
    const now = Date.now();
    this.sweep(now);
    if (!this.active(id, now)) return { command: null, contextRequired: true };
    this.lastSeen.set(id, now);
    // A claim is at most once, even when the response is lost. No lease-based
    // redelivery of an operation that may already have changed the canvas.
    let next;
    for (const record of this.commands.values()) {
      if (record.clientId !== id) continue;
      if (record.status === 'running') return { command: null };
      if (!next && record.status === 'pending') next = record;
    }
    if (!next) return { command: null };
    next.status = 'running';
    next.leaseAt = next.updatedAt = now;
    return { command: structuredClone(next) };
  }

  async takeNextCommand(clientId) {
    return (await this.poll(clientId)).command;
  }

  ownedCommand(commandId, clientId) {
    const id = identity(commandId, 'commandId', 300);
    const owner = identity(clientId, 'clientId');
    this.sweep();
    const command = this.commands.get(id);
    if (!command) throw problem(404, 'Figmig command was not found.');
    if (command.clientId !== owner) throw problem(409, 'Figmig command belongs to another viewer.');
    return command;
  }

  async cancelCommand(commandId, clientId) {
    await this.load();
    const command = this.ownedCommand(commandId, clientId);
    if (!terminal(command)) failed(command, command.status === 'pending'
      ? 'Command cancelled before dispatch. Nothing was executed.'
      : 'Command cancelled after dispatch.', Date.now());
    return structuredClone(command);
  }

  async completeCommand(commandId, { clientId, result = null, error = '' } = {}) {
    await this.load();
    const command = this.ownedCommand(commandId, clientId);
    if (command.status !== 'running') {
      if (command.leaseAt && !command.outcomeUnknown && terminal(command)
        && command.error === cleanString(error, 2_000) && isDeepStrictEqual(command.result, result)) {
        return structuredClone(command);
      }
      throw problem(409, command.error || 'Figmig command is not running.');
    }
    const message = cleanString(error, 2_000);
    if (!message) {
      try {
        const bytes = jsonSize(result, MAX_RESULT_BYTES, 'Command result');
        this.reserveSpace(bytes, 0);
        this.commandSizes.set(command.id, this.commandSizes.get(command.id) + bytes);
      } catch (failure) {
        failed(command, failure.message, Date.now());
        throw failure;
      }
    }
    command.updatedAt = Date.now();
    command.error = message;
    command.status = message ? 'failed' : 'complete';
    command.result = message ? null : structuredClone(result);
    return structuredClone(command);
  }

  receiptStatus(receipt) {
    if (!receipt) return null;
    return {
      ...receipt, status: 'failed', outcomeUnknown: true, result: null,
      error: 'The write result is no longer available. Its outcome is unknown. Inspect the canvas before retrying.',
    };
  }

  findRequest(clientId, requestId) {
    const matches = record => record.clientId === clientId && record.requestId === requestId;
    return [...this.commands.values()].find(matches) || this.receiptStatus(this.state.writeReceipts.find(matches));
  }

  async getCommandByRequest(clientId, requestId) {
    await this.load();
    this.sweep();
    return structuredClone(this.findRequest(identity(clientId, 'clientId'), identity(requestId, 'requestId')));
  }

  async getCommand(commandId) {
    await this.load();
    this.sweep();
    const id = identity(commandId, 'commandId', 300);
    return structuredClone(this.commands.get(id) || this.receiptStatus(this.state.writeReceipts.find(r => r.id === id)));
  }
}
