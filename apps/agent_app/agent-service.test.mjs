import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { AgentContextStore, normalizeAgentContext } from './context-store.mjs';
import {
  buildCodexPrompt,
  buildInstantCodexPrompt,
  buildVisualReviewPrompt,
  CodexAgentService,
  INSTANT_RESPONSE_SCHEMA,
  VISUAL_REVIEW_RESPONSE_SCHEMA,
  parseInstantResponse,
  parseVisualReviewResponse,
  withDesignMethodReferenceImages,
} from './codex-service.mjs';
import {
  createAgentHttpServer,
  normalizeAgentEffort,
  normalizeAgentMethod,
  normalizeAgentModel,
} from './server.mjs';
import { AGENT_DESIGN_METHODS } from '../viewer_app/viewer-app/agent-design-methods.js';

async function temporaryStore() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'figmig-agent-test-'));
  return new AgentContextStore(path.join(directory, 'state.json'));
}

test('context store persists sanitized viewer context and Codex thread ids', async () => {
  const store = await temporaryStore();
  await store.setContext('viewer-a', {
    file: 'Design.fig',
    page: { id: '1', name: 'Home', ignored: true },
    selection: { id: '2', name: 'Button', type: 'FRAME' },
  });
  await store.setThread('chat-a', 'codex-thread-a');

  const reloaded = new AgentContextStore(store.filePath);
  assert.deepEqual((await reloaded.getContext()).context, {
    file: 'Design.fig',
    page: { id: '1', name: 'Home', type: '' },
    selection: { id: '2', name: 'Button', type: 'FRAME' },
    scene: [],
  });
  assert.equal((await reloaded.getThread('chat-a')).codexThreadId, 'codex-thread-a');
  assert.match(await readFile(store.filePath, 'utf8'), /"version": 1/);
});

test('context store leases bounded viewer commands and records their result', async () => {
  const store = await temporaryStore();
  await store.setContext('viewer-command', {
    file: 'Design.fig',
    page: { id: 'page-1', name: 'Home' },
    selection: { id: 'node-1', name: 'Card', type: 'FRAME' },
  });
  const queued = await store.enqueueCommand({
    clientId: 'viewer-command',
    type: 'capture_evidence',
    payload: { selectionId: 'node-1' },
    expectedContext: { selectionId: 'node-1', pageId: 'page-1' },
  });
  assert.equal(queued.status, 'pending');
  const leased = await store.takeNextCommand('viewer-command');
  assert.equal(leased.id, queued.id);
  assert.equal(leased.status, 'running');
  assert.equal(await store.takeNextCommand('viewer-command'), null);
  const completed = await store.completeCommand(queued.id, {
    clientId: 'viewer-command',
    result: { evidence: { selectionId: 'node-1', imageDataUrl: 'data:image/jpeg;base64,YQ==' } },
  });
  assert.equal(completed.status, 'complete');
  assert.equal((await store.getCommand(queued.id)).result.evidence.selectionId, 'node-1');
});

test('Codex service reuses a thread and keeps canvas context in the prompt', async () => {
  const store = await temporaryStore();
  const runs = [];
  const thread = { id: 'codex-thread-1' };
  const adapter = {
    startThread: () => thread,
    resumeThread: () => { throw new Error('unexpected resume'); },
    run: async (activeThread, input) => {
      runs.push({ activeThread, input });
      return { finalResponse: 'Implemented and tested.' };
    },
    threadId: (activeThread) => activeThread.id,
  };
  const service = new CodexAgentService({ adapter, store, timeoutMs: 1_000 });

  const first = await service.reply({
    threadId: 'chat-1',
    prompt: 'Fix the selected button',
    messages: [{ role: 'user', content: 'Fix the selected button' }],
    context: { file: 'Design.fig', selection: { id: '2', name: 'Button' } },
  });
  const second = await service.reply({
    threadId: 'chat-1',
    prompt: 'Now check hover',
    context: { file: 'Design.fig', selection: { id: '2', name: 'Button' } },
  });

  assert.equal(first.text, 'Implemented and tested.');
  assert.equal(second.text, 'Implemented and tested.');
  assert.equal(runs.length, 2);
  assert.match(runs[0].input, /Fix the selected button/);
  assert.match(runs[0].input, /"name": "Button"/);
  assert.equal((await store.getThread('chat-1')).codexThreadId, 'codex-thread-1');
});

