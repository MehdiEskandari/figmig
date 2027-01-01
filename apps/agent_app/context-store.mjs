import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const STATE_VERSION = 1;
const MAX_RECORDS = 100;
const MAX_COMMANDS = 100;
const COMMAND_LEASE_MS = 15_000;
const COMMAND_TYPES = new Set(['capture_evidence', 'apply_operations']);

function emptyState() {
  return {
    version: STATE_VERSION,
    updatedAt: 0,
    latestClientId: '',
    contexts: {},
    threads: {},
  };
}

function cleanString(value, maxLength = 500) {
  return String(value || '').trim().slice(0, maxLength);
}

function cleanNode(value) {
  if (!value || typeof value !== 'object') return null;
  const id = cleanString(value.id, 300);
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
    file: cleanString(context.file, 1_000),
    page: cleanNode(context.page),
    selection: cleanNode(context.selection),
    scene: Array.isArray(context.scene)
      ? context.scene.map(cleanSceneNode).filter(Boolean).slice(0, 180)
      : [],
  };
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

function cleanJsonValue(value, maxBytes = 7 * 1024 * 1024) {
  let serialized;
  try {
    serialized = JSON.stringify(value ?? null);
  } catch {
    throw Object.assign(new Error('Command data must be JSON serializable.'), { statusCode: 400 });
  }
  if (Buffer.byteLength(serialized) > maxBytes) {
    throw Object.assign(new Error('Command data is too large.'), { statusCode: 413 });
  }
  return JSON.parse(serialized);
}

export class AgentContextStore {
  constructor(filePath) {
    this.filePath = path.resolve(filePath);
    this.state = emptyState();
    this.loaded = false;
    this.writeQueue = Promise.resolve();
    this.commands = new Map();
  }

  async load() {
    if (this.loaded) return this.state;
    this.loaded = true;
    try {
      const parsed = JSON.parse(await fs.readFile(this.filePath, 'utf8'));
      if (parsed?.version === STATE_VERSION) {
        this.state = {
          ...emptyState(),
          ...parsed,
          contexts: parsed.contexts && typeof parsed.contexts === 'object' ? parsed.contexts : {},
          threads: parsed.threads && typeof parsed.threads === 'object' ? parsed.threads : {},
        };
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        console.error(`[figmig-agent] Ignoring unreadable state file: ${error.message}`);
      }
    }
    return this.state;
  }

  async setContext(clientId, context) {
    await this.load();
    const id = cleanString(clientId, 200) || 'viewer';
    const updatedAt = Date.now();
    const record = { clientId: id, updatedAt, context: normalizeAgentContext(context) };
    this.state.latestClientId = id;
    this.state.updatedAt = updatedAt;
    this.state.contexts[id] = record;
    this.state.contexts = trimNewest(this.state.contexts);
    await this.persist();
    return record;
  }

  async getContext(clientId = '') {
    await this.load();
    const id = cleanString(clientId, 200) || this.state.latestClientId;
    return id && this.state.contexts[id] ? this.state.contexts[id] : null;
  }

  async setThread(clientThreadId, codexThreadId) {
    await this.load();
    const clientId = cleanString(clientThreadId, 200);
    const codexId = cleanString(codexThreadId, 300);
    if (!clientId || !codexId) return null;
    const record = { clientThreadId: clientId, codexThreadId: codexId, updatedAt: Date.now() };
    this.state.threads[clientId] = record;
    this.state.threads = trimNewest(this.state.threads);
    this.state.updatedAt = record.updatedAt;
    await this.persist();
    return record;
  }

  async getThread(clientThreadId) {
    await this.load();
    return this.state.threads[cleanString(clientThreadId, 200)] || null;
  }

  async enqueueCommand({ clientId = '', type = '', payload = {}, expectedContext = {} } = {}) {
    await this.load();
    const normalizedType = cleanString(type, 80);
    if (!COMMAND_TYPES.has(normalizedType)) {
      throw Object.assign(new Error('Unsupported Figmig command type.'), { statusCode: 400 });
    }
    const id = cleanString(clientId, 200) || this.state.latestClientId;
    if (!id || !this.state.contexts[id]) {
      throw Object.assign(new Error('No active Figmig viewer is available for this command.'), { statusCode: 409 });
    }
    const now = Date.now();
    const command = {
      id: `command-${randomUUID()}`,
      clientId: id,
      type: normalizedType,
      payload: cleanJsonValue(payload, 1024 * 1024),
      expectedContext: cleanJsonValue(expectedContext, 128 * 1024),
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      leaseAt: 0,
      result: null,
      error: '',
    };
    this.commands.set(command.id, command);
    while (this.commands.size > MAX_COMMANDS) {
      const removable = Array.from(this.commands.values())
        .filter((record) => record.status === 'complete' || record.status === 'failed')
        .sort((left, right) => left.updatedAt - right.updatedAt)[0]
        || this.commands.values().next().value;
      if (!removable) break;
      this.commands.delete(removable.id);
    }
    return command;
  }

  async takeNextCommand(clientId = '') {
    await this.load();
    const id = cleanString(clientId, 200) || this.state.latestClientId;
    if (!id) return null;
    const now = Date.now();
    const command = Array.from(this.commands.values())
      .filter((record) => record.clientId === id && (
        record.status === 'pending'
        || (record.status === 'running' && now - record.leaseAt > COMMAND_LEASE_MS)
      ))
      .sort((left, right) => left.createdAt - right.createdAt)[0];
    if (!command) return null;
    command.status = 'running';
    command.leaseAt = now;
    command.updatedAt = now;
    return cleanJsonValue(command);
  }

  async completeCommand(commandId, { clientId = '', result = null, error = '' } = {}) {
    await this.load();
    const id = cleanString(commandId, 300);
    const command = this.commands.get(id);
    if (!command) throw Object.assign(new Error('Figmig command was not found.'), { statusCode: 404 });
    const normalizedClientId = cleanString(clientId, 200);
    if (normalizedClientId && normalizedClientId !== command.clientId) {
      throw Object.assign(new Error('Figmig command belongs to another viewer.'), { statusCode: 409 });
    }
    command.updatedAt = Date.now();
    command.error = cleanString(error, 2_000);
    command.status = command.error ? 'failed' : 'complete';
    command.result = command.error ? null : cleanJsonValue(result);
    return cleanJsonValue(command);
  }

  async getCommand(commandId) {
    await this.load();
    const command = this.commands.get(cleanString(commandId, 300));
    return command ? cleanJsonValue(command) : null;
  }

  async persist() {
    const snapshot = JSON.stringify(this.state, null, 2) + '\n';
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
      await fs.writeFile(temporaryPath, snapshot, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temporaryPath, this.filePath);
    });
    return this.writeQueue;
  }
}
