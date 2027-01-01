import { existsSync as hasFixture } from 'node:fs';
const missingFixture = !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';
import { decodedCornerRadiiValues } from './corner-smoothing-geometry.js';
import { hoverStructureWorldRectHasArea } from './hover-selection-utils.js';
import { matchingDocumentLayerIds } from './matching-layer-utils.js';
import { createNodeTypeUtils } from './node-type-utils.js';
import { createSceneCoordinateUtils } from './scene-coordinate-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

function fixtureHarness() {
  const manifest = JSON.parse(fs.readFileSync(
    new URL(
      '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
      import.meta.url,
    ),
    'utf8',
  ));
  const byId = new Map(manifest.nodes.map((node) => [node.id, node]));
  const children = new Map();
  manifest.nodes.forEach((node) => {
    const parentId = node.parentId || '';
    if (!children.has(parentId)) children.set(parentId, []);
    children.get(parentId).push(node.id);
  });
  return {
    byId,
    children,
    match: (nodeId) => matchingDocumentLayerIds(nodeId, {
      getNode: (id) => byId.get(id) || null,
      getChildren: (id) => children.get(id) || [],
    }),
  };
}

function nativeHoverHarness() {
  const { byId, children } = fixtureHarness();
  const source = byId.get('1045:2262');
  const peer = byId.get('1045:2266');
  assert.ok(source && peer, 'expected matching video records');
  const state = { prototypePlaybackActive: false, localTextEditor: null, viewport: {} };
  Object.defineProperty(state, 'inspectorTab', {
    get: () => assert.fail('matching chrome must read the current Inspector bridge'),
    set: () => assert.fail('matching chrome must not write retired Inspector state'),
  });
  const inspectorUi = { tab: 'prototype' };
  let page = { id: source.pageId };
  // Explicit fixture world geometry, not a replacement document renderer.
  const worldRects = new Map([[peer.id, { x: 320.125, y: 42.25, width: 240, height: 135 }]]);
  const displayRectForNode = (node) => worldRects.get(node?.id) || null;
  const clipRectFromNode = () => null;
  const roundMetric = Function(`${viewerFunctionSource(viewerSource, 'roundMetric')};return roundMetric;`)();
  const canvasMathHost = () => null;
  const { normalizedRenderRect } = createSceneCoordinateUtils({
    state, roundMetric, canvasMathHost, canvasChromeInsets: () => ({ left: 0, top: 0 }),
    nodeById: byId, displayRectForNode, clipRectFromNode,
  });
  const { nodeEffectivelyVisible } = createVisibilityLockUtils({ getNodeById: (id) => byId.get(id) });
  const { shortType } = createNodeTypeUtils({ nodeById: byId, childrenById: children, state });
  const collaborators = {
    window: { FigmigEditorUI: { readInspectorUi: () => inspectorUi } },
    currentPage: () => page,
    state,
    matchingDocumentLayerIds,
    nodeById: byId,
    childrenById: children,
    nodeEffectivelyVisible,
    displayRectForNode,
    clipRectFromNode,
    normalizedRenderRect,
    hoverStructureWorldRectHasArea,
    roundMetric,
    canvasMathHost,
    decodedCornerRadiiValues,
    shortType,
  };
  const helper = Function(...Object.keys(collaborators), `${[
    'inspectorUiValue', 'figmaCornerRadiiValues', 'outlineCornerRadiusForNode',
    'selectedNodeIsInDocumentPreview', 'translateWorldRect', 'translatedPreviewWorldRect',
    'prototypeMatchingHoverChromeForNode',
  ].map((name) => viewerFunctionSource(viewerSource, name)).join('\n')}
  return prototypeMatchingHoverChromeForNode;`)(...Object.values(collaborators));
  return { byId, source, peer, state, inspectorUi, worldRects, helper, setPage: (next) => { page = next; } };
}

test('Videos Frame interactions supplies matching video and overlay descendants across differently named roots', { skip: missingFixture }, () => {
  const { match } = fixtureHarness();

  assert.deepEqual(match('1045:2262'), ['1045:2262', '1045:2266']);
  assert.deepEqual(match('1045:2266'), ['1045:2262', '1045:2266']);
  assert.deepEqual(match('1045:2278'), ['1045:2278', '1045:2273']);
  assert.deepEqual(match('1045:2273'), ['1045:2278', '1045:2273']);
});

