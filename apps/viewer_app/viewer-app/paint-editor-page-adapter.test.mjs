import assert from 'node:assert/strict';
import test from 'node:test';
import { createPagePaintEditorAdapter } from './paint-editor-page-adapter.js';
import { createToolPaintTestHarness } from './paint-editor-tool-test-support.mjs';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';

const target = Object.freeze({ collection: 'pageBackground', index: 0 });
const hex = Object.freeze({ kind: 'field', field: 'hex' });

/** Actual installed native Page factory, auxiliary writes/epochs, Page history
 * snapshots and typed picker store. Browser/render observers and the unmounted
 * Page-core host are explicit ports; mounted entrance/focus/Undo/reload are
 * verified separately by the private browser fixture. */
function harness(options = {}) {
  return createToolPaintTestHarness({ ...options, collection: 'pageBackground',
    createEngine({ api, env, state, calls, bridge, ready, player, actorEpoch, permission }) {
      state.activeToolbarMode = 'design';state.activeTool = 'move';
      const page = api.pageById.get(state.pageId);
      Object.assign(page, { privateMetadata: { keep: [1, 2] }, variableModeBySet: [] });
      calls.effects = [];calls.page = 0;
      Object.assign(api, { createPagePaintEditorAdapter, data: { pages: [page] },
        nativeInspectorPage: null, nativePagePaintEditor: null, inspectorPageReady: ready,
        inspectorPageWriting: 0, inspectorPageCancelPending: false, inspectorPageCancelQueued: false, inspectorPageEpoch: 0,
        localHistory: { undo: [], redo: ['retained-redo'], applying: false, suppressRecordDepth: 0 }, CONST: { LOCAL_HISTORY_LIMIT: 2 },
        cloneHistoryValue: structuredClone, FIGMA_CANVAS_COLOR: 'rgba(30,30,30,1)',
        getInspectorPageContext() {
          const available = ready && !player && state.activeToolbarMode === 'design' && state.activeTool === 'move';
          return { scopeKey: 'page-fixture', documentId: 'fixture', actorKey: `actor:${actorEpoch()}`, pageId: state.pageId,
            routeKey: state.activeToolbarMode, selectionKey: JSON.stringify([state.selectedId || '', state.pageId]), generation: api.pageSwitchSettleToken,
            permissionEpoch: api.inspectorAppearanceEpoch, editorEpoch: api.inspectorPageEpoch, available, editable: available && permission() };
        },
        syncCanvasColorVariable(record) { calls.effects.push(['canvas', structuredClone(record)]); },
        mirrorPageMutationToRealtime(id) { calls.effects.push(['realtime', id, api.localHistory.undo.length]);options.onMirror?.(api); },
        persistLocalScene() { calls.effects.push(['persist']); },
      });
      const sessions = api.sessions = createInspectorSessionCoordinator();
      sessions.register('page', { interactionId: () => api.nativePagePaintEditor?.interaction(),
        writing: () => api.inspectorPageWriting > 0, requestCancel: () => { api.inspectorPageCancelPending = true; },
        cancel: () => env.cancelInspectorPageBeforeTransition() });
      api.prepareInspectorSessionMutation = metadata => sessions.beforeMutation(metadata);
      api.window.FigmigEditorUI = { readPaintEditorUi: bridge.readUi, publishPaintEditor: bridge.publish,
        publishInspectorPage() { calls.page++; }, cancelInspectorPageInteractions() {},
        // There is no mounted host in this native operation harness.
        isPaintEditorOpen: () => false };
      if (options.rejectInstall) {
        const install = env.installNativePaintAuxiliaryPlan;
        api.installNativePaintAuxiliaryPlan = plan => { install(plan);return false; };
      }
      return api.nativePagePaintEditor = env.createNativePagePaintEditor();
    },
  });
}

test('Page uses its captured solid-only variant and rejects unsupported paint, definition and nested-stop targets', () => {
  const h = harness();assert.equal(h.open(target), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().snapshot.variant.name, 'page');
  assert.equal(h.ui().snapshot.tabs.length, 1);assert.equal(h.ui().snapshot.paintType.visible, false);
  assert.equal(h.ui().snapshot.create.visible, false);assert.equal(h.ui().snapshot.blend.visible, false);
  assert.equal(h.ui().execute({ kind: 'paint-type', value: 'GRADIENT_LINEAR' }), false);
  assert.equal(h.ui().execute({ kind: 'create-definition', entryType: 'style' }), false);
  assert.equal(h.open({ ...target, gradientStopIndex: 0 }), false);
  assert.equal(h.api.localHistory.undo.length, 0);assert.deepEqual(h.calls.reports, []);
});

