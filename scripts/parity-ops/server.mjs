#!/usr/bin/env node

import http from 'node:http';
import { URL } from 'node:url';

import { runParityOpsPreflight } from './preflight.mjs';
import { seedFromMaturityCatalog } from './seed.mjs';
import { MaturityEvidenceService } from './maturity-evidence.mjs';
import { buildParityMeasurement } from './parity-measurement.mjs';
import { ParityOpsStore } from './store.mjs';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 8125;
const PARITY_OPS_VERSION = '0.6.0';
const MAX_BODY_BYTES = 1024 * 1024;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function parseArgs(argv) {
  const options = {
    host: process.env.FIGMA_PARITY_OPS_HOST || DEFAULT_HOST,
    port: Number(process.env.FIGMA_PARITY_OPS_PORT || DEFAULT_PORT),
    stateDir: process.env.FIGMA_PARITY_OPS_STATE_DIR || '',
    reportPath: process.env.FIGMA_PARITY_OPS_REPORT_PATH || '',
    seed: process.env.FIGMA_PARITY_OPS_SEED !== '0',
    maturityEvidence: process.env.FIGMA_MATURITY_EVIDENCE_DISABLE !== '1',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--host') options.host = argv[++index];
    else if (token === '--port') options.port = Number(argv[++index]);
    else if (token === '--state-dir') options.stateDir = argv[++index];
    else if (token === '--report-path') options.reportPath = argv[++index];
    else if (token === '--no-seed') options.seed = false;
    else if (token === '--no-maturity-evidence') options.maturityEvidence = false;
    else if (token === '--help' || token === '-h') {
      process.stdout.write(`Usage: node scripts/parity-ops/server.mjs [options]

Options:
  --host <host>          Loopback host. Default: 127.0.0.1
  --port <port>          HTTP port. Default: 8125
  --state-dir <path>     SQLite state directory
  --report-path <path>   Generated progress report path
  --no-seed              Do not seed goals from product-maturity.json
  --no-maturity-evidence Disable automatic Product Health validation
`);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }
  if (!['127.0.0.1', 'localhost', '::1'].includes(options.host)) {
    throw new Error('Parity Ops may only bind to a loopback host.');
  }
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error('Parity Ops port must be an integer from 1 to 65535.');
  }
  return options;
}

function isLoopbackAddress(value) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(String(value || ''));
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

function setCorsHeaders(request, response) {
  const origin = request.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
    response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
}

function sendJson(request, response, status, payload) {
  setCorsHeaders(request, response);
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(`${JSON.stringify(payload)}\n`);
}

function sendEmpty(request, response, status = 204) {
  setCorsHeaders(request, response);
  response.writeHead(status);
  response.end();
}

async function readJson(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('Request body is too large.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Request body must be valid JSON.');
  }
}

function matchPath(pathname, pattern) {
  const pathParts = pathname.split('/').filter(Boolean);
  const patternParts = pattern.split('/').filter(Boolean);
  if (pathParts.length !== patternParts.length) return null;
  const params = {};
  for (let index = 0; index < patternParts.length; index += 1) {
    const expected = patternParts[index];
    const actual = pathParts[index];
    if (expected.startsWith(':')) params[expected.slice(1)] = decodeURIComponent(actual);
    else if (expected !== actual) return null;
  }
  return params;
}

