import assert from 'node:assert/strict';
import test from 'node:test';
import { createAgentsPromptRunner } from './agents-prompt-controller.js';

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const response = (value = {}) => ({ text: 'Designed', mode: 'standard', actions: [], issues: [], reviewStatus: '', ...value });
function harness(overrides = {}) {
  const records = [], calls = [], controller = new AbortController();
  let live = true, nextId = 0;
  const dependencies = {
    hydrate() { calls.push(['hydrate']); }, threads: () => records,
    persist() { calls.push(['persist', JSON.parse(JSON.stringify(records))]); }, newId: kind => `${kind}-${++nextId}`,
    messageText: message => message.text, methodDefinition: () => ({ requiresFileEvidence: true }),
    selectionContext(id, options) { calls.push(['context', id, options]); return { page: { id: 'page-a' }, selection: { id: id || 'frame-a' } }; },
    async settleDesign() { calls.push(['settle']); },
    async captureReview(id) { calls.push(['capture', id]); return { selectionId: id, imageDataUrl: 'before-or-after', svgMarkup: '<svg/>', width: 20, height: 30 }; },
    async requestReply(request, options) { calls.push(['request', request, options]); return response(); },
    applyActions(actions, context, options) { calls.push(['apply', actions, context, options]); return { applied: actions.length, rejected: 0, error: '' }; },
    nodeExists: () => true, selectedId: () => 'frame-a', now: () => 42,
    ...overrides,
  };
  const operation = { signal: controller.signal, isCurrent: () => live,
    onThread(id) { calls.push(['thread', id]); }, onStatus(text) { calls.push(['status', text]); }, publish() { calls.push(['publish']); } };
  const request = { prompt: 'Rename this frame', threadId: '', preferences: { mode: 'standard', model: 'captured-model', effort: 'high', method: 'captured-method' } };
  return { records, calls, controller, operation, request, dependencies, retire() { live = false; }, run: createAgentsPromptRunner(dependencies) };
}

test('native prompt appends and persists real transcript records with captured preferences and transport signal', async () => {
  const h = harness(); await h.run(h.request, { scopeKey: 'file', pageId: 'page-a' }, h.operation);
  assert.deepEqual(h.records[0].messages.map(message => [message.role, message.text]), [['user', 'Rename this frame'], ['assistant', 'Designed']]);
  const writes = h.calls.filter(call => call[0] === 'persist'); assert.equal(writes.length, 2);
  assert.equal(writes[0][1][0].messages.length, 1); assert.equal(writes[1][1][0].messages.length, 2);
  const [, sent, options] = h.calls.find(call => call[0] === 'request');
  assert.deepEqual([sent.model, sent.effort, sent.method], ['captured-model', 'high', 'captured-method']);
  assert.equal(options.signal, h.controller.signal); assert.equal('signal' in sent, false);
  assert.ok(h.calls.find(call => call[0] === 'context')[2].includeFileEvidence);
});

test('a service reply after scope retirement cannot apply a real rename or persist an assistant reply', async () => {
  const pending = deferred(), h = harness({ requestReply: () => pending.promise });
  const running = h.run(h.request, {}, h.operation); h.retire();
  pending.resolve(response({ mode: 'instant', actions: [{ type: 'rename_selection', targetId: 'frame-a', value: 'Wrong page' }] }));
  await running;
  assert.equal(h.calls.some(call => call[0] === 'apply'), false);
  assert.equal(h.calls.filter(call => call[0] === 'persist').length, 1);
  assert.deepEqual(h.records[0].messages.map(message => message.role), ['user']);
});

