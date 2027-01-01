import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypePresentationAppendHistory,
  prototypePresentationFrameOrder,
  prototypePresentationNavigation,
} from './prototype-presentation-history.js';
import {
  prototypeFlowReachableFrameIds,
} from './prototype-flow-shared-frames.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const viewerSource = await readFile(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const videosFixture = JSON.parse(await readFile(new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
), 'utf8'));
const videosNodeById = new Map(
  videosFixture.nodes.map((node) => [String(node.id), node]),
);
const videosCompleteOverlayFixture = JSON.parse(await readFile(new URL(
  '../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json',
  import.meta.url,
), 'utf8'));
const videosCompleteOverlayNodeById = new Map(
  videosCompleteOverlayFixture.nodes.map((node) => [String(node.id), node]),
);
const prototypingFixture = JSON.parse(await readFile(new URL(
  '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
  import.meta.url,
), 'utf8'));
const prototypingNodeById = new Map(
  prototypingFixture.nodes.map((node) => [String(node.id), node]),
);

test('Videos Frame Interaction flow pins the real two-screen previous/next history', () => {
  const page = videosFixture.pages.find((entry) => entry.id === '32:1261');
  const frameIds = prototypeFlowReachableFrameIds({
    nodes: videosFixture.nodes.filter((node) => node.pageId === page.id),
    page,
    startFrameId: '1045:2265',
  });
  const frames = frameIds.map((frameId) => videosNodeById.get(frameId));

  assert.deepEqual(frameIds, ['1045:2265', '1045:2261']);
  assert.deepEqual(
    frames.map(({ id, name, x, y }) => ({ id, name, x, y })),
    [
      { id: '1045:2265', name: 'Pause', x: 3040, y: 0 },
      { id: '1045:2261', name: 'Auto play', x: 3856, y: 0 },
    ],
  );
  assert.deepEqual(
    prototypePresentationFrameOrder(frames, { hasFlow: true })
      .map((frame) => frame.id),
    frameIds,
  );

  const next = prototypePresentationNavigation({
    direction: 1,
    hasFlow: true,
    history: ['1045:2265'],
    historyIndex: 0,
    currentFrameId: '1045:2265',
    frameIds,
  });
  assert.deepEqual(next, {
    frameId: '1045:2261',
    historyIndex: null,
    source: 'unvisited-adjacent',
  });

  const visited = prototypePresentationAppendHistory({
    history: ['1045:2265'],
    historyIndex: 0,
    currentFrameId: '1045:2265',
    destinationFrameId: next.frameId,
    frameIds,
  });
  assert.deepEqual(visited, {
    history: ['1045:2265', '1045:2261'],
    historyIndex: 1,
  });
  assert.deepEqual(
    prototypePresentationNavigation({
      direction: -1,
      hasFlow: true,
      ...visited,
      currentFrameId: '1045:2261',
      frameIds,
    }),
    {
      frameId: '1045:2265',
      historyIndex: 0,
      source: 'history-back',
    },
  );
  assert.deepEqual(
    prototypePresentationNavigation({
      direction: 1,
      hasFlow: true,
      ...visited,
      historyIndex: 0,
      currentFrameId: '1045:2265',
      frameIds,
    }),
    {
      frameId: '1045:2261',
      historyIndex: 1,
      source: 'history-forward',
    },
  );
});

test('Videos no-flow frame order follows Figma row-major canvas order rather than layer order', () => {
  const page = videosFixture.pages.find((entry) => entry.id === '32:1261');
  const frames = page.topLevelIds
    .map((nodeId) => videosNodeById.get(nodeId))
    .filter((node) => node?.type === 'FRAME');

  assert.deepEqual(
    frames.map((frame) => frame.id),
    ['1045:2265', '1045:2261', '524:1790', '524:1753'],
  );
  assert.deepEqual(
    prototypePresentationFrameOrder(frames).map((frame) => frame.id),
    ['524:1790', '524:1753', '1045:2265', '1045:2261'],
  );
  assert.deepEqual(
    prototypePresentationFrameOrder(frames, { hasFlow: true }).map((frame) => frame.id),
    ['524:1790', '524:1753', '1045:2265', '1045:2261'],
  );
});

