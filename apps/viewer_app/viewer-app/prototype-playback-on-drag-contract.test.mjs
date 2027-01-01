import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeInteractionsForEvent,
  prototypePointerCancelOwnsInteraction,
  prototypePointerDownTriggersInteraction,
  prototypePointerGestureUsesDrag,
  prototypePointerUpTriggersInteraction,
  prototypeTransitionCss,
  partitionPrototypeInstanceInteractions,
  prototypeTopVisibleVideoPaint,
} from './prototype-playback-utils.js';
import { prototypeTriggerCanAssign } from './prototype-trigger-cardinality.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeInteractionFixture, prototypeNativeOptions, prototypeInteractionContext,
  prototypeTestUi, renderPrototypeInteraction } from './prototype-react-render-test-support.mjs';
import {
  PROTOTYPE_PUSH_DRAG_COMMIT_THRESHOLD_PX,
  prototypePushDragContinuum,
  prototypePushTransitionGeometry,
} from './prototype-playback-push-transition.js';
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

function sourceBetween(startText, endText) {
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

function dragAction(nodeId) {
  return prototypeInteractionsForEvent(nodeById.get(nodeId), 'DRAG')[0]?.actions?.[0] || null;
}

test('Videos fixture pins the three authored On-drag sources and destinations', () => {
  assert.deepEqual(
    ['62:3072', '62:3101', '62:3131'].map((nodeId) => {
      const node = nodeById.get(nodeId);
      const action = dragAction(nodeId);
      return {
        nodeId,
        name: node?.name,
        triggers: (node?.prototypeInteractions || []).map(
          (interaction) => interaction.event?.interactionType,
        ),
        destinationId: action?.destinationId,
      };
    }),
    [
      {
        nodeId: '62:3072',
        name: 'Video 1',
        triggers: ['ON_CLICK', 'DRAG'],
        destinationId: '62:3100',
      },
      {
        nodeId: '62:3101',
        name: 'Video2',
        triggers: ['DRAG'],
        destinationId: '62:3130',
      },
      {
        nodeId: '62:3131',
        name: 'Video3',
        triggers: ['DRAG'],
        destinationId: '62:3070',
      },
    ],
  );
});

test('pointer-down retains a DRAG-only source before the click fallback', () => {
  const pointerDown = sourceBetween(
    "el.viewport?.addEventListener('pointerdown'",
    "el.viewport?.addEventListener('pointermove'",
  );
  const mouseDown = pointerDown.indexOf('const mouseDownSource');
  const press = pointerDown.indexOf('const pressSource');
  const drag = pointerDown.indexOf('const dragSource');
  const click = pointerDown.indexOf('const clickSource');

  assert.ok(mouseDown >= 0 && press > mouseDown && drag > press && click > drag);
  assert.match(
    pointerDown,
    /state\.prototypePlaybackPointerStart = \{[\s\S]*?\bsource,[\s\S]*?\bdragSource:/,
  );
  assert.match(pointerDown, /setPointerCaptureSafe\(el\.viewport, event\.pointerId\)/);
  assert.equal(
    prototypeInteractionsForEvent(nodeById.get('62:3101'), 'DRAG').length,
    1,
    'the second decoded screen must exercise the DRAG-only fallback',
  );
});

test('On-drag uses a 4px activation threshold and retains its pointer-down owner', () => {
  const pointerMove = sourceBetween(
    "el.viewport?.addEventListener('pointermove'",
    "el.prototypePlaybackChrome?.addEventListener('pointerleave'",
  );
  const pointerUp = sourceBetween(
    "el.viewport?.addEventListener('pointerup'",
    "el.viewport?.addEventListener('pointercancel'",
  );

  assert.match(pointerMove, /Math\.hypot\([\s\S]*?\)\s*>\s*4;/);
  assert.match(pointerUp, /Math\.hypot\([\s\S]*?\)\s*>\s*4/);
  assert.match(
    pointerUp,
    /const source = dragged[\s\S]*?pointerStart\?\.dragSource \|\| pointerStart\?\.source/,
  );
  assert.match(
    pointerUp,
    /eventType = dragged \? 'DRAG' : 'MOUSE_UP'[\s\S]*?dragCommits[\s\S]*?deltaX:[\s\S]*?deltaY:/,
  );

  const source = nodeById.get('62:3101');
  for (const delta of [
    { deltaX: 0, deltaY: -80 },
    { deltaX: 0, deltaY: 80 },
    { deltaX: -80, deltaY: 0 },
    { deltaX: 80, deltaY: 0 },
  ]) {
    assert.equal(
      prototypeInteractionsForEvent(source, 'DRAG', delta)[0]?.id,
      '92:1026',
      'decoded On-drag has no authored direction filter',
    );
  }
  for (const pointerType of ['mouse', 'touch', 'pen']) {
    const event = { pointerType, button: 0, isPrimary: true };
    assert.equal(prototypePointerDownTriggersInteraction(event), true, pointerType);
    assert.equal(prototypePointerUpTriggersInteraction(event), true, pointerType);
  }
  assert.equal(prototypePointerDownTriggersInteraction({
    pointerType: 'touch',
    button: 0,
    isPrimary: false,
  }), false);
  assert.equal(prototypePointerUpTriggersInteraction({
    pointerType: 'pen',
    button: 2,
    isPrimary: true,
  }), false);
  assert.equal(prototypePointerGestureUsesDrag({
    moved: true,
    dragSource: source,
  }), true);
  assert.equal(prototypePointerGestureUsesDrag({
    moved: true,
    dragSource: null,
  }), false);
});

test('captured pointer-up keeps the retained drag owner outside its release bounds', () => {
  const pointerDown = sourceBetween(
    "el.viewport?.addEventListener('pointerdown'",
    "el.viewport?.addEventListener('pointermove'",
  );
  const pointerUp = sourceBetween(
    "el.viewport?.addEventListener('pointerup'",
    "el.viewport?.addEventListener('pointercancel'",
  );
  assert.match(pointerDown, /setPointerCaptureSafe\(el\.viewport, event\.pointerId\)/);
  assert.match(
    pointerUp,
    /const source = dragged\s*\? pointerStart\?\.dragSource \|\| pointerStart\?\.source \|\| null\s*:\s*prototypePlaybackEventSourceAtClientPoint/,
  );
  assert.match(pointerUp, /releasePointerCaptureSafe\(el\.viewport, event\.pointerId\)/);
  assert.match(pointerUp, /state\.prototypePlaybackPointerStart = null/);
});

test('pointer cancellation belongs only to the retained primary pointer', () => {
  const pointerStart = { pointerId: 41 };
  assert.equal(prototypePointerCancelOwnsInteraction({
    pointerId: 41,
    pointerType: 'touch',
    isPrimary: true,
  }, pointerStart), true);
  assert.equal(prototypePointerCancelOwnsInteraction({
    pointerId: 42,
    pointerType: 'pen',
    isPrimary: true,
  }, pointerStart), false);
  assert.equal(prototypePointerCancelOwnsInteraction({
    pointerId: 41,
    pointerType: 'pen',
    isPrimary: false,
  }, pointerStart), false);
});

test('Push Up drag continuum uses Figma\'s strict 20px completion threshold', () => {
  const action = dragAction('62:3072');
  const frameRect = { x: 440, y: 90, width: 240, height: 519 };
  const atThreshold = prototypePushDragContinuum(
    action,
    frameRect,
    { deltaX: 0, deltaY: -20 },
  );
  const aboveThreshold = prototypePushDragContinuum(
    action,
    frameRect,
    { deltaX: 0, deltaY: -21 },
  );
  const crossAxis = prototypePushDragContinuum(
    action,
    frameRect,
    { deltaX: 300, deltaY: 0 },
  );

  assert.equal(PROTOTYPE_PUSH_DRAG_COMMIT_THRESHOLD_PX, 20);
  assert.equal(atThreshold?.commitThresholdPx, 20);
  assert.equal(atThreshold?.commit, false);
  assert.ok(Math.abs(atThreshold.progress - (20 / 519)) < 1e-9);
  assert.deepEqual(atThreshold.source, { x: 0, y: -20 });
  assert.deepEqual(atThreshold.destination, { x: 0, y: 499 });

  assert.equal(aboveThreshold?.commit, true);
  assert.ok(Math.abs(aboveThreshold.progress - (21 / 519)) < 1e-9);
  assert.deepEqual(aboveThreshold.source, { x: 0, y: -21 });
  assert.deepEqual(aboveThreshold.destination, { x: 0, y: 498 });

  assert.equal(crossAxis?.commit, false);
  assert.equal(crossAxis?.progress, 0);
  assert.deepEqual(crossAxis?.source, { x: 0, y: 0 });
  assert.deepEqual(crossAxis?.destination, { x: 0, y: 519 });
});

test('playback updates, settles, and cancels the retained Push continuum only', () => {
  const pointerMove = sourceBetween(
    "el.viewport?.addEventListener('pointermove'",
    "el.prototypePlaybackChrome?.addEventListener('pointerleave'",
  );
  const pointerUp = sourceBetween(
    "el.viewport?.addEventListener('pointerup'",
    "el.viewport?.addEventListener('pointercancel'",
  );
  const pointerCancel = sourceBetween(
    "el.viewport?.addEventListener('pointercancel'",
    "el.viewport?.addEventListener('click'",
  );
  const frameTransition = sourceBetween(
    'function startPrototypePlaybackFrameTransition(sourceFrame, destinationFrame, action)',
    'function clearPrototypePlaybackFrameTransition()',
  );

  assert.match(pointerMove, /updatePrototypePlaybackDragTransition\(/);
  assert.match(pointerUp, /dragContinuum\.commit === true/);
  assert.match(pointerUp, /settlePrototypePlaybackDragTransition\(false\)/);
  assert.match(pointerUp, /releasePointerCaptureSafe\(el\.viewport, event\.pointerId\)/);
  assert.match(pointerCancel, /releasePointerCaptureSafe\(el\.viewport, event\.pointerId\)/);
  assert.match(pointerCancel, /clearPrototypePlaybackFrameTransition\(\)/);
  assert.doesNotMatch(pointerCancel, /runPrototypePlaybackEvent\([^)]*,\s*'DRAG'/);
  assert.match(
    frameTransition,
    /prototypePlaybackDragTransition\?\.committing === true[\s\S]*?settlePrototypePlaybackDragTransition\(true\)/,
  );
});

test('drag suppresses the synthetic click while a sub-threshold click keeps the media action', () => {
  const source = nodeById.get('62:3072');
  assert.equal(prototypeInteractionsForEvent(source, 'DRAG').length, 1);
  assert.deepEqual(
    prototypeInteractionsForEvent(source, 'ON_CLICK')[0]?.actions?.[0],
    {
      connectionType: 'UPDATE_MEDIA_RUNTIME',
      mediaAction: 'TOGGLE_PLAY_PAUSE',
    },
  );

  const pointerUp = sourceBetween(
    "el.viewport?.addEventListener('pointerup'",
    "el.viewport?.addEventListener('pointercancel'",
  );
  const click = sourceBetween(
    "el.viewport?.addEventListener('click'",
    "window.addEventListener('keydown'",
  );
  assert.match(pointerUp, /state\.prototypePlaybackSuppressClick = moved \|\| dragged;/);
  assert.match(
    click,
    /if \(state\.prototypePlaybackSuppressClick\)[\s\S]*?state\.prototypePlaybackSuppressClick = false;[\s\S]*?return;/,
  );
  assert.match(click, /runPrototypePlaybackEvent\(source, 'ON_CLICK'\)/);
});

test('decoded Push Up transition owns the authored timing and complete frame geometry', () => {
  const action = dragAction('62:3072');
  assert.deepEqual(prototypeTransitionCss(action), {
    durationMs: 300,
    easing: 'cubic-bezier(0.8,0,0.2,1)',
    type: 'PUSH_FROM_BOTTOM',
  });
  assert.deepEqual(
    prototypePushTransitionGeometry(action, {
      x: 440,
      y: 90,
      width: 240,
      height: 519,
    }),
    {
      type: 'PUSH_FROM_BOTTOM',
      clip: { x: 440, y: 90, width: 240, height: 519 },
      source: { fromX: 0, fromY: 0, toX: 0, toY: -519 },
      destination: { fromX: 0, fromY: 519, toX: 0, toY: 0 },
    },
  );
});

test('Prototype inspector can author On drag without replacing its action stack', () => {
  const triggerMutation = viewerFunctionSource(viewerSource, 'setPrototypeInteractionTrigger');
  const nativeMutator = viewerFunctionSource(viewerSource, 'mutatePrototypeInteractions');
  const original = structuredClone(nodeById.get('62:3072'));
  const target = original.prototypeInteractions[0];
  target.futureMetadata = { nested: ['keep', { exact: true }] };
  const before = structuredClone(original), actions = target.actions, foreign = original.prototypeInteractions[1];
  const otherRecord = { id: 'other', prototypeInteractions: [{ id: 'other-row', event: { interactionType: 'ON_HOVER' }, actions: [] }], future: { exact: true } };
  const records = new Map([[original.id, original], [otherRecord.id, otherRecord]]), calls = [];
  const metadata = Object.freeze({ isCurrent: () => true });
  const ports = { nodeById: records, initialNodeById: new Map(records),
    PROTOTYPE_TRIGGER_OPTIONS: prototypeNativeOptions.PROTOTYPE_TRIGGER_OPTIONS,
    prototypeTriggerCanAssign, partitionPrototypeInstanceInteractions, prototypeTopVisibleVideoPaint,
    // Observe this setter's actual transformation and its exact handoff to the
    // retained mutation/history owner; installer safety is covered separately.
    mutatePrototypeInteractions(nodeId, historyLabel, transform, options) {
      calls.push({ nodeId, historyLabel, options });
      const current = records.get(nodeId);
      const prototypeInteractions = transform(current.prototypeInteractions);
      records.set(nodeId, { ...current, prototypeInteractions });return true;
    },
  };
  const names = ['prototypeOwnedInteractionsForAuthoring', 'prototypeVideoPaint', 'setPrototypeInteractionTrigger'];
  const native = Function(...Object.keys(ports), `"use strict"; ${names.map(name => viewerFunctionSource(viewerSource, name)).join('\n')}; return setPrototypeInteractionTrigger;`)(...Object.values(ports));
  assert.equal(native(original.id, target.id, 'DRAG', metadata), true);
  const expected = structuredClone(before);expected.prototypeInteractions[0].event = { interactionType: 'DRAG' };
  assert.deepEqual(records.get(original.id), expected, 'the complete source record changes only the addressed trigger');
  assert.equal(records.get(original.id).prototypeInteractions[0].actions, actions, 'the complete action array retains its exact identity');
  assert.equal(records.get(original.id).prototypeInteractions[0].futureMetadata, target.futureMetadata);
  assert.equal(records.get(original.id).prototypeInteractions[1], foreign);
  assert.equal(records.get(otherRecord.id), otherRecord);
  assert.deepEqual(calls, [{ nodeId: original.id, historyLabel: 'change prototype trigger',
    options: { interactionId: target.id, inspectorMutationMetadata: metadata } }]);
  assert.equal(native('missing-source', target.id, 'DRAG', metadata), false);assert.equal(calls.length, 1);
  assert.match(triggerMutation, /prototypeTriggerCanAssign\(/);
  assert.match(nativeMutator, /const metadata = options\.inspectorMutationMetadata/);
  assert.match(nativeMutator, /prepareInspectorSessionMutation\(metadata\)/);
  assert.match(nativeMutator, /commitInspectorCapturedHistory\(/);

  const navigate = structuredClone(dragAction('62:3101'));navigate.destinationId = 'destination';
  const snapshot = projectPrototypeInteractionFixture({ interactionType: 'DRAG', actions: [navigate] });
  assert.equal(snapshot.trigger.value, 'DRAG');assert.equal(snapshot.trigger.label, 'On drag');
  const drag = snapshot.trigger.menu.entries.find(entry => entry.kind === 'option' && entry.value === 'DRAG');
  assert.ok(drag);assert.equal(drag.selected, true);assert.equal(drag.disabled, false);
  const editorMarkup = renderPrototypeInteraction(snapshot);
  assert.match(editorMarkup, /data-prototype-interaction-menu="trigger"/);
  assert.match(editorMarkup, /data-prototype-interaction-menu="destination"/);
  assert.match(editorMarkup, /data-prototype-interaction-menu="transition"/);
  assert.match(editorMarkup, /data-prototype-interaction-duration/);
  assert.match(editorMarkup, /data-prototype-interaction-menu="easing"/);
  const commands = [], pending = [prototypeTestUi.PrototypeInteractionEditor({ snapshot,
    ...prototypeInteractionContext(snapshot, {}, { onCommand: command => commands.push(command) }) })];
  let triggerChoice = null;
  while (pending.length) {
    const element = pending.pop();
    if (Array.isArray(element)) { pending.push(...element);continue; }
    if (!element?.props) continue;
    if (element.props.menuKind === 'trigger') triggerChoice = element;
    pending.push(element.props.children);
  }
  assert.ok(triggerChoice);
  const triggerMenu = triggerChoice.type(triggerChoice.props);
  assert.equal(triggerMenu.type, prototypeTestUi.PrototypeInteractionMenu);
  assert.equal(triggerMenu.props.menu, snapshot.trigger.menu);assert.equal(triggerMenu.props.address, null);
  triggerMenu.props.choose('DRAG');
  assert.deepEqual(commands, [{ kind: 'interaction-trigger', authorityKey: snapshot.authorityKey, value: 'DRAG' }]);
});

test('release navigation persists while transient pointer state is excluded and Restart clears it', () => {
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '62:3070',
      prototypePlaybackFrameId: '62:3100',
      prototypePlaybackHistory: ['62:3070', '62:3100'],
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
      prototypePlaybackPointerStart: {
        pointerId: 7,
        source: nodeById.get('62:3072'),
        dragged: true,
      },
      prototypePlaybackSuppressClick: true,
    },
  });
  assert.equal(Object.hasOwn(snapshot, 'prototypePlaybackPointerStart'), false);
  assert.equal(Object.hasOwn(snapshot, 'prototypePlaybackSuppressClick'), false);

  const parsed = parsePrototypePlaybackReloadSnapshot(JSON.stringify(snapshot), {
    hasFrame: (id) => ['62:3070', '62:3100'].includes(id),
    hasNode: (id) => nodeById.has(id),
  });
  const restored = {};
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, { state: restored }), true);
  assert.equal(restored.prototypePlaybackFrameId, '62:3100');
  assert.deepEqual(restored.prototypePlaybackHistory, ['62:3070', '62:3100']);

  const restart = sourceBetween(
    'function restartPrototypePlayback()',
    'function backPrototypePlayback()',
  );
  const pointerReset = restart.indexOf('state.prototypePlaybackPointerStart = null;');
  const clickReset = restart.indexOf('state.prototypePlaybackSuppressClick = false;');
  const navigate = restart.indexOf('navigatePrototypePlaybackToFrame(');
  assert.ok(pointerReset >= 0 && clickReset > pointerReset && navigate > clickReset);
});
