import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeOverlayContainsPoint,
  prototypeOverlayInputLayerOwnsNode,
  prototypeOverlayPlacement,
  prototypeOverlaySettings,
  prototypeTransitionCss,
} from './prototype-playback-utils.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const viewerUrl = new URL('../viewer-app.js', import.meta.url);
const fixtureUrl = new URL(
  '../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json',
  import.meta.url,
);
const communityOverlayFixtureUrl = new URL(
  './prototype-overlay-community.fixture.json',
  import.meta.url,
);
const fullCommunityOverlayFixtureUrl = new URL(
  '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
  import.meta.url,
);

test('Videos fixture keeps its decoded manual media overlays and explicit Close action', { skip: !hasFixture(new URL('../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const manifest = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
  const firstTrigger = nodeById.get('1507:2638');
  const firstOverlay = nodeById.get('1507:2757');
  const secondTrigger = nodeById.get('1516:2844');
  const secondOverlay = nodeById.get('1516:2867');
  const closeCarrier = nodeById.get('1507:2748');

  for (const [trigger, overlay] of [
    [firstTrigger, firstOverlay],
    [secondTrigger, secondOverlay],
  ]) {
    const action = trigger.prototypeInteractions[0].actions[0];
    assert.equal(trigger.prototypeInteractions[0].event.interactionType, 'ON_MEDIA_HIT');
    assert.equal(action.navigationType, 'OVERLAY');
    assert.equal(action.destinationId, overlay.id);
    assert.equal(overlay.overlayPositionType, 'MANUAL');
    assert.deepEqual(prototypeOverlayPlacement({
      containerRect: { x: 0, y: 0, width: 1000, height: 800 },
      overlayRect: overlay,
      sourceRect: trigger,
      positionType: overlay.overlayPositionType,
      relativePosition: action.overlayRelativePosition,
    }), {
      x: trigger.x,
      y: trigger.y,
      width: overlay.width,
      height: overlay.height,
      dx: trigger.x - overlay.x,
      dy: trigger.y - overlay.y,
      positionType: 'MANUAL',
    });
  }

  assert.equal(
    closeCarrier.prototypeInteractions[0].actions[0].connectionType,
    'CLOSE',
  );
});

test('public Community fixture supplies positive manual click-outside, backdrop, swap, and Close evidence', async () => {
  const manifest = JSON.parse(await readFile(communityOverlayFixtureUrl, 'utf8'));
  const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
  const trigger = nodeById.get('94:1456');
  const overlay = nodeById.get('94:1750');
  const openAction = trigger.prototypeInteractions
    .flatMap((interaction) => interaction.actions || [])
    .find((action) => action.navigationType === 'OVERLAY');
  const placement = prototypeOverlayPlacement({
    containerRect: { x: 3600, y: -1600, width: 1024, height: 768 },
    overlayRect: overlay,
    sourceRect: trigger,
    positionType: overlay.overlayPositionType,
    relativePosition: openAction.overlayRelativePosition,
  });

  assert.equal(manifest.sourceFile, 'Prototyping in figma (Community).fig');
  assert.equal(
    manifest.sourceSha256,
    'e019c848ea1409b5ece9cc5fc5b1f44477feacc385213d858d06124fbd4ae75e',
  );
  assert.deepEqual(manifest.sourceCommunity, {
    title: 'Prototyping in figma',
    creator: 'Kirtanya',
    resourceId: '1366386815452042795',
    license: 'CC BY 4.0',
  });
  assert.equal(openAction.destinationId, overlay.id);
  assert.deepEqual(openAction.overlayRelativePosition, {
    x: -15.999893,
    y: -145.999954,
  });
  assert.equal(placement.positionType, 'MANUAL');
  assert.equal(placement.x, trigger.x + openAction.overlayRelativePosition.x);
  assert.equal(placement.y, trigger.y + openAction.overlayRelativePosition.y);
  assert.deepEqual(prototypeOverlaySettings(overlay), {
    positionType: 'MANUAL',
    closeOnClickOutside: true,
    backgroundType: 'SOLID_COLOR',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  });

  const swapDestinations = ['94:1773', '94:1796', '94:1819'];
  for (const destinationId of swapDestinations) {
    assert.ok(
      manifest.nodes.some((node) => (
        (node.prototypeInteractions || [])
          .flatMap((interaction) => interaction.actions || [])
          .some((action) => (
            action.navigationType === 'SWAP'
            && action.destinationId === destinationId
          ))
      )),
      `expected a decoded Swap overlay action targeting ${destinationId}`,
    );
  }
  assert.equal(
    manifest.nodes.filter((node) => (
      (node.prototypeInteractions || [])
        .flatMap((interaction) => interaction.actions || [])
        .some((action) => action.connectionType === 'CLOSE')
    )).length,
    4,
  );
});

test('real manual overlay preserves source-relative placement and dismissal across reload', async () => {
  const manifest = JSON.parse(await readFile(communityOverlayFixtureUrl, 'utf8'));
  const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
  const trigger = nodeById.get('94:1456');
  const overlay = nodeById.get('94:1750');
  const closeCarrier = nodeById.get('94:1771');
  const action = trigger.prototypeInteractions[0].actions[0];
  const containerRect = { x: 3600, y: -1600, width: 1024, height: 768 };
  const entry = {
    id: 'community-manual-overlay',
    destinationId: overlay.id,
    sourceNodeId: trigger.id,
    sourceRect: {
      x: trigger.x,
      y: trigger.y,
      width: trigger.width,
      height: trigger.height,
    },
    relativePosition: action.overlayRelativePosition,
    fixedPosition: null,
    settings: prototypeOverlaySettings(overlay),
    action,
    transitionPending: false,
  };
  const placementBeforeReload = prototypeOverlayPlacement({
    containerRect,
    overlayRect: overlay,
    sourceRect: entry.sourceRect,
    positionType: entry.settings.positionType,
    relativePosition: entry.relativePosition,
  });
  const sourceState = {
    prototypeViewMode: 'present',
    prototypePlaybackActive: true,
    prototypePlaybackStartFrameId: '94:1455',
    prototypePlaybackFrameId: '94:1455',
    prototypePlaybackHistory: ['94:1455'],
    prototypePlaybackSwaps: new Map(),
    prototypePlaybackOverlays: [entry],
    prototypePlaybackVariableValues: new Map(),
    prototypePlaybackVariableModes: new Map(),
  };
  const parsed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(createPrototypePlaybackReloadSnapshot({ state: sourceState })),
    {
      hasFrame: (nodeId) => nodeId === '94:1455',
      hasNode: (nodeId) => nodeId === overlay.id,
    },
  );
  const restoredState = {};

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
  }), true);
  assert.equal(restoredState.prototypePlaybackOverlays.length, 1);
  const restoredEntry = restoredState.prototypePlaybackOverlays[0];
  const placementAfterReload = prototypeOverlayPlacement({
    containerRect,
    overlayRect: overlay,
    sourceRect: restoredEntry.sourceRect,
    positionType: restoredEntry.settings.positionType,
    relativePosition: restoredEntry.relativePosition,
    fixedPosition: restoredEntry.fixedPosition,
  });
  assert.deepEqual(placementAfterReload, placementBeforeReload);
  assert.equal(placementAfterReload.x, 3876.000107);
  assert.equal(placementAfterReload.y, -1286.999954);
  assert.equal(placementAfterReload.width, 360);
  assert.equal(placementAfterReload.height, 516);
  assert.ok(Math.abs(placementAfterReload.dx - (-448.999893)) < 1e-9);
  assert.ok(Math.abs(placementAfterReload.dy - 84.000046) < 1e-9);
  assert.equal(placementAfterReload.positionType, 'MANUAL');
  assert.equal(prototypeOverlayContainsPoint(placementAfterReload, {
    x: placementAfterReload.x + 180,
    y: placementAfterReload.y + 258,
  }), true);
  assert.equal(prototypeOverlayContainsPoint(placementAfterReload, {
    x: placementAfterReload.x - 1,
    y: placementAfterReload.y + 258,
  }), false);
  assert.equal(restoredEntry.settings.closeOnClickOutside, true);
  assert.equal(
    closeCarrier.prototypeInteractions[0].actions[0].connectionType,
    'CLOSE',
  );

  restoredState.prototypePlaybackOverlays = [];
  const dismissed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(createPrototypePlaybackReloadSnapshot({ state: restoredState })),
    {
      hasFrame: (nodeId) => nodeId === '94:1455',
      hasNode: (nodeId) => nodeId === overlay.id,
    },
  );
  const dismissedState = {};
  assert.equal(applyPrototypePlaybackReloadSnapshot(dismissed, {
    state: dismissedState,
  }), true);
  assert.deepEqual(dismissedState.prototypePlaybackOverlays, []);
  assert.deepEqual(dismissedState.prototypePlaybackHistory, ['94:1455']);
});