export function createParityOpsServer(options = {}) {
  const store = options.store || new ParityOpsStore({
    repoRoot: options.repoRoot || process.cwd(),
    stateDir: options.stateDir || undefined,
    reportPath: options.reportPath || undefined,
  });
  if (options.seed !== false) seedFromMaturityCatalog(store);
  const preflightRunner = options.preflightRunner || runParityOpsPreflight;
  const eventClients = new Set();
  let lastEventCursor = store.getEventCursor();
  let closed = false;
  let preflightPromise = null;
  let preflightState = {
    ready: false,
    checking: true,
    checkedAt: '',
    checks: [],
    problems: ['Checking the project Codex MCP connection.'],
  };

  function dashboardPayload() {
    const dashboard = store.getDashboard();
    return {
      ...dashboard,
      measurement: buildParityMeasurement({
        repoRoot: store.repoRoot,
        dashboard,
        evidenceSnapshot: maturityEvidence?.getSnapshot() || null,
      }),
      preflight: preflightState,
    };
  }

  function broadcast(type = 'dashboard.updated') {
    lastEventCursor = store.getEventCursor();
    const payload = `event: ${type}\ndata: ${JSON.stringify({
      updatedAt: new Date().toISOString(),
      eventCursor: lastEventCursor,
      summary: dashboardPayload().summary,
    })}\n\n`;
    eventClients.forEach((client) => client.write(payload));
  }

  const maturityEvidence = options.maturityEvidence === false
    ? null
    : (options.maturityEvidenceService || new MaturityEvidenceService({
      repoRoot: store.repoRoot,
      stateDir: store.stateDir,
      onUpdate: (type) => {
        if (!closed) broadcast(type);
      },
    }));
  maturityEvidence?.start();

  async function refreshPreflight(force = false) {
    if (preflightPromise) return preflightPromise;
    if (!force && preflightState.checkedAt) return preflightState;
    preflightState = {
      ...preflightState,
      checking: true,
    };
    preflightPromise = preflightRunner({
      repoRoot: store.repoRoot,
      stateDir: store.stateDir,
      reportPath: store.reportPath,
    }).then((result) => {
      preflightState = {
        ...result,
        checking: false,
      };
      return preflightState;
    }).catch((error) => {
      preflightState = {
        ready: false,
        checking: false,
        checkedAt: new Date().toISOString(),
        checks: [],
        problems: [error.message || 'Codex MCP preflight failed.'],
      };
      return preflightState;
    }).finally(() => {
      preflightPromise = null;
    });
    return preflightPromise;
  }

  const databaseWatch = setInterval(() => {
    const nextCursor = store.getEventCursor();
    if (nextCursor !== lastEventCursor) broadcast('dashboard.updated');
  }, 400);
  databaseWatch.unref();

  const runtimeWatch = setInterval(() => {
    try {
      const result = store.reconcileRuntimeState();
      if (result.changed) broadcast('dashboard.updated');
    } catch {
      // A concurrent process may briefly hold the SQLite writer lock.
    }
  }, 5_000);
  runtimeWatch.unref();

  refreshPreflight(true).then(() => {
    if (!closed) broadcast('connection.updated');
  });

  async function mutate(request, response, callback, status = 200) {
    const body = await readJson(request);
    const result = callback(body);
    broadcast();
    sendJson(request, response, status, result);
  }

  const server = http.createServer(async (request, response) => {
    if (!isLoopbackAddress(request.socket.remoteAddress)) {
      return sendJson(request, response, 403, { error: 'Parity Ops accepts loopback clients only.' });
    }
    const origin = request.headers.origin;
    if (!isAllowedOrigin(origin)) {
      return sendJson(request, response, 403, { error: 'Origin is not allowed.' });
    }
    if (request.method === 'OPTIONS') return sendEmpty(request, response);

    const url = new URL(request.url || '/', `http://${request.headers.host || '127.0.0.1'}`);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (request.method === 'GET' && pathname === '/healthz') {
        return sendJson(request, response, 200, {
          status: 'ok',
          version: PARITY_OPS_VERSION,
          mode: 'local-staging',
          local_only: true,
          agentic_ready: preflightState.ready,
          maturity_evidence_available: !!maturityEvidence?.getSnapshot().available,
          maturity_evidence_running: !!maturityEvidence?.getSnapshot().running,
          preflight_checked_at: preflightState.checkedAt || null,
          updated_at: new Date().toISOString(),
        });
      }
      if (request.method === 'GET' && pathname === '/api/dashboard') {
        if (!preflightState.checkedAt) await refreshPreflight();
        return sendJson(request, response, 200, dashboardPayload());
      }
      if (request.method === 'GET' && pathname === '/api/maturity/evidence') {
        if (!maturityEvidence) {
          return sendJson(request, response, 503, { error: 'Automatic maturity evidence is disabled.' });
        }
        return sendJson(request, response, 200, maturityEvidence.getSnapshot());
      }
      if (request.method === 'POST' && pathname === '/api/maturity/evidence/refresh') {
        if (!maturityEvidence) {
          return sendJson(request, response, 503, { error: 'Automatic maturity evidence is disabled.' });
        }
        const body = await readJson(request);
        const checkIds = Array.isArray(body.check_ids) ? body.check_ids.map(String) : [];
        maturityEvidence.run({
          full: !checkIds.length,
          checkIds,
          reason: 'manual',
        }).catch(() => {});
        return sendJson(request, response, 202, maturityEvidence.getSnapshot());
      }
      if (request.method === 'GET' && pathname === '/api/preflight') {
        const preflight = await refreshPreflight(
          url.searchParams.get('refresh') === '1' || !preflightState.checkedAt,
        );
        broadcast('connection.updated');
        return sendJson(request, response, 200, preflight);
      }
      if (request.method === 'GET' && pathname === '/api/events') {
        setCorsHeaders(request, response);
        response.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        response.write(`event: connected\ndata: ${JSON.stringify({ connectedAt: new Date().toISOString() })}\n\n`);
        eventClients.add(response);
        const heartbeat = setInterval(() => {
          response.write(`event: heartbeat\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`);
        }, 15000);
        request.on('close', () => {
          clearInterval(heartbeat);
          eventClients.delete(response);
        });
        return undefined;
      }
      if (request.method === 'POST' && pathname === '/api/seed') {
        return await mutate(request, response, (body) => seedFromMaturityCatalog(store, body));
      }
      if (request.method === 'POST' && pathname === '/api/goals') {
        return await mutate(request, response, (body) => store.createGoal(body), 201);
      }
      if (request.method === 'POST' && pathname === '/api/missions') {
        return await mutate(request, response, (body) => store.createMission(body), 201);
      }
      let params = matchPath(pathname, '/api/goals/:goalId');
      if (request.method === 'GET' && params) {
        return sendJson(request, response, 200, store.getGoal(params.goalId));
      }
      if (request.method === 'PATCH' && params) {
        return await mutate(request, response, (body) => store.updateGoal(params.goalId, body));
      }
      params = matchPath(pathname, '/api/goals/:goalId/publish');
      if (request.method === 'POST' && params) {
        const body = await readJson(request);
        const result = store.publishAssessment({ ...body, goalId: params.goalId });
        if (result.published) maturityEvidence?.catalogPublished(result.publication.capabilityId);
        broadcast();
        return sendJson(request, response, 200, result);
      }
      if (request.method === 'POST' && pathname === '/api/tasks') {
        return await mutate(request, response, (body) => store.createTask(body), 201);
      }
      params = matchPath(pathname, '/api/tasks/:taskId');
      if (request.method === 'GET' && params) {
        return sendJson(request, response, 200, store.getTask(params.taskId));
      }
      if (request.method === 'PATCH' && params) {
        return await mutate(request, response, (body) => store.updateTask(params.taskId, body));
      }
      params = matchPath(pathname, '/api/tasks/:taskId/complete');
      if (request.method === 'POST' && params) {
        const body = await readJson(request);
        const result = store.completeTask({ ...body, taskId: params.taskId });
        maturityEvidence?.run({ full: true, reason: 'task-completed' }).catch(() => {});
        broadcast();
        return sendJson(request, response, 200, result);
      }
      params = matchPath(pathname, '/api/tasks/:taskId/assessment');
      if (request.method === 'POST' && params) {
        return await mutate(request, response, (body) => store.setTaskAssessment({ ...body, taskId: params.taskId }));
      }
      params = matchPath(pathname, '/api/tasks/:taskId/todos');
      if (request.method === 'POST' && params) {
        return await mutate(request, response, (body) => store.createTodo({ ...body, taskId: params.taskId }), 201);
      }
      params = matchPath(pathname, '/api/tasks/:taskId/evidence');
      if (request.method === 'POST' && params) {
        return await mutate(request, response, (body) => store.addEvidence({ ...body, taskId: params.taskId }), 201);
      }
      params = matchPath(pathname, '/api/tasks/:taskId/validations');
      if (request.method === 'POST' && params) {
        return await mutate(request, response, (body) => store.recordValidation({ ...body, taskId: params.taskId }), 201);
      }
      params = matchPath(pathname, '/api/todos/:todoId');
      if (request.method === 'PATCH' && params) {
        return await mutate(request, response, (body) => store.updateTodo(params.todoId, body));
      }
      if (request.method === 'DELETE' && params) {
        const result = store.deleteTodo(params.todoId);
        broadcast();
        return sendJson(request, response, 200, result);
      }
      if (request.method === 'POST' && pathname === '/api/agents') {
        return await mutate(request, response, (body) => store.startAgent(body), 201);
      }
      params = matchPath(pathname, '/api/agents/:agentId');
      if (request.method === 'PATCH' && params) {
        return await mutate(request, response, (body) => store.updateAgent(params.agentId, body));
      }
      params = matchPath(pathname, '/api/agents/:agentId/directives');
      if (request.method === 'POST' && params) {
        return await mutate(
          request,
          response,
          (body) => store.createAgentDirective({ ...body, agentId: params.agentId }),
          201,
        );
      }
      params = matchPath(pathname, '/api/decisions/:decisionId/resolve');
      if (request.method === 'POST' && params) {
        return await mutate(
          request,
          response,
          (body) => store.resolveDecision({ ...body, decisionId: params.decisionId }),
        );
      }
      if (request.method === 'POST' && pathname === '/api/handoffs') {
        return await mutate(request, response, (body) => store.createHandoff(body), 201);
      }
      params = matchPath(pathname, '/api/handoffs/:handoffId');
      if (request.method === 'GET' && params) {
        return sendJson(request, response, 200, store.getHandoff(params.handoffId));
      }
      params = matchPath(pathname, '/api/handoffs/:handoffId/opened');
      if (request.method === 'POST' && params) {
        return await mutate(request, response, () => store.markHandoffOpened(params.handoffId));
      }
      params = matchPath(pathname, '/api/handoffs/:handoffId/cancel');
      if (request.method === 'POST' && params) {
        return await mutate(request, response, () => store.cancelHandoff(params.handoffId));
      }
      return sendJson(request, response, 404, { error: 'Route not found.' });
    } catch (error) {
      const message = error && error.message ? error.message : 'Parity Ops request failed.';
      const status = /not found/i.test(message) ? 404 : 400;
      return sendJson(request, response, status, { error: message });
    }
  });

  server.on('close', () => {
    closed = true;
    clearInterval(databaseWatch);
    clearInterval(runtimeWatch);
    maturityEvidence?.stop();
    eventClients.forEach((client) => client.end());
    eventClients.clear();
    if (!options.store) store.close();
  });

  return { server, store, broadcast, maturityEvidence };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { server, store } = createParityOpsServer(options);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, resolve);
  });
  process.stdout.write(
    `[parity-ops] local-only service listening at http://${options.host}:${options.port}\n`
    + `[parity-ops] state: ${store.databasePath}\n`
    + `[parity-ops] report: ${store.reportPath}\n`,
  );
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    server.close(() => process.exit(0));
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    setTimeout(() => process.exit(1), 2_000).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    process.stderr.write(`[parity-ops] ${error.stack || error.message}\n`);
    process.exit(1);
  });
}