test('Codex prompt defines a bounded local editing contract', () => {
  const prompt = buildCodexPrompt({ prompt: 'Review this', context: {} });
  assert.match(prompt, /repository only/);
  assert.match(prompt, /Never perform external writes/);
  assert.match(prompt, /Network access is disabled/);
});

test('Professional & Fast prompt and parser support bounded multi-layer design plans', () => {
  const context = {
    page: { id: 'page-1', name: 'Page' },
    selection: { id: 'node-1', name: 'Card', type: 'FRAME' },
    scene: [
      { id: 'node-1', parentId: 'page-1', name: 'Card', type: 'FRAME' },
      { id: 'child-1', parentId: 'node-1', name: 'Title', type: 'TEXT' },
    ],
  };
  const prompt = buildInstantCodexPrompt({ prompt: 'Modernize this card and add a badge', context, method: 'modern' });
  const parsed = parseInstantResponse(JSON.stringify({
    text: 'Modernized the card and added a badge.',
    actions: [
      { type: 'patch_node', targetId: 'node-1', parentId: '', ref: '', value: '', payload: '{"fill":"#111827","cornerRadius":24}', index: 0, x: 0, y: 0, width: 0, height: 0 },
      { type: 'create_node', targetId: '', parentId: 'node-1', ref: 'new:badge', value: '', payload: '{"type":"TEXT","text":"New"}', index: 0, x: 0, y: 0, width: 0, height: 0 },
      { type: 'patch_node', targetId: 'outside-scene', parentId: '', ref: '', value: '', payload: '{}', index: 0, x: 0, y: 0, width: 0, height: 0 },
    ],
  }), context);

  assert.match(prompt, /Never edit files, run shell commands, emit JavaScript, or suggest eval/);
  assert.match(prompt, /Never tell the user to switch modes/);
  assert.match(prompt, /BROAD TRANSFORMATION MANDATE/);
  assert.match(prompt, /layoutSizingHorizontal/);
  assert.match(prompt, /DESIGN METHOD: Modern/);
  assert.match(prompt, /dribbble\.com\/tags\/modern-web-design/);
  assert.match(prompt, /never reproduce a single shot/);
  assert.equal(INSTANT_RESPONSE_SCHEMA.properties.actions.maxItems, 96);
  assert.deepEqual(parsed.actions, [
    { type: 'patch_node', targetId: 'node-1', parentId: '', ref: '', value: '', payload: '{"fill":"#111827","cornerRadius":24}', index: 0, x: 0, y: 0, width: 0, height: 0 },
    { type: 'create_node', targetId: '', parentId: 'node-1', ref: 'new:badge', value: '', payload: '{"type":"TEXT","text":"New"}', index: 0, x: 0, y: 0, width: 0, height: 0 },
  ]);
});

test('Professional & Fast uses a separate structured adapter without persisting a Codex thread', async () => {
  const store = await temporaryStore();
  const runs = [];
  const instantAdapter = {
    startThread: () => ({ id: 'instant-thread' }),
    resumeThread: () => { throw new Error('unexpected resume'); },
    run: async (thread, input, options) => {
      runs.push({ thread, input, options });
      return {
        finalResponse: JSON.stringify({
          text: 'Updated the selected layer.',
          actions: [
            { type: 'patch_node', targetId: 'node-1', parentId: '', ref: '', value: '', payload: '{"name":"Hero title"}', index: 0, x: 0, y: 0, width: 0, height: 0 },
          ],
        }),
      };
    },
    threadId: (thread) => thread.id,
  };
  const standardAdapter = {
    startThread: () => { throw new Error('standard adapter should not run'); },
    resumeThread: () => { throw new Error('standard adapter should not run'); },
    run: async () => { throw new Error('standard adapter should not run'); },
    threadId: () => '',
  };
  const service = new CodexAgentService({ adapter: standardAdapter, instantAdapter, store, timeoutMs: 1_000 });
  const reply = await service.reply({
    threadId: 'chat-instant',
    prompt: 'Rename this to Hero title',
    mode: 'instant',
    method: 'file-language',
    context: {
      page: { id: 'page-1', name: 'Page' },
      selection: { id: 'node-1', name: 'Title', type: 'TEXT' },
      scene: [{ id: 'node-1', parentId: 'page-1', name: 'Title', type: 'TEXT' }],
    },
  });

  assert.equal(reply.mode, 'instant');
  assert.equal(reply.actions[0].type, 'patch_node');
  assert.equal(reply.designReference, null);
  assert.equal(runs[0].options.outputSchema, INSTANT_RESPONSE_SCHEMA);
  assert.equal(await store.getThread('chat-instant'), null);
});

