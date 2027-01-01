import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeEasingProgress,
  prototypeInteractionsForEvent,
  prototypeTransitionCss,
} from './prototype-playback-utils.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';
import { prototypeScrollDestinationNodes } from './prototype-scroll-destinations.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
const childrenById = new Map();
for (const node of manifest.nodes) {
  const parentId = String(node.parentId || '');
  if (!childrenById.has(parentId)) {
    childrenById.set(parentId, []);
  }
  childrenById.get(parentId).push(String(node.id));
}
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startText, endText) {
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

function topLevelFrameIdForNode(node) {
  let cursor = node || null;
  const seen = new Set();
  while (cursor?.id && !seen.has(String(cursor.id))) {
    seen.add(String(cursor.id));
    if (String(cursor.parentId || '') === String(cursor.pageId || '')) {
      return String(cursor.id);
    }
    cursor = nodeById.get(String(cursor.parentId || '')) || null;
  }
  return '';
}

function destinationsFor(sourceId) {
  return prototypeScrollDestinationNodes({
    sourceNode: nodeById.get(sourceId),
    topLevelFrameIdForNode,
    getNodeById: (id) => nodeById.get(String(id)) || null,
    getChildrenById: (id) => childrenById.get(String(id)) || [],
    scrollDirectionForNode: (node) => node?.scrollDirection || 'NONE',
  });
}

function scrollAction(sourceId) {
  return prototypeInteractionsForEvent(nodeById.get(sourceId), 'ON_CLICK')
    .flatMap((interaction) => interaction.actions || [])
    .find((action) => action.navigationType === 'SCROLL_TO') || null;
}

test('Videos Product gallery pins four decoded Scroll-to sources and direct-child targets', () => {
  assert.deepEqual(
    ['1045:2092', '1045:2096', '1045:2098', '1045:2099'].map((sourceId) => {
      const source = nodeById.get(sourceId);
      const action = scrollAction(sourceId);
      const destination = nodeById.get(action?.destinationId);
      return [
        sourceId,
        source?.name,
        action?.destinationId,
        destination?.name,
        destination?.parentId,
      ];
    }),
    [
      ['1045:2092', 'Rectangle 497', '1018:2518', 'preview video 01', '1045:2234'],
      ['1045:2096', 'Rectangle 498', '1018:2519', 'preview video 02', '1045:2234'],
      ['1045:2098', 'Rectangle 499', '1018:2520', 'preview video 03', '1045:2234'],
      ['1045:2099', 'Rectangle 500', '1018:2521', 'preview video 04', '1045:2234'],
    ],
  );
  assert.equal(nodeById.get('1045:2234')?.scrollDirection, 'HORIZONTAL');
  assert.equal(nodeById.get('1045:2234')?.clipsContent, true);
});

test('Scroll-to authoring discovers scroll containers anywhere in the same top-level frame', () => {
  const expected = ['1018:2518', '1018:2519', '1018:2520', '1018:2521'];
  for (const sourceId of ['1045:2092', '1045:2096', '1045:2098', '1045:2099']) {
    assert.deepEqual(destinationsFor(sourceId).map((node) => node.id), expected);
  }
  assert.equal(
    topLevelFrameIdForNode(nodeById.get('1045:2092')),
    '927:4072',
    'the thumbnail source is outside the nested Gallery scroll container',
  );
  assert.equal(nodeById.get('1045:2092')?.parentId, '1018:2487');
  assert.equal(nodeById.get('1018:2518')?.parentId, '1045:2234');
});

test('Scroll-to candidates stay direct-child scoped and cannot escape the top-level frame', () => {
  const candidates = destinationsFor('1045:2092');
  assert.ok(candidates.every((node) => node.parentId === '1045:2234'));
  const nestedGrandchild = {
    id: 'fixture:nested-preview-child',
    name: 'Nested preview child',
    parentId: '1018:2518',
    pageId: '927:4049',
    type: 'RECTANGLE',
  };
  const nestedChildrenById = new Map(childrenById);
  nestedChildrenById.set('1018:2518', [
    ...(nestedChildrenById.get('1018:2518') || []),
    nestedGrandchild.id,
  ]);
  const nestedCandidates = prototypeScrollDestinationNodes({
    sourceNode: nodeById.get('1045:2092'),
    topLevelFrameIdForNode,
    getNodeById: (id) => (
      String(id) === nestedGrandchild.id
        ? nestedGrandchild
        : nodeById.get(String(id)) || null
    ),
    getChildrenById: (id) => nestedChildrenById.get(String(id)) || [],
    scrollDirectionForNode: (node) => node?.scrollDirection || 'NONE',
  });
  assert.equal(
    nestedCandidates.some((node) => node.id === nestedGrandchild.id),
    false,
    'nested descendants are not valid Scroll-to destinations',
  );
  assert.ok(candidates.every((node) => topLevelFrameIdForNode(node) === '927:4072'));
});

test('Inspector and Canvas share the same eligible Scroll-to destination set', () => {
  const optionsOwner = sourceBetween(
    'function prototypeScrollDestinationOptions(sourceNode)',
    'function prototypeDestinationOptions(sourceNode, actionType)',
  );
  const destinationMutation = sourceBetween(
    'function setPrototypeInteractionDestination(',
    'function setPrototypeInteractionTransition(',
  );
  const canvasTarget = sourceBetween(
    'function prototypeCanvasConnectionTargetForPoint(sourceNode, actionType, worldX, worldY)',
    'function prototypeInteractionCanMoveToSource(interaction, sourceNode)',
  );

  assert.match(optionsOwner, /prototypeScrollDestinationNodes\(\{/);
  assert.match(optionsOwner, /topLevelFrameIdForNode: prototypeTopLevelFrameId/);
  assert.match(destinationMutation, /prototypeDestinationOptions\(sourceNode, actionType\)/);
  assert.match(destinationMutation, /'change prototype destination'/);
  assert.match(canvasTarget, /normalizedActionType === 'SCROLL_TO'[\s\S]*?\? hitNode\.id/);
  assert.match(canvasTarget, /prototypeDestinationOptions\(sourceNode, normalizedActionType\)/);
});

test('Scroll-to authoring keeps undo and persisted-record ownership', () => {
  const interactionMutation = sourceBetween(
    'function mutatePrototypeInteractions(nodeId, historyLabel, mutator, options = {})',
    'function mutatePrototypeInteractionAction(',
  );
  const destinationMutation = sourceBetween(
    'function setPrototypeInteractionDestination(',
    'function setPrototypeInteractionTransition(',
  );

  assert.match(destinationMutation, /mutatePrototypeInteractionAction\(/);
  assert.match(destinationMutation, /'change prototype destination'/);
  assert.match(
    interactionMutation,
    /updateNodeById\([\s\S]*?\{\s*history: !historyCaptured,\s*historyLabel,/,
  );
  assert.match(interactionMutation, /persistLocalScene\(\)/);
});

test('runtime Scroll-to preserves decoded timing and publishes exact Gallery offsets', () => {
  const gallery = nodeById.get('1045:2234');
  const expectedOffsets = [0, -580, -1160, -1740];
  for (const [index, sourceId] of ['1045:2092', '1045:2096', '1045:2098', '1045:2099'].entries()) {
    const action = scrollAction(sourceId);
    const destination = nodeById.get(action.destinationId);
    assert.deepEqual(prototypeTransitionCss(action), {
      durationMs: 500,
      easing: 'cubic-bezier(0.8,0,0.2,1)',
      type: 'SCROLL_ANIMATE',
    });
    assert.equal((Number(gallery.x) || 0) - (Number(destination.x) || 0), expectedOffsets[index]);
    assert.ok(prototypeEasingProgress(action, 0.5) > 0 && prototypeEasingProgress(action, 0.5) < 1);
  }

  const runtime = sourceBetween(
    'function scrollPrototypePlaybackToNode(destination, action)',
    'function prototypePlaybackRenderableNodes()',
  );
  assert.match(runtime, /scrollContainer\.clipsContent !== false/);
  assert.match(runtime, /\(Number\(scrollContainer\.x\) \|\| 0\) - \(Number\(destination\.x\) \|\| 0\)/);
  assert.match(runtime, /rememberPrototypePlaybackScrollOffset\(/);
  assert.match(runtime, /prototypeEasingProgress\(action, progress\)/);
  assert.match(runtime, /window\.requestAnimationFrame\(step\)/);
});

test('Scroll-to offset survives reload and Restart clears it before replay', () => {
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
    },
    scrollOffsets: new Map([['1045:2234', { x: -580, y: 0 }]]),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(JSON.stringify(snapshot), {
    hasFrame: (id) => id === '927:4072',
    hasNode: (id) => nodeById.has(id),
  });
  const restoredOffsets = new Map();
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: {},
    scrollOffsets: restoredOffsets,
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);
  assert.deepEqual(restoredOffsets.get('1045:2234'), { x: -580, y: 0 });

  const restart = sourceBetween(
    'function restartPrototypePlayback()',
    'function backPrototypePlayback()',
  );
  const reset = restart.indexOf('resetPrototypePlaybackScrollOffsets();');
  const navigate = restart.indexOf('navigatePrototypePlaybackToFrame(');
  assert.ok(reset >= 0 && navigate > reset);
});
