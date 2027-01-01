import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeSwapDissolvePlan,
  prototypeSwapDissolveSourceStyle,
} from './prototype-playback-dissolve-transition.js';
import {
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';
import { prototypeTransitionCss } from './prototype-playback-utils.js';

const fixtureUrl = new URL('./prototype-playback-dissolve.fixture.json', import.meta.url);
const manifestUrl = new URL(
  '../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json',
  import.meta.url,
);
const viewerUrl = new URL('../viewer-app.js', import.meta.url);
const cssUrl = new URL('../viewer.css', import.meta.url);
const matrixUrl = new URL(
  '../../../docs/parity/prototype-coverage/v1.0.0/matrix.tsv',
  import.meta.url,
);

function functionBody(source, name, nextName) {
  const match = source.match(new RegExp(
    `function ${name}\\([^)]*\\) \\{([\\s\\S]*?)\\n    \\}\\n\\n    function ${nextName}\\(`,
  ));
  assert.ok(match, `${name} source body must remain discoverable`);
  return match[1];
}

test('Videos play-toggle keeps the exact bidirectional Dissolve action and media sibling', { skip: !hasFixture(new URL('../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const [fixture, manifest] = await Promise.all([
    readFile(fixtureUrl, 'utf8').then(JSON.parse),
    readFile(manifestUrl, 'utf8').then(JSON.parse),
  ]);
  const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
  assert.equal(manifest.sourceFile, fixture.sourceFile);
  assert.equal(nodeById.get(fixture.frameId)?.name, fixture.frameName);

  const instance = nodeById.get(fixture.instanceId);
  assert.deepEqual({
    name: instance?.name,
    symbolId: instance?.symbolId,
    width: instance?.width,
    height: instance?.height,
  }, {
    name: fixture.instanceName,
    symbolId: fixture.initialSymbolId,
    width: 32,
    height: 32,
  });

  for (const pair of fixture.pairs) {
    const source = nodeById.get(pair.sourceId);
    const interaction = source?.prototypeInteractions?.find((entry) => (
      String(entry.id) === pair.interactionId
    ));
    assert.equal(source?.name, pair.sourceName);
    assert.deepEqual(interaction?.event, { interactionType: 'ON_CLICK' });
    assert.deepEqual(interaction?.actions?.[0], {
      ...fixture.action,
      destinationId: pair.destinationId,
    });
  }

  const inheritedSwap = instance.prototypeInteractions.find((entry) => (
    entry.id === fixture.pairs[0].interactionId
  ));
  const mediaSibling = instance.prototypeInteractions.find((entry) => (
    entry.id === fixture.coexistingAction.interactionId
  ));
  assert.deepEqual(inheritedSwap.actions[0], {
    ...fixture.action,
    destinationId: fixture.pairs[0].destinationId,
  });
  assert.deepEqual(mediaSibling.actions[0], {
    destinationId: fixture.coexistingAction.destinationId,
    connectionType: fixture.coexistingAction.connectionType,
    transitionType: 'DISSOLVE',
    transitionDuration: 0.25,
    easingType: 'CUSTOM_CUBIC',
    easingFunction: [0.7, 0, 0.3, 1],
    preserveScroll: false,
    resetVideoPosition: false,
    mediaAction: fixture.coexistingAction.mediaAction,
  });
});

test('Videos corpus locks both authored overlay Dissolves and records the absent frame-navigation lane', { skip: !hasFixture(new URL('../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const [fixture, manifest] = await Promise.all([
    readFile(fixtureUrl, 'utf8').then(JSON.parse),
    readFile(manifestUrl, 'utf8').then(JSON.parse),
  ]);
  const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
  const dissolveActions = manifest.nodes.flatMap((node) => (
    (node.prototypeInteractions || []).flatMap((interaction) => (
      (interaction.actions || [])
        .filter((action) => String(action.transitionType || '').toUpperCase() === 'DISSOLVE')
        .map((action) => ({
          node,
          interaction,
          action,
        }))
    ))
  ));
  const counts = dissolveActions.reduce((result, entry) => {
    const navigationType = String(entry.action.navigationType || '').toUpperCase();
    const connectionType = String(entry.action.connectionType || '').toUpperCase();
    result.total += 1;
    if (navigationType === 'SWAP_STATE') result.swapState += 1;
    if (navigationType === 'OVERLAY') result.overlay += 1;
    if (navigationType === 'NAVIGATE') result.navigate += 1;
    if (!navigationType && connectionType === 'UPDATE_MEDIA_RUNTIME') {
      result.mediaRuntime += 1;
    }
    return result;
  }, {
    total: 0,
    swapState: 0,
    overlay: 0,
    mediaRuntime: 0,
    navigate: 0,
  });
  assert.deepEqual(counts, fixture.corpusDissolveCounts);

  for (const overlayCase of fixture.overlayCases) {
    const source = nodeById.get(overlayCase.sourceId);
    const interaction = source?.prototypeInteractions?.find((entry) => (
      String(entry.id) === overlayCase.interactionId
    ));
    assert.equal(source?.name, overlayCase.sourceName);
    assert.deepEqual(interaction?.actions?.[0], {
      destinationId: overlayCase.destinationId,
      navigationType: 'OVERLAY',
      connectionType: 'INTERNAL_NODE',
      transitionType: 'DISSOLVE',
      transitionDuration: overlayCase.duration,
      easingType: overlayCase.easingType,
      easingFunction: overlayCase.easingFunction,
      preserveScroll: false,
      resetVideoPosition: false,
      ...(overlayCase.sourceId === '1516:2844' ? { mediaSkipByAmount: 10 } : {}),
    });
  }
});

test('ANIM-002 plans the authored 250ms custom-cubic source handoff in either direction', async () => {
  const fixture = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  const action = {
    ...fixture.action,
    destinationId: fixture.pairs[0].destinationId,
  };
  const transition = prototypeTransitionCss(action);
  assert.deepEqual(transition, {
    durationMs: 250,
    easing: 'cubic-bezier(0.7,0,0.3,1)',
    type: 'DISSOLVE',
  });

  const plan = prototypeSwapDissolvePlan({
    action,
    transition,
    screenRect: {
      x: 452.25,
      y: 611.5,
      width: 32,
      height: 32,
    },
  });
  assert.deepEqual(plan, {
    type: 'DISSOLVE',
    durationMs: 250,
    easing: 'cubic-bezier(0.7,0,0.3,1)',
    rect: {
      x: 452.25,
      y: 611.5,
      width: 32,
      height: 32,
    },
    cleanupDelayMs: 284,
  });
  assert.equal(
    prototypeSwapDissolveSourceStyle(plan),
    'left:452.25px;top:611.5px;width:32px;height:32px;'
      + '--prototype-dissolve-duration:250ms;'
      + '--prototype-dissolve-easing:cubic-bezier(0.7,0,0.3,1)',
  );

  const reverse = prototypeSwapDissolvePlan({
    action: {
      ...action,
      destinationId: fixture.pairs[1].destinationId,
    },
    transition,
    screenRect: plan.rect,
  });
  assert.deepEqual(reverse, plan);
});

test('overlay Dissolve fades the destination and backdrop over the original frame with authored timing', async () => {
  const [viewerSource, cssSource] = await Promise.all([
    readFile(viewerUrl, 'utf8'),
    readFile(cssUrl, 'utf8'),
  ]);
  const classBody = functionBody(
    viewerSource,
    'prototypePlaybackOverlayTransitionClass',
    'prototypePlaybackOverlayTransitionMarkup',
  );
  assert.match(classBody, /type === 'DISSOLVE'\) return 'is-dissolving'/);

  const markupBody = functionBody(
    viewerSource,
    'prototypePlaybackOverlayTransitionMarkup',
    'prototypePlaybackOverlayTransitionSceneReady',
  );
  assert.match(markupBody, /const transition = prototypeTransitionCss\(entry\.action\)/);
  assert.match(markupBody, /prototype-playback-overlay-transition-backdrop\$\{transitionClass === 'is-dissolving'/);
  assert.match(markupBody, /prototype-playback-overlay-transition-surface \$\{escapeHtml\(transitionClass\)\}/);
  assert.match(markupBody, /--prototype-overlay-transition-duration:\$\{Math\.max\(transition\.durationMs, 1\)\}ms/);
  assert.match(markupBody, /--prototype-overlay-transition-easing:\$\{escapeHtml\(transition\.easing\)\}/);
  assert.match(
    cssSource,
    /\.prototype-playback-overlay-transition-backdrop\.is-dissolving,[\s\S]*?\.prototype-playback-overlay-transition-surface\.is-dissolving \{[\s\S]*?prototype-overlay-dissolve/,
  );
  assert.match(
    cssSource,
    /@keyframes prototype-overlay-dissolve \{\s*from \{ opacity: 0; \}\s*to \{ opacity: 1; \}\s*\}/,
  );

  const startBody = functionBody(
    viewerSource,
    'startPrototypePlaybackOverlayTransition',
    'clearPrototypePlaybackOverlayTransition',
  );
  assert.match(startBody, /transition\.durationMs \+ 34/);
  assert.ok(
    startBody.indexOf('activeEntry.transitionPending = false;')
      < startBody.indexOf('refreshPrototypePlaybackOverlaySurface();'),
  );
  assert.match(startBody, /releasePrototypePlaybackOverlayTransitionWhenReady\(entry, documentContentRevision\)/);

  const openBody = functionBody(
    viewerSource,
    'openPrototypePlaybackOverlay',
    'closePrototypePlaybackOverlay',
  );
  assert.ok(
    openBody.indexOf('clearPrototypePlaybackOverlayTransition();')
      < openBody.indexOf('state.prototypePlaybackOverlays ='),
  );
  assert.match(openBody, /transitionPending: !!\(transitionClass && transition\.durationMs\)/);

  const closeBody = functionBody(
    viewerSource,
    'closePrototypePlaybackOverlay',
    'prototypePlaybackFlowNodes',
  );
  assert.ok(
    closeBody.indexOf('clearPrototypePlaybackOverlayTransition();')
      < closeBody.indexOf('state.prototypePlaybackOverlays = overlays.slice(0, -1);'),
  );
});

test('Dissolve handoff fails closed for other actions, transitions, and empty timing or geometry', () => {
  const base = {
    navigationType: 'SWAP_STATE',
    transitionType: 'DISSOLVE',
  };
  const transition = { durationMs: 250, easing: 'linear' };
  const screenRect = { x: 0, y: 0, width: 32, height: 32 };
  for (const action of [
    { ...base, navigationType: 'NAVIGATE' },
    { ...base, navigationType: 'OVERLAY' },
    { ...base, navigationType: 'SWAP' },
    { ...base, navigationType: '', connectionType: 'UPDATE_MEDIA_RUNTIME' },
    { ...base, transitionType: 'SMART_ANIMATE' },
    { ...base, transitionType: 'PUSH_FROM_BOTTOM' },
    { ...base, transitionType: 'INSTANT_TRANSITION' },
  ]) {
    assert.equal(prototypeSwapDissolvePlan({ action, transition, screenRect }), null);
  }
  assert.equal(prototypeSwapDissolvePlan({
    action: base,
    transition: { ...transition, durationMs: 0 },
    screenRect,
  }), null);
  assert.equal(prototypeSwapDissolvePlan({
    action: base,
    transition,
    screenRect: { ...screenRect, width: 0 },
  }), null);
});

test('runtime captures before SWAP_STATE publication and shares cancellation without changing Smart Animate', async () => {
  const [viewerSource, cssSource] = await Promise.all([
    readFile(viewerUrl, 'utf8'),
    readFile(cssUrl, 'utf8'),
  ]);
  const startBody = functionBody(
    viewerSource,
    'startPrototypePlaybackVariantTransition',
    'activatePrototypePlaybackVariantTransition',
  );
  assert.match(
    startBody,
    /const smartAnimatePlan = prototypeSwapSmartAnimatePlan\(\{[\s\S]*?const dissolvePlan = prototypeSwapDissolvePlan\(\{[\s\S]*?const plan = smartAnimatePlan \|\| dissolvePlan/,
  );
  assert.match(
    viewerSource,
    /function prototypePlaybackVariantTransitionSourceCanvas\([\s\S]*?plan,[\s\S]*?preservedVideoOwnerIds[\s\S]*?plan\.type === 'SMART_ANIMATE'[\s\S]*?'prototype-playback-smart-animate-source'[\s\S]*?'prototype-playback-dissolve-source'/,
  );
  assert.match(
    viewerSource,
    /function prototypePlaybackVariantTransitionSourceCanvas\([\s\S]*?preservedVideoOwnerIds[\s\S]*?context\.clearRect\(/,
  );
  assert.match(
    viewerSource,
    /prototypeSwapSmartAnimatePreservedVideoOwnerIds\([\s\S]*?prototypePlaybackVariantTransitionSourceCanvas\(plan, \{[\s\S]*?preservedVideoOwnerIds/,
  );
  assert.match(
    viewerSource,
    /data-prototype-variant-transition-source="true"/,
  );
  assert.match(
    cssSource,
    /\.prototype-playback-dissolve-source\.is-animating \{[\s\S]*?opacity: 0;[\s\S]*?var\(--prototype-dissolve-duration, 300ms\)[\s\S]*?var\(--prototype-dissolve-easing, ease\)/,
  );
  assert.match(
    cssSource,
    /\.prototype-playback-smart-animate-source\.is-animating \{[\s\S]*?var\(--prototype-smart-animate-duration, 300ms\)[\s\S]*?var\(--prototype-smart-animate-easing, ease\)/,
  );

  const actionBody = functionBody(
    viewerSource,
    'applyPrototypePlaybackAction',
    'prototypePlaybackPagedVariantChild',
  );
  for (const mutation of [
    'state.prototypePlaybackSwaps.delete(instanceId);',
    'state.prototypePlaybackSwaps.set(instanceId, destination.id);',
  ]) {
    const mutationIndex = actionBody.indexOf(mutation);
    const captureIndex = actionBody.lastIndexOf(
      'startPrototypePlaybackVariantTransition(',
      mutationIndex,
    );
    const renderIndex = actionBody.indexOf('renderCanvas(false, { skipInspector: true });', mutationIndex);
    const activateIndex = actionBody.indexOf('activatePrototypePlaybackVariantTransition();', renderIndex);
    assert.ok(captureIndex >= 0 && captureIndex < mutationIndex);
    assert.ok(renderIndex > mutationIndex);
    assert.ok(activateIndex > renderIndex);
  }

  const cancelBody = functionBody(
    viewerSource,
    'clearPrototypePlaybackTimers',
    'setPrototypePlaybackChromeVisible',
  );
  assert.match(cancelBody, /clearPrototypePlaybackFrameTransition\(\)/);
  const clearBody = functionBody(
    viewerSource,
    'clearPrototypePlaybackFrameTransition',
    'prototypePlaybackOverlayTransitionClass',
  );
  assert.match(clearBody, /window\.clearTimeout\(prototypePlaybackFrameTransitionTimer\)/);
  assert.match(clearBody, /window\.cancelAnimationFrame\(prototypePlaybackFrameTransitionHandoffFrame\)/);
  assert.match(clearBody, /dataset\.prototypeDissolveDuration = ''/);
  assert.match(clearBody, /dataset\.prototypeSmartAnimateDuration = ''/);

  const restartBody = functionBody(
    viewerSource,
    'restartPrototypePlayback',
    'backPrototypePlayback',
  );
  assert.ok(
    restartBody.indexOf('clearPrototypePlaybackTimers();')
      < restartBody.indexOf('state.prototypePlaybackSwaps = new Map();'),
  );
});

test('authoring keeps Dissolve editable and persisted while reload restores state without replaying phase', async () => {
  const viewerSource = await readFile(viewerUrl, 'utf8');
  assert.match(
    viewerSource,
    /const PROTOTYPE_CHANGE_TRANSITION_OPTIONS = \[[\s\S]*?\{ value: 'DISSOLVE', label: 'Dissolve' \}/,
  );
  assert.match(
    viewerSource,
    /function setPrototypeInteractionTransition\([\s\S]*?'change prototype transition'[\s\S]*?transitionDuration: resolvedTransition === 'INSTANT_TRANSITION' \? 0 : Number\(action\.transitionDuration\) \|\| 0\.3/,
  );
  assert.match(
    viewerSource,
    /function mutatePrototypeInteractions\([\s\S]*?updateNodeById\(node\.id,[\s\S]*?historyLabel,[\s\S]*?persistLocalScene\(\)/,
  );

  const state = {
    prototypeViewMode: 'present',
    prototypePlaybackActive: true,
    prototypePlaybackStartFrameId: '1329:2603',
    prototypePlaybackFrameId: '1329:2603',
    prototypePlaybackHistory: ['1329:2603'],
    prototypePlaybackSwaps: new Map([['1499:2732', '1499:2672']]),
    prototypePlaybackOverlays: [],
    prototypePlaybackVariableValues: new Map(),
    prototypePlaybackVariableModes: new Map(),
  };
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });
  assert.deepEqual(snapshot.swaps, [['1499:2732', '1499:2672']]);
  assert.equal(Object.hasOwn(snapshot, 'frameTransition'), false);
  assert.equal(Object.hasOwn(snapshot, 'transitionPending'), false);

  const restored = parsePrototypePlaybackReloadSnapshot(snapshot, {
    hasFrame: (id) => id === '1329:2603',
    hasNode: (id) => ['1499:2732', '1499:2672'].includes(id),
  });
  assert.deepEqual(restored.swaps, [['1499:2732', '1499:2672']]);
});

test('ANIM-002 matrix points to the exact fixture-backed lifecycle evidence', async () => {
  const matrix = await readFile(matrixUrl, 'utf8');
  const row = matrix.split(/\r?\n/).find((line) => line.startsWith('ANIM-002\t'));
  assert.ok(row);
  const columns = row.split('\t');
  assert.equal(columns.length, 16);
  assert.equal(columns[6], 'verified');
  assert.equal(columns[8], 'verified');
  assert.match(columns[10], /videos:1313:2612\/1499:2732-1499:2674-to-1499:2672-live-local/);
  assert.match(columns[10], /videos:1507:2638-to-1507:2757-overlay/);
  assert.match(columns[10], /videos:1516:2844-to-1516:2867-overlay/);
  assert.match(columns[11], /prototype-playback-dissolve-transition\.test\.mjs/);
  assert.equal(columns[12], 'partial');
  assert.match(columns[15], /250ms custom cubic 0\.7 0 0\.3 1/);
  assert.match(columns[15], /38 Dissolve actions: 16 SWAP_STATE, 20 media-runtime-associated, 2 OVERLAY and 0 NAVIGATE/);
  assert.match(columns[15], /Fresh paired authoring locks both timed overlay actions/);
  assert.match(columns[15], /Live timed playback activates Carousel overlay after 7 seconds and overlay after 3 seconds/);
  assert.match(columns[15], /honest 143ms SWAP_STATE pair/);
  assert.match(columns[15], /same Play\/Pause overlap/);
  assert.match(columns[15], /source opacity 0\.626912/);
  assert.match(columns[15], /450ms and 500ms timed overlay owners remain open/);
  assert.match(columns[15], /corpus-absent frame-navigation Dissolve owner remains unverified/);
});