test('real Swap-overlay chain replaces one entry without changing position, settings, or history', { skip: !hasFixture(new URL('../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const [manifest, viewerSource] = await Promise.all([
    readFile(fullCommunityOverlayFixtureUrl, 'utf8').then(JSON.parse),
    readFile(viewerUrl, 'utf8'),
  ]);
  const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
  const openSource = nodeById.get('94:1456');
  const initialOverlay = nodeById.get('94:1750');
  const chain = [
    ['94:1769', '94:1773'],
    ['94:1792', '94:1796'],
    ['94:1815', '94:1819'],
  ].map(([sourceId, destinationId]) => {
    const source = nodeById.get(sourceId);
    const action = source.prototypeInteractions[0].actions[0];
    const destination = nodeById.get(destinationId);
    assert.equal(source.prototypeInteractions[0].event.interactionType, 'ON_CLICK');
    assert.equal(action.navigationType, 'SWAP');
    assert.equal(action.connectionType, 'INTERNAL_NODE');
    assert.equal(action.destinationId, destinationId);
    assert.ok(destination, `expected materialized overlay destination ${destinationId}`);
    assert.equal(destination.width, 360);
    assert.equal(destination.height, 516);
    assert.equal(prototypeTransitionCss(action).type, 'INSTANT_TRANSITION');
    assert.equal(prototypeTransitionCss(action).durationMs, 300);
    assert.equal(prototypeTransitionCss(action).easing, 'cubic-bezier(0.42,0,0.58,1)');
    return { source, action, destination };
  });
  const openAction = openSource.prototypeInteractions[0].actions[0];
  const sourceRect = {
    x: openSource.x,
    y: openSource.y,
    width: openSource.width,
    height: openSource.height,
  };
  const initialSettings = prototypeOverlaySettings(initialOverlay);
  const initialPlacement = prototypeOverlayPlacement({
    containerRect: { x: 3600, y: -1600, width: 1024, height: 768 },
    overlayRect: initialOverlay,
    sourceRect,
    positionType: initialSettings.positionType,
    relativePosition: openAction.overlayRelativePosition,
  });
  const final = chain.at(-1);
  const sourceState = {
    prototypeViewMode: 'present',
    prototypePlaybackActive: true,
    prototypePlaybackStartFrameId: '94:1453',
    prototypePlaybackFrameId: '94:1453',
    prototypePlaybackHistory: ['94:1453'],
    prototypePlaybackSwaps: new Map(),
    prototypePlaybackOverlays: [{
      id: 'community-overlay-after-three-swaps',
      destinationId: final.destination.id,
      sourceNodeId: openSource.id,
      sourceRect,
      relativePosition: openAction.overlayRelativePosition,
      fixedPosition: {
        x: initialPlacement.x,
        y: initialPlacement.y,
      },
      settings: initialSettings,
      action: final.action,
      transitionPending: false,
    }],
    prototypePlaybackVariableValues: new Map(),
    prototypePlaybackVariableModes: new Map(),
  };
  const parsed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(createPrototypePlaybackReloadSnapshot({ state: sourceState })),
    {
      hasFrame: (nodeId) => nodeId === '94:1453',
      hasNode: (nodeId) => nodeById.has(nodeId),
    },
  );
  const restoredState = {};

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
  }), true);
  assert.equal(restoredState.prototypePlaybackOverlays.length, 1);
  assert.equal(
    restoredState.prototypePlaybackOverlays[0].destinationId,
    '94:1819',
  );
  assert.deepEqual(
    restoredState.prototypePlaybackOverlays[0].fixedPosition,
    { x: initialPlacement.x, y: initialPlacement.y },
  );
  assert.deepEqual(
    restoredState.prototypePlaybackOverlays[0].settings,
    initialSettings,
  );
  assert.equal(
    restoredState.prototypePlaybackOverlays[0].settings.backgroundColor,
    'rgba(0, 0, 0, 0.4)',
  );
  assert.equal(
    prototypeOverlaySettings(final.destination).backgroundColor,
    'rgba(0, 0, 0, 0.75)',
    'Swap retains the original overlay settings instead of adopting its destination settings',
  );
  assert.deepEqual(restoredState.prototypePlaybackHistory, ['94:1453']);
  const restoredPlacement = prototypeOverlayPlacement({
    containerRect: { x: 3600, y: -1600, width: 1024, height: 768 },
    overlayRect: final.destination,
    sourceRect: restoredState.prototypePlaybackOverlays[0].sourceRect,
    positionType: restoredState.prototypePlaybackOverlays[0].settings.positionType,
    relativePosition: restoredState.prototypePlaybackOverlays[0].relativePosition,
    fixedPosition: restoredState.prototypePlaybackOverlays[0].fixedPosition,
  });
  assert.equal(restoredPlacement.x, initialPlacement.x);
  assert.equal(restoredPlacement.y, initialPlacement.y);

  const openOwnerStart = viewerSource.indexOf('function openPrototypePlaybackOverlay(');
  const openOwnerEnd = viewerSource.indexOf(
    'function closePrototypePlaybackOverlay()',
    openOwnerStart,
  );
  const openOwner = viewerSource.slice(openOwnerStart, openOwnerEnd);
  assert.match(
    openOwner,
    /const settings = swappedEntry\?\.settings \|\| prototypeOverlaySettings\(destination\)/,
  );
  assert.match(
    openOwner,
    /fixedPosition: swappedPlacement\s*\? \{ x: swappedPlacement\.x, y: swappedPlacement\.y \}/,
  );
  assert.match(
    openOwner,
    /options\.swap === true && overlays\.length\s*\? \[\.\.\.overlays\.slice\(0, -1\), entry\]/,
  );
  assert.doesNotMatch(openOwner, /prototypePlaybackHistory/);
  assert.match(
    viewerSource,
    /navigationType === 'SWAP' && destination[\s\S]*?openPrototypePlaybackOverlay\(destination, action, sourceNode, \{ swap: true \}\)/,
  );

  const restartStart = viewerSource.indexOf('function restartPrototypePlayback()');
  const backStart = viewerSource.indexOf('function backPrototypePlayback()', restartStart);
  const restartOwner = viewerSource.slice(restartStart, backStart);
  assert.ok(
    restartOwner.indexOf('clearPrototypePlaybackTimers();')
      < restartOwner.indexOf('state.prototypePlaybackOverlays = [];'),
  );
  assert.ok(
    restartOwner.indexOf('state.prototypePlaybackOverlays = [];')
      < restartOwner.indexOf('navigatePrototypePlaybackToFrame(frame'),
  );
  const backEnd = viewerSource.indexOf(
    'async function togglePrototypePlaybackFullscreen',
    backStart,
  );
  const backOwner = viewerSource.slice(backStart, backEnd);
  assert.match(
    backOwner,
    /if \(prototypePlaybackOverlayStack\(\)\.length\) \{\s*return closePrototypePlaybackOverlay\(\)/,
  );
});

