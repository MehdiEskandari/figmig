import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createFigmigCodexBridge,
  installFigmigCodexBridge,
  resolveFigmigClientId,
} from '../figmig-codex-bridge.js';

test('Figmig Codex bridge posts server-side chat requests with viewer context', async () => {
  const calls = [];
  const bridge = createFigmigCodexBridge({
    baseUrl: 'http://127.0.0.1:8130/',
    clientId: 'viewer-test',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 200, json: async () => ({ text: 'Done' }) };
    },
  });

  const response = await bridge.send({
    threadId: 'chat-1',
    prompt: 'Review this selection',
    mode: 'instant',
    context: { file: 'Design.fig', page: { id: '1', name: 'Page' } },
  });

  assert.equal(response.text, 'Done');
  assert.equal(calls[0].url, 'http://127.0.0.1:8130/api/agents/chat');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.clientId, 'viewer-test');
  assert.equal(body.context.file, 'Design.fig');
  assert.equal(body.mode, 'instant');
  assert.equal('apiKey' in body, false);
});

test('Figmig Codex bridge polls and completes bounded viewer commands', async () => {
  const calls = [];
  const bridge = createFigmigCodexBridge({
    baseUrl: 'http://127.0.0.1:8130',
    clientId: 'viewer-command',
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, options });
      if (url.includes('/commands/next')) {
        return { ok: true, status: 200, json: async () => ({ command: { id: 'command-1', type: 'capture_evidence' } }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });

  assert.equal((await bridge.nextCommand()).id, 'command-1');
  await bridge.completeCommand('command-1', { result: { evidence: { width: 320 } } });
  assert.match(calls[0].url, /commands\/next\?clientId=viewer-command$/);
  assert.match(calls[1].url, /commands\/command-1\/result$/);
  assert.equal(JSON.parse(calls[1].options.body).clientId, 'viewer-command');
  assert.equal(JSON.parse(calls[1].options.body).result.evidence.width, 320);
});

test('chat cancellation reaches fetch without serializing the signal or disguising cancellation as offline', async () => {
  const controller = new AbortController();
  const bridge = createFigmigCodexBridge({ fetchImpl: async (_url, options) => {
    assert.equal(options.signal, controller.signal);
    assert.equal('signal' in JSON.parse(options.body), false);
    controller.abort();
    throw new DOMException('Cancelled request', 'AbortError');
  } });
  await assert.rejects(bridge.send({ prompt: 'Held chat' }, { signal: controller.signal }), { name: 'AbortError' });
});

test('Figmig Codex bridge surfaces a useful offline message', async () => {
  const bridge = createFigmigCodexBridge({
    fetchImpl: async () => { throw new Error('connection refused'); },
  });
  await assert.rejects(
    bridge.status(),
    /Start it with npm run start:agents/,
  );
});

test('viewer client id remains stable for a browser session', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  };
  const cryptoObject = { randomUUID: () => 'stable-id' };
  assert.equal(resolveFigmigClientId({ storage, cryptoObject }), 'viewer-stable-id');
  assert.equal(resolveFigmigClientId({ storage, cryptoObject }), 'viewer-stable-id');
});

