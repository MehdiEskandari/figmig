import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function harness(kind) {
  const captured = { id: 'captured', pageId: 'page', x: 10, y: 20, width: 30, height: 40 };
  const selected = { ...captured, id: 'later-selection', x: 200 };
  const state = {}, calls = { selection: 0, paintEnd: 0, inspectorEnd: 0 };
  const env = { state, nodeById: new Map([[captured.id, captured], [selected.id, selected]]),
    currentPage: () => ({ id: 'page' }), selectedNode() { calls.selection++;return selected; },
    localHistory: { undo: [] }, paintMutationPreviewFallbackTimer: 0,
    window: { setTimeout: () => 1, clearTimeout() {} }, performance: { now: () => 100 },
    endPaintMutationPreview() { calls.paintEnd++;state.paintMutationPreview = null; },
    endInspectorMutationPreview() { calls.inspectorEnd++;state.inspectorMutationPreview = null; },
    captureLocalHistoryCursor: () => ({ position: 2 }), documentContentRevision: 5,
    useDocumentTiles: false, sceneDocumentGpuReady: () => false,
    normalizedRenderRect: value => ({ ...value }), visibleRectForNode: value => value,
    displayRectForNode: value => value, cloneNodeRecord: value => structuredClone(value),
    inspectorPipelineAudit: { previewBegins: 0 },
  };
  const name = kind === 'paint' ? 'beginPaintMutationPreview' : 'beginInspectorMutationPreview';
  const invoke = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  const field = kind === 'paint' ? 'paintMutationPreview' : 'inspectorMutationPreview';
  return { env, state, calls, captured, selected, field,
    begin: options => kind === 'paint' ? invoke('fills', 0, options) : invoke('appearance', options),
    preview: () => state[field] };
}

function releaseHarness() {
  let active = 'paint:current';
  const state = { paintMutationPreview: { nodeId: 'shape', interactionId: active } }, frames = [];
  const inspectorSessions = createInspectorSessionCoordinator();
  inspectorSessions.register('paint', { interactionId: () => active, writing: () => false,
    cancel: () => { active = null;return true; }, requestCancel() {} });
  const env = { state, inspectorSessions, sceneDocumentSnapshot: null,
    inspectorPreviewCanReleaseToDocumentRaster: () => true,
    window: { requestAnimationFrame: callback => frames.push(callback) },
    endPaintMutationPreview() { state.paintMutationPreview = null; },
  };
  for (const name of ['paintMutationPreviewCanReleaseToDocumentRaster', 'schedulePaintMutationPreviewRelease']) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  }
  return { env, state, finish() { active = null; },
    advance() { const pending = frames.splice(0);pending.forEach(callback => callback()); } };
}

test('a current captured paint gesture retains preview even when its raster is ready', () => {
  const h = releaseHarness(), preview = h.state.paintMutationPreview;
  assert.equal(h.env.paintMutationPreviewCanReleaseToDocumentRaster(), false);
  h.env.schedulePaintMutationPreviewRelease();h.advance();h.advance();
  assert.equal(h.state.paintMutationPreview, preview);
  h.finish();h.env.schedulePaintMutationPreviewRelease();h.advance();
  assert.equal(h.state.paintMutationPreview, preview);
  h.advance();assert.equal(h.state.paintMutationPreview, null);
});

test('queued paint raster handoff cannot release a newer preview before either animation frame', () => {
  for (const completedFrames of [0, 1]) {
    const h = releaseHarness();h.finish();h.env.schedulePaintMutationPreviewRelease();
    if (completedFrames) h.advance();
    const newer = { nodeId: 'other', interactionId: 'paint:replacement' };
    h.state.paintMutationPreview = newer;h.advance();h.advance();
    assert.equal(h.state.paintMutationPreview, newer);
  }
});

for (const kind of ['paint', 'inspector']) {
  test(`${kind}: captured primary owns native preview without reading a later selection`, () => {
    const h = harness(kind);
    h.begin({ capturedNode: h.captured, interactionId: 'captured:gesture', isCurrent: () => true });
    assert.equal(h.preview()?.nodeId, h.captured.id);
    assert.equal(h.preview()?.interactionId, 'captured:gesture');
    assert.equal(h.calls.selection, 0);
    if (kind === 'inspector') {
      assert.deepEqual(h.preview().originalSelectionNode, h.captured);
      assert.notEqual(h.preview().originalSelectionNode, h.captured);
      assert.equal(h.preview().originalPositionX, 10);
    }
  });

  test(`${kind}: missing, stale, off-page or unguarded captured target cannot retire a newer preview`, () => {
    for (const failure of ['missing', 'lease', 'unguarded', 'replacement', 'off-page']) {
      const h = harness(kind), newer = { nodeId: h.selected.id, interactionId: 'newer:gesture' };
      h.state[h.field] = newer;
      const options = { capturedNode: h.captured, interactionId: 'old:gesture', isCurrent: () => true };
      if (failure === 'missing') options.capturedNode = null;
      if (failure === 'lease') options.isCurrent = () => false;
      if (failure === 'unguarded') delete options.isCurrent;
      if (failure === 'replacement') h.env.nodeById.set(h.captured.id, { ...h.captured });
      if (failure === 'off-page') h.captured.pageId = 'other-page';
      h.begin(options);
      assert.equal(h.preview(), newer, failure);
      assert.deepEqual(h.calls, { selection: 0, paintEnd: 0, inspectorEnd: 0 }, failure);
    }
  });

  test(`${kind}: existing native callers retain their current-selection preview`, () => {
    const h = harness(kind);
    h.begin({ interactionId: 'legacy:gesture' });
    assert.equal(h.preview().nodeId, h.selected.id);
    assert.equal(h.preview().interactionId, 'legacy:gesture');
    assert.equal(h.calls.selection, 1);
  });
}
