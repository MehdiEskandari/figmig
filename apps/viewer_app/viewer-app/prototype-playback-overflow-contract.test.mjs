import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, renderPrototypeSnapshot } from './prototype-react-render-test-support.mjs';

import {
  prototypeOverflowScrollGestureDelta,
  prototypeScrollOffsetAfterDelta,
  prototypeScrollRangeFromRects,
} from './prototype-playback-utils.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const communityScrollFixture = JSON.parse(await readFile(
  new URL('./prototype-scroll-community.fixture.json', import.meta.url),
  'utf8',
));
const communityManifest = JSON.parse(await readFile(new URL(
  `../../converter_app/jobs/${communityScrollFixture.sourceJobId}/manifest.json`, import.meta.url,
), 'utf8'));

function sourceBetween(startText, endText) {
  const declaration = /^function\s+([A-Za-z_$][\w$]*)\(/.exec(startText);
  if (declaration) return viewerFunctionSource(viewerSource, declaration[1]);
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

test('Videos Product Gallery pins a positive horizontal overflow record', () => {
  const gallery = nodeById.get('1045:2234');
  const previews = ['1018:2518', '1018:2519', '1018:2520', '1018:2521']
    .map((id) => nodeById.get(id));

  assert.deepEqual(
    [
      gallery?.pageId,
      gallery?.parentId,
      gallery?.name,
      gallery?.type,
      gallery?.scrollDirection,
      gallery?.clipsContent,
      gallery?.x,
      gallery?.width,
      gallery?.height,
    ],
    ['927:4049', '927:4072', 'Gallery', 'FRAME', 'HORIZONTAL', true, 2118, 580, 386],
  );
  assert.deepEqual(
    previews.map((node) => [node?.id, node?.parentId, node?.x, node?.width]),
    [
      ['1018:2518', gallery.id, 2118, 580],
      ['1018:2519', gallery.id, 2698, 580],
      ['1018:2520', gallery.id, 3278, 580],
      ['1018:2521', gallery.id, 3858, 580],
    ],
  );
  assert.deepEqual(
    prototypeScrollRangeFromRects(gallery, previews),
    { minX: -1740, minY: 0 },
  );
});

test('touch overflow starts after the 4px threshold on the authored axis', () => {
  const base = {
    pointerType: 'touch',
    direction: 'HORIZONTAL',
    startClientX: 500,
    startClientY: 200,
    previousClientX: 500,
    previousClientY: 200,
  };
  assert.equal(prototypeOverflowScrollGestureDelta({
    ...base,
    pointerType: 'mouse',
    clientX: 420,
    clientY: 200,
  }), null);
  assert.equal(prototypeOverflowScrollGestureDelta({
    ...base,
    clientX: 497,
    clientY: 200,
  }), null);
  assert.equal(prototypeOverflowScrollGestureDelta({
    ...base,
    clientX: 495,
    clientY: 180,
  }), null);

  const firstMove = prototypeOverflowScrollGestureDelta({
    ...base,
    clientX: 420,
    clientY: 198,
  });
  assert.deepEqual(firstMove, {
    deltaX: 80,
    deltaY: 2,
    clientX: 420,
    clientY: 198,
  });
  assert.deepEqual(prototypeScrollOffsetAfterDelta({
    direction: 'HORIZONTAL',
    current: { x: 0, y: 0 },
    deltaX: firstMove.deltaX,
    deltaY: firstMove.deltaY,
    minX: -1740,
  }), { x: -80, y: 0 });

  const reverseMove = prototypeOverflowScrollGestureDelta({
    ...base,
    previousClientX: firstMove.clientX,
    previousClientY: firstMove.clientY,
    clientX: 450,
    clientY: 198,
    active: true,
  });
  assert.deepEqual(reverseMove, {
    deltaX: -30,
    deltaY: 0,
    clientX: 450,
    clientY: 198,
  });
});

test('playback touch capture routes the retained overflow owner before interaction drag', () => {
  const pointerDown = sourceBetween(
    "el.viewport?.addEventListener('pointerdown'",
    "el.viewport?.addEventListener('pointermove'",
  );
  const pointerMove = sourceBetween(
    "el.viewport?.addEventListener('pointermove'",
    "el.prototypePlaybackChrome?.addEventListener('pointerleave'",
  );
  const pointerUp = sourceBetween(
    "el.viewport?.addEventListener('pointerup'",
    "el.viewport?.addEventListener('pointercancel'",
  );

  assert.match(pointerDown, /prototypePlaybackOverflowScrollContextAtClientPoint\(/);
  assert.match(pointerDown, /pointerType: event\.pointerType/);
  assert.match(pointerDown, /overflowScrollContainerId: overflowScrollContext\?\.containerId \|\| ''/);
  assert.match(pointerMove, /prototypeOverflowScrollGestureDelta\(\{/);
  assert.match(
    pointerMove,
    /scrollPrototypePlaybackAtClientPoint\(\s*pointerStart\.clientX,\s*pointerStart\.clientY,/,
  );
  assert.match(pointerMove, /pointerStart\.overflowScrollActive = true;[\s\S]*?return;/);
  assert.match(pointerUp, /const overflowScrollActive = !!\(/);
  assert.match(pointerUp, /if \(!overflowScrollActive\) \{[\s\S]*?runPrototypePlaybackEvent\(/);
  assert.match(pointerUp, /state\.prototypePlaybackSuppressClick = moved \|\| dragged;/);
});

test('wheel and trackpad overflow keep their existing direction and bound ownership', () => {
  const wheel = sourceBetween(
    "el.viewport.addEventListener('wheel'",
    'const touchViewportGestureController = createTouchViewportGestureController',
  );
  const scrollOwner = sourceBetween(
    'function scrollPrototypePlaybackAtClientPoint(clientX, clientY, wheelEvent)',
    'function prototypePlaybackScrollPath(node, renderableNodeMap)',
  );
  const smoothOwner = sourceBetween(
    'function schedulePrototypePlaybackWheelScrollAnimation()',
    'function scrollPrototypePlaybackAtClientPoint(clientX, clientY, wheelEvent)',
  );
  const publishOwner = sourceBetween(
    'function publishPrototypePlaybackManualScrollOffset(',
    'function cancelPrototypePlaybackWheelScrollAnimation()',
  );

  assert.match(wheel, /scrollPrototypePlaybackAtClientPoint\(/);
  assert.match(wheel, /state\.prototypePlaybackActive[\s\S]*?!explicitZoomModifier/);
  assert.match(scrollOwner, /const inverseZoom = 1 \/ Math\.max\(Number\(state\.viewport\.scale\)/);
  assert.doesNotMatch(scrollOwner, /state\.viewport\.zoom/);
  assert.match(scrollOwner, /prototypeScrollOffsetAfterDelta\(\{/);
  assert.match(smoothOwner, /prototypeSmoothScrollStep\(\{/);
  assert.match(smoothOwner, /timeConstantMs: 32/);
  assert.match(viewerSource, /forceDocumentRefresh: final/);
  assert.match(smoothOwner, /window\.requestAnimationFrame\(step\)/);
  assert.match(scrollOwner, /prototypePlaybackManualScrollTarget/);
  assert.match(scrollOwner, /prototypePlaybackManualScrollAnimating/);
  assert.match(publishOwner, /invalidatePrototypePlaybackScrollRenderCaches\(\)/);
  assert.doesNotMatch(publishOwner, /documentContentRevision \+= 1/);
  assert.match(viewerSource, /let prototypePlaybackBaseRenderableCache = \{/);
  assert.match(viewerSource, /prototypePlaybackBaseRenderableCache\.key === baseKey/);
  assert.match(viewerSource, /scroll-\$\{prototypePlaybackScrollContentRevision\}/);
  assert.match(
    viewerSource,
    /const prototypeScrollMarkupRevision = state\.prototypePlaybackActive[\s\S]*?prototypePlaybackScrollContentRevision[\s\S]*?const documentMarkupKey = `\$\{page\.id\}\|\$\{documentContentRevision\}\|\$\{prototypeScrollMarkupRevision\}/,
  );
  assert.match(scrollOwner, /authored overflow frame still owns the gesture at either bound/);
});

test('Overflow Inspector enables eligible frames before their content overflows', () => {
  const fixedFrame = communityScrollFixture.nodes.find((node) => node.id === '94:1441');
  assert.deepEqual(
    [
      fixedFrame?.name,
      fixedFrame?.type,
      fixedFrame?.scrollBehavior,
      fixedFrame?.scrollDirection,
    ],
    ['Action bar', 'FRAME', 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME', undefined],
  );

  const mutation = ['mutatePrototypeScrollField', 'setPrototypeScrollDirection']
    .map(name => viewerFunctionSource(viewerSource, name)).join('\n');
  const ownership = viewerFunctionSource(viewerSource, 'prototypeNodeCanOwnOverflow');
  const snapshot = projectPrototypeFixture({
    page: communityManifest.pages.find(page => page.id === communityScrollFixture.page.id),
    node: communityManifest.nodes.find(node => node.id === fixedFrame.id), nodes: communityManifest.nodes,
  });
  const panel = renderPrototypeSnapshot(snapshot, { menu: 'overflow' });
  const overflowButton = panel.match(/<button[^>]*aria-label="Overflow"[^>]*>/)?.[0] || '';

  assert.match(mutation, /'change prototype overflow', 'scrollDirection'/);
  assert.doesNotMatch(mutation, /prototypeNodeHasOverflowingContent\(node\)/);
  assert.match(mutation, /updateNodeById\([\s\S]*?historyLabel,/);
  assert.match(mutation, /persistLocalScene\(\);/);
  assert.doesNotMatch(ownership, /prototypeNodeHasOverflowingContent\(node\)/);
  assert.equal(snapshot.node.overflowEnabled, true);
  assert.equal(snapshot.node.overflowValue, 'NONE');
  assert.ok(snapshot.node.overflowOptions.every(option => !option.disabled));
  assert.match(panel, /aria-label="Overflow"/);
  assert.match(overflowButton, /aria-haspopup="listbox"/);
  assert.match(overflowButton, /aria-expanded="true"/);
  assert.match(overflowButton, /data-prototype-scroll-menu="overflow"/);
  assert.doesNotMatch(overflowButton, /\sdisabled(?:=|\s|>)/);
  assert.match(panel, /id="prototype-scroll-overflow-options"/);
});

test('Position Inspector offers Fixed before the parent overflow direction is authored', () => {
  const stickyFrame = communityScrollFixture.nodes.find((node) => node.id === '94:1432');
  const parentFrame = communityScrollFixture.nodes.find((node) => node.id === stickyFrame?.parentId);
  assert.deepEqual(
    [
      stickyFrame?.name,
      stickyFrame?.type,
      stickyFrame?.scrollBehavior,
      parentFrame?.scrollDirection,
    ],
    ['Section container - shoes', 'FRAME', 'STICKY_SCROLLS', undefined],
  );

  const mutation = viewerFunctionSource(viewerSource, 'setPrototypeScrollBehavior');
  const positionEligibility = viewerFunctionSource(viewerSource, 'prototypeNodeShowsPositionControl');
  const snapshot = projectPrototypeFixture({
    page: communityManifest.pages.find(page => page.id === communityScrollFixture.page.id),
    node: communityManifest.nodes.find(node => node.id === stickyFrame.id), nodes: communityManifest.nodes,
  });
  const panel = renderPrototypeSnapshot(snapshot, { menu: 'position' });
  const fixedOption = panel.match(/<button[^>]*data-prototype-scroll-value="FIXED_WHEN_CHILD_OF_SCROLLING_FRAME"[^>]*>/)?.[0] || '';

  assert.match(mutation, /'change prototype scroll position', 'scrollBehavior'/);
  assert.doesNotMatch(mutation, /prototypeScrollableAncestor\(node\)/);
  assert.equal(snapshot.node.positionVisible, true);
  assert.equal(snapshot.node.positionOptions.find(option => option.value === 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME').disabled, false);
  assert.match(fixedOption, /aria-disabled="false"/);
  assert.doesNotMatch(fixedOption, /\sdisabled(?:=|\s|>)/);
  assert.match(positionEligibility, /node\?\.parentId/);
  assert.match(positionEligibility, /node\.parentId !== currentPage\(\)\?\.id/);
  assert.match(positionEligibility, /!isComponentSetNode\(node\)/);
});

test('named Flow offsets survive hard reload while Restart clears transient pointer and scroll state', () => {
  assert.ok(nodeById.get('927:4072')?.prototypeStartingPoint);
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '927:4072',
      prototypePlaybackFrameId: '927:4072',
      prototypePlaybackHistory: ['927:4072'],
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
      prototypePlaybackPointerStart: {
        pointerId: 12,
        overflowScrollContainerId: '1045:2234',
        overflowScrollActive: true,
      },
      prototypePlaybackSuppressClick: true,
    },
    scrollOffsets: new Map([['1045:2234', { x: -1160, y: 0 }]]),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(JSON.stringify(snapshot), {
    hasFrame: (id) => id === '927:4072',
    hasNode: (id) => nodeById.has(id),
  });
  const restoredState = {};
  const restoredOffsets = new Map();
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: restoredOffsets,
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);
  assert.deepEqual(restoredOffsets.get('1045:2234'), { x: -1160, y: 0 });
  assert.equal(restoredState.prototypePlaybackPointerStart, undefined);
  assert.equal(restoredState.prototypePlaybackSuppressClick, undefined);

  const restart = sourceBetween(
    'function restartPrototypePlayback()',
    'function backPrototypePlayback()',
  );
  const pointerReset = restart.indexOf('state.prototypePlaybackPointerStart = null;');
  const clickReset = restart.indexOf('state.prototypePlaybackSuppressClick = false;');
  const scrollReset = restart.indexOf('resetPrototypePlaybackScrollOffsets();');
  const navigate = restart.indexOf('navigatePrototypePlaybackToFrame(');
  assert.ok(
    pointerReset >= 0
      && clickReset > pointerReset
      && scrollReset > clickReset
      && navigate > scrollReset,
  );
});

test('anonymous direct-frame URLs reset overflow state on hard reload', () => {
  const namedFlowGuard = sourceBetween(
    'function prototypePlaybackReloadStartIsNamedFlow(startFrameId)',
    'function persistPrototypePlaybackReloadSession()',
  );
  const persist = sourceBetween(
    'function persistPrototypePlaybackReloadSession()',
    'function readPrototypePlaybackReloadSession()',
  );
  const restore = sourceBetween(
    'function restorePrototypePlaybackReloadSessionBeforeInitialRender()',
    'function setPrototypePlaybackMaskHierarchyNodes(nodes)',
  );

  assert.match(namedFlowGuard, /startFrame\?\.prototypeStartingPoint/);
  assert.match(
    persist,
    /const persistedState = namedFlow \? state : \{[\s\S]*?prototypePlaybackFrameId: state\.prototypePlaybackStartFrameId,[\s\S]*?prototypePlaybackHistory: \[state\.prototypePlaybackStartFrameId\],[\s\S]*?prototypePlaybackSwaps: new Map\(\),[\s\S]*?prototypePlaybackOverlays: \[\]/,
  );
  assert.match(
    persist,
    /scrollOffsets: namedFlow \? prototypePlaybackScrollOffsets : new Map\(\)/,
  );
  assert.match(
    restore,
    /prototypePlaybackReloadStartIsNamedFlow\(snapshotStartFrame\.id\)[\s\S]*?frameId: storedSnapshot\.startFrameId,[\s\S]*?scrollOffsets: \[\],[\s\S]*?mediaRuntimeState: \[\]/,
  );
});

test('anonymous direct Present Restart preserves the settled Landing-page overflow offset', () => {
  const landingFrame = nodeById.get('557:1806');
  const scrollingHomepage = nodeById.get('557:1819');
  const restart = sourceBetween(
    'function restartPrototypePlayback()',
    'function backPrototypePlayback()',
  );

  assert.equal(landingFrame?.prototypeStartingPoint, undefined);
  assert.deepEqual(
    [scrollingHomepage?.name, scrollingHomepage?.scrollDirection, scrollingHomepage?.clipsContent],
    ['Scrolling homepage', 'VERTICAL', true],
  );
  assert.match(
    restart,
    /const preserveAnonymousPresentScroll = \([\s\S]*?state\.prototypeViewMode === 'present'[\s\S]*?!prototypePlaybackReloadStartIsNamedFlow\(frame\.id\)/,
  );
  assert.match(
    restart,
    /new Map\(prototypePlaybackScrollOffsets\)[\s\S]*?new Map\(prototypePlaybackSharedScrollOffsets\)/,
  );
  assert.match(
    restart,
    /for \(const \[containerId, offset\] of retainedDirectScrollOffsets\)[\s\S]*?prototypePlaybackScrollOffsets\.set\(containerId, offset\)[\s\S]*?for \(const \[stateKey, offset\] of retainedSharedScrollOffsets\)[\s\S]*?prototypePlaybackSharedScrollOffsets\.set\(stateKey, offset\)/,
  );
  assert.match(
    restart,
    /if \(!preserveAnonymousPresentScroll\) \{\s*resetPrototypePlaybackScrollOffsets\(\);\s*\}/,
  );
});