test('visual review sends a temporary local screenshot to the selected model and effort', async () => {
  const store = await temporaryStore();
  const factoryCalls = [];
  const reviewedImagePaths = [];
  const reviewedImages = [];
  const instantAdapterFactory = (settings) => {
    factoryCalls.push(settings);
    return {
      startThread: () => ({ id: 'visual-review-thread' }),
      run: async (_thread, input, options) => {
        assert.ok(Array.isArray(input));
        assert.equal(input[0].type, 'text');
        assert.match(input[0].text, /Judge the pixels/);
        assert.match(input[0].text, /first is BEFORE.*second is AFTER/);
        assert.equal(input[1].type, 'local_image');
        assert.equal(input[2].type, 'local_image');
        reviewedImagePaths.push(input[1].path, input[2].path);
        reviewedImages.push(await readFile(input[1].path, 'utf8'), await readFile(input[2].path, 'utf8'));
        assert.equal(options.outputSchema, VISUAL_REVIEW_RESPONSE_SCHEMA);
        return {
          finalResponse: JSON.stringify({
            text: 'Visual check passed.',
            reviewStatus: 'pass',
            issues: [],
            actions: [],
          }),
        };
      },
      threadId: () => '',
    };
  };
  const fallback = {
    startThread: () => { throw new Error('fallback adapter should not run'); },
    resumeThread: () => { throw new Error('fallback adapter should not run'); },
    run: async () => { throw new Error('fallback adapter should not run'); },
    threadId: () => '',
  };
  const service = new CodexAgentService({
    adapter: fallback,
    instantAdapter: fallback,
    instantAdapterFactory,
    store,
    timeoutMs: 1_000,
  });
  const reply = await service.reply({
    threadId: 'chat-visual-review',
    prompt: 'Make this card more polished',
    mode: 'instant',
    model: 'gpt-5.6-terra',
    effort: 'high',
    phase: 'visual-review',
    visualReview: {
      beforeImageDataUrl: 'data:image/png;base64,YmVmb3Jl',
      imageDataUrl: 'data:image/png;base64,YWZ0ZXI=',
      previousResponse: 'Polished the card.',
      pass: 1,
    },
    context: {
      page: { id: 'page-1', name: 'Page' },
      selection: { id: 'node-1', name: 'Card', type: 'FRAME' },
      scene: [{ id: 'node-1', parentId: 'page-1', name: 'Card', type: 'FRAME' }],
    },
  });

  assert.deepEqual(factoryCalls, [{ model: 'gpt-5.6-terra', reasoningEffort: 'high' }]);
  assert.deepEqual(reviewedImages, ['before', 'after']);
  assert.equal(reply.reviewed, true);
  assert.equal(reply.reviewStatus, 'pass');
  assert.equal(reply.actions.length, 0);
  await Promise.all(reviewedImagePaths.map((imagePath) => assert.rejects(access(imagePath), { code: 'ENOENT' })));
});

