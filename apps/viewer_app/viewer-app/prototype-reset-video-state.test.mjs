import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeInteractionFixture, prototypeInteractionContext, prototypeTestUi, renderPrototypeInteraction } from './prototype-react-render-test-support.mjs';

import {
  prototypeActionWithResetVideoState,
  prototypeResetVideoDestinationNodeIds,
  prototypeResetVideoStateAvailable,
  prototypeVideoRuntimeKeyMatchesResetScope,
  resetPrototypeVideoRuntimeStateForScope,
} from './prototype-state-management.js';

const fixture = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const fixtureNodeById = new Map(
  fixture.nodes.map((node) => [String(node.id), node]),
);
const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

test('Videos Play again keeps the decoded reset-video interaction and coexisting media trigger', () => {
  const startVariant = fixtureNodeById.get('1534:2762');
  const endVariant = fixtureNodeById.get('1534:2761');
  const mediaSource = fixtureNodeById.get('1534:2746');
  const playAgain = fixtureNodeById.get('1534:2770');
  const runtimeInstance = fixtureNodeById.get('1534:2800');
  const mediaAction = mediaSource.prototypeInteractions[0].actions[0];
  const resetAction = playAgain.prototypeInteractions[0].actions[0];

  assert.equal(runtimeInstance.name, 'Play again video');
  assert.equal(runtimeInstance.symbolId, startVariant.id);
  assert.equal(mediaAction.destinationId, endVariant.id);
  assert.equal(mediaSource.prototypeInteractions[0].event.interactionType, 'ON_MEDIA_HIT');
  assert.equal(mediaSource.prototypeInteractions[0].event.mediaHitTime, 4);
  assert.equal(mediaAction.resetVideoPosition, false);
  assert.deepEqual({
    source: playAgain.name,
    trigger: playAgain.prototypeInteractions[0].event.interactionType,
    destinationId: resetAction.destinationId,
    navigationType: resetAction.navigationType,
    transitionType: resetAction.transitionType,
    transitionDuration: resetAction.transitionDuration,
    easingType: resetAction.easingType,
    easingFunction: resetAction.easingFunction,
    preserveScroll: resetAction.preserveScroll,
    resetVideoPosition: resetAction.resetVideoPosition,
  }, {
    source: 'Component 7/play',
    trigger: 'ON_CLICK',
    destinationId: startVariant.id,
    navigationType: 'SWAP_STATE',
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.5,
    easingType: 'INOUT_CUBIC',
    easingFunction: [0.42, 0, 0.58, 1],
    preserveScroll: false,
    resetVideoPosition: true,
  });
});

test('reset-video authoring toggles only the owned flag and survives serialized reload', () => {
  const playAgain = fixtureNodeById.get('1534:2770');
  const decodedAction = playAgain.prototypeInteractions[0].actions[0];
  const before = structuredClone(decodedAction);

  assert.equal(prototypeResetVideoStateAvailable(decodedAction), true);
  const disabled = prototypeActionWithResetVideoState(decodedAction, false);
  assert.deepEqual(disabled, {
    ...before,
    resetVideoPosition: false,
  });
  assert.deepEqual(decodedAction, before, 'the decoded fixture record stays immutable');

  const reloaded = JSON.parse(JSON.stringify(disabled));
  assert.deepEqual(reloaded, disabled);
  assert.deepEqual(prototypeActionWithResetVideoState(reloaded, true), before);

  assert.equal(prototypeResetVideoStateAvailable({
    navigationType: 'SWAP_STATE',
  }), false);
  assert.equal(prototypeResetVideoStateAvailable({
    navigationType: 'SCROLL_TO',
    resetVideoPosition: true,
  }), false);
});

