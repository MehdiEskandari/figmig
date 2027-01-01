import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeMatchingVariantNodeIds,
  prototypeOverlayPlacement,
  prototypeOverlaySettings,
  prototypeTransitionCss,
} from './prototype-playback-utils.js';
import {
  prototypeOverlayBranchContainsNode,
  prototypeOverlaySmartAnimatePlan,
  prototypeOverlaySmartAnimateStyle,
} from './prototype-playback-overlay-smart-animate.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const fixtureUrl = new URL(
  '../../converter_app/jobs/710004ee52034c4a88aa436b7d1574f0/manifest.json',
  import.meta.url,
);
const viewerUrl = new URL('../viewer-app.js', import.meta.url);
const cssUrl = new URL('../viewer.css', import.meta.url);

const manifest = JSON.parse(await readFile(fixtureUrl, 'utf8'));
const viewerSource = await readFile(viewerUrl, 'utf8');
const cssSource = await readFile(cssUrl, 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
const childrenById = new Map();
for (const node of manifest.nodes) {
  const parentId = String(node.parentId || '');
  const children = childrenById.get(parentId) || [];
  children.push(String(node.id));
  childrenById.set(parentId, children);
}
const getNodeById = (id) => nodeById.get(String(id)) || null;
const getChildrenById = (id) => childrenById.get(String(id)) || [];

test('Scrolling Nav Swap retains the exact decoded overlay Smart Animate record', () => {
  const source = getNodeById('2:622');
  const action = source.prototypeInteractions[0].actions[0];

  assert.equal(manifest.sourceFile, 'Scrolling Nav Swap (Community).fig');
  assert.deepEqual(source.prototypeInteractions[0].event, {
    interactionType: 'AFTER_TIMEOUT',
    transitionTimeout: 0.001,
  });
  assert.deepEqual({
    destinationId: action.destinationId,
    navigationType: action.navigationType,
    transitionType: action.transitionType,
    transitionDuration: action.transitionDuration,
    easingType: action.easingType,
    easingFunction: action.easingFunction,
    overlayPositionType: source.overlayPositionType,
  }, {
    destinationId: '2:531',
    navigationType: 'SWAP',
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.4,
    easingType: 'IN_CUBIC',
    easingFunction: [0.42, 0, 1, 1],
    overlayPositionType: 'TOP_CENTER',
  });
});

test('Scrolling Nav Swap plans only its matching Nav layer from y 0 to y -90', () => {
  const frame = getNodeById('2:337');
  const source = getNodeById('2:622');
  const destination = getNodeById('2:531');
  const action = source.prototypeInteractions[0].actions[0];
  const sourcePlacement = prototypeOverlayPlacement({
    containerRect: frame,
    overlayRect: source,
    positionType: source.overlayPositionType,
  });
  const destinationPlacement = prototypeOverlayPlacement({
    containerRect: frame,
    overlayRect: destination,
    positionType: source.overlayPositionType,
    fixedPosition: {
      x: sourcePlacement.x,
      y: sourcePlacement.y,
    },
  });
  const matchingIds = prototypeMatchingVariantNodeIds({
    sourceRoot: source,
    destinationRoot: destination,
    getNodeById,
    getChildrenById,
  });
  const plan = prototypeOverlaySmartAnimatePlan({
    action,
    transition: prototypeTransitionCss(action),
    sourceRoot: source,
    destinationRoot: destination,
    sourcePlacement,
    destinationPlacement,
    matchingIds,
    getNodeById,
  });

  assert.deepEqual({
    type: plan.type,
    durationMs: plan.durationMs,
    easing: plan.easing,
    cleanupDelayMs: plan.cleanupDelayMs,
    pairCount: plan.pairs.length,
    pair: plan.pairs[0],
  }, {
    type: 'SMART_ANIMATE',
    durationMs: 400,
    easing: 'cubic-bezier(0.42,0,1,1)',
    cleanupDelayMs: 434,
    pairCount: 1,
    pair: {
      sourceId: '2:623',
      destinationId: '2:532',
      name: 'Nav',
      sourceRect: {
        x: sourcePlacement.x,
        y: sourcePlacement.y,
        width: 1440,
        height: 88,
      },
      destinationRect: {
        x: destinationPlacement.x,
        y: destinationPlacement.y - 90,
        width: 1440,
        height: 88,
      },
      translateX: 0,
      translateY: -90,
      scaleX: 1,
      scaleY: 1,
      originX: 0,
      originY: 0,
    },
  });
  assert.equal(
    prototypeOverlaySmartAnimateStyle(plan.pairs[0], {
      durationMs: plan.durationMs,
      easing: plan.easing,
      viewportScale: 0.5,
    }),
    '--prototype-overlay-smart-translate-x:0px;'
      + '--prototype-overlay-smart-translate-y:-45px;'
      + '--prototype-overlay-smart-scale-x:1;'
      + '--prototype-overlay-smart-scale-y:1;'
      + '--prototype-overlay-smart-origin-x:0px;'
      + '--prototype-overlay-smart-origin-y:0px;'
      + '--prototype-overlay-transition-duration:400ms;'
      + '--prototype-overlay-transition-easing:cubic-bezier(0.42,0,1,1)',
  );
});

test('overlay Smart Animate branch ownership includes and excludes materialized instance descendants', () => {
  const sourceBranchIds = new Set(['2:623']);
  const destinationBranchIds = new Set(['2:532']);
  const sourceVirtualChild = {
    id: 'virtual:2:623:source-child',
    originInstanceId: '2:623',
    prototypePlaybackInstanceId: '2:623',
  };
  const destinationVirtualChild = {
    id: 'virtual:2:532:destination-child',
    originInstanceId: '2:532',
    prototypePlaybackInstanceId: '2:532',
  };
  assert.equal(
    prototypeOverlayBranchContainsNode(sourceVirtualChild, sourceBranchIds),
    true,
  );
  assert.equal(
    prototypeOverlayBranchContainsNode(destinationVirtualChild, destinationBranchIds),
    true,
  );
  assert.equal(
    prototypeOverlayBranchContainsNode(sourceVirtualChild, destinationBranchIds),
    false,
  );
  assert.equal(
    prototypeOverlayBranchContainsNode(
      { id: 'authored-child' },
      sourceBranchIds,
      (node, branchId) => node.id === 'authored-child' && branchId === '2:623',
    ),
    true,
  );
  const sourceInstance = { id: '2:623', parentId: '2:496' };
  assert.equal(
    prototypeOverlayBranchContainsNode(
      sourceVirtualChild,
      new Set(['2:496']),
      (node, branchId) => node.parentId === branchId,
      (nodeId) => (nodeId === sourceInstance.id ? sourceInstance : null),
    ),
    true,
  );
});

test('overlay Smart Animate authoring and runtime wire the matching layer without history', () => {
  assert.match(
    viewerSource,
    /const PROTOTYPE_SWAP_OVERLAY_TRANSITION_OPTIONS = PROTOTYPE_OVERLAY_TRANSITION_OPTIONS\.map\([\s\S]*?option\.value === 'SMART_ANIMATE'[\s\S]*?disabled: false/,
  );
  assert.match(
    viewerSource,
    /function prototypeOverlayAnimatedTransition\(action\)[\s\S]*?actionType === 'SWAP_OVERLAY'[\s\S]*?transitionType === 'SMART_ANIMATE'/,
  );
  assert.match(
    viewerSource,
    /function openPrototypePlaybackOverlay\([\s\S]*?prototypeOverlaySmartAnimatePlan\([\s\S]*?state\.prototypePlaybackOverlays = options\.swap === true/,
  );
  assert.match(
    viewerSource,
    /prototype-playback-overlay-smart-match[\s\S]*?data-prototype-overlay-smart-match="\$\{escapeHtml\(pair\.name\)\}"/,
  );
  assert.match(
    viewerSource,
    /prototypeOverlayBranchContainsNode\([\s\S]*?nodeIsDescendantOf[\s\S]*?nodeById\.get/,
  );
  assert.match(
    viewerSource,
    /const belongsToFrame = !!node && branchContainsNode\([\s\S]*?new Set\(\[String\(frame\.id \|\| ''\)\]\)/,
  );
  assert.match(
    viewerSource,
    /const transitionSourceNodes = collectPageDocumentNodes\(page\)[\s\S]*?collectRenderableDocumentNodes\(page, transitionSourceNodes\)/,
  );
  assert.match(
    cssSource,
    /\.prototype-playback-overlay-smart-match\.is-smart-animating \{[\s\S]*?prototype-overlay-smart-match/,
  );
  assert.doesNotMatch(
    viewerSource.match(
      /function openPrototypePlaybackOverlay\([^]*?\n    \}\n\n    function closePrototypePlaybackOverlay/,
    )?.[0] || '',
    /prototypePresentationAppendHistory|prototypePlaybackHistory\s*=/,
  );
});

test('Close, Back, Restart, and reload settle or cancel the overlay transition without replay', () => {
  const source = getNodeById('2:622');
  const destination = getNodeById('2:531');
  const action = source.prototypeInteractions[0].actions[0];
  const history = ['2:337'];
  const state = {
    prototypeViewMode: 'present',
    prototypePlaybackActive: true,
    prototypePlaybackStartFrameId: '2:337',
    prototypePlaybackFrameId: '2:337',
    prototypePlaybackHistory: history.slice(),
    prototypePlaybackHistoryIndex: 0,
    prototypePlaybackSwaps: new Map(),
    prototypePlaybackOverlays: [{
      id: 'scrolling-nav-swap',
      destinationId: destination.id,
      sourceNodeId: source.id,
      fixedPosition: { x: 534, y: 182 },
      settings: prototypeOverlaySettings(source),
      action,
      transitionPending: true,
      smartAnimateSourceDestinationId: source.id,
    }],
    prototypePlaybackVariableValues: new Map(),
    prototypePlaybackVariableModes: new Map(),
  };
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(snapshot),
    {
      hasFrame: (id) => id === '2:337',
      hasNode: (id) => nodeById.has(id),
    },
  );
  const restored = {};

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, { state: restored }), true);
  assert.deepEqual(restored.prototypePlaybackHistory, history);
  assert.equal(restored.prototypePlaybackOverlays[0].destinationId, '2:531');
  assert.equal(restored.prototypePlaybackOverlays[0].transitionPending, false);

  const clearBody = viewerSource.match(
    /function clearPrototypePlaybackOverlayTransition\(\) \{([^]*?)\n    \}\n\n    function openPrototypePlaybackOverlay/,
  )?.[1] || '';
  assert.match(clearBody, /dataset\.prototypeOverlaySmartAnimatePairs = ''/);
  assert.match(
    viewerSource,
    /function closePrototypePlaybackOverlay\(\)[\s\S]*?clearPrototypePlaybackOverlayTransition\(\)/,
  );
  assert.match(
    viewerSource,
    /function backPrototypePlayback\(\)[\s\S]*?return closePrototypePlaybackOverlay\(\)/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\)[\s\S]*?clearPrototypePlaybackTimers\(\)/,
  );
});