test('Videos direct Present on the second Landing frame keeps the two-frame page stepper', () => {
  const page = videosFixture.pages.find((entry) => entry.id === '32:1260');
  const frames = prototypePresentationFrameOrder(
    page.topLevelIds
      .map((nodeId) => videosNodeById.get(String(nodeId)))
      .filter((node) => (
        node?.visible !== false
        && ['FRAME', 'SYMBOL', 'COMPONENT'].includes(String(node?.type || '').toUpperCase())
      )),
  );
  const frameIds = frames.map((frame) => frame.id);

  assert.deepEqual(frameIds, ['557:1757', '557:1806']);
  assert.equal(frameIds.indexOf('557:1806') + 1, 2);
  assert.deepEqual(
    prototypePresentationNavigation({
      direction: -1,
      hasFlow: false,
      history: ['557:1806'],
      historyIndex: 0,
      currentFrameId: '557:1806',
      frameIds,
    }),
    {
      frameId: '557:1757',
      historyIndex: null,
      source: 'canvas-order',
    },
  );
  assert.doesNotMatch(
    viewerSource,
    /explicitPresentStart[\s\S]*?frames\.filter\(\(frame\) => String\(frame\.id\)/,
  );
});

test('Prototyping community flows use Figma left-to-right order and restart after the last frame', () => {
  const page = prototypingFixture.pages.find((entry) => entry.id === '94:1407');
  for (const [startFrameId, expectedFrameIds] of [
    ['94:1498', ['94:1498', '94:1872']],
    ['94:1954', ['94:1954', '94:1956']],
  ]) {
    const reachableIds = prototypeFlowReachableFrameIds({
      nodes: prototypingFixture.nodes.filter((node) => node.pageId === page.id),
      page,
      startFrameId,
    });
    const orderedIds = prototypePresentationFrameOrder(
      reachableIds.map((frameId) => prototypingNodeById.get(frameId)),
      { hasFlow: true },
    ).map((frame) => frame.id);
    assert.deepEqual(orderedIds, expectedFrameIds);
    assert.deepEqual(
      prototypePresentationNavigation({
        direction: 1,
        hasFlow: true,
        history: expectedFrameIds,
        historyIndex: expectedFrameIds.length - 1,
        currentFrameId: expectedFrameIds.at(-1),
        frameIds: expectedFrameIds,
      }),
      {
        frameId: startFrameId,
        historyIndex: 0,
        source: 'flow-restart',
      },
    );
  }
});

test('Videos complete-overlay page pins Figma frame 1460:3114 at 19 of 28', () => {
  const page = videosCompleteOverlayFixture.pages.find((entry) => entry.id === '1307:1976');
  const frames = page.topLevelIds
    .map((nodeId) => videosCompleteOverlayNodeById.get(String(nodeId)))
    .filter((node) => (
      node?.visible !== false
      && ['FRAME', 'SYMBOL', 'COMPONENT'].includes(String(node?.type || '').toUpperCase())
    ));
  const orderedFrames = prototypePresentationFrameOrder(frames);

  assert.equal(orderedFrames.length, 28);
  assert.equal(orderedFrames.findIndex((frame) => frame.id === '1460:3114'), 18);
  assert.deepEqual(
    orderedFrames.slice(15, 20).map((frame) => [frame.id, frame.name, frame.x, frame.y]),
    [
      ['1431:2698', 'Examples and inspiration', 0, 4560],
      ['1314:2752', 'Example: Video player controls', 1520, 4560],
      ['1460:3155', 'Example: Video chapters', 3040, 4560],
      ['1460:3114', 'Example: Video complete overlay', 4560, 4560],
      ['1937:2296', 'Example: Keyboard toggle', 6080, 4560],
    ],
  );
});

test('flow arrows walk backward and forward through visited history', () => {
  const frameIds = ['start', 'alternate', 'pause', 'autoplay'];
  const history = ['start', 'pause', 'autoplay'];

  assert.deepEqual(
    prototypePresentationNavigation({
      direction: -1,
      hasFlow: true,
      history,
      historyIndex: 2,
      currentFrameId: 'autoplay',
      frameIds,
    }),
    {
      frameId: 'pause',
      historyIndex: 1,
      source: 'history-back',
    },
  );
  assert.deepEqual(
    prototypePresentationNavigation({
      direction: 1,
      hasFlow: true,
      history,
      historyIndex: 1,
      currentFrameId: 'pause',
      frameIds,
    }),
    {
      frameId: 'autoplay',
      historyIndex: 2,
      source: 'history-forward',
    },
  );
});

test('a flow advances to an unvisited adjacent frame and then restarts', () => {
  assert.deepEqual(
    prototypePresentationNavigation({
      direction: 1,
      hasFlow: true,
      history: ['start', 'pause'],
      historyIndex: 1,
      currentFrameId: 'pause',
      frameIds: ['start', 'alternate', 'pause', 'autoplay'],
    }),
    {
      frameId: 'autoplay',
      historyIndex: null,
      source: 'unvisited-adjacent',
    },
  );
  assert.deepEqual(
    prototypePresentationNavigation({
      direction: 1,
      hasFlow: true,
      history: ['start', 'pause', 'autoplay'],
      historyIndex: 2,
      currentFrameId: 'autoplay',
      frameIds: ['start', 'alternate', 'pause', 'autoplay'],
    }),
    {
      frameId: 'start',
      historyIndex: 0,
      source: 'flow-restart',
    },
  );
});

test('a new hotspot navigation after going back truncates forward history', () => {
  assert.deepEqual(
    prototypePresentationAppendHistory({
      history: ['start', 'pause', 'autoplay'],
      historyIndex: 1,
      currentFrameId: 'pause',
      destinationFrameId: 'alternate',
      frameIds: ['start', 'alternate', 'pause', 'autoplay'],
    }),
    {
      history: ['start', 'pause', 'alternate'],
      historyIndex: 2,
    },
  );
});

test('reload preserves the current history cursor instead of forcing the frame to the end', () => {
  const sourceState = {
    prototypeViewMode: 'present',
    prototypePlaybackActive: true,
    prototypePlaybackStartFrameId: 'start',
    prototypePlaybackFrameId: 'pause',
    prototypePlaybackHistory: ['start', 'pause', 'autoplay'],
    prototypePlaybackHistoryIndex: 1,
    prototypePlaybackSwaps: new Map(),
    prototypePlaybackOverlays: [],
    prototypePlaybackVariableValues: new Map(),
    prototypePlaybackVariableModes: new Map(),
  };
  const parsed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(createPrototypePlaybackReloadSnapshot({
      state: sourceState,
      scrollOffsets: new Map(),
      sharedScrollOffsets: new Map(),
      mediaRuntimeState: new Map(),
    })),
    {
      hasFrame: (frameId) => ['start', 'pause', 'autoplay'].includes(frameId),
    },
  );
  const restoredState = {};

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);
  assert.deepEqual(restoredState.prototypePlaybackHistory, [
    'start',
    'pause',
    'autoplay',
  ]);
  assert.equal(restoredState.prototypePlaybackHistoryIndex, 1);
  assert.equal(restoredState.prototypePlaybackFrameId, 'pause');
});

