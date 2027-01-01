import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const STATE_VERSION = 1;
const DEFAULT_DEBOUNCE_MS = 15_000;
const DEFAULT_PERIODIC_MS = 15 * 60_000;
const DEFAULT_TIMEOUT_MS = 180_000;
const MAX_OUTPUT_BYTES = 96 * 1024;
const MAX_OUTPUT_EXCERPT_BYTES = 8_000;
const MAX_CHANGED_PATHS = 80;
const MATURITY_CATALOG_RELATIVE_PATH = 'apps/admin_app/product-maturity.json';
const IGNORED_PATH_PARTS = new Set([
  '.git',
  'node_modules',
  'target',
  'trash',
  'jobs',
  '.chrome-live',
  '__pycache__',
]);

function nowIso() {
  return new Date().toISOString();
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeRelativePath(value) {
  return String(value || '')
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

function pathMatches(relativePath, ownerPath) {
  const candidate = normalizeRelativePath(relativePath);
  const owner = normalizeRelativePath(ownerPath).replace(/\/+$/, '');
  if (!owner) return false;
  if (owner.endsWith('*')) return candidate.startsWith(owner.slice(0, -1));
  return candidate === owner || candidate.startsWith(`${owner}/`);
}

function shouldIgnorePath(relativePath) {
  const normalized = normalizeRelativePath(relativePath);
  if (!normalized) return true;
  if (normalized === MATURITY_CATALOG_RELATIVE_PATH) return false;
  if (
    normalized.startsWith(`${MATURITY_CATALOG_RELATIVE_PATH}.tmp-`)
    || normalized.startsWith(`${MATURITY_CATALOG_RELATIVE_PATH}.bak-`)
  ) return true;
  if (normalized.endsWith('.pyc') || normalized.endsWith('/.DS_Store') || normalized === '.DS_Store') {
    return true;
  }
  return normalized.split('/').some((part) => IGNORED_PATH_PARTS.has(part));
}

function readGitRevision(repoRoot) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function readGitChangedPaths(repoRoot, previousRevision, currentRevision) {
  if (!previousRevision || !currentRevision || previousRevision === currentRevision) return [];
  try {
    return execFileSync(
      'git',
      ['diff', '--name-only', '--diff-filter=ACMRD', `${previousRevision}..${currentRevision}`],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    ).split(/\r?\n/).map(normalizeRelativePath).filter(Boolean);
  } catch {
    return [];
  }
}

function trimOutput(value) {
  const text = String(value || '');
  return text.length <= MAX_OUTPUT_BYTES ? text : text.slice(-MAX_OUTPUT_BYTES);
}

function outputLine(output, pattern) {
  return output.split(/\r?\n/).find((line) => pattern.test(line.trim()))?.trim() || '';
}

function testCounts(output) {
  const sumMatches = (pattern) => Array.from(output.matchAll(pattern))
    .reduce((sum, match) => sum + Number(match[1] || 0), 0);
  const total = sumMatches(/^# tests (\d+)$/gm);
  const passing = sumMatches(/^# pass (\d+)$/gm);
  const failing = sumMatches(/^# fail (\d+)$/gm);
  return total ? { total, passing, failing } : null;
}

function summarizeResult(check, result) {
  const output = `${result.stdout || ''}\n${result.stderr || ''}`.trim();
  const duration = Math.max(0, Number(result.durationMs) || 0);
  const durationLabel = duration >= 1000 ? `${(duration / 1000).toFixed(1)}s` : `${duration}ms`;
  const counts = testCounts(output);
  const missingFixture = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => /^(?:FileNotFoundError:\s*)?Missing fixture:/i.test(line)) || '';
  const warningCount = output.split(/\r?\n/)
    .filter((line) => /^warning:\s+(?!`)/.test(line)).length;

  if (result.timedOut) {
    return {
      status: 'failing',
      detail: `Automatic validation timed out after ${durationLabel}.`,
    };
  }
  if (missingFixture) {
    const passedFixture = outputLine(output, /\.fig: ok\b/i);
    return {
      status: 'blocked',
      detail: `${passedFixture ? `${passedFixture}. ` : ''}${missingFixture}`.replace(/\.\s+Missing/, '. Missing'),
    };
  }
  if (result.exitCode === 0) {
    if (check.id === 'parity-ops-history' && check.detail) {
      return {
        status: 'passing',
        detail: `${check.detail} Automatic gate completed in ${durationLabel}.`,
      };
    }
    if (counts) {
      return {
        status: 'passing',
        detail: `Automatic rerun passed ${counts.passing}/${counts.total} tests in ${durationLabel}.`,
      };
    }
    if (check.id === 'backend-compile') {
      return {
        status: 'passing',
        detail: `Backend workspace compiled automatically in ${durationLabel}${warningCount ? ` with ${warningCount} warning${warningCount === 1 ? '' : 's'}` : ''}.`,
      };
    }
    return {
      status: 'passing',
      detail: `Automatic rerun passed in ${durationLabel}.`,
    };
  }
  if (counts) {
    // TAP totals can precede a separate regression script or browser gate.
    // Their passing count does not describe the outcome of the full command.
    const failureLine = outputLine(
      output,
      /^(?:not ok\b|\w*Error\b|error(?::|\[)|.+\b(?:check|gate|validation)\s+failed\b)/i,
    );
    return {
      status: 'failing',
      detail: `Automatic rerun failed with exit code ${result.exitCode} in ${durationLabel}. ${counts.passing}/${counts.total} reported tests passed; ${counts.failing} failed.${failureLine ? ` ${failureLine.slice(0, 280)}` : ''}`,
    };
  }
  if (/bad option:\s*--test-force-exit/i.test(output)) {
    return {
      status: 'failing',
      detail: 'The installed Node runtime rejects --test-force-exit before realtime behavior runs.',
    };
  }
  if (/require is not defined in ES module scope/i.test(output)) {
    return {
      status: 'failing',
      detail: 'CommonJS require() still fails inside the ESM viewer package before realtime behavior runs.',
    };
  }
  const usefulLine = output.split(/\r?\n/).reverse().find((line) => {
    const value = line.trim();
    return value && !/^# duration_ms\b/.test(value) && !/^npm ERR!/.test(value);
  });
  return {
    status: 'failing',
    detail: usefulLine
      ? `Automatic rerun failed: ${usefulLine.trim().slice(0, 280)}`
      : `Automatic rerun exited with code ${result.exitCode}.`,
  };
}

export function runMaturityCommand({ command, cwd, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const detached = process.platform !== 'win32';
    const child = spawn('/bin/zsh', ['-lc', command], {
      cwd,
      detached,
      env: {
        ...process.env,
        CI: process.env.CI || '1',
        FIGMA_MATURITY_EVIDENCE_DISABLE: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let closed = false;
    const terminateTree = (signal) => {
      if (detached && Number.isInteger(child.pid)) {
        try {
          process.kill(-child.pid, signal);
          return;
        } catch {
          // Fall through when the process group already exited.
        }
      }
      if (!closed) {
        try {
          child.kill(signal);
        } catch {
          // The child may exit between the closed check and the signal.
        }
      }
    };
    child.stdout.on('data', (chunk) => {
      stdout = trimOutput(`${stdout}${chunk.toString()}`);
    });
    child.stderr.on('data', (chunk) => {
      stderr = trimOutput(`${stderr}${chunk.toString()}`);
    });
    const timeout = setTimeout(() => {
      timedOut = true;
      terminateTree('SIGTERM');
      setTimeout(() => {
        if (!closed) terminateTree('SIGKILL');
      }, 2_000).unref();
    }, Math.max(1_000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
    child.once('error', (error) => {
      clearTimeout(timeout);
      resolve({
        exitCode: 1,
        stdout,
        stderr: `${stderr}\n${error.message}`.trim(),
        timedOut,
        durationMs: Date.now() - startedAt,
      });
    });
    child.once('close', (code) => {
      closed = true;
      clearTimeout(timeout);
      resolve({
        exitCode: code == null ? 1 : code,
        stdout,
        stderr,
        timedOut,
        durationMs: Date.now() - startedAt,
      });
    });
  });
}

export class MaturityEvidenceService {
  constructor(options = {}) {
    this.repoRoot = path.resolve(options.repoRoot || process.cwd());
    this.stateDir = path.resolve(options.stateDir || path.join(this.repoRoot, '.parity-ops'));
    this.catalogPath = path.join(this.repoRoot, 'apps/admin_app/product-maturity.json');
    this.statePath = path.join(this.stateDir, 'maturity-evidence.json');
    this.commandRunner = options.commandRunner || runMaturityCommand;
    this.sourceRevisionProvider = options.sourceRevisionProvider
      || (() => readGitRevision(this.repoRoot));
    this.revisionChangedPathsProvider = options.revisionChangedPathsProvider
      || ((previousRevision, currentRevision) => readGitChangedPaths(
        this.repoRoot,
        previousRevision,
        currentRevision,
      ));
    this.onUpdate = typeof options.onUpdate === 'function' ? options.onUpdate : () => {};
    this.watchEnabled = options.watch !== false;
    this.startupRun = options.startupRun !== false;
    this.debounceMs = Math.max(50, Number(options.debounceMs) || DEFAULT_DEBOUNCE_MS);
    this.periodicMs = Math.max(1_000, Number(options.periodicMs) || DEFAULT_PERIODIC_MS);
    this.catalog = null;
    this.checkDefinitions = [];
    this.capabilityOwners = {};
    this.watcher = null;
    this.debounceTimer = null;
    this.periodicTimer = null;
    this.runPromise = null;
    this.queuedFullRun = false;
    this.queuedCheckIds = new Set();
    this.available = fs.existsSync(this.catalogPath);
    this.state = {
      schemaVersion: STATE_VERSION,
      available: this.available,
      watching: false,
      running: false,
      activeCheckIds: [],
      lastRunStartedAt: '',
      lastRunCompletedAt: '',
      nextScheduledRunAt: '',
      evidenceChangedAt: '',
      catalogLastVerified: '',
      catalogSignature: '',
      sourceRevision: '',
      reviewCapabilityIds: [],
      reviewedCapabilityIds: [],
      changedPaths: [],
      checks: [],
      lastReason: '',
      error: '',
    };
    if (this.available) {
      this.loadCatalog();
      this.loadPersistedState();
      this.catalogChangedAtStartup = this.reconcileCatalog({ clearOnChange: true });
      this.sourceRevisionCheckIds = this.reconcileSourceRevision();
    }
  }

  catalogSignature() {
    if (!this.catalog) return '';
    // The publication gate must notice every catalog edit that can change an
    // assessment, not just status labels and prose milestones. This includes
    // goal ranges, confidence/weights, evidence and blockers, and the complete
    // automatic-validation contract (commands, watch paths and status).
    return JSON.stringify(this.catalog);
  }

  loadCatalog() {
    this.catalog = JSON.parse(fs.readFileSync(this.catalogPath, 'utf8'));
    this.checkDefinitions = Array.isArray(this.catalog.validation?.checks)
      ? this.catalog.validation.checks.map((check) => ({
        ...check,
        watchPaths: Array.isArray(check.watchPaths) ? check.watchPaths.map(normalizeRelativePath) : [],
        timeoutMs: Number(check.timeoutMs) || DEFAULT_TIMEOUT_MS,
      }))
      : [];
    this.capabilityOwners = this.catalog.automation?.capabilityOwners || {};
  }

  loadPersistedState() {
    try {
      const persisted = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
      if (persisted?.schemaVersion === STATE_VERSION) {
        const hasReviewedCapabilityIds = Array.isArray(persisted.reviewedCapabilityIds);
        this.state = {
          ...this.state,
          ...persisted,
          // null marks a pre-field state file. reconcileReviewState() then
          // infers already-reviewed capabilities from the persisted review set.
          reviewedCapabilityIds: hasReviewedCapabilityIds
            ? persisted.reviewedCapabilityIds
            : null,
          available: true,
          watching: false,
          running: false,
          activeCheckIds: [],
          error: '',
        };
      }
    } catch {
      // First run or a disposable local state file.
    }
  }

  reconcileReviewState() {
    const previousReviewIds = new Set(
      Array.isArray(this.state.reviewCapabilityIds) ? this.state.reviewCapabilityIds : [],
    );
    const changedPaths = Array.from(new Set(
      (Array.isArray(this.state.changedPaths) ? this.state.changedPaths : [])
        .map(normalizeRelativePath)
        .filter((relativePath) => relativePath && !shouldIgnorePath(relativePath)),
    )).slice(0, MAX_CHANGED_PATHS);
    const affectedCapabilityIds = new Set(
      changedPaths.flatMap((relativePath) => this.affectedCapabilityIds(relativePath)),
    );
    const reviewedCapabilityIds = Array.isArray(this.state.reviewedCapabilityIds)
      ? new Set(this.state.reviewedCapabilityIds)
      : new Set(
        Array.from(affectedCapabilityIds).filter((capabilityId) => !previousReviewIds.has(capabilityId)),
      );

    this.state.changedPaths = changedPaths;
    this.state.reviewedCapabilityIds = Array.from(reviewedCapabilityIds)
      .filter((capabilityId) => affectedCapabilityIds.has(capabilityId))
      .sort();
    this.state.reviewCapabilityIds = Array.from(affectedCapabilityIds)
      .filter((capabilityId) => !reviewedCapabilityIds.has(capabilityId))
      .sort();
    if (!changedPaths.length) this.state.evidenceChangedAt = '';
  }

  reconcileCatalog({ clearOnChange = false } = {}) {
    const signature = this.catalogSignature();
    const catalogChanged = !!this.state.catalogSignature && this.state.catalogSignature !== signature;
    if (clearOnChange && catalogChanged) {
      this.state.reviewCapabilityIds = [];
      this.state.reviewedCapabilityIds = [];
      this.state.changedPaths = [];
      this.state.evidenceChangedAt = '';
    }
    this.reconcileReviewState();
    const liveById = new Map((this.state.checks || []).map((check) => [check.id, check]));
    this.state.checks = this.checkDefinitions.map((definition) => ({
      ...definition,
      ...(liveById.get(definition.id) || {}),
      id: definition.id,
      label: definition.label,
      command: definition.command,
      watchPaths: definition.watchPaths,
    }));
    this.state.catalogLastVerified = this.catalog.lastVerified || '';
    this.state.catalogSignature = signature;
    this.persist();
    return catalogChanged;
  }

  reconcileSourceRevision() {
    const currentRevision = String(this.sourceRevisionProvider() || '').trim();
    const previousRevision = String(this.state.sourceRevision || '').trim();
    this.state.sourceRevision = currentRevision;
    if (!currentRevision || !previousRevision || currentRevision === previousRevision) {
      this.persist();
      return [];
    }

    const changedPaths = this.revisionChangedPathsProvider(previousRevision, currentRevision);
    const affectedCheckIds = new Set();
    let recordedChange = false;
    (Array.isArray(changedPaths) ? changedPaths : []).forEach((value) => {
      const relativePath = normalizeRelativePath(value);
      if (!relativePath || shouldIgnorePath(relativePath)) return;
      const checkIds = this.affectedCheckIds(relativePath);
      const capabilityIds = this.affectedCapabilityIds(relativePath);
      if (!checkIds.length && !capabilityIds.length) return;
      recordedChange = true;
      this.state.changedPaths = Array.from(new Set([
        relativePath,
        ...this.state.changedPaths,
      ])).slice(0, MAX_CHANGED_PATHS);
      this.state.reviewCapabilityIds = Array.from(new Set([
        ...this.state.reviewCapabilityIds,
        ...capabilityIds,
      ])).sort();
      this.state.reviewedCapabilityIds = this.state.reviewedCapabilityIds
        .filter((capabilityId) => !capabilityIds.includes(capabilityId));
      checkIds.forEach((checkId) => affectedCheckIds.add(checkId));
    });
    if (recordedChange) this.state.evidenceChangedAt = nowIso();
    this.persist();
    return Array.from(affectedCheckIds);
  }

  persist() {
    if (!this.available) return;
    fs.mkdirSync(this.stateDir, { recursive: true });
    const temporaryPath = `${this.statePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, `${JSON.stringify(this.state, null, 2)}\n`);
    fs.renameSync(temporaryPath, this.statePath);
  }

  emit(type = 'maturity.updated') {
    this.persist();
    this.onUpdate(type, this.getSnapshot());
  }

  start() {
    if (!this.available) return this.getSnapshot();
    if (this.watchEnabled) {
      try {
        this.watcher = fs.watch(this.repoRoot, { recursive: true }, (_eventType, filename) => {
          if (filename) this.notifyChange(filename.toString());
        });
        this.watcher.on('error', (error) => {
          this.state.watching = false;
          this.state.error = `Repository watcher stopped: ${error.message}`;
          this.emit();
        });
        this.state.watching = true;
      } catch (error) {
        this.state.watching = false;
        this.state.error = `Repository watcher unavailable: ${error.message}`;
      }
    }
    this.schedulePeriodicRun();
    const lastRunAt = Date.parse(this.state.lastRunCompletedAt || '');
    const fullStartupRun = this.catalogChangedAtStartup
      || !Number.isFinite(lastRunAt)
      || Date.now() - lastRunAt >= this.periodicMs;
    const startupCheckIds = Array.isArray(this.sourceRevisionCheckIds)
      ? this.sourceRevisionCheckIds
      : [];
    if (this.startupRun && (fullStartupRun || startupCheckIds.length)) {
      setTimeout(() => this.run({
        full: fullStartupRun,
        checkIds: startupCheckIds,
        reason: startupCheckIds.length ? 'source-revision-changed' : 'service-start',
      }).catch(() => {}), 250).unref();
    }
    this.emit();
    return this.getSnapshot();
  }

  stop() {
    this.watcher?.close();
    this.watcher = null;
    clearTimeout(this.debounceTimer);
    clearTimeout(this.periodicTimer);
    this.state.watching = false;
    this.persist();
  }

  schedulePeriodicRun() {
    clearTimeout(this.periodicTimer);
    const lastRunAt = Date.parse(this.state.lastRunCompletedAt || '');
    const delay = Number.isFinite(lastRunAt)
      ? Math.max(1_000, this.periodicMs - (Date.now() - lastRunAt))
      : 1_000;
    this.state.nextScheduledRunAt = new Date(Date.now() + delay).toISOString();
    this.periodicTimer = setTimeout(() => {
      this.run({ full: true, reason: 'periodic' }).catch(() => {});
    }, delay);
    this.periodicTimer.unref();
  }

  affectedCheckIds(relativePath) {
    return this.checkDefinitions
      .filter((check) => check.watchPaths.some((ownerPath) => pathMatches(relativePath, ownerPath)))
      .map((check) => check.id);
  }

  affectedCapabilityIds(relativePath) {
    return Object.entries(this.capabilityOwners)
      .filter(([, ownerPaths]) => Array.isArray(ownerPaths)
        && ownerPaths.some((ownerPath) => pathMatches(relativePath, ownerPath)))
      .map(([capabilityId]) => capabilityId);
  }

  notifyChange(value) {
    const relativePath = normalizeRelativePath(value);
    if (!relativePath || shouldIgnorePath(relativePath)) return false;
    if (relativePath === MATURITY_CATALOG_RELATIVE_PATH) {
      const previousSignature = this.state.catalogSignature;
      this.loadCatalog();
      this.reconcileCatalog({ clearOnChange: true });
      this.emit('maturity.catalog-published');
      if (previousSignature !== this.state.catalogSignature) {
        this.run({ full: true, reason: 'catalog-published' }).catch(() => {});
      }
      return true;
    }
    const checkIds = this.affectedCheckIds(relativePath);
    const capabilityIds = this.affectedCapabilityIds(relativePath);
    if (!checkIds.length && !capabilityIds.length) return false;
    this.state.changedPaths = Array.from(new Set([
      relativePath,
      ...this.state.changedPaths,
    ])).slice(0, MAX_CHANGED_PATHS);
    this.state.reviewCapabilityIds = Array.from(new Set([
      ...this.state.reviewCapabilityIds,
      ...capabilityIds,
    ])).sort();
    this.state.reviewedCapabilityIds = this.state.reviewedCapabilityIds
      .filter((capabilityId) => !capabilityIds.includes(capabilityId));
    this.state.evidenceChangedAt = nowIso();
    checkIds.forEach((checkId) => this.queuedCheckIds.add(checkId));
    clearTimeout(this.debounceTimer);
    this.state.nextScheduledRunAt = new Date(Date.now() + this.debounceMs).toISOString();
    this.debounceTimer = setTimeout(() => {
      const pendingIds = Array.from(this.queuedCheckIds);
      this.queuedCheckIds.clear();
      this.run({ checkIds: pendingIds, reason: 'source-change' }).catch(() => {});
    }, this.debounceMs);
    this.debounceTimer.unref();
    this.emit('maturity.source-changed');
    return true;
  }

  catalogPublished(capabilityId = '') {
    const previousSignature = this.state.catalogSignature;
    this.loadCatalog();
    if (capabilityId) {
      this.state.reviewedCapabilityIds = Array.from(new Set([
        ...(Array.isArray(this.state.reviewedCapabilityIds)
          ? this.state.reviewedCapabilityIds
          : []),
        capabilityId,
      ])).sort();
    } else {
      this.state.reviewCapabilityIds = [];
      this.state.reviewedCapabilityIds = [];
    }
    this.reconcileReviewState();
    if (!this.state.reviewCapabilityIds.length) {
      this.state.changedPaths = [];
      this.state.evidenceChangedAt = '';
      this.state.reviewedCapabilityIds = [];
    }
    this.reconcileCatalog();
    this.emit('maturity.catalog-published');
    if (previousSignature !== this.state.catalogSignature) {
      this.run({ full: true, reason: 'catalog-published' }).catch(() => {});
    }
  }

  async run(options = {}) {
    if (!this.available) return this.getSnapshot();
    const requestedIds = options.full
      ? this.checkDefinitions.map((check) => check.id)
      : Array.from(new Set(options.checkIds || [])).filter(Boolean);
    if (!requestedIds.length) return this.getSnapshot();
    if (this.runPromise) {
      if (options.full) this.queuedFullRun = true;
      requestedIds.forEach((id) => this.queuedCheckIds.add(id));
      return this.getSnapshot();
    }
    const definitions = this.checkDefinitions.filter((check) => requestedIds.includes(check.id));
    clearTimeout(this.periodicTimer);
    this.state.nextScheduledRunAt = '';
    this.state.running = true;
    this.state.activeCheckIds = definitions.map((check) => check.id);
    this.state.lastRunStartedAt = nowIso();
    this.state.lastReason = String(options.reason || 'manual');
    this.state.error = '';
    this.emit('maturity.validation-started');

    this.runPromise = (async () => {
      const results = new Map();
      let cursor = 0;
      const worker = async () => {
        while (cursor < definitions.length) {
          const check = definitions[cursor++];
          const result = await this.commandRunner({
            check,
            command: check.command,
            cwd: this.repoRoot,
            timeoutMs: check.timeoutMs,
          });
          const summary = summarizeResult(check, result);
          results.set(check.id, {
            ...check,
            ...summary,
            outputExcerpt: trimOutput(`${result.stdout || ''}\n${result.stderr || ''}`)
              .slice(-MAX_OUTPUT_EXCERPT_BYTES),
            verifiedAt: todayUtc(),
            verifiedAtTime: nowIso(),
            durationMs: Math.max(0, Number(result.durationMs) || 0),
            exitCode: result.exitCode,
            source: 'automatic',
          });
        }
      };
      // Node's test runner already fans out internally. Running two heavyweight
      // catalog commands at once can exhaust macOS process/thread limits and
      // turn otherwise-green suites into immediate exit-7/EPERM failures.
      await worker();
      const nextById = new Map(this.state.checks.map((check) => [check.id, check]));
      results.forEach((check, id) => nextById.set(id, check));
      this.state.checks = this.checkDefinitions.map((definition) => ({
        ...definition,
        ...(nextById.get(definition.id) || {}),
        id: definition.id,
        label: definition.label,
        command: definition.command,
        watchPaths: definition.watchPaths,
      }));
      this.state.lastRunCompletedAt = nowIso();
      this.state.running = false;
      this.state.activeCheckIds = [];
      this.schedulePeriodicRun();
      this.emit('maturity.validation-completed');
      return this.getSnapshot();
    })().catch((error) => {
      this.state.running = false;
      this.state.activeCheckIds = [];
      this.state.error = error.message || 'Automatic maturity validation failed.';
      this.schedulePeriodicRun();
      this.emit('maturity.validation-failed');
      return this.getSnapshot();
    }).finally(() => {
      this.runPromise = null;
      const full = this.queuedFullRun;
      const checkIds = Array.from(this.queuedCheckIds);
      this.queuedFullRun = false;
      this.queuedCheckIds.clear();
      if (full || checkIds.length) {
        setTimeout(() => this.run({ full, checkIds, reason: 'queued' }).catch(() => {}), 0).unref();
      }
    });
    return this.runPromise;
  }

  getSnapshot() {
    const checks = (this.state.checks || []).map((check) => ({
      id: check.id,
      label: check.label,
      status: check.status,
      command: check.command,
      detail: check.detail,
      outputExcerpt: check.outputExcerpt || '',
      verifiedAt: check.verifiedAt,
      verifiedAtTime: check.verifiedAtTime || null,
      durationMs: check.durationMs == null ? null : Number(check.durationMs),
      exitCode: check.exitCode == null ? null : Number(check.exitCode),
      source: check.source || 'catalog',
    }));
    const counts = {
      passing: 0,
      failing: 0,
      blocked: 0,
      warning: 0,
      unknown: 0,
    };
    checks.forEach((check) => {
      const status = Object.hasOwn(counts, check.status) ? check.status : 'unknown';
      counts[status] += 1;
    });
    return {
      schemaVersion: STATE_VERSION,
      available: this.available,
      watching: !!this.state.watching,
      running: !!this.state.running,
      activeCheckIds: [...this.state.activeCheckIds],
      lastRunStartedAt: this.state.lastRunStartedAt || null,
      lastRunCompletedAt: this.state.lastRunCompletedAt || null,
      nextScheduledRunAt: this.state.nextScheduledRunAt || null,
      evidenceChangedAt: this.state.evidenceChangedAt || null,
      catalogLastVerified: this.state.catalogLastVerified || null,
      sourceRevision: this.state.sourceRevision || null,
      reviewRequired: this.state.reviewCapabilityIds.length > 0,
      reviewCapabilityIds: [...this.state.reviewCapabilityIds],
      changedPaths: [...this.state.changedPaths],
      checks,
      counts,
      lastReason: this.state.lastReason || null,
      error: this.state.error || null,
      intervalMs: this.periodicMs,
      debounceMs: this.debounceMs,
    };
  }
}
