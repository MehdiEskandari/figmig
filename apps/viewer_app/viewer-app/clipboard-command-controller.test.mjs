import assert from 'node:assert/strict';
import test from 'node:test';

import { createClipboardCommandController } from './clipboard-command-controller.js';

function createStateFixture() {
  return {
    selectedId: 'a',
    selectedLayerTreeId: 'a',
    structuralErasers: [],
  };
}

test('copySelectionCommand copies selection payload and reports success', async () => {
  const payload = {
    nodes: [{ id: 'a' }, { id: 'b' }],
    root_ids: ['a'],
  };
  let copiedText = '';
  let flashMessage = '';
  const state = createStateFixture();
  const controller = createClipboardCommandController({
    buildClipboardPayloadFromSelection: () => payload,
    copyTextToClipboard: async (text) => {
      copiedText = text;
      return true;
    },
    flashToolHint: (message) => {
      flashMessage = message;
    },
    nodeById: new Map([
      ['a', { id: 'a', parentId: 'p1' }],
      ['b', { id: 'b', parentId: 'p1' }],
    ]),
    state,
    captureStructuralEraserForBranch: () => null,
    deleteNodeBranch: () => {},
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {},
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {},
  });

  const result = controller.copySelectionCommand({ cut: false });
  assert.equal(result, true);
  await Promise.resolve();

  assert.equal(flashMessage, 'Copied 2 layers');
  assert.equal(copiedText, JSON.stringify(payload));
  assert.equal(payload.operation, 'copy');
  assert.equal(state.structuralErasers.length, 0);
});

test('copySelectionCommand cuts selection and performs structural cleanup on successful copy', async () => {
  const payload = {
    nodes: [{ id: 'a' }, { id: 'b' }],
    root_ids: ['a'],
  };
  const deleted = [];
  let finalizeArgs = null;
  let flashMessage = '';
  let copyCalled = false;
  let scheduleCalled = 0;
  let historyLabel = '';
  let deleteOptions = null;
  const state = createStateFixture();
  const controller = createClipboardCommandController({
    buildClipboardPayloadFromSelection: () => payload,
    copyTextToClipboard: async (text) => {
      copyCalled = true;
      return true;
    },
    flashToolHint: (message) => {
      flashMessage = message;
    },
    nodeById: new Map([
      ['a', { id: 'a', parentId: 'p1' }],
      ['b', { id: 'b', parentId: 'p1' }],
    ]),
    state,
    captureStructuralEraserForBranch: (rootId) => ({ rootId }),
    deleteNodeBranch: (rootId, options) => {
      deleted.push(rootId);
      deleteOptions = options;
    },
    scheduleStructuralEraserClear: () => {
      scheduleCalled += 1;
    },
    structuralMutationFinalize: (id, options) => {
      finalizeArgs = { id, options };
    },
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: (label) => {
      historyLabel = label;
    },
  });

  const result = controller.copySelectionCommand({ cut: true });
  assert.equal(result, true);
  await Promise.resolve();

  assert.equal(copyCalled, true);
  assert.equal(historyLabel, 'cut selection');
  assert.deepEqual(deleted, ['a']);
  assert.deepEqual(deleteOptions, { preserveComponentInstances: true });
  assert.equal(payload.operation, 'cut');
  assert.equal(state.selectedId, 'p1');
  assert.equal(state.selectedLayerTreeId, 'p1');
  assert.equal(state.structuralErasers.length, 1);
  assert.equal(state.structuralErasers[0].rootId, 'a');
  assert.equal(flashMessage, 'Cut 2 layers');
  assert.equal(scheduleCalled, 1);
  assert.equal(finalizeArgs?.id, 'p1');
  assert.equal(finalizeArgs?.options.previewBranch, false);
});

