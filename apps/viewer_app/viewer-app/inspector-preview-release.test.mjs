import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function harness(owner = 'appearance') {
  let active = `${owner}:gesture`, released = 0;
  const pending = new Map();let timerId = 0;
  const state = { inspectorMutationPreview: { interactionId: active, nodeId: 'shape' },
    inspectorMutationPreviewReleaseTimer: 0, inspectorMutationPreviewReleaseFrames: 0 };
  const inspectorSessions = createInspectorSessionCoordinator();
  const unregister = inspectorSessions.register(owner, {
    interactionId: () => active, writing: () => false,
    cancel: () => { active = null;return true; }, requestCancel: () => {},
  });
  const env = { state, inspectorSessions, document: { activeElement: null },
    window: { setTimeout(callback) { pending.set(++timerId, callback);return timerId; } },
    inspectorPreviewCanReleaseToDocumentRaster: () => true,
    endInspectorMutationPreview() { released++;state.inspectorMutationPreview = null; },
  };
  for (const name of ['inspectorMutationPreviewReleaseBlocked', 'scheduleInspectorMutationPreviewRelease']) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  }
  return { env, state, unregister, released: () => released,
    finish() { active = null; },
    advance() {
      const callbacks = [...pending.values()];pending.clear();
      callbacks.forEach(callback => callback());
    },
  };
}

for (const owner of ['position', 'layout', 'appearance']) {
  test(`${owner}: completed raster cannot release the preview during its native gesture`, () => {
    const h = harness(owner);
    h.env.scheduleInspectorMutationPreviewRelease();
    for (let frame = 0; frame < 4; frame++) h.advance();
    assert.equal(h.released(), 0, 'A current native gesture owns its preview even without a legacy scrub or focused input');
    assert.equal(h.state.inspectorMutationPreviewReleaseFrames, 0);
    h.finish();h.advance();assert.equal(h.released(), 0, 'Terminal still requires the first ready sample');
    h.advance();assert.equal(h.released(), 1, 'The second ready sample releases after the native terminal');
  });
}

test('an unrelated or unregistered gesture cannot pin an older preview', () => {
  const h = harness();h.state.inspectorMutationPreview.interactionId = 'older:gesture';
  assert.equal(h.env.inspectorMutationPreviewReleaseBlocked(), false);
  h.state.inspectorMutationPreview.interactionId = 'appearance:gesture';h.unregister();
  assert.equal(h.env.inspectorMutationPreviewReleaseBlocked(), false);
});

for (const owner of ['position', 'layout', 'appearance']) {
  test(`${owner}: a focused typed field releases its completed preview without requiring blur`, () => {
    const h = harness(owner);
    const selector = owner === 'position' ? '[data-inspector-position-field]'
      : `[data-inspector-${owner}-focus^="field:"]`;
    const input = { matches: selectors => selectors.split(',').map(part => part.trim()).includes(selector) };
    h.env.document.activeElement = { closest: candidate => candidate === '.design-inline-editor' ? input : null };
    h.env.scheduleInspectorMutationPreviewRelease();
    h.advance();h.advance();assert.equal(h.released(), 0, 'The native token retains a live focused edit');
    h.finish();h.advance();h.advance();
    assert.equal(h.released(), 1, 'A committed typed edit no longer depends on the legacy CSS focus guard');
  });
}

test('legacy scrub, text input and canvas drags keep their existing release guards', () => {
  const h = harness();h.finish();
  h.env.document.activeElement = { closest: selector => selector === '.design-inline-editor' ? {} : null };
  assert.equal(h.env.inspectorMutationPreviewReleaseBlocked(), true);
  h.env.document.activeElement = null;
  for (const key of ['nodeResize', 'nodeRotate', 'documentTextPathStartDrag', 'documentRadiusDrag', 'documentVectorPointDrag', 'autoLayoutGapDrag', 'autoLayoutPaddingDrag']) {
    h.state[key] = {};assert.equal(h.env.inspectorMutationPreviewReleaseBlocked(), true, key);h.state[key] = null;
  }
  h.state.numericScrub = { active: true };assert.equal(h.env.inspectorMutationPreviewReleaseBlocked(), true);
  h.state.numericScrub.active = false;assert.equal(h.env.inspectorMutationPreviewReleaseBlocked(), false);
});