test('visual review prompt explicitly checks layout quality and request satisfaction', () => {
  const prompt = buildVisualReviewPrompt({
    prompt: 'Fully redesign this page',
    previousResponse: 'Done.',
    context: { selection: { id: 'node-1', name: 'Card' } },
    method: 'minimal',
  });
  assert.match(prompt, /clipping, overflow, overlap/);
  assert.match(prompt, /Compare BEFORE with AFTER/);
  assert.match(prompt, /FULL-REDESIGN GATE/);
  assert.match(prompt, /generic avatars\/silhouettes/);
  assert.match(prompt, /Never turn an inability to repair into a pass/);
  assert.match(prompt, /The actions are the repair/);
  assert.match(prompt, /DESIGN METHOD: Minimal/);
});

test('visual review requires an explicit verdict and never treats an empty repair as a pass', () => {
  const context = {
    page: { id: 'page-1' },
    selection: { id: 'node-1' },
    scene: [{ id: 'node-1', parentId: 'page-1' }],
  };
  const blocked = parseVisualReviewResponse({
    text: 'The requested portrait asset is missing.',
    reviewStatus: 'repair',
    issues: ['Missing exact portrait asset'],
    actions: [],
  }, context);
  assert.equal(blocked.reviewStatus, 'blocked');
  assert.deepEqual(blocked.issues, ['Missing exact portrait asset']);

  const passed = parseVisualReviewResponse({
    text: 'The before/after comparison satisfies the request.',
    reviewStatus: 'pass',
    issues: [],
    actions: [],
  }, context);
  assert.equal(passed.reviewStatus, 'pass');
});

test('agent model, effort, and method values are allowlisted', () => {
  assert.equal(normalizeAgentModel('gpt-5.6-luna'), 'gpt-5.6-luna');
  assert.equal(normalizeAgentModel('untrusted-model'), 'gpt-5.6-sol');
  assert.equal(normalizeAgentEffort('xhigh'), 'xhigh');
  assert.equal(normalizeAgentEffort('untrusted-effort'), 'medium');
  assert.equal(normalizeAgentMethod('editorial'), 'editorial');
  assert.equal(normalizeAgentMethod('untrusted-method'), 'adaptive');
});

test('design methods expose three controllable references and cache one random selection per task', async () => {
  const ids = AGENT_DESIGN_METHODS.map((definition) => definition.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(AGENT_DESIGN_METHODS.length >= 8);
  AGENT_DESIGN_METHODS.filter((definition) => definition.id !== 'file-language').forEach((definition) => {
    assert.ok(definition.researchSources.length >= 2, `${definition.id} should have multiple research sources`);
    assert.equal(definition.referenceImages.length, 3, `${definition.id} should have three curated references`);
    assert.equal(new Set(definition.referenceImages.map((reference) => reference.id)).size, 3);
    definition.referenceImages.forEach((reference) => {
      assert.equal(reference.enabled, true);
      assert.match(reference.id, /^[a-z0-9][a-z0-9-]+$/);
      assert.match(reference.sourceUrl, /^https:\/\/dribbble\.com\//);
      assert.match(reference.imageUrl, /^https:\/\/cdn\.dribbble\.com\//);
    });
  });
  assert.equal(AGENT_DESIGN_METHODS.find((definition) => definition.id === 'file-language').requiresFileEvidence, true);

  const cacheRoot = await mkdtemp(path.join(os.tmpdir(), 'figmig-reference-test-'));
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    });
  };
  let capturedPaths = [];
  try {
    await withDesignMethodReferenceImages('modern', async (paths, selection) => {
      capturedPaths = paths;
      assert.equal(paths.length, 1);
      assert.equal(selection.id, 'modern-museum');
      await Promise.all(paths.map((filePath) => access(filePath)));
    }, { cacheRoot, random: () => 0.999 });
    await withDesignMethodReferenceImages('modern', async (paths, selection) => {
      assert.deepEqual(paths, capturedPaths);
      assert.equal(selection.id, 'modern-museum');
    }, { cacheRoot, random: () => 0.999 });
    assert.equal(fetchCount, 1, 'the selected screenshot should be reused from the local cache');
    await Promise.all(capturedPaths.map((filePath) => access(filePath)));
  } finally {
    globalThis.fetch = originalFetch;
    await rm(cacheRoot, { recursive: true, force: true });
  }
});

