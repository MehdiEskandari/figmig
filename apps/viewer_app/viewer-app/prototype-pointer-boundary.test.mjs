import { projectPrototypeInteractionFixture, renderPrototypeInteraction } from './prototype-react-render-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  prototypeInteractionOwnerHitNode,
  prototypeInteractionOwnerId,
  prototypeInteractionsForEvent,
} from './prototype-playback-utils.js';
import {
  prototypeTriggerCanAssign,
} from './prototype-trigger-cardinality.js';
import {
  createPrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';
import {
  prototypeMouseBoundaryHitNode,
  prototypeMouseBoundaryTransition,
  prototypeNodeOwnsCurrentMouseBoundary,
} from './prototype-pointer-boundary.js';

const fixture = JSON.parse(fs.readFileSync(
  new URL('./prototype-mouse-enter-leave.fixture.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(
  fixture.nodes.map((node) => [String(node.id), node]),
);

test('real archive keeps current Mouse enter and Mouse leave distinct from While hovering', () => {
  const baseline = nodeById.get('1:10601');
  const hovered = nodeById.get('1:10628');
  const instance = nodeById.get('1:10657');
  const enter = prototypeInteractionsForEvent(instance, 'MOUSE_ENTER')[0];
  const leave = prototypeInteractionsForEvent(hovered, 'MOUSE_LEAVE')[0];

  assert.deepEqual({
    archiveJobId: fixture.source.archiveJobId,
    archiveShard: fixture.source.archiveShard,
    instance: [instance.id, instance.symbolId, instance.width, instance.height],
    enter: [enter?.event?.interactionType, enter?.actions?.[0]?.destinationId],
    destination: hovered.name,
    destinationEvents: hovered.prototypeInteractions.map(
      (interaction) => interaction.event.interactionType,
    ),
    leave: [leave?.event?.interactionType, leave?.actions?.[0]?.destinationId],
  }, {
    archiveJobId: '30e2eb6936be4fc99413837db6a934d2',
    archiveShard: 'manifest-nodes/00002.json',
    instance: ['1:10657', baseline.id, 24, 24],
    enter: ['MOUSE_ENTER', hovered.id],
    destination: 'Size=xs, State=Hover',
    destinationEvents: ['ON_CLICK', 'MOUSE_LEAVE'],
    leave: ['MOUSE_LEAVE', baseline.id],
  });
  assert.equal(prototypeInteractionsForEvent(instance, 'ON_HOVER').length, 0);
});

test('boundary hit testing follows topmost current enter or leave owners', () => {
  const enter = {
    ...nodeById.get('1:10657'),
    id: 'enter-instance',
    x: 10,
    y: 10,
  };
  const leave = {
    ...nodeById.get('1:10628'),
    id: 'leave-overlay',
    x: 10,
    y: 10,
  };
  assert.equal(prototypeNodeOwnsCurrentMouseBoundary(enter), true);
  assert.equal(prototypeNodeOwnsCurrentMouseBoundary(leave), true);
  assert.equal(
    prototypeMouseBoundaryHitNode(
      [enter, leave],
      { worldX: 20, worldY: 20 },
    )?.id,
    'leave-overlay',
    'the top overlay input owner wins overlapping hit testing',
  );
  assert.equal(
    prototypeMouseBoundaryHitNode(
      [enter, leave],
      { worldX: 40, worldY: 40 },
    ),
    null,
  );
});

test('nested swapped descendants retain the stable instance boundary owner', () => {
  const instance = nodeById.get('1:10657');
  const materializedRoot = {
    id: 'virtual:1:10657:root',
    prototypePlaybackInstanceId: instance.id,
    x: 10,
    y: 10,
    width: 24,
    height: 24,
  };
  const materializedChild = {
    id: 'virtual:1:10657:child',
    prototypePlaybackInstanceId: instance.id,
    x: 14,
    y: 14,
    width: 8,
    height: 8,
  };
  const foreignTopNode = {
    id: 'foreign-top-node',
    prototypePlaybackInstanceId: 'another-instance',
    x: 14,
    y: 14,
    width: 8,
    height: 8,
  };

  assert.equal(
    prototypeInteractionOwnerHitNode(
      [materializedRoot, materializedChild, foreignTopNode],
      { worldX: 16, worldY: 16 },
      instance.id,
    )?.id,
    materializedChild.id,
    'the topmost nested descendant from the retained instance owns the point',
  );
  assert.equal(
    prototypeInteractionOwnerHitNode(
      [materializedRoot, materializedChild],
      { worldX: 40, worldY: 40 },
      instance.id,
    ),
    null,
  );
  assert.equal(
    prototypeMouseBoundaryTransition(
      instance,
      materializedChild,
      prototypeInteractionOwnerId,
    ).changed,
    false,
    'materializing the hovered variant must not synthesize another enter edge',
  );
});

test('boundary transition fires once, retains swapped owners, and rearms after leave', () => {
  const instance = nodeById.get('1:10657');
  const swappedChild = {
    id: 'virtual:1:10657:child',
    prototypePlaybackInstanceId: instance.id,
  };
  const overlay = {
    id: 'overlay-enter',
    prototypeInteractions: [{
      event: { interactionType: 'MOUSE_ENTER' },
      actions: [],
    }],
  };

  const entered = prototypeMouseBoundaryTransition(
    null,
    instance,
    prototypeInteractionOwnerId,
  );
  assert.deepEqual(
    [entered.changed, entered.enterNode?.id, entered.leaveNode],
    [true, instance.id, null],
  );

  const retained = prototypeMouseBoundaryTransition(
    instance,
    swappedChild,
    prototypeInteractionOwnerId,
  );
  assert.deepEqual(
    [retained.changed, retained.activeNode?.id, retained.enterNode, retained.leaveNode],
    [false, instance.id, null, null],
    'materialized swapped descendants retain the original instance boundary',
  );

  const crossedIntoOverlay = prototypeMouseBoundaryTransition(
    instance,
    overlay,
    prototypeInteractionOwnerId,
  );
  assert.deepEqual(
    [
      crossedIntoOverlay.changed,
      crossedIntoOverlay.leaveNode?.id,
      crossedIntoOverlay.enterNode?.id,
    ],
    [true, instance.id, overlay.id],
  );

  const left = prototypeMouseBoundaryTransition(
    instance,
    null,
    prototypeInteractionOwnerId,
  );
  const reentered = prototypeMouseBoundaryTransition(
    left.activeNode,
    instance,
    prototypeInteractionOwnerId,
  );
  assert.deepEqual(
    [
      left.changed,
      left.leaveNode?.id,
      reentered.changed,
      reentered.enterNode?.id,
    ],
    [true, instance.id, true, instance.id],
  );
});

test('hard reload keeps the durable entered variant but drops the transient boundary carrier', () => {
  const instance = nodeById.get('1:10657');
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: 'fixture-frame',
      prototypePlaybackFrameId: 'fixture-frame',
      prototypePlaybackHistory: ['fixture-frame'],
      prototypePlaybackSwaps: new Map([[instance.id, '1:10628']]),
      prototypePlaybackMouseBoundaryNode: instance,
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });

  assert.deepEqual(snapshot.swaps, [[instance.id, '1:10628']]);
  assert.deepEqual(snapshot.history, ['fixture-frame']);
  assert.equal(
    Object.hasOwn(snapshot, 'prototypePlaybackMouseBoundaryNode'),
    false,
  );
});

test('Mouse enter and leave remain independently authorable single triggers', () => {
  const interactions = [
    {
      id: 'enter',
      event: { interactionType: 'MOUSE_ENTER' },
      actions: [],
    },
    {
      id: 'leave',
      event: { interactionType: 'MOUSE_LEAVE' },
      actions: [],
    },
    {
      id: 'click',
      event: { interactionType: 'ON_CLICK' },
      actions: [],
    },
  ];

  assert.equal(prototypeTriggerCanAssign(interactions, 'MOUSE_ENTER'), false);
  assert.equal(prototypeTriggerCanAssign(interactions, 'MOUSE_LEAVE'), false);
  assert.equal(
    prototypeTriggerCanAssign(
      interactions,
      'MOUSE_ENTER',
      { editingInteractionId: 'enter' },
    ),
    true,
  );
  assert.equal(
    prototypeTriggerCanAssign(
      interactions,
      'MOUSE_LEAVE',
      { editingInteractionId: 'leave' },
    ),
    true,
  );
});

test('pointer routing orders leave before enter without coupling drag cancellation to boundary state', () => {
  const viewerSource = fs.readFileSync(
    new URL('../viewer-app.js', import.meta.url),
    'utf8',
  );
  const pointerMoveStart = viewerSource.indexOf(
    "el.viewport?.addEventListener('pointermove'",
  );
  const pointerUpStart = viewerSource.indexOf(
    "el.viewport?.addEventListener('pointerup'",
    pointerMoveStart,
  );
  const pointerMoveBody = viewerSource.slice(pointerMoveStart, pointerUpStart);
  const dragIndex = pointerMoveBody.indexOf('pointerStart.dragged =');
  const leaveIndex = pointerMoveBody.indexOf(
    "runPrototypePlaybackEvent(boundaryTransition.leaveNode, 'MOUSE_LEAVE')",
  );
  const boundaryPublishIndex = pointerMoveBody.indexOf(
    'state.prototypePlaybackMouseBoundaryNode = boundaryTransition.activeNode',
  );
  const enterIndex = pointerMoveBody.indexOf(
    "runPrototypePlaybackEvent(boundaryTransition.enterNode, 'MOUSE_ENTER')",
  );
  const hoverIndex = pointerMoveBody.indexOf(
    'const previousHover = state.prototypePlaybackHoveredNode',
    enterIndex,
  );

  assert.ok(dragIndex >= 0);
  assert.ok(leaveIndex > dragIndex, 'normal drag movement still evaluates boundary edges');
  assert.ok(boundaryPublishIndex > leaveIndex);
  assert.ok(enterIndex > boundaryPublishIndex);
  assert.ok(hoverIndex > enterIndex, 'current enter/leave routing precedes While hovering');

  const pointerCancelStart = viewerSource.indexOf(
    "el.viewport?.addEventListener('pointercancel'",
    pointerUpStart,
  );
  const clickStart = viewerSource.indexOf(
    "el.viewport?.addEventListener('click'",
    pointerCancelStart,
  );
  const pointerCancelBody = viewerSource.slice(pointerCancelStart, clickStart);
  assert.doesNotMatch(pointerCancelBody, /prototypePlaybackMouseBoundaryNode/);
  assert.doesNotMatch(pointerCancelBody, /MOUSE_ENTER|MOUSE_LEAVE/);
});

test('viewer owns current Mouse enter and leave separately from hover, history, restart, and reload', () => {
  const viewerSource = fs.readFileSync(
    new URL('../viewer-app.js', import.meta.url),
    'utf8',
  );
  const stateSource = fs.readFileSync(
    new URL('../state/create-state.js', import.meta.url),
    'utf8',
  );

  assert.match(viewerSource, /\['MOUSE_ENTER', 'Mouse enter'\]/);
  assert.match(viewerSource, /\['MOUSE_LEAVE', 'Mouse leave'\]/);
  assert.match(viewerSource, /if \(type === 'MOUSE_OUT'\) return 'Mouse move outside';/);
  assert.match(
    viewerSource,
    /function prototypePlaybackMouseBoundarySourceAtClientPoint[\s\S]*?\['MOUSE_ENTER', 'MOUSE_LEAVE'\]/,
  );
  assert.match(
    viewerSource,
    /prototypeMouseBoundaryTransition\([\s\S]*?runPrototypePlaybackEvent\(boundaryTransition\.leaveNode, 'MOUSE_LEAVE'\)[\s\S]*?runPrototypePlaybackEvent\(boundaryTransition\.enterNode, 'MOUSE_ENTER'\)/,
  );
  assert.match(
    viewerSource,
    /const swappedSource = swappedSymbolId \? nodeById\.get\(swappedSymbolId\) : null;[\s\S]*?const interactionSources = swappedSource[\s\S]*?\[\{ \.\.\.swappedSource, prototypePlaybackInstanceId: instanceId \}, sourceNode\]/,
    'Mouse leave must resolve the active swapped variant before the initial instance',
  );
  assert.match(
    viewerSource,
    /prototypePlaybackInteractionOwnerAtClientPoint\([\s\S]*?previousBoundaryOwnerId/,
  );
  assert.match(
    viewerSource,
    /topOverlay[\s\S]*prototypePlaybackOverlayStack\(\)\.length \* 2/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\)[\s\S]*?prototypePlaybackMouseBoundaryNode = null;/,
  );
  assert.match(
    viewerSource,
    /function restorePrototypePlaybackReloadSessionBeforeInitialRender\(\)[\s\S]*?prototypePlaybackMouseBoundaryNode = null;/,
  );
  assert.match(
    viewerSource,
    /function setPrototypeInteractionTrigger\([\s\S]*?mutatePrototypeInteractions\(nodeId, 'change prototype trigger'/,
  );
  assert.match(
    viewerSource,
    /function prototypeTriggerOptionsForSource[\s\S]*?\['MOUSE_ENTER', 'MOUSE_LEAVE', 'MOUSE_DOWN', 'MOUSE_UP'\]/,
  );
  const trigger = renderPrototypeInteraction(projectPrototypeInteractionFixture(), { menu: { kind: 'trigger', address: null } });
  assert.match(trigger, /<label>Trigger<\/label>[\s\S]*?role="combobox" aria-label="Trigger" aria-expanded="true" aria-controls="prototype-interaction-options-trigger"/);
  assert.match(trigger, /id="prototype-interaction-options-trigger" role="listbox" aria-label="Trigger options"/);
  for (const kind of ['MOUSE_ENTER', 'MOUSE_LEAVE']) {
    assert.match(trigger, new RegExp('role="option"[^>]*data-prototype-interaction-option="trigger" data-prototype-interaction-value="' + kind + '"'));
  }
  assert.match(
    viewerSource,
    /function mutatePrototypeInteractions\([\s\S]*?updateNodeById\([\s\S]*?historyLabel,[\s\S]*?persistLocalScene\(\)/,
  );
  assert.match(stateSource, /prototypePlaybackMouseBoundaryNode: null/);
});