for (const phase of ['before-settle', 'before-capture', 'after-settle', 'after-capture', 'review-response']) {
  test(`native prompt retires safely during ${phase}`, async () => {
    const pending = deferred(); let h, started = deferred(), settleCount = 0, captureCount = 0, requestCount = 0;
    h = harness({
      async settleDesign() { settleCount++; if ((phase === 'before-settle' && settleCount === 1) || (phase === 'after-settle' && settleCount === 2)) { started.resolve(); await pending.promise; } },
      async captureReview(id) { captureCount++; if ((phase === 'before-capture' && captureCount === 1) || (phase === 'after-capture' && captureCount === 2)) { started.resolve(); await pending.promise; } return { selectionId: id }; },
      async requestReply() { requestCount++; if (phase === 'review-response' && requestCount === 2) { started.resolve(); await pending.promise; } return response({ mode: 'instant', actions: [{ type: 'rename_selection', targetId: 'frame-a', value: 'Name' }], reviewStatus: 'repair' }); },
    });
    h.request.preferences.mode = 'instant'; const running = h.run(h.request, {}, h.operation);
    await started.promise; h.controller.abort(); pending.resolve(); await running;
    const firstApplied = phase.startsWith('after-') || phase === 'review-response';
    assert.equal(h.calls.filter(call => call[0] === 'apply').length, firstApplied ? 1 : 0, 'only the already completed initial edit can remain');
    assert.equal(h.calls.filter(call => call[0] === 'persist').length, 1);
    assert.deepEqual(h.records[0].messages.map(message => message.role), ['user']);
    if (phase === 'before-settle') assert.equal(captureCount, 0);
    if (phase === 'before-capture') assert.equal(requestCount, 0);
    if (phase === 'after-settle') assert.equal(captureCount, 1);
    if (phase === 'after-capture') assert.equal(requestCount, 1);
  });
}

test('visual review preserves two-repair limit, one initial history entry and immutable dispatch preferences', async () => {
  const pending = deferred(), requests = []; let h;
  h = harness({ async requestReply(request) { requests.push(request); if (requests.length === 1) await pending.promise; return response({ mode: 'instant', actions: [{ type: 'rename_selection', targetId: 'frame-a', value: 'Refined' }], reviewStatus: 'repair' }); } });
  h.request.preferences.mode = 'instant'; const running = h.run(h.request, {}, h.operation);
  while (!requests.length) await Promise.resolve();
  h.request.preferences.model = 'changed-later'; h.request.preferences.method = 'changed-later'; pending.resolve(); await running;
  assert.equal(requests.length, 4); assert.equal(requests.filter(request => request.phase === 'visual-review').length, 3);
  assert.ok(requests.every(request => request.model === 'captured-model' && request.method === 'captured-method'));
  const applied = h.calls.filter(call => call[0] === 'apply'); assert.equal(applied.length, 3);
  assert.equal(applied[0][3], undefined); assert.deepEqual(applied.slice(1).map(call => call[3]), [{ recordHistory: false }, { recordHistory: false }]);
  assert.match(h.records[0].messages.at(-1).text, /safe automatic repair limit/);
  assert.equal(requests[1].visualReview.beforeSvgMarkup, '<svg/>');
});

test('blocked review never applies repair and failed visual evidence never invents a passing result', async () => {
  let requests = 0;
  const h = harness({ async requestReply() { requests++; return response({ mode: 'instant', actions: [{ type: 'rename_selection', targetId: 'frame-a', value: 'Name' }], reviewStatus: requests === 1 ? '' : 'blocked', issues: ['No safe target'] }); } });
  await h.run(h.request, {}, h.operation);
  assert.equal(h.calls.filter(call => call[0] === 'apply').length, 1); assert.match(h.records[0].messages.at(-1).text, /blocked and made no unsafe repair/);
  const failed = harness({ requestReply: async () => response({ mode: 'instant' }), captureReview: async () => { throw new Error('Evidence unavailable'); } });
  await failed.run(failed.request, {}, failed.operation); assert.match(failed.records[0].messages.at(-1).text, /Visual check could not complete: Evidence unavailable/);
  assert.doesNotMatch(failed.records[0].messages.at(-1).text, /check passed/);
});

test('request errors reach the UI while the already saved user message remains; no phantom assistant or extra write', async () => {
  const h = harness({ requestReply: async () => { throw new Error('Offline fixture'); } });
  await assert.rejects(h.run(h.request, {}, h.operation), /Offline fixture/);
  assert.equal(h.calls.filter(call => call[0] === 'persist').length, 1); assert.equal(h.records[0].messages.length, 1);
  h.controller.abort(); await h.run(h.request, {}, h.operation); assert.equal(h.records.length, 1);
});