test('only the top overlay input layer can expose hyperlinks or hotspots', () => {
  const baseNode = { id: 'base-link' };
  const lowerOverlayNode = {
    id: 'lower-overlay-link',
    prototypePlaybackOverlayLayer: 2,
  };
  const topOverlayNode = {
    id: 'top-overlay-link',
    prototypePlaybackOverlayLayer: 4,
  };

  assert.equal(prototypeOverlayInputLayerOwnsNode(baseNode, 0), true);
  assert.equal(prototypeOverlayInputLayerOwnsNode(baseNode, 2), false);
  assert.equal(prototypeOverlayInputLayerOwnsNode(lowerOverlayNode, 2), false);
  assert.equal(prototypeOverlayInputLayerOwnsNode(topOverlayNode, 2), true);
});

test('destination-owned click-outside settings do not imply dismissal by default', () => {
  assert.equal(prototypeOverlaySettings({
    overlayPositionType: 'CENTER',
  }).closeOnClickOutside, false);
  assert.equal(prototypeOverlaySettings({
    overlayPositionType: 'CENTER',
    overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE',
  }).closeOnClickOutside, true);
});

test('overlay stack refresh preserves the complete current frame until its replacement raster is ready', async () => {
  const source = await readFile(viewerUrl, 'utf8');
  const refreshStart = source.indexOf('function refreshPrototypePlaybackOverlaySurface()');
  const refreshEnd = source.indexOf(
    'function prototypePlaybackFrameTransitionSurfaceMarkup',
    refreshStart,
  );
  const refreshSource = source.slice(refreshStart, refreshEnd);

  assert.ok(refreshStart >= 0);
  assert.match(
    refreshSource,
    /render\(true, \{\s*skipInspector: true,\s*preserveCurrentCanvasOnPendingRaster: true,\s*\}\)/,
  );
});

