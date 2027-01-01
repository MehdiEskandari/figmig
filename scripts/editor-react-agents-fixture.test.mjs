import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { makePrototypeDocument } from '../apps/viewer_app/viewer-app/make-workspace-controller.js';
import { AGENTS_FIXTURE_MARKER, AGENTS_FIXTURE_SESSION, AGENTS_SETUP_TABS,
  assertAgentsFixture, createAgentsFixture, createAgentsThreads, installAgentsFixtureServices } from './editor-react-agents-capture.mjs';

test('Agents fixture has ordinary exportable frames, real parent geometry, a second scope and literal saved transcript input', () => {
  const fixture = createAgentsFixture(), byId = new Map(fixture.nodes.map(node => [node.id, node]));
  assert.equal(fixture.meta.migration_fixture, AGENTS_FIXTURE_MARKER);
  assert.equal(byId.size, fixture.nodes.length); assert.equal(fixture.pages.length, 2);
  for (const node of fixture.nodes) {
    const parent = byId.get(node.parentId);
    assert.ok(parent || fixture.pages.some(page => page.id === node.parentId));
    assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02);
    assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.childCount, fixture.nodes.filter(child => child.parentId === node.id).length);
    assert.ok(fixture.pages.some(page => page.id === node.pageId));
  }
  assert.equal(byId.get('frame-a').type, 'FRAME'); assert.equal(byId.get('frame-b').type, 'FRAME');
  const threads = createAgentsThreads(1_000_000);
  assert.equal(threads.length, 2); assert.ok(threads[1].updatedAt > threads[0].updatedAt);
  assert.match(threads[0].messages.at(-1).text, /Needle preview/);
  assert.equal(threads[1].messages[0].text, 'Literal <script>fixture</script>');
  assert.deepEqual(AGENTS_SETUP_TABS, ['claude', 'codex', 'cursor', 'xcode', 'vscode', 'gemini', 'kiro', 'other']);
  const generated = makePrototypeDocument({ name: byId.get('frame-a').name, svgMarkup: '<svg></svg>', prompt: 'Make this responsive on a dark background' });
  assert.match(generated, /width:min\(92vw, 960px\)/); assert.match(generated, /background:#111318/);
});

test('Agents browser guard rejects unflagged, remote and real document contexts before any request', async () => {
  const priorCapture = process.env.FIGMIG_EDITOR_AGENTS_CAPTURE, priorFocus = process.env.FIGMIG_EDITOR_FOCUS_CHECK;
  let requests = 0;
  const page = url => ({ url: () => url, request: { get: async () => { requests++; return { ok: () => true, json: async () => createAgentsFixture() }; } } });
  try {
    delete process.env.FIGMIG_EDITOR_AGENTS_CAPTURE; delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;
    await assert.rejects(assertAgentsFixture(page('http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1')), /explicitly/);
    process.env.FIGMIG_EDITOR_AGENTS_CAPTURE = '1';
    for (const url of [
      'https://example.com/design/?manifest=/fixture.json&audit=1',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1&doc=real',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1&branch-id=real',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1&version-id=real',
      'http://127.0.0.1:8123/design/?manifest=/jobs/real/manifest.json&audit=1',
      'http://127.0.0.1:8123/design/?manifest=/fixture.json',
    ]) await assert.rejects(assertAgentsFixture(page(url)));
    assert.equal(requests, 0);
    await assertAgentsFixture(page('http://127.0.0.1:8123/design/?manifest=/agents-fixture.json&audit=1'));
    assert.equal(requests, 1);
    const bad = page('http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1');
    bad.request.get = async () => ({ ok: () => true, json: async () => ({ sourceFile: 'Real document' }) });
    await assert.rejects(assertAgentsFixture(bad));
  } finally {
    if (priorCapture === undefined) delete process.env.FIGMIG_EDITOR_AGENTS_CAPTURE; else process.env.FIGMIG_EDITOR_AGENTS_CAPTURE = priorCapture;
    if (priorFocus === undefined) delete process.env.FIGMIG_EDITOR_FOCUS_CHECK; else process.env.FIGMIG_EDITOR_FOCUS_CHECK = priorFocus;
  }
});

