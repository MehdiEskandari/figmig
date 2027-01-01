import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PROTOTYPE_CONNECTION_DRAG_THRESHOLD_PX,
  createPrototypeCanvasNavigateInteraction,
  createPrototypeConnectionDraft,
  prototypeCanvasCreateHandleEligible,
  prototypeConnectionTransferredInteractionLists,
  updatePrototypeConnectionDraft,
} from './prototype-connection-authoring.js';

test('create handle requires the validated Prototype move-tool source state', () => {
  const eligible = {
    hasSource: true,
    sourceIsPage: false,
    sourceOnCurrentPage: true,
    sourceVisible: true,
    sourceLocked: false,
    prototypeMode: true,
    playbackActive: false,
    hasLocalSelection: false,
    moveToolActive: true,
    handToolActive: false,
    hasVisibleCanvasConnection: false,
  };
  assert.equal(prototypeCanvasCreateHandleEligible(eligible), true);
  assert.equal(prototypeCanvasCreateHandleEligible({
    ...eligible,
    hasVisibleCanvasConnection: true,
  }), false);
  assert.equal(prototypeCanvasCreateHandleEligible({
    ...eligible,
    handToolActive: true,
  }), false);
  assert.equal(prototypeCanvasCreateHandleEligible({
    ...eligible,
    sourceLocked: true,
  }), false);
});

test('Canvas drop creates one exact On-click Navigate interaction', () => {
  const interaction = createPrototypeCanvasNavigateInteraction(
    'local-interaction-1',
    '1045:2261',
  );
  assert.deepEqual(interaction, {
    id: 'local-interaction-1',
    stateManagementVersion: 1,
    event: { interactionType: 'ON_CLICK' },
    actions: [{
      navigationType: 'NAVIGATE',
      connectionType: 'INTERNAL_NODE',
      destinationId: '1045:2261',
      transitionType: 'INSTANT_TRANSITION',
      transitionDuration: 0,
    }],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(interaction)), interaction);
  assert.equal(createPrototypeCanvasNavigateInteraction('', '1045:2261'), null);
  assert.equal(createPrototypeCanvasNavigateInteraction('local-interaction-1', ''), null);
});

test('draft stays inert below four pixels and activates at the shared threshold', () => {
  assert.equal(PROTOTYPE_CONNECTION_DRAG_THRESHOLD_PX, 4);
  const initial = createPrototypeConnectionDraft({
    pointerId: 9,
    sourceId: '1045:2265',
    pageId: '32:1261',
    clientX: 100,
    clientY: 100,
    worldX: 3760,
    worldY: 240,
  });
  const inert = updatePrototypeConnectionDraft(initial, {
    clientX: 103,
    clientY: 100,
    worldX: 3763,
    worldY: 240,
    targetId: '1045:2261',
  });
  assert.equal(inert.active, false);
  assert.equal(inert.targetId, '');
  const active = updatePrototypeConnectionDraft(inert, {
    clientX: 104,
    clientY: 100,
    worldX: 3764,
    worldY: 240,
    targetId: '1045:2261',
  });
  assert.equal(active.active, true);
  assert.equal(active.targetId, '1045:2261');
});

test('destination reconnect draft retains selected action identity', () => {
  const draft = createPrototypeConnectionDraft({
    kind: 'reconnect-destination',
    pointerId: 10,
    sourceId: '1045:2262',
    pageId: '32:1261',
    interactionId: '628:1578',
    actionIndex: 1,
    originalDestinationId: '1045:2265',
  });
  assert.equal(draft.kind, 'reconnect-destination');
  assert.equal(draft.interactionId, '628:1578');
  assert.equal(draft.actionIndex, 1);
  assert.equal(draft.originalDestinationId, '1045:2265');
});

test('source reconnect transfers one exact interaction without ID collision or duplication', () => {
  const retained = { id: 'retained' };
  const moved = {
    id: '628:1578',
    actions: [{ destinationId: '1045:2265', navigationType: 'NAVIGATE' }],
  };
  const targetOwned = { id: 'target-owned' };
  const transfer = prototypeConnectionTransferredInteractionLists(
    [retained, moved],
    [targetOwned],
    moved.id,
  );
  assert.deepEqual(transfer.source, [retained]);
  assert.deepEqual(transfer.destination, [targetOwned, moved]);
  assert.equal(transfer.interaction, moved);
  assert.equal(
    prototypeConnectionTransferredInteractionLists([moved], [moved], moved.id),
    null,
  );
});