test('translated overlay descendants keep ancestor clips in translated scene space', async () => {
  const source = await readFile(viewerUrl, 'utf8');
  const translateStart = source.indexOf('function translatePrototypePlaybackOverlayNode(');
  const translateEnd = source.indexOf(
    'function prototypePlaybackOverlayBackdropNode(',
    translateStart,
  );
  const translateSource = source.slice(translateStart, translateEnd);
  const inheritedStart = source.indexOf('function inheritedClipRectsForNode(');
  const inheritedEnd = source.indexOf(
    'function sceneDocumentRenderClipRects(',
    inheritedStart,
  );
  const inheritedSource = source.slice(inheritedStart, inheritedEnd);

  assert.ok(translateStart >= 0);
  assert.ok(inheritedStart >= 0);
  assert.match(
    translateSource,
    /const inheritedClipRects = Array\.isArray\(node\.clipRects\)[\s\S]*?: actualAncestorClipRects\(node\)/,
  );
  assert.match(
    translateSource,
    /clipRects: inheritedClipRects[\s\S]*?translatePrototypePlaybackOverlayRect\(rect, dx, dy\)/,
  );
  assert.match(
    translateSource,
    /prototypePlaybackOverlayTranslated: true/,
  );
  assert.match(
    inheritedSource,
    /node\?\.prototypePlaybackOverlayTranslated === true[\s\S]*?Array\.isArray\(node\.clipRects\)/,
  );
});