test('copySelectionCommand returns false when payload is empty', () => {
  let called = false;
  const state = createStateFixture();
  const controller = createClipboardCommandController({
    buildClipboardPayloadFromSelection: () => null,
    copyTextToClipboard: async () => {
      called = true;
      return true;
    },
    flashToolHint: () => {},
    nodeById: new Map(),
    state,
    captureStructuralEraserForBranch: () => null,
    deleteNodeBranch: () => {},
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {},
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {},
  });
  const result = controller.copySelectionCommand();
  assert.equal(result, false);
  assert.equal(called, false);
});

test('cut leaves the document untouched when the system clipboard write fails', async () => {
  let historyCalls = 0;
  let deleteCalls = 0;
  let finalizeCalls = 0;
  const state = createStateFixture();
  const controller = createClipboardCommandController({
    buildClipboardPayloadFromSelection: () => ({
      nodes: [{ id: 'a' }],
      root_ids: ['a'],
    }),
    copyTextToClipboard: async () => false,
    flashToolHint: () => {},
    nodeById: new Map([['a', { id: 'a', parentId: 'p1' }]]),
    state,
    captureStructuralEraserForBranch: () => ({ rootId: 'a' }),
    deleteNodeBranch: () => {
      deleteCalls += 1;
    },
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {
      finalizeCalls += 1;
    },
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {
      historyCalls += 1;
    },
  });

  assert.equal(controller.copySelectionCommand({ cut: true }), true);
  await Promise.resolve();

  assert.equal(historyCalls, 0);
  assert.equal(deleteCalls, 0);
  assert.equal(finalizeCalls, 0);
  assert.equal(state.selectedId, 'a');
  assert.equal(state.selectedLayerTreeId, 'a');
});

test('copySelectionCommand enriches the payload before serializing it', async () => {
  const payload = { nodes: [{ id: 'a' }], root_ids: ['a'] };
  let copiedText = '';
  const controller = createClipboardCommandController({
    buildClipboardPayloadFromSelection: () => payload,
    copyTextToClipboard: async (text) => {
      copiedText = text;
      return true;
    },
    flashToolHint: () => {},
    nodeById: new Map([['a', { id: 'a' }]]),
    state: createStateFixture(),
    captureStructuralEraserForBranch: () => null,
    deleteNodeBranch: () => {},
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {},
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {},
    onCopyPayload: (nextPayload) => {
      nextPayload.animation = { type: 'figma-viewer/animation', tracks: { opacity: [] } };
    },
  });

  assert.equal(controller.copySelectionCommand(), true);
  await Promise.resolve();
  assert.deepEqual(JSON.parse(copiedText).animation, payload.animation);
});

test('copySelectionCommand prefers the structured MIME publisher when available', async () => {
  const payload = { nodes: [{ id: 'a' }], root_ids: ['a'] };
  let structuredPayload = null;
  let plainCalls = 0;
  const controller = createClipboardCommandController({
    buildClipboardPayloadFromSelection: () => payload,
    copyTextToClipboard: async () => {
      plainCalls += 1;
      return true;
    },
    copyClipboardPayload: async (nextPayload) => {
      structuredPayload = nextPayload;
      return true;
    },
    flashToolHint: () => {},
    nodeById: new Map([['a', { id: 'a' }]]),
    state: createStateFixture(),
    captureStructuralEraserForBranch: () => null,
    deleteNodeBranch: () => {},
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {},
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {},
  });
  assert.equal(controller.copySelectionCommand(), true);
  await Promise.resolve();
  assert.equal(structuredPayload, payload);
  assert.equal(plainCalls, 0);
});