test('current-file method keeps bounded sibling-page design evidence', () => {
  const context = normalizeAgentContext({
    file: 'Design.fig',
    page: { id: 'page-1', name: 'Home' },
    fileEvidence: {
      currentPageId: 'page-1',
      pageCount: 2,
      pages: [
        {
          id: 'page-2',
          name: 'Checkout',
          nodeCount: 42,
          topLevel: [{ id: 'frame-2', name: 'Desktop', type: 'FRAME', width: 1440, height: 900, layoutMode: 'VERTICAL' }],
          signals: {
            colors: [{ value: '#111827', count: 12 }],
            fonts: [{ value: 'Inter', count: 8 }],
            cornerRadii: [{ value: '12', count: 6 }],
            spacing: [{ value: '24', count: 10 }],
            textSamples: ['Complete your purchase'],
          },
        },
      ],
    },
  });
  const prompt = buildInstantCodexPrompt({ prompt: 'Extend this page', context, method: 'file-language' });
  assert.equal(context.fileEvidence.pages[0].signals.fonts[0].value, 'Inter');
  assert.match(prompt, /DESIGN METHOD: Based on this design/);
  assert.match(prompt, /Current-file evidence \(authoritative\)/);
  assert.match(prompt, /Complete your purchase/);
});

test('HTTP service publishes context and returns injected Codex replies', async (t) => {
  const store = await temporaryStore();
  const service = {
    reply: async ({ prompt, context, mode, method }) => ({ text: `${prompt}: ${context.selection.name} (${method})`, mode, threadId: 'chat-http' }),
  };
  const server = createAgentHttpServer({
    service,
    store,
    allowedOrigins: new Set(['http://127.0.0.1:8123']),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const response = await fetch(`${baseUrl}/api/agents/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:8123' },
    body: JSON.stringify({
      clientId: 'viewer-http',
      threadId: 'chat-http',
      prompt: 'Review',
      mode: 'instant',
      method: 'editorial',
      context: { selection: { id: '2', name: 'Card', type: 'FRAME' } },
    }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://127.0.0.1:8123');
  const responsePayload = await response.json();
  assert.equal(responsePayload.text, 'Review: Card (editorial)');
  assert.equal(responsePayload.mode, 'instant');

  const contextResponse = await fetch(`${baseUrl}/api/agents/context/latest`);
  assert.equal((await contextResponse.json()).context.selection.name, 'Card');

  const queuedResponse = await fetch(`${baseUrl}/api/agents/commands`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:8123' },
    body: JSON.stringify({
      clientId: 'viewer-http',
      type: 'apply_operations',
      payload: { actions: [{ type: 'set_opacity', targetId: '2', value: '0.97' }] },
      expectedContext: { selectionId: '2' },
    }),
  });
  assert.equal(queuedResponse.status, 202);
  const queued = (await queuedResponse.json()).command;
  const nextResponse = await fetch(`${baseUrl}/api/agents/commands/next?clientId=viewer-http`, {
    headers: { Origin: 'http://127.0.0.1:8123' },
  });
  assert.equal((await nextResponse.json()).command.id, queued.id);
  const resultResponse = await fetch(`${baseUrl}/api/agents/commands/${queued.id}/result`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:8123' },
    body: JSON.stringify({ clientId: 'viewer-http', result: { applied: 1, rejected: 0 } }),
  });
  assert.equal((await resultResponse.json()).command.status, 'complete');
  const commandResponse = await fetch(`${baseUrl}/api/agents/commands/${queued.id}`);
  assert.equal((await commandResponse.json()).command.result.applied, 1);
});

test('HTTP service rejects untrusted browser origins', async (t) => {
  const store = await temporaryStore();
  const server = createAgentHttpServer({
    service: { reply: async () => ({ text: 'no' }) },
    store,
    allowedOrigins: new Set(['http://127.0.0.1:8123']),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/agents/status`, {
    headers: { Origin: 'https://example.com' },
  });
  assert.equal(response.status, 403);
});