test('viewer owns flow-aware arrows, Back, Restart, and button availability through one history helper', () => {
  assert.match(
    viewerSource,
    /function navigatePrototypePlaybackToAdjacentFrame\([\s\S]*?prototypePresentationNavigation\(\{[\s\S]*?historyIndex: state\.prototypePlaybackHistoryIndex/,
  );
  assert.match(
    viewerSource,
    /function backPrototypePlayback\(\)[\s\S]*?prototypePresentationNavigation\(\{[\s\S]*?direction: -1/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\)[\s\S]*?state\.prototypePlaybackHistory = \[frame\.id\];\s*state\.prototypePlaybackHistoryIndex = 0;/,
  );
  assert.match(
    viewerSource,
    /const adjacentNavigation = \(direction\) => prototypePresentationNavigation\(\{[\s\S]*?prototypePlaybackPrevious\.disabled = !adjacentNavigation\(-1\)[\s\S]*?prototypePlaybackNext\.disabled = !adjacentNavigation\(1\)/,
  );
});

test('Presentation chrome and editable focus guards win before frame-arrow dispatch', () => {
  const keydownStart = viewerSource.indexOf(
    "window.addEventListener('keydown', (event) => {\n      if (!state.prototypePlaybackActive)",
  );
  const keydownEnd = viewerSource.indexOf(
    "document.addEventListener('pointercancel'",
    keydownStart,
  );
  const keydown = viewerSource.slice(keydownStart, keydownEnd);
  const chromeIndex = keydown.indexOf('handlePrototypePlaybackChromeKeydown(event)');
  const accessibilityIndex = keydown.indexOf(
    'if (state.prototypePlaybackAccessibilityOpen === true)',
  );
  const editableGuardIndex = keydown.indexOf(
    'hydratePrototypePlaybackAccessibilitySettings().ignoreTextFieldShortcuts',
  );
  const arrowIndex = keydown.indexOf(
    "event.key === 'ArrowLeft' || event.key === 'ArrowRight'",
  );
  const authoredKeyboardIndex = keydown.indexOf(
    'const keyCode = prototypePlaybackKeyCode(event);',
  );

  assert.ok(keydownStart >= 0 && keydownEnd > keydownStart);
  assert.ok(chromeIndex >= 0);
  assert.ok(accessibilityIndex > chromeIndex);
  assert.ok(editableGuardIndex > accessibilityIndex);
  assert.ok(arrowIndex > editableGuardIndex);
  assert.ok(authoredKeyboardIndex > arrowIndex);
  assert.match(
    keydown,
    /prototypeShortcutTargetIsEditable = !!event\.target\.closest\?\.\(\s*'input, textarea, select, \[contenteditable="true"\], \[role="textbox"\]'/,
  );
  assert.match(
    keydown,
    /navigatePrototypePlaybackToAdjacentFrame\(\s*event\.key === 'ArrowLeft' \? -1 : 1,\s*\)/,
  );
});