test('Prototype matching hover is transient editor chrome and is excluded from presentation', { skip: missingFixture }, () => {
  const helper = viewerFunctionSource(viewerSource, 'prototypeMatchingHoverChromeForNode');

  assert.match(helper, /inspectorUiValue\(\)\.tab !== 'prototype'/);
  assert.match(helper, /state\.prototypePlaybackActive/);
  assert.match(helper, /matchingDocumentLayerIds\(node\.id/);
  assert.match(helper, /kind: 'prototype-match'/);
  assert.doesNotMatch(helper, /persist|history|localStorage|createElement|setAttribute|aria-/i);

  const runtime = nativeHoverHarness();
  const recordsBefore = structuredClone([...runtime.byId]);
  const stateBefore = structuredClone(runtime.state);
  assert.deepEqual(runtime.helper(runtime.source), [{
    nodeId: runtime.peer.id,
    text: runtime.peer.name,
    worldRect: { x: 320.13, y: 42.25, w: 240, h: 135 },
    cornerRadius: 0,
    kind: 'prototype-match',
  }]);
  assert.deepEqual([...runtime.byId], recordsBefore, 'hover does not author any document record');
  assert.deepEqual(runtime.state, stateBefore, 'hover does not change native state');
});

test('actual matching hover bridge suppresses Design, playback, other Page, text editing, and hidden peers', { skip: missingFixture }, () => {
  const guards = [
    ['Design tab', (runtime) => { runtime.inspectorUi.tab = 'design'; }],
    ['active playback', (runtime) => { runtime.state.prototypePlaybackActive = true; }],
    ['no active Page', (runtime) => { runtime.setPage(null); }],
    ['different active Page', (runtime) => { runtime.setPage({ id: 'another-page' }); }],
    ['local text editor', (runtime) => { runtime.state.localTextEditor = { documentNodeId: runtime.source.id }; }],
    ['direct hidden peer', (runtime) => { runtime.byId.set(runtime.peer.id, { ...runtime.peer, visible: false }); }],
    ['hidden peer ancestor', (runtime) => {
      const parent = runtime.byId.get(runtime.peer.parentId);
      assert.ok(parent, 'fixture peer has a canonical ancestor');
      runtime.byId.set(parent.id, { ...parent, visible: false });
    }],
    ['peer moved to another Page', (runtime) => { runtime.byId.set(runtime.peer.id, { ...runtime.peer, pageId: 'another-page' }); }],
    ['missing peer world geometry', (runtime) => { runtime.worldRects.delete(runtime.peer.id); }],
  ];
  for (const [label, arrange] of guards) {
    const runtime = nativeHoverHarness();
    arrange(runtime);
    const recordsBefore = structuredClone([...runtime.byId]);
    const stateBefore = structuredClone(runtime.state);
    assert.deepEqual(runtime.helper(runtime.source), [], label);
    assert.deepEqual([...runtime.byId], recordsBefore, `${label} leaves records intact`);
    assert.deepEqual(runtime.state, stateBefore, `${label} leaves native state intact`);
  }
});

test('matching hover uses the actual native preview translation for its matching peer', { skip: missingFixture }, () => {
  const runtime = nativeHoverHarness();
  const preview = { branchNodeIds: new Set([runtime.peer.id]), dx: 8, dy: -3 };
  const entries = runtime.helper(runtime.source, preview);
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0].worldRect, { x: 328.13, y: 39.25, w: 240, h: 135 });
  assert.equal(entries[0].kind, 'prototype-match');
  assert.deepEqual(preview, { branchNodeIds: new Set([runtime.peer.id]), dx: 8, dy: -3 });
});

test('matching hover chrome participates in full and fast canvas publication and paints as a solid light-blue outline', () => {
  assert.equal(
    viewerSource.match(/prototypeMatchingHoverChromeForNode\(hovered, documentPreviewState\)/g)?.length,
    2,
  );
  assert.match(
    viewerSource,
    /entry\.kind !== 'prototype-match'/,
  );
  assert.match(
    viewerSource,
    /entry\.kind === 'prototype-match'[\s\S]*?rgba\(\$\{FIGMA_CANVAS_CHROME_BLUE_RGB\}, 0\.72\)[\s\S]*?setLineDash\(\[\]\)/,
  );
});