test('reset-video targets only destination videos in the concrete swapped instance', () => {
  const resetAction = fixtureNodeById
    .get('1534:2770')
    .prototypeInteractions[0]
    .actions[0];
  const videoNodeIds = prototypeResetVideoDestinationNodeIds({
    action: resetAction,
    nodes: fixture.nodes,
    getNodeById: (id) => fixtureNodeById.get(String(id)) || null,
    isVideoNode: (node) => (
      Array.isArray(node?.fills)
      && node.fills.some((paint) => paint?.type === 'VIDEO')
    ),
  });

  assert.deepEqual(videoNodeIds, ['1534:2746']);
  assert.equal(prototypeVideoRuntimeKeyMatchesResetScope(
    'virtual:1534:2800:1534:2746',
    { videoNodeIds, instanceId: '1534:2800' },
  ), true);
  assert.equal(prototypeVideoRuntimeKeyMatchesResetScope(
    'virtual:other-instance:1534:2746',
    { videoNodeIds, instanceId: '1534:2800' },
  ), false, 'another instance using the same component video retains progress');
  assert.equal(prototypeVideoRuntimeKeyMatchesResetScope(
    'virtual:1534:2800:1045:2262',
    { videoNodeIds, instanceId: '1534:2800' },
  ), false, 'an unrelated video in the same prototype retains progress');
  const runtimeState = new Map([
    ['virtual:1534:2800:1534:2746', { currentTime: 12 }],
    ['virtual:other-instance:1534:2746', { currentTime: 9 }],
    ['virtual:1534:2800:1045:2262', { currentTime: 6 }],
  ]);
  assert.equal(resetPrototypeVideoRuntimeStateForScope(
    runtimeState,
    { videoNodeIds, instanceId: '1534:2800' },
  ), 1);
  assert.deepEqual(Array.from(runtimeState.entries()), [
    ['virtual:other-instance:1534:2746', { currentTime: 9 }],
    ['virtual:1534:2800:1045:2262', { currentTime: 6 }],
  ]);
  assert.deepEqual(prototypeResetVideoDestinationNodeIds({
    action: { ...resetAction, resetVideoPosition: false },
    nodes: fixture.nodes,
    getNodeById: (id) => fixtureNodeById.get(String(id)) || null,
    isVideoNode: (node) => node?.id === '1534:2746',
  }), []);
});

test('updated state UI, document history, persistence, playback, and Restart share the reset flag', () => {
  assert.match(
    viewerSource,
    /function setPrototypeInteractionResetVideoState\([\s\S]*?'change prototype reset video state'[\s\S]*?prototypeActionWithResetVideoState\(action, enabled\)/,
  );
  assert.match(
    viewerSource,
    /function mutatePrototypeInteractions\([\s\S]*?historyLabel,[\s\S]*?persistLocalScene\(\);[\s\S]*?renderInspector\(\);[\s\S]*?renderDesignFlyouts\(\);/,
  );
  assert.match(
    viewerSource,
    /function updatePrototypeInteractionStateManagement\([\s\S]*?stateManagementVersion: 1/,
  );
  const snapshot=projectPrototypeInteractionFixture({actions:[{navigationType:'NAVIGATE',destinationId:'destination',resetVideoPosition:true}]}),commands=[];
  const markup=renderPrototypeInteraction(snapshot,{stateExpanded:true});
  assert.match(markup, /data-prototype-interaction-state-toggle/);
  assert.match(
    markup,
    /aria-label="Reset video states"[\s\S]*?data-prototype-interaction-reset-video-state/,
  );
  const tree=prototypeTestUi.PrototypeInteractionActionDetails({context:prototypeInteractionContext(snapshot,{stateExpanded:true},{onCommand:command=>commands.push(command)}),action:snapshot.activeAction});
  const pending=[tree];let reset;
  while(pending.length){const node=pending.pop();if(Array.isArray(node)){pending.push(...node);continue;}if(!node?.props)continue;if(node.props['data-prototype-interaction-reset-video-state']!==undefined)reset=node;pending.push(node.props.children);}
  assert.ok(reset);reset.props.onChange({currentTarget:{checked:false}});
  assert.deepEqual(commands,[{kind:'action-boolean',authorityKey:snapshot.authorityKey,address:snapshot.activeAction.address,field:'reset-video-state',value:false}]);
  assert.match(viewerFunctionSource(viewerSource,'setPrototypeInteractionResetVideoState'),/prototypeActionWithResetVideoState\(action, enabled\)/);
  assert.match(
    viewerSource,
    /if \(action\.resetVideoPosition === true\) \{\s*resetPrototypePlaybackVideoStateForAction\(action, sourceNode\);/,
  );
  assert.match(
    viewerSource,
    /function resetPrototypePlaybackVideoStateForAction\([\s\S]*?prototypeResetVideoDestinationNodeIds\([\s\S]*?prototypeVideoRuntimeKeyMatchesResetScope\([\s\S]*?prototypePlaybackMediaOwners\.delete\(ownerId\);/,
  );
  assert.match(
    viewerSource,
    /function preparePrototypePlaybackVideoStateHandoff\([\s\S]*?if \(!prototypeVideoStateHandoffAllowed\(action\)\) \{\s+return;/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\)[\s\S]*?resetPrototypePlaybackMediaOwners\(\)/,
  );
});
