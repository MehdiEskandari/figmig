import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AgentContextStore, normalizeAgentContext } from './context-store.mjs';
import { CodexAgentService, createSdkAdapter } from './codex-service.mjs';
import {
  AGENT_DESIGN_METHODS,
  normalizeAgentDesignMethod,
} from '../viewer_app/viewer-app/agent-design-methods.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const host = process.env.FIGMIG_AGENT_HOST || '127.0.0.1';
const port = Number(process.env.FIGMIG_AGENT_PORT || 8130);
const model = process.env.FIGMIG_CODEX_MODEL || 'gpt-5.6-sol';
const reasoningEffort = process.env.FIGMIG_CODEX_REASONING || 'medium';
const professionalReasoningEffort = process.env.FIGMIG_CODEX_PROFESSIONAL_REASONING
  || process.env.FIGMIG_CODEX_INSTANT_REASONING
  || 'medium';
const stateFile = process.env.FIGMIG_AGENT_STATE_FILE
  || path.join(os.homedir(), '.figmig-agents', 'state.json');
const defaultAllowedOrigins = ['http://127.0.0.1:8123', 'http://localhost:8123'];
export const AGENT_MODEL_DEFINITIONS = Object.freeze([
  Object.freeze({ id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol' }),
  Object.freeze({ id: 'gpt-5.6-terra', label: 'GPT-5.6 Terra' }),
  Object.freeze({ id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna' }),
]);
export const AGENT_EFFORT_DEFINITIONS = Object.freeze([
  Object.freeze({ id: 'none', label: 'None' }),
  Object.freeze({ id: 'low', label: 'Low' }),
  Object.freeze({ id: 'medium', label: 'Medium' }),
  Object.freeze({ id: 'high', label: 'High' }),
  Object.freeze({ id: 'xhigh', label: 'Extra high' }),
  Object.freeze({ id: 'max', label: 'Max' }),
]);
export const AGENT_METHOD_DEFINITIONS = AGENT_DESIGN_METHODS;

export function normalizeAgentModel(value) {
  return AGENT_MODEL_DEFINITIONS.some((definition) => definition.id === value)
    ? value
    : 'gpt-5.6-sol';
}

export function normalizeAgentEffort(value) {
  return AGENT_EFFORT_DEFINITIONS.some((definition) => definition.id === value)
    ? value
    : 'medium';
}

export function normalizeAgentMethod(value) {
  return normalizeAgentDesignMethod(value);
}

function configuredOrigins() {
  const configured = String(process.env.FIGMIG_AGENT_ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return new Set(configured.length ? configured : defaultAllowedOrigins);
}

function sendJson(response, statusCode, value, origin = '') {
  const body = JSON.stringify(value);
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Content-Length', Buffer.byteLength(body));
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (origin) response.setHeader('Access-Control-Allow-Origin', origin);
  response.end(body);
}

async function readJson(request, maxBytes = 512 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error('Request body is too large.'), { statusCode: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError();
    return value;
  } catch {
    throw Object.assign(new Error('Request body must be a JSON object.'), { statusCode: 400 });
  }
}

function authConfigured() {
  return Boolean(process.env.CODEX_API_KEY || process.env.OPENAI_API_KEY);
}

export function createAgentHttpServer({ service, store, allowedOrigins = configuredOrigins() }) {
  return http.createServer(async (request, response) => {
    const origin = String(request.headers.origin || '');
    if (origin && !allowedOrigins.has(origin)) {
      sendJson(response, 403, { error: 'Origin is not allowed.' });
      return;
    }
    if (request.method === 'OPTIONS') {
      response.statusCode = 204;
      if (origin) response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      response.setHeader('Access-Control-Max-Age', '86400');
      response.end();
      return;
    }

    try {
      const requestUrl = new URL(request.url || '/', 'http://localhost');
      if (request.method === 'GET' && (requestUrl.pathname === '/health' || requestUrl.pathname === '/api/agents/status')) {
        sendJson(response, 200, {
          ok: true,
          service: 'figmig-agent',
          model,
          workspace: repoRoot,
          auth: authConfigured() ? 'api-key' : 'codex-session',
          modes: ['standard', 'instant'],
          modeDefinitions: [
            { id: 'standard', label: 'Standard' },
            { id: 'instant', label: 'Professional & Fast' },
          ],
          modelDefinitions: AGENT_MODEL_DEFINITIONS,
          effortDefinitions: AGENT_EFFORT_DEFINITIONS,
          methodDefinitions: AGENT_METHOD_DEFINITIONS.map(({ id, label, shortLabel, description }) => ({ id, label, shortLabel, description })),
          mcp: {
            context: true,
            listContexts: true,
            readDesign: true,
            captureEvidence: true,
            structuredCanvasWrites: true,
            arbitraryCodeExecution: false,
          },
        }, origin);
        return;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/api/agents/context') {
        const body = await readJson(request, 2 * 1024 * 1024 + 4096);
        const record = await store.setContext(body.clientId, body.context);
        sendJson(response, 200, { ok: true, ...record }, origin);
        return;
      }

      if (request.method === 'GET' && requestUrl.pathname === '/api/agents/contexts') {
        sendJson(response, 200, { ok: true, contexts: await store.listContexts() }, origin);
        return;
      }

      if (request.method === 'GET' && requestUrl.pathname === '/api/agents/context/latest') {
        const record = await store.getContext(requestUrl.searchParams.get('clientId') || '');
        if (!record) {
          sendJson(response, 404, { error: 'No Figmig viewer context has been published yet.' }, origin);
          return;
        }
        const activeViewerCount = (await store.listContexts()).length;
        sendJson(response, 200, { ok: true, ...record, activeViewerCount }, origin);
        return;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/api/agents/commands') {
        const body = await readJson(request, 1280 * 1024);
        const command = await store.enqueueCommand({
          clientId: body.clientId,
          type: body.type,
          payload: body.payload,
          expectedContext: body.expectedContext,
          timeoutMs: body.timeoutMs,
          requestId: body.requestId,
        });
        sendJson(response, 202, { ok: true, command }, origin);
        return;
      }

      if (request.method === 'GET' && requestUrl.pathname === '/api/agents/commands/next') {
        const poll = await store.poll(requestUrl.searchParams.get('clientId'));
        sendJson(response, 200, { ok: true, ...poll }, origin);
        return;
      }

      if (request.method === 'GET' && requestUrl.pathname === '/api/agents/commands/by-request') {
        const command = await store.getCommandByRequest(
          requestUrl.searchParams.get('clientId'), requestUrl.searchParams.get('requestId'),
        );
        if (!command) {
          sendJson(response, 404, { error: 'Figmig command was not found.' }, origin);
          return;
        }
        sendJson(response, 200, { ok: true, command }, origin);
        return;
      }

      const cancelMatch = requestUrl.pathname.match(/^\/api\/agents\/commands\/([^/]+)\/cancel$/);
      if (request.method === 'POST' && cancelMatch) {
        const body = await readJson(request, 4096);
        const command = await store.cancelCommand(decodeURIComponent(cancelMatch[1]), body.clientId);
        sendJson(response, 200, { ok: true, command }, origin);
        return;
      }

      const commandResultMatch = requestUrl.pathname.match(/^\/api\/agents\/commands\/([^/]+)\/result$/);
      if (request.method === 'POST' && commandResultMatch) {
        const body = await readJson(request, 8 * 1024 * 1024);
        const command = await store.completeCommand(decodeURIComponent(commandResultMatch[1]), {
          clientId: body.clientId,
          result: body.result,
          error: body.error,
        });
        sendJson(response, 200, { ok: true, command }, origin);
        return;
      }

      const commandMatch = requestUrl.pathname.match(/^\/api\/agents\/commands\/([^/]+)$/);
      if (request.method === 'GET' && commandMatch) {
        const command = await store.getCommand(decodeURIComponent(commandMatch[1]));
        if (!command) {
          sendJson(response, 404, { error: 'Figmig command was not found.' }, origin);
          return;
        }
        sendJson(response, 200, { ok: true, command }, origin);
        return;
      }

      if (request.method === 'POST' && requestUrl.pathname === '/api/agents/chat') {
        const body = await readJson(request, 8 * 1024 * 1024);
        const context = normalizeAgentContext(body.context);
        await store.setContext(body.clientId, context);
        const result = await service.reply({
          threadId: body.threadId,
          prompt: body.prompt,
          messages: body.messages,
          context,
          mode: body.mode === 'instant' ? 'instant' : 'standard',
          model: normalizeAgentModel(body.model),
          effort: normalizeAgentEffort(body.effort),
          method: normalizeAgentMethod(body.method),
          phase: body.phase === 'visual-review' ? 'visual-review' : 'task',
          visualReview: body.visualReview && typeof body.visualReview === 'object' ? body.visualReview : null,
        });
        sendJson(response, 200, result, origin);
        return;
      }

      sendJson(response, 404, { error: 'Not found.' }, origin);
    } catch (error) {
      const statusCode = error instanceof URIError || error?.code === 'ERR_INVALID_URL'
        ? 400 : Number(error?.statusCode) || (error?.name === 'AbortError' ? 504 : 500);
      const safeMessage = statusCode >= 500
        ? 'Codex could not complete the request. Check the agent service terminal for details.'
        : error.message;
      if (statusCode >= 500) console.error('[figmig-agent]', error);
      sendJson(response, statusCode, { error: safeMessage }, origin);
    }
  });
}

export async function startAgentServer() {
  const store = new AgentContextStore(stateFile);
  await store.load();
  const adapter = createSdkAdapter({
    workingDirectory: repoRoot,
    model,
    reasoningEffort,
    apiKey: process.env.CODEX_API_KEY,
  });
  const instantAdapter = createSdkAdapter({
    workingDirectory: repoRoot,
    model,
    reasoningEffort: professionalReasoningEffort,
    sandboxMode: 'read-only',
    apiKey: process.env.CODEX_API_KEY,
  });
  const adapterFactory = ({ model: selectedModel, reasoningEffort: selectedEffort }) => createSdkAdapter({
    workingDirectory: repoRoot,
    model: normalizeAgentModel(selectedModel),
    reasoningEffort: normalizeAgentEffort(selectedEffort),
    apiKey: process.env.CODEX_API_KEY,
  });
  const instantAdapterFactory = ({ model: selectedModel, reasoningEffort: selectedEffort }) => createSdkAdapter({
    workingDirectory: repoRoot,
    model: normalizeAgentModel(selectedModel),
    reasoningEffort: normalizeAgentEffort(selectedEffort),
    sandboxMode: 'read-only',
    apiKey: process.env.CODEX_API_KEY,
  });
  const service = new CodexAgentService({
    adapter,
    instantAdapter,
    adapterFactory,
    instantAdapterFactory,
    store,
  });
  const server = createAgentHttpServer({ service, store });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  console.log(`[figmig-agent] listening on http://${host}:${port}`);
  console.log(`[figmig-agent] workspace ${repoRoot}`);
  console.log(`[figmig-agent] model ${model} (${reasoningEffort})`);
  console.log(`[figmig-agent] professional-fast ${model} (${professionalReasoningEffort}, read-only)`);
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startAgentServer().catch((error) => {
    console.error('[figmig-agent] failed to start', error);
    process.exitCode = 1;
  });
}