test('multiple live Page color previews produce one actual background-only history entry before publication', () => {
  const h = harness(), page = h.api.pageById.get('page'), before = structuredClone(page);
  assert.equal(h.open(target), true);assert.equal(h.ui().begin(hex), true);
  assert.equal(h.ui().setDraft('112233'), true);assert.equal(h.ui().setDraft('3366AA'), true);
  assert.deepEqual(h.ui().finish('enter'), { status: 'committed', accepted: true });assert.equal(h.ui().snapshot.color.hex, '3366AA');
  assert.equal(h.api.localHistory.undo.length, 1);
  assert.deepEqual(h.api.localHistory.undo[0].background, { backgroundColor: before.backgroundColor, backgroundVisible: true });
  assert.equal(h.api.localHistory.undo[0].kind, 'page-background');
  assert.equal(h.api.pageById.get('page'), page);assert.deepEqual(page.privateMetadata, before.privateMetadata);
  assert.deepEqual(page.variableModeBySet, before.variableModeBySet);
  assert.deepEqual(h.calls.effects.filter(call => call[0] === 'realtime').map(call => call[2]), [1, 1]);
  assert.equal(h.calls.canvas, 0);assert.equal(h.calls.legacy, 0);assert.deepEqual(h.calls.reports, []);
});

test('input Escape keeps accepted previews while pointer Escape restores exact absent fields and bounded history', () => {
  const h = harness(), page = h.api.pageById.get('page');
  h.open(target);h.ui().begin(hex);h.ui().setDraft('112233');assert.deepEqual(h.ui().finish('escape'), { status: 'committed', accepted: true });
  assert.equal(h.ui().snapshot.color.hex, '112233');assert.equal(h.api.localHistory.undo.length, 1);
  h.ui().close();delete page.backgroundColor;delete page.backgroundVisible;
  h.env.paintAuxiliaryRecordVersions.set(page, 10);
  const first = { label: 'first' }, second = { label: 'second' }, redo = ['original-redo'];
  h.api.localHistory.undo = [first, second];h.api.localHistory.redo = redo;
  const before = structuredClone(page);assert.equal(h.open(target), true);
  assert.equal(h.ui().begin({ kind: 'alpha' }, 17), true);assert.equal(h.ui().previewPointer(17, .4), true);
  assert.equal(h.api.localHistory.undo.length, 2);assert.notEqual(h.api.localHistory.undo[0], first);
  assert.deepEqual(h.ui().finish('escape'), { status: 'cancelled', accepted: true });assert.deepEqual(page, before);
  assert.deepEqual(h.api.localHistory.undo, [first, second]);assert.equal(h.api.localHistory.redo, redo);
  assert.equal(h.env.paintAuxiliaryRecordVersions.get(page), 12);assert.deepEqual(h.calls.reports, []);
});

test('foreign same-ID replacement and same-record ABA revisions retire a pointer without restoring newer Page fields', () => {
  for (const replace of [true, false]) {
    const h = harness(), page = h.api.pageById.get('page');h.open(target);
    assert.equal(h.ui().begin({ kind: 'alpha' }, 2), true);assert.equal(h.ui().previewPointer(2, .4), true);
    const foreign = replace ? { ...page, backgroundColor: '#AAEEFF' } : page;
    if (!replace) h.env.patchPaintAuxiliaryRecord(foreign, { backgroundColor: '#AAEEFF' });
    h.api.pageById.set('page', foreign);h.api.data.pages[0] = foreign;
    h.ui().publish();assert.equal(h.ui().finish('cancel'), null);
    assert.equal(foreign.backgroundColor, '#AAEEFF');assert.equal(h.ui().editorToken, null);
    assert.equal(h.api.localHistory.undo.length, 1);assert.deepEqual(h.calls.reports, []);
  }
});