function installedBridgeHarness(fetchOverride = null) {
  let now = 0;
  let nextTimerId = 1;
  let online = false;
  const timers = new Map();
  const listeners = new Map();
  const calls = { requests: [], snapshots: 0, connections: 0, commands: 0 };
  const response = (payload = {}) => ({ ok: true, status: 200, json: async () => payload });
  const windowObject = {
    sessionStorage: { getItem: () => 'viewer-test' },
    fetch: async (url, options) => {
      calls.requests.push({ url, options, at: now });
      if (fetchOverride) return fetchOverride(url, options, response);
      if (!online) throw new Error('connection refused');
      return response(url.includes('/commands/next') ? { command: null } : { ok: true });
    },
    // The real viewer also treats an installed bridge object as connected.
    // This is deliberately true before any successful HTTP health response.
    FigmigAgents: {
      isConnected: () => true,
      connect() { calls.connections += 1; },
      getSnapshot() { calls.snapshots += 1; return { context: { selection: { id: 'large-branch' } } }; },
      executeCommand() { calls.commands += 1; return { ok: true }; },
    },
    addEventListener(name, callback) { listeners.set(name, callback); },
    setTimeout(callback, delay = 0) {
      const id = nextTimerId++;
      timers.set(id, { callback, at: now + delay, interval: 0 });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    setInterval(callback, delay) {
      const id = nextTimerId++;
      timers.set(id, { callback, at: now + delay, interval: delay });
      return id;
    },
    clearInterval(id) { timers.delete(id); },
  };
  const flush = async () => { for (let turn = 0; turn < 12; turn += 1) await Promise.resolve(); };
  const advance = async (duration) => {
    const end = now + duration;
    while (true) {
      const next = [...timers.entries()].filter(([, timer]) => timer.at <= end)
        .sort((left, right) => left[1].at - right[1].at)[0];
      if (!next) break;
      const [id, timer] = next;
      now = timer.at;
      if (timer.interval) timer.at += timer.interval;
      else timers.delete(id);
      timer.callback();
      await flush();
    }
    now = end;
    await flush();
  };
  installFigmigCodexBridge(windowObject);
  return {
    windowObject, calls, advance, flush,
    setOnline(value) { online = value; },
    emit(name) { listeners.get(name)?.(); },
    requests(path) { return calls.requests.filter((request) => request.url.includes(path)); },
  };
}

test('installed but offline bridge backs off health probes without building selection context', async () => {
  const harness = installedBridgeHarness();
  await harness.advance(60_000);
  assert.equal(harness.calls.snapshots, 0);
  assert.equal(harness.requests('/commands/next').length, 0);
  assert.equal(harness.requests('/context').length, 0);
  const probes = harness.requests('/status');
  assert.ok(probes.length >= 3 && probes.length <= 7, `health requests: ${probes.length}`);
  const gaps = probes.slice(1).map((probe, index) => probe.at - probes[index].at);
  assert.ok(gaps.every((gap, index) => index === 0 || gap >= gaps[index - 1]));
  assert.ok(gaps.at(-1) > gaps[0], 'offline retries must slow down');
});

test('service recovery automatically resumes one context publication and command polling', async () => {
  const harness = installedBridgeHarness();
  harness.setOnline(true);
  await harness.advance(0);
  assert.equal(harness.requests('/status').length, 1);
  assert.equal(harness.requests('/context').length, 1);
  await harness.advance(750);
  assert.equal(harness.requests('/commands/next').length, 1);

  harness.setOnline(false);
  await harness.advance(750);
  const readsAtDisconnection = harness.calls.snapshots;
  const commandAttemptsAtDisconnection = harness.requests('/commands/next').length;
  await harness.advance(10_000);
  assert.equal(harness.calls.snapshots, readsAtDisconnection);
  assert.equal(harness.requests('/commands/next').length, commandAttemptsAtDisconnection);

  harness.setOnline(true);
  await harness.advance(60_000);
  assert.equal(harness.requests('/context').length, 2, 'unchanged context is republished once after recovery');
  assert.ok(harness.requests('/commands/next').length > commandAttemptsAtDisconnection);
  assert.equal(harness.calls.connections, 0, 'existing UI connection semantics remain intact');
});

test('slow health and context requests cannot overlap expensive snapshot generation', async () => {
  let finishHealth;
  let finishContext;
  const health = new Promise((resolve) => { finishHealth = resolve; });
  const context = new Promise((resolve) => { finishContext = resolve; });
  const harness = installedBridgeHarness((url, _options, response) => {
    if (url.includes('/status')) return health;
    if (url.includes('/context')) return context;
    return response({ command: null });
  });
  await harness.advance(30_000);
  assert.equal(harness.requests('/status').length, 1);
  assert.equal(harness.calls.snapshots, 0);
  finishHealth({ ok: true, json: async () => ({ ok: true }) });
  await harness.flush();
  await harness.advance(6_000);
  assert.equal(harness.calls.snapshots, 1);
  assert.equal(harness.requests('/context').length, 1);
  harness.emit('pagehide');
  finishContext({ ok: true, json: async () => ({ ok: true }) });
  await harness.flush();
  const requestsAtStop = harness.calls.requests.length;
  await harness.advance(120_000);
  assert.equal(harness.calls.requests.length, requestsAtStop);
  assert.equal(harness.calls.snapshots, 1);
});

test('a health response arriving after pagehide cannot connect or build context', async () => {
  let finishHealth;
  const harness = installedBridgeHarness(() => new Promise((resolve) => { finishHealth = resolve; }));
  await harness.advance(0);
  harness.emit('pagehide');
  assert.equal(typeof finishHealth, 'function');
  finishHealth({ ok: true, json: async () => ({ ok: true }) });
  await harness.flush();
  await harness.advance(120_000);
  assert.equal(harness.calls.requests.length, 1);
  assert.equal(harness.calls.snapshots, 0);
  assert.equal(harness.calls.connections, 0);
});

test('healthy installed bridge automatically connects and reports command results and execution errors', async () => {
  let connected = false;
  let commandNumber = 0;
  const harness = installedBridgeHarness((url, _options, response) => response(
    url.includes('/commands/next')
      ? { command: { id: `command-${++commandNumber}`, type: 'capture_evidence' } }
      : { ok: true },
  ));
  harness.windowObject.FigmigAgents.isConnected = () => connected;
  harness.windowObject.FigmigAgents.connect = () => { connected = true; harness.calls.connections += 1; };
  harness.windowObject.FigmigAgents.executeCommand = (command) => {
    harness.calls.commands += 1;
    if (command.id === 'command-2') throw new Error('Selection changed');
    return { captured: true };
  };
  await harness.advance(1_500);
  assert.equal(harness.calls.connections, 1);
  assert.equal(harness.calls.commands, 2);
  const reports = harness.requests('/result').map((request) => JSON.parse(request.options.body));
  assert.equal(reports.length, 2);
  assert.deepEqual(reports[0].result, { captured: true });
  assert.equal(reports[1].error, 'Selection changed');
  assert.equal(harness.requests('/status').length, 1, 'viewer command errors do not take the transport offline');
});

test('a polled command arriving after pagehide cannot mutate the viewer', async () => {
  let finishCommand;
  const harness = installedBridgeHarness((url, _options, response) => (
    url.includes('/commands/next')
      ? new Promise((resolve) => { finishCommand = resolve; })
      : response({ ok: true })
  ));
  await harness.advance(750);
  harness.emit('pagehide');
  finishCommand({ ok: true, json: async () => ({ command: { id: 'late-command' } }) });
  await harness.flush();
  assert.equal(harness.calls.commands, 0);
  assert.equal(harness.requests('/result').length, 0);
});

test('unchanged views skip chat snapshots and recover after an agent restart or browser restore', async () => {
  let reset = false, reads = 0, version = 1;
  const h = installedBridgeHarness((url, _options, response) => {
    if (url.includes('/commands/next') && reset) {
      reset = false;
      return response({ contextRequired: true });
    }
    return response({ ok: true });
  });
  const api = h.windowObject.FigmigAgents;
  api.contextKey = () => String(version);
  api.getContext = () => { reads++; return { revision: String(version) }; };
  await h.advance(4500);
  assert.equal(h.calls.snapshots, 0);
  assert.equal(reads, 1);
  reset = true;
  await h.advance(750);
  assert.equal(h.requests('/context').length, 2);
  version++;
  await h.advance(750);
  assert.equal(h.requests('/context').length, 3);
  h.emit('pagehide');
  await h.advance(1500);
  h.emit('pageshow');
  h.emit('pageshow');
  await h.advance(1500);
  assert.equal(h.requests('/context').length, 4);
  assert.equal(h.requests('/status').length, 2);
});

test('duplicated sessions can rotate the copied viewer id and clipped previews keep the selection', async () => {
  let stored = 'viewer-original';
  const clientId = resolveFigmigClientId({
    storage: { getItem: () => stored, setItem: (_, id) => { stored = id; } },
    cryptoObject: { randomUUID: () => 'duplicate' }, fresh: true,
  });
  assert.equal(stored, 'viewer-duplicate');
  const bridge = createFigmigCodexBridge({
    clientId,
    fetchImpl: async (url, { body }) => {
      assert.ok(Buffer.byteLength(body) <= 2 * 1024 * 1024);
      const { context } = JSON.parse(body);
      assert.equal(context.selection.id, 'target');
      assert.equal(context.sceneTruncated, true);
      assert.ok(context.scene.length > 0);
      return Response.json({ ok: true });
    },
  });
  const scene = Array(180).fill({ name: 'م'.repeat(7000) });
  await bridge.publishContext({ selection: { id: 'target' }, scene });
  assert.equal(scene.length, 180);
});

test('viewer publishes the new revision before acknowledging a write and refuses a late command', async () => {
  let revision = '1', n = 0;
  const h = installedBridgeHarness((url, _opts, response) => response(url.includes('/commands/next')
    ? { command: { id: String(++n), type: 'apply_operations', expiresAt: n > 1 ? 1 : Date.now() + 2000 } }
    : { ok: true }));
  const api = h.windowObject.FigmigAgents;
  api.getContext = () => ({ revision });
  api.contextKey = () => revision;
  api.executeCommand = () => { revision = String(Number(revision) + 1); return { applied: 1 }; };
  await h.advance(2250);
  assert.equal(revision, '2');
  const requests = h.calls.requests.filter(r => r.url.endsWith('/context') || r.url.endsWith('/result'));
  assert.equal(JSON.parse(requests[1].options.body).context.revision, '2');
  assert.equal(JSON.parse(requests[2].options.body).result.applied, 1);
  assert.match(JSON.parse(requests[3].options.body).error, /expired/);
});
