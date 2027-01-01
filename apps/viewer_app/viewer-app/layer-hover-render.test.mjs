import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const start = source.indexOf('function setHoveredNode(nextNodeId)');
const end = source.indexOf('function canvasHoverStateAtClientPoint', start);
assert.ok(start >= 0 && end > start);

function createHover({ canPatch = true, audit = false } = {}) {
  const calls = [];
  const state = { hoveredId: null, selectedId: 'selected' };
  const document = { documentElement: { dataset: {} } };
  const context = {
    state,
    document,
    nodeById: new Map([['a', {}], ['b', {}]]),
    performanceAuditBeaconEnabled: audit,
    performance: { now: () => 1 },
    sceneRenderLastStats: { elapsedMs: 3200 },
    refreshSelectionChromeFast(options) {
      assert.equal(options.skipInspector, true);
      calls.push(['chrome', state.hoveredId]);
      return canPatch;
    },
    renderCanvas() { calls.push(['scene', state.hoveredId]); },
  };
  const hover = vm.runInNewContext(`${source.slice(start, end)}; setHoveredNode`, context);
  return { hover, calls, state, document };
}

test('entering and leaving layer rows only repaint chrome when the scene is ready', () => {
  const { hover, calls, state } = createHover();
  hover('a');
  hover('b');
  hover(null);
  assert.deepEqual(calls, [['chrome', 'a'], ['chrome', 'b'], ['chrome', null]]);
  assert.equal(state.selectedId, 'selected');
});

test('a missing or stale scene still receives the full render fallback', () => {
  const { hover, calls } = createHover({ canPatch: false });
  hover('a');
  assert.deepEqual(calls, [['chrome', 'a'], ['scene', 'a']]);
});

test('repeated pointerover events and unknown ids do not trigger extra rendering', () => {
  const { hover, calls, state } = createHover();
  hover('missing');
  hover('a');
  hover('a');
  hover('missing');
  hover(null);
  assert.deepEqual(calls, [['chrome', 'a'], ['chrome', null]]);
  assert.equal(state.hoveredId, null);
});

test('the audit reports which renderer owned the hover without changing selection', () => {
  for (const canPatch of [true, false]) {
    const { hover, document, state } = createHover({ canPatch, audit: true });
    hover('a');
    const sample = JSON.parse(document.documentElement.dataset.viewerLayerHoverAudit);
    assert.equal(sample.fullRender, !canPatch);
    assert.equal(sample.nodeId, 'a');
    assert.equal(state.selectedId, 'selected');
  }
});