function serviceHarness({ url = 'http://127.0.0.1:8123/design/?manifest=/agents-fixture.json&audit=1', marker = AGENTS_FIXTURE_MARKER } = {}) {
  const listeners = new Map(), connections = [], navigator = {};
  const window = { addEventListener: (name, handler) => listeners.set(name, handler), FigmigAgents: { connect: bridge => connections.push(bridge) } };
  const context = vm.createContext({ URL, location: { href: url }, window, navigator, sessionStorage: { getItem: key => key === AGENTS_FIXTURE_SESSION ? marker : null } });
  vm.runInContext(`(${installAgentsFixtureServices.toString()})(${JSON.stringify({ marker: AGENTS_FIXTURE_MARKER, sessionKey: AGENTS_FIXTURE_SESSION })})`, context);
  return { window, navigator, connections, listeners, fixture: window.__editorAgentsFixture };
}

test('Fixture service installation is session/URL bounded and never constructs a transport or live speech provider', () => {
  for (const options of [{ marker: null }, { url: 'https://example.com/design/?manifest=/agents-fixture.json&audit=1' },
    { url: 'http://localhost:8123/design/?manifest=/agents-fixture.json&audit=1&doc=real' },
    { url: 'http://localhost:8123/agents-fixture.json' }]) {
    const h = serviceHarness(options); assert.equal(h.fixture, undefined); assert.equal(h.window.FIGMIG_ENABLE_CODEX_BRIDGE, undefined);
    assert.equal(h.listeners.size, 0); assert.equal(h.navigator.clipboard, undefined);
  }
  const h = serviceHarness(); assert.equal(h.window.FIGMIG_ENABLE_CODEX_BRIDGE, false);
  assert.equal(h.window.FigmigCodexBridge.send, undefined, 'Status-only fixture must not count as an already connected chat bridge');
  assert.equal(h.window.SpeechRecognition, undefined); assert.equal(h.window.webkitSpeechRecognition, undefined);
  h.listeners.get('figmig:codex-connect-request')(); assert.equal(h.connections.length, 0);
});

test('Fixture bridge/clipboard exercise actual asynchronous boundaries and connect only after the UI event', async () => {
  const h = serviceHarness();
  await assert.rejects(h.window.FigmigCodexBridge.status(), /Fixture bridge is offline/);
  h.fixture.statusMode = 'held'; const status = h.window.FigmigCodexBridge.status();
  assert.equal(h.fixture.statuses.length, 1); h.fixture.statuses.shift().resolve({ ready: true }); await status;
  assert.equal(h.connections.length, 0);
  h.fixture.connectOnRequest = true; h.listeners.get('figmig:codex-connect-request')();
  assert.equal(h.connections.length, 1); const bridge = h.connections[0];
  const reply = bridge.send({ prompt: 'Fixture request', mode: 'standard', privateContext: 'never recorded' });
  assert.equal(h.fixture.calls.length, 1); assert.equal(h.fixture.calls[0].privateContext, undefined);
  assert.equal(h.fixture.replies.length, 1); h.fixture.replies.shift().resolve({ text: '<safe>', mode: 'standard' });
  assert.deepEqual(await reply, { text: '<safe>', mode: 'standard' });
  h.fixture.replyMode = 'error'; await assert.rejects(bridge.send({ prompt: 'Failure' }), /Fixture reply failed/);
  h.fixture.readySetup(); assert.equal(h.window.FigmigCodexBridge, bridge); await bridge.status();
  await h.navigator.clipboard.writeText('Captured locally'); assert.equal(await h.navigator.clipboard.readText(), 'Captured locally');
});
