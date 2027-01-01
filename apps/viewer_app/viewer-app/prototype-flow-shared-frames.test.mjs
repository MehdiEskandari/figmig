import { renderPlayer } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeFlowReachableFrameIds,
  prototypeFlowStartingPointsForPage,
  prototypePlaybackFlowSidebarModel,
} from './prototype-flow-shared-frames.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const fixture = JSON.parse(await readFile(
  new URL('./prototype-flow-shared-frames.fixture.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

test('two starting points can share every downstream connected frame', () => {
  assert.deepEqual(
    prototypeFlowStartingPointsForPage(fixture).map((node) => node.id),
    ['start-a', 'start-b'],
  );
  assert.deepEqual(
    prototypeFlowReachableFrameIds({
      ...fixture,
      startFrameId: 'start-a',
    }),
    ['start-a', 'shared', 'finish'],
  );
  assert.deepEqual(
    prototypeFlowReachableFrameIds({
      ...fixture,
      startFrameId: 'start-b',
    }),
    ['start-b', 'shared', 'finish'],
  );
});

test('the Present sidebar exposes every flow while retaining one active origin', () => {
  const model = prototypePlaybackFlowSidebarModel({
    ...fixture,
    activeStartFrameId: 'start-b',
  });
  assert.deepEqual(
    model.flows.map(({ nodeId, name, active }) => ({ nodeId, name, active })),
    [
      { nodeId: 'start-a', name: 'Account', active: false },
      { nodeId: 'start-b', name: 'Checkout', active: true },
    ],
  );
  assert.equal(model.active.nodeId, 'start-b');
  assert.deepEqual(model.active.frameIds, ['start-b', 'shared', 'finish']);
});

test('shared-frame traversal does not merge the originating flow session', () => {
  const state = {
    prototypePlaybackActive: true,
    prototypeViewMode: 'present',
    prototypePlaybackStartFrameId: 'start-b',
    prototypePlaybackFrameId: 'shared',
    prototypePlaybackHistory: ['start-b', 'shared'],
    prototypePlaybackHistoryIndex: 1,
    prototypePlaybackSwaps: new Map(),
    prototypePlaybackOverlays: [],
    prototypePlaybackVariableValues: new Map(),
    prototypePlaybackVariableModes: new Map(),
  };
  const snapshot = createPrototypePlaybackReloadSnapshot({ state });
  const restored = parsePrototypePlaybackReloadSnapshot(snapshot, {
    hasFrame: (nodeId) => fixture.nodes.some((node) => (
      node.id === nodeId && node.type === 'FRAME'
    )),
  });
  const target = {};
  assert.equal(applyPrototypePlaybackReloadSnapshot(restored, { state: target }), true);
  assert.equal(target.prototypePlaybackStartFrameId, 'start-b');
  assert.equal(target.prototypePlaybackFrameId, 'shared');
  assert.deepEqual(target.prototypePlaybackHistory, ['start-b', 'shared']);
});

test('realtime interaction removal recomputes membership without stale flow ownership', () => {
  const nextNodes = structuredClone(fixture.nodes);
  nextNodes.find((node) => node.id === 'start-b-button').prototypeInteractions = [];
  assert.deepEqual(
    prototypeFlowReachableFrameIds({
      nodes: nextNodes,
      page: fixture.page,
      startFrameId: 'start-b',
    }),
    ['start-b'],
  );
  assert.deepEqual(
    prototypeFlowReachableFrameIds({
      nodes: nextNodes,
      page: fixture.page,
      startFrameId: 'start-a',
    }),
    ['start-a', 'shared', 'finish'],
  );
});

test('viewer filters flow playback to connected frames and switches by explicit start id', () => {
  assert.match(
    viewerSource,
    /prototypeFlowReachableFrameIds\(\{[\s\S]*?nodes:\s*prototypePlaybackFlowNodes\(page\)[\s\S]*?startFrameId:\s*state\.prototypePlaybackStartFrameId/,
  );
  const html = renderPlayer();
  assert.match(html, /data-prototype-playback-flow-start="first" data-player-flow-key="flow:first" aria-current="false"/);
  assert.match(html, /data-prototype-playback-flow-start="second" data-player-flow-key="flow:second" aria-current="page"/);
  assert.match(viewerSource, /case 'start-flow'[\s\S]*?source\.flowTargets\.get\(command\.entryKey\)[\s\S]*?startPrototypePlayback\('present',\s*\{\s*startFrameId:\s*frame\.id\s*\}\)/);
  assert.match(
    viewerCss,
    /\.prototype-playback-flow-link\[aria-current="page"\]/,
  );
});