test('nested overlay order, fixed placement, settings, and frame history survive reload', () => {
  const sourceState = {
    prototypeViewMode: 'present',
    prototypePlaybackActive: true,
    prototypePlaybackStartFrameId: 'start-frame',
    prototypePlaybackFrameId: 'current-frame',
    prototypePlaybackHistory: ['start-frame', 'current-frame'],
    prototypePlaybackSwaps: new Map(),
    prototypePlaybackOverlays: [
      {
        id: 'lower-overlay-entry',
        destinationId: 'lower-overlay',
        fixedPosition: { x: 40, y: 60 },
        settings: {
          positionType: 'CENTER',
          closeOnClickOutside: false,
          backgroundType: 'NONE',
        },
        transitionPending: false,
      },
      {
        id: 'top-overlay-entry',
        destinationId: 'top-overlay',
        fixedPosition: { x: 80, y: 120 },
        settings: {
          positionType: 'MANUAL',
          closeOnClickOutside: true,
          backgroundType: 'SOLID_COLOR',
          backgroundColor: 'rgba(0, 0, 0, 0.4)',
        },
        transitionPending: true,
      },
    ],
    prototypePlaybackVariableValues: new Map(),
    prototypePlaybackVariableModes: new Map(),
  };
  const serialized = JSON.stringify(createPrototypePlaybackReloadSnapshot({
    state: sourceState,
  }));
  const parsed = parsePrototypePlaybackReloadSnapshot(serialized, {
    hasFrame: (nodeId) => ['start-frame', 'current-frame'].includes(nodeId),
    hasNode: (nodeId) => ['lower-overlay', 'top-overlay'].includes(nodeId),
  });
  const restoredState = {};

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
  }), true);
  assert.deepEqual(restoredState.prototypePlaybackHistory, [
    'start-frame',
    'current-frame',
  ]);
  assert.deepEqual(
    restoredState.prototypePlaybackOverlays.map((entry) => entry.destinationId),
    ['lower-overlay', 'top-overlay'],
  );
  assert.deepEqual(
    restoredState.prototypePlaybackOverlays[1].fixedPosition,
    { x: 80, y: 120 },
  );
  assert.equal(
    restoredState.prototypePlaybackOverlays[1].settings.closeOnClickOutside,
    true,
  );
  assert.equal(
    restoredState.prototypePlaybackOverlays[1].transitionPending,
    false,
  );
});