test('a partial silent install is rejected, restores only its owned fields and never publishes or allocates history', () => {
  const h = harness({ rejectInstall: true }), page = h.api.pageById.get('page'), before = structuredClone(page);
  h.open(target);h.ui().begin(hex);assert.equal(h.ui().setDraft('112233'), false);
  assert.deepEqual(page, before);assert.equal(h.api.localHistory.undo.length, 0);
  assert.deepEqual(h.api.localHistory.redo, ['retained-redo']);assert.deepEqual(h.calls.effects, []);
  assert.equal(h.env.paintAuxiliaryRecordVersions.get(page), 2);assert.deepEqual(h.calls.reports, []);
});

test('Page EyeDropper adopts one discrete history step and an actor-retired response cannot write', async () => {
  const h = harness({ eyedropper: true });h.open(target);
  const first = h.ui().request({ kind: 'eyedropper' });
  h.calls.samples[0].resolve({ sRGBHex: '#3366AA' });assert.equal(await first, true);
  assert.equal(h.ui().snapshot.color.hex, '3366AA');assert.equal(h.api.localHistory.undo.length, 1);
  const page = structuredClone(h.api.pageById.get('page')), second = h.ui().request({ kind: 'eyedropper' });
  h.changeActor();assert.equal(h.calls.samples[1].options.signal.aborted, true);
  h.calls.samples[1].resolve({ sRGBHex: '#EEAABB' });assert.equal(await second, false);
  assert.deepEqual(h.api.pageById.get('page'), page);assert.equal(h.api.localHistory.undo.length, 1);
  assert.deepEqual(h.calls.reports, []);
});

test('reentrant foreign publication is vetoed until the acknowledged Page write drains', async () => {
  let foreign;
  const h = harness({ onMirror(api) { foreign = api.sessions.beforeMutation({ interactionId: 'foreign' }); } });
  h.open(target);h.ui().begin(hex);assert.equal(h.ui().setDraft('112233'), true);assert.equal(foreign, false);
  assert.equal(h.api.localHistory.undo.length, 1);await Promise.resolve();
  assert.equal(h.api.inspectorPageWriting, 0);assert.equal(h.api.inspectorPageCancelPending, false);
  assert.equal(h.api.inspectorPageEpoch, 1);h.ui().publish();assert.equal(h.ui().editorToken, null);
  assert.deepEqual(h.env.rgbaParts(h.api.pageById.get('page').backgroundColor), { r: 17, g: 34, b: 51, a: 1 });assert.deepEqual(h.calls.reports, []);
});

test('Page actor, permission and navigation retirement cannot continue a captured color gesture', () => {
  for (const retire of [h => h.changeActor(), h => h.permission(false), h => { h.state.pageId = 'another-page';h.ui().publish(); }]) {
    const h = harness();h.open(target);h.ui().begin(hex);retire(h);
    assert.equal(h.ui().setDraft('112233'), false);assert.equal(h.ui().editorToken, null);
    assert.equal(h.api.localHistory.undo.length, 0);assert.deepEqual(h.calls.reports, []);
  }
});

test('asynchronous EyeDropper publication keeps the Page write guard after its synchronous install has returned', async () => {
  let foreign;
  const h = harness({ eyedropper: true, onMirror(api) { foreign = api.sessions.beforeMutation({ interactionId: 'foreign' }); } });
  h.open(target);const request = h.ui().request({ kind: 'eyedropper' });
  h.calls.samples[0].resolve({ sRGBHex: '#3366AA' });await request;
  assert.equal(foreign, false);assert.equal(h.api.localHistory.undo.length, 1);
  await Promise.resolve();assert.equal(h.api.inspectorPageWriting, 0);assert.equal(h.api.inspectorPageCancelPending, false);
  assert.equal(h.api.inspectorPageEpoch, 1);assert.deepEqual(h.calls.reports, []);
});

test('the actual Page swatch command adopts its captured auxiliary write and one discrete history step', () => {
  for (const color of ['#303745', '303745']) {
    const h = harness();h.open(target);
    assert.equal(h.ui().execute({ kind: 'swatch', color, opacity: 1 }), true, h.calls.reports.map(String).join('\n'));
    assert.equal(h.ui().snapshot.color.hex, '303745');assert.equal(h.api.localHistory.undo.length, 1);
    assert.deepEqual(h.calls.reports, []);
  }
});