test('Paste over selection re-ingests the current system clipboard after reload', async () => {
  const currentPayload = {
    _figma_clipboard: '1',
    nodes: [{ id: 'current' }],
    root_ids: ['current'],
  };
  let pasted = null;
  let flashMessage = '';
  const controller = createClipboardCommandController({
    buildClipboardPayloadFromSelection: () => null,
    copyTextToClipboard: async () => false,
    flashToolHint: (message) => {
      flashMessage = message;
    },
    nodeById: new Map(),
    state: createStateFixture(),
    captureStructuralEraserForBranch: () => null,
    deleteNodeBranch: () => {},
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {},
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {},
    getCachedClipboardPayload: () => null,
    readTextFromClipboard: async () => JSON.stringify(currentPayload),
    parseClipboardPayloadText: (rawText) => JSON.parse(rawText),
    pasteClipboardPayload: (payload, options) => {
      pasted = { payload, options };
      return { ok: true, count: 1 };
    },
  });

  assert.equal(controller.pasteOverSelectionCommand(), true);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(pasted, {
    payload: currentPayload,
    options: { mode: 'over-selection' },
  });
  assert.equal(flashMessage, 'Layer pasted over selection.');
});

test('Paste over selection falls back to cached data only when clipboard reading is denied', async () => {
  const cachedPayload = { nodes: [{ id: 'cached' }], root_ids: ['cached'] };
  const pastedPayloads = [];
  const flashMessages = [];
  const createController = (readTextFromClipboard) => createClipboardCommandController({
    buildClipboardPayloadFromSelection: () => null,
    copyTextToClipboard: async () => false,
    flashToolHint: (message) => flashMessages.push(message),
    nodeById: new Map(),
    state: createStateFixture(),
    captureStructuralEraserForBranch: () => null,
    deleteNodeBranch: () => {},
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {},
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {},
    getCachedClipboardPayload: () => cachedPayload,
    readTextFromClipboard,
    parseClipboardPayloadText: (rawText) => {
      try {
        return JSON.parse(rawText);
      } catch (_) {
        return null;
      }
    },
    pasteClipboardPayload: (payload) => {
      pastedPayloads.push(payload);
      return payload ? { ok: true, count: 1 } : { ok: false, count: 0 };
    },
  });

  assert.equal(createController(async () => null).pasteOverSelectionCommand(), true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(pastedPayloads[0], cachedPayload);

  assert.equal(createController(async () => 'new unrelated text').pasteOverSelectionCommand(), true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(pastedPayloads[1], null, 'successful clipboard read must not reuse stale cached data');
  assert.equal(flashMessages.at(-1), 'Copy a layer before using Paste over selection.');
});

test('Paste over selection uses MIME-aware reload ingress before the legacy text reader', async () => {
  const currentPayload = {
    _figma_clipboard: '1',
    nodes: [{ id: 'current' }],
    root_ids: ['current'],
  };
  let pasted = null;
  let legacyReads = 0;
  const controller = createClipboardCommandController({
    buildClipboardPayloadFromSelection: () => null,
    copyTextToClipboard: async () => false,
    flashToolHint: () => {},
    nodeById: new Map(),
    state: createStateFixture(),
    captureStructuralEraserForBranch: () => null,
    deleteNodeBranch: () => {},
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {},
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {},
    getCachedClipboardPayload: () => ({ root_ids: ['stale'] }),
    readClipboardPayload: async () => ({ available: true, payload: currentPayload }),
    readTextFromClipboard: async () => {
      legacyReads += 1;
      return '';
    },
    pasteClipboardPayload: (payload) => {
      pasted = payload;
      return { ok: true, count: 1 };
    },
  });
  assert.equal(controller.pasteOverSelectionCommand(), true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(pasted, currentPayload);
  assert.equal(legacyReads, 0);
});

const flushClipboardPromises = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
test('retired copy/cut continuations preserve document, history, selection and hints and thread the guard', async () => {
  for (const structured of [false, true]) for (const outcome of ['success', 'blocked', 'reject']) {
    let finish, current = true, seenGuard;
    const effects = [], state = createStateFixture(), original = structuredClone(state);
    const publisher = (_, options) => { seenGuard = options?.isCurrent; return new Promise((resolve, reject) => { finish = () => outcome === 'reject' ? reject(new Error('Denied')) : resolve(outcome === 'success'); }); };
    const controller = createClipboardCommandController({
      buildClipboardPayloadFromSelection: () => ({ nodes: [{ id: 'a' }], root_ids: ['a'] }),
      ...(structured ? { copyClipboardPayload: publisher } : { copyTextToClipboard: publisher }),
      flashToolHint: value => effects.push(['hint', value]), nodeById: new Map([['a', { id: 'a', parentId: 'p1' }]]), state,
      pushLocalHistorySnapshot: () => effects.push('history'), deleteNodeBranch: () => effects.push('delete'),
      withLocalHistorySuppressed: callback => callback(), captureStructuralEraserForBranch: () => ({ rootId: 'a' }),
      structuralMutationFinalize: () => effects.push('finalize'), scheduleStructuralEraserClear: () => effects.push('eraser'),
    });
    const isCurrent = () => current;
    assert.equal(controller.copySelectionCommand({ cut: true, isCurrent }), true);
    assert.equal(seenGuard, isCurrent);
    current = false; finish(); await flushClipboardPromises();
    assert.deepEqual(effects, []); assert.deepEqual(state, original);
  }
});

test('a current rejected clipboard publisher reports blocked once without an unhandled rejection', async () => {
  const hints = [];
  const controller = createClipboardCommandController({ buildClipboardPayloadFromSelection: () => ({ nodes: [{ id: 'a' }], root_ids: ['a'] }), copyTextToClipboard: () => Promise.reject(new Error('Denied')), flashToolHint: message => hints.push(message) });
  assert.equal(controller.copySelectionCommand(), true); await flushClipboardPromises();
  assert.deepEqual(hints, ['Clipboard access blocked']);
});

test('retired Paste over selection cannot apply MIME/text results or denied-read cached fallback', async () => {
  for (const mime of [false, true]) for (const outcome of ['success', 'denied', 'reject']) {
    let settle, current = true;
    const effects = [], payload = { nodes: [{ id: 'current' }], root_ids: ['current'] }, cached = { nodes: [{ id: 'cached' }], root_ids: ['cached'] };
    const reader = () => new Promise((resolve, reject) => { settle = () => outcome === 'reject' ? reject(new Error('Denied')) : resolve(mime ? { available: outcome === 'success', payload } : outcome === 'success' ? JSON.stringify(payload) : null); });
    const controller = createClipboardCommandController({
      getCachedClipboardPayload: () => cached, ...(mime ? { readClipboardPayload: reader } : { readTextFromClipboard: reader }),
      parseClipboardPayloadText: text => { effects.push('parse'); return JSON.parse(text); },
      pasteClipboardPayload: value => { effects.push(value); return { ok: true, count: 1 }; }, flashToolHint: text => effects.push(text),
    });
    assert.equal(controller.pasteOverSelectionCommand({ isCurrent: () => current }), true);
    current = false; settle(); await flushClipboardPromises(); assert.deepEqual(effects, []);
  }
});

test('already retired copy/paste avoids source reads and synchronous fallback, and reentrant copy preparation cannot publish', () => {
  const unexpected = () => { throw new Error('Retired source read'); };
  const controller = createClipboardCommandController({ buildClipboardPayloadFromSelection: unexpected, getCachedClipboardPayload: unexpected });
  assert.equal(controller.copySelectionCommand({ isCurrent: () => false }), false);
  assert.equal(controller.pasteOverSelectionCommand({ isCurrent: () => false }), false);
  let current = true, writes = 0;
  const reentrant = createClipboardCommandController({ buildClipboardPayloadFromSelection: () => ({ nodes: [{ id: 'a' }], root_ids: ['a'] }), onCopyPayload: () => { current = false; }, copyTextToClipboard: () => { writes++; return Promise.resolve(true); } });
  assert.equal(reentrant.copySelectionCommand({ isCurrent: () => current }), false); assert.equal(writes, 0);
});