test('Present hyperlinks, Back, Close, and Escape keep their distinct owners', async () => {
  const source = await readFile(viewerUrl, 'utf8');
  const hyperlinkStart = source.indexOf('function prototypePlaybackHyperlinkEntries()');
  const hyperlinkEnd = source.indexOf(
    'function prototypePlaybackHyperlinkAtClientPoint',
    hyperlinkStart,
  );
  const hyperlinkSource = source.slice(hyperlinkStart, hyperlinkEnd);
  const backStart = source.indexOf('function backPrototypePlayback()');
  const backEnd = source.indexOf(
    'async function togglePrototypePlaybackFullscreen',
    backStart,
  );
  const backSource = source.slice(backStart, backEnd);
  const playbackKeydownStart = source.indexOf(
    "window.addEventListener('keydown', (event) => {",
    source.indexOf("el.viewport?.addEventListener('click'"),
  );
  const escapeStart = source.indexOf(
    "if (event.key === 'Escape') {",
    playbackKeydownStart,
  );
  const escapeSource = source.slice(escapeStart, escapeStart + 3000);

  assert.match(hyperlinkSource, /const topOverlayDepth = prototypePlaybackOverlayStack\(\)\.length/);
  assert.match(
    hyperlinkSource,
    /prototypeOverlayInputLayerOwnsNode\(node, topOverlayDepth\)/,
  );
  assert.match(
    backSource,
    /if \(prototypePlaybackOverlayStack\(\)\.length\) \{\s*return closePrototypePlaybackOverlay\(\)/,
  );
  assert.match(source, /connectionType === 'CLOSE'[\s\S]*?closePrototypePlaybackOverlay\(\)/);
  assert.doesNotMatch(
    escapeSource,
    /closePrototypePlaybackOverlay\(\)/,
    'Escape is not documented as overlay dismissal and remains presentation-shell owned',
  );
});
