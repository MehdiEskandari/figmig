import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorPrototypeInteractionPresentation } from './inspector-prototype-interaction-presentation.js';
import * as utils from '../core/utils.js';
import {
  formatPrototypeMediaTimestamp, prototypeKeyboardTriggerValueLabel,
  prototypeOverlaySettings, prototypeSpringEasingLabel, prototypeSpringParameters,
  prototypeOpenLinkLabel, prototypeTopVisibleVideoPaint, partitionPrototypeInstanceInteractions,
} from './prototype-playback-utils.js';
import { formatMotionPrototypeTimestamp } from './motion-timeline-controller.js';
import {
  prototypeActionOwnsConditionalBlocks, prototypeVariableExpressionLabel, prototypeVariableRecordValue,
} from './prototype-variable-actions.js';
import { prototypeVariantPropertyParts, prototypeInteractionDestinationLabel } from './prototype-interaction-labels.js';
import { prototypeTransitionCanAnimateMatchingLayers } from './prototype-playback-matching-layers.js';
import {
  prototypeActionResetsScrollPosition, prototypeResetScrollPositionAuthoringAvailable, prototypeResetVideoStateAvailable,
} from './prototype-state-management.js';
import { prototypeTriggerCanAssign } from './prototype-trigger-cardinality.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const constantNames = [
  'PROTOTYPE_TRIGGER_OPTIONS', 'PROTOTYPE_TRIGGER_EDITOR_LABELS', 'PROTOTYPE_TRIGGER_ICON_NAMES',
  'PROTOTYPE_ACTION_OPTIONS', 'PROTOTYPE_ACTION_ICON_NAMES', 'PROTOTYPE_TRANSITION_OPTIONS',
  'PROTOTYPE_OVERLAY_TRANSITION_OPTIONS', 'PROTOTYPE_SWAP_OVERLAY_TRANSITION_OPTIONS',
  'PROTOTYPE_CHANGE_TRANSITION_OPTIONS', 'PROTOTYPE_NAVIGATE_TRANSITION_OPTIONS',
  'PROTOTYPE_EASING_OPTIONS', 'PROTOTYPE_OVERLAY_POSITION_OPTIONS',
];
const initializers = new Map();
const pending = [parseAst(source)];
while (pending.length) {
  const node = pending.pop();
  if (!node || typeof node !== 'object') continue;
  if (node.type === 'VariableDeclarator' && constantNames.includes(node.id?.name)) {
    assert.equal(initializers.has(node.id.name), false, `duplicate native catalog: ${node.id.name}`);
    initializers.set(node.id.name, source.slice(node.init.start, node.init.end));
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) pending.push(...value);
    else if (value && typeof value === 'object') pending.push(value);
  }
}
const functionNames = [
  'prototypeInteractionActionAt', 'prototypeInteractionActionType', 'prototypeInteractionActionLabel',
  'prototypeTriggerEditorLabelForType', 'prototypeTriggerOptionsForSource', 'prototypeOwnedInteractionsForAuthoring',
  'prototypeActionOptionsForSource', 'prototypeConditionalBranchActionOptions', 'prototypeDestinationOptions',
  'prototypeTransitionOptions', 'prototypeTransitionMenuValue', 'prototypeTransitionLabel',
  'prototypeTransitionDirectionOptions', 'prototypeTransitionShouldSmartAnimate', 'prototypeAnimatedTransition',
  'prototypeOverlayAnimatedTransition', 'prototypeSettableVariables', 'prototypeVariableOptions',
  'prototypeVariableCollectionOptions', 'prototypeVariableModeOptions', 'variableResolvedType',
  'prototypeAnimationTargetOptions', 'prototypeAnimationBehaviorOptions', 'prototypeVideoPaint',
  'prototypeVideoTargetOptions', 'prototypeMediaTargetNode', 'prototypeMediaActionTypes',
  'prototypeMediaPlaybackBehaviorOptions', 'prototypeMediaAudioBehaviorOptions', 'prototypeMediaJumpDirectionOptions',
  'prototypeConditionalConditionParts', 'prototypeConditionalOperatorOptions', 'normalizedPrototypeOverlayPositionType',
  'rgbaToHex', 'rgbaParts', 'figmaColorChannelByte', 'roundMetric', 'prototypeInteractionUsesLegacyStateManagement',
  'prototypeEasingFunction', 'prototypeEasingFunctionInputValue', 'prototypeAfterDelayInputValue',
  'prototypeInteractionActionEditorHeight', 'prototypeInteractionUsesActiveDescendant',
  'prototypeInteractionOptionDomToken', 'prototypeInteractionOptionMenuId', 'prototypeInteractionOptionId',
];
const declarations = functionNames.map(name => viewerFunctionSource(source, name)).join('\n');
const catalogs = constantNames.map(name => {
  assert.ok(initializers.has(name), `missing actual native catalog ${name}`);
  return `const ${name} = ${initializers.get(name)};`;
}).join('\n');

/** Only record lookup/availability, ancestry, destination membership and matching
 * enumeration are fixture readers here. Catalog grouping, cardinality, labels,
 * typed expressions, media/motion eligibility, capabilities and formatting use
 * actual installed native declarations or imported native modules. This test
 * proves projection contracts, never document mutation/history/latency/parity. */
function fixture({ video = true, locked = false, destinationLocked = false,
  destinationEnabled = true, destinationIsOverlay = false, editable = true, stateManagementVersion = 1,
  matching = 2, actions = [], interactionType = 'ON_CLICK', event = {}, peerTrigger = '' } = {}) {
  const frame = { id: 'frame', type: 'FRAME', pageId: 'page', name: 'Frame' };
  const destination = { id: 'destination', type: 'FRAME', pageId: 'page', name: 'State = Active',
    locked: destinationLocked, destinationIsOverlay, overlayPositionType: 'TOP_RIGHT',
    overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE',
    overlayBackgroundAppearance: { backgroundType: 'SOLID_COLOR', backgroundColor: 'rgba(25, 50, 75, 0.4)' },
    privateUnknownDestination: { neverExpose: 'destination-record' } };
  const animation = { id: 'animation', type: 'FRAME', pageId: 'page', name: 'Motion target' };
  const videoNode = { id: 'video', type: 'RECTANGLE', parentId: frame.id, pageId: 'page', name: 'Other video',
    fills: video ? [{ type: 'VIDEO', visible: true, opacity: 1, videoHash: 'fixture-video' }] : [] };
  const interaction = { id: 'interaction', stateManagementVersion, event: { interactionType, ...event }, actions,
    unknownDecodedFields: { nested: ['private-native-record', { safeToPreserve: true }] } };
  const node = { id: 'source', type: 'RECTANGLE', pageId: 'page', parentId: frame.id, name: 'Source', locked,
    fills: video ? [{ type: 'VIDEO', visible: true, opacity: 1, videoHash: 'fixture-source' }] : [],
    prototypeInteractions: [interaction, ...(peerTrigger ? [{ id: 'peer', event: { interactionType: peerTrigger }, actions: [] }] : [])] };
  const variables = [
    { id: 'number', name: 'Number', resolvedType: 'FLOAT', privateDefinition: { neverExpose: true } },
    { id: 'boolean', name: 'Boolean', resolvedType: 'BOOLEAN' },
    { id: 'string', name: 'String', resolvedType: 'STRING' },
    { id: 'color', name: 'Color', resolvedType: 'COLOR' },
  ];
  const variableCollections = [{ id: 'collection', name: 'Collection', modes: [{ id: 'light', name: 'Light' },
    { modeId: 'dark', name: 'Dark' }], privateModeHistory: [{ neverExpose: true }] }];
  const nodes = [frame, node, destination, animation, videoNode];
  const nodeById = new Map(nodes.map(record => [record.id, record]));
  const variableById = new Map(variables.map(record => [record.id, record]));
  const variableCollectionById = new Map(variableCollections.map(record => [record.id, record]));
  const editor = { nodeId: node.id, interactionId: interaction.id, actionIndex: 0, provisional: true,
    anchorCanvasX: 13, anchorCanvasY: 27,
    playheadDraft: { value: 'private-native-draft' }, provisionalHistoryCursor: { secret: 'private-history' },
    anchor: { nodeType: 1, tagName: 'BUTTON', click() { throw new Error('DOM must never cross projection'); } } };
  const ports = {
    utils, nodeById, initialNodeById: nodeById, variableById, variableCollectionById, variables, variableCollections, nodes,
    state: { prototypeInteractionEditor: editor, motionKeyframes: { animation: { x: [{ time: 0, value: 0 }] } } },
    prototypeTriggerCanAssign, partitionPrototypeInstanceInteractions, prototypeActionOwnsConditionalBlocks,
    prototypeVariableExpressionLabel, prototypeVariableRecordValue, prototypeInteractionDestinationLabel,
    prototypeVariantPropertyParts, prototypeOpenLinkLabel, formatPrototypeMediaTimestamp,
    prototypeKeyboardTriggerValueLabel, prototypeTopVisibleVideoPaint, formatMotionPrototypeTimestamp,
    prototypeOverlaySettings, prototypeSpringEasingLabel, prototypeSpringParameters,
    prototypeTransitionCanAnimateMatchingLayers, prototypeResetScrollPositionAuthoringAvailable,
    prototypeResetVideoStateAvailable, prototypeActionResetsScrollPosition,
    // Explicit fixture binding/frame/catalog/matching readers.
    variableDefinitionAvailableForBinding: variable => variable?.available !== false,
    variableCollectionAvailableForBinding: collection => collection?.available !== false,
    prototypePlaybackFrameForNode: record => record?.parentId === frame.id ? frame : record?.type === 'FRAME' ? record : null,
    prototypeNavigateDestinationOptions: () => [{ value: destination.id, label: destination.name, disabled: !destinationEnabled }],
    prototypeChangeDestinationOptions: () => [{ value: destination.id, label: 'Active', disabled: !destinationEnabled }],
    prototypeScrollDestinationOptions: () => [{ value: destination.id, label: destination.name, disabled: !destinationEnabled }],
    prototypeMatchingInteractionTargetsForEditor: () => Array.from({ length: matching }, (_, index) =>
      ({ nodeId: `match-${index}`, interactionId: `matched-${index}` })),
  };
  const exports = [...constantNames, ...functionNames];
  const native = Function(...Object.keys(ports), `"use strict"; ${catalogs}\n${declarations}\nreturn { ${exports.join(',')} };`)(...Object.values(ports));
  const readers = { ...ports, ...native,
    getNodeById: id => nodeById.get(id) || null,
    getVariableById: id => variableById.get(id) || null,
    getVariableCollectionById: id => variableCollectionById.get(id) || null,
    nodeEffectivelyLocked: record => record?.locked === true,
  };
  const project = createInspectorPrototypeInteractionPresentation(readers).project;
  const input = { node, interaction, editor, authorityKey: 'opening-authority-1', editable, viewportHeight: 600 };
  return { project, input, readers, node, destination, interaction, variables, variableCollections, editor,
    snapshot: () => project(input) };
}
function actionFor(type) {
  const navigation = { navigationType: type === 'SWAP_OVERLAY' ? 'SWAP' : type,
    destinationId: 'destination', transitionType: 'PUSH_FROM_RIGHT', transitionDuration: 0.45,
    easingType: 'CUSTOM_CUBIC', easingFunction: [0.1, -0.1, 0.8, 1.1], resetVideoPosition: true,
    unknownNativeAction: { preserve: 'unknown-action-record' } };
  if (type === 'NONE') return { navigationType: 'NONE', unknownNativeAction: navigation.unknownNativeAction };
  if (type === 'BACK') return { connectionType: 'BACK' };
  if (type === 'CLOSE_OVERLAY') return { connectionType: 'CLOSE' };
  if (type === 'URL') return { connectionType: 'URL', url: 'https://example.com/specific', openInNewTab: false };
  if (type === 'SET_VARIABLE') return { connectionType: 'SET_VARIABLE', variableId: 'number', variableValue: { type: 'FLOAT', numberValue: 3.25 } };
  if (type === 'SET_VARIABLE_MODE') return { connectionType: 'SET_VARIABLE_MODE', variableCollectionId: 'collection', variableModeId: 'dark' };
  if (type === 'PLAY_PAUSE_ANIMATION') return { animationTimelineDefId: 'animation', animationTimelineAction: 'PAUSE' };
  if (type === 'SET_PLAYHEAD') return { animationTimelineDefId: 'animation', animationTimelineAction: 'SET_PLAYHEAD', animationSkipToTime: 65.123456 };
  const media = { PLAY_PAUSE_MEDIA: 'PLAY', MUTE_UNMUTE_MEDIA: 'MUTE', SET_MEDIA_TIME: 'SKIP_TO', JUMP_MEDIA_TIME: 'SKIP_BACKWARD' };
  if (media[type]) return { destinationId: 'video', mediaAction: media[type], mediaSkipToTime: 12.5, mediaSkipByAmount: 3.75 };
  if (type === 'CONDITIONAL') return { connectionType: 'CONDITIONAL', conditionalBlocks: [
    { condition: { type: 'EXPRESSION', expression: { function: 'GREATER_THAN', arguments: [
      { type: 'ALIAS', aliasId: 'number' }, { type: 'FLOAT', numberValue: 2.5 },
    ] } }, actions: [actionFor('URL')] }, { actions: [actionFor('SET_MEDIA_TIME')] },
  ] };
  return navigation;
}
const triggerTypes = ['NONE', 'ON_CLICK', 'DRAG', 'ON_HOVER', 'ON_PRESS', 'ON_KEY_DOWN',
  'MOUSE_ENTER', 'MOUSE_LEAVE', 'MOUSE_DOWN', 'MOUSE_UP', 'AFTER_TIMEOUT', 'ON_MEDIA_HIT', 'ON_MEDIA_END'];
const actionTypes = ['NONE', 'NAVIGATE', 'SWAP_STATE', 'BACK', 'SCROLL_TO', 'URL', 'SET_VARIABLE',
  'SET_VARIABLE_MODE', 'CONDITIONAL', 'OVERLAY', 'SWAP_OVERLAY', 'CLOSE_OVERLAY', 'PLAY_PAUSE_MEDIA',
  'MUTE_UNMUTE_MEDIA', 'SET_MEDIA_TIME', 'JUMP_MEDIA_TIME', 'PLAY_PAUSE_ANIMATION', 'SET_PLAYHEAD'];
let groups = 0;
function check(name, test) { test(); groups += 1; process.stdout.write(`ok ${groups} - ${name}\n`); }

check('all 13 actual native trigger values, icon groups, chord/delay/video-hit controls', () => {
  for (const interactionType of triggerTypes) {
    const f = fixture({ interactionType, event: { keyTrigger: { keyCodes: [16, 75], triggerDevice: 'GAMEPAD' },
      transitionTimeout: 1.25, mediaHitTime: 2.5 } });
    const snapshot = f.snapshot();
    assert.equal(snapshot.trigger.value, interactionType);
    assert.equal(snapshot.trigger.label, f.readers.prototypeTriggerEditorLabelForType(interactionType));
    assert.equal(snapshot.trigger.icon, f.readers.PROTOTYPE_TRIGGER_ICON_NAMES.get(interactionType));
    assert.deepEqual(snapshot.catalogs.triggers.map(option => option.value), triggerTypes);
    assert.equal(snapshot.trigger.menu.groups.length, 5);
    assert.equal(snapshot.trigger.keyboard.visible, interactionType === 'ON_KEY_DOWN');
    assert.equal(snapshot.trigger.delay.visible, interactionType === 'AFTER_TIMEOUT');
    assert.equal(snapshot.trigger.mediaHit.visible, interactionType === 'ON_MEDIA_HIT');
    assert.equal(snapshot.trigger.keyboard.value, 'Shift + K');
    assert.equal(snapshot.trigger.keyboard.triggerDevice, 'GAMEPAD');
    assert.deepEqual(snapshot.trigger.keyboard.keyCodes, [16, 75]);
    assert.equal(snapshot.trigger.delay.value, '1250ms');
    assert.equal(snapshot.trigger.mediaHit.value, formatPrototypeMediaTimestamp(2.5));
  }
});
check('all 18 actual native action values and ordered root addresses with complete details', () => {
  const f = fixture({ actions: actionTypes.map(actionFor) });
  const snapshot = f.snapshot();
  assert.deepEqual(snapshot.catalogs.actions.map(option => option.value), actionTypes);
  assert.deepEqual(snapshot.rootActions.map(action => action.type), actionTypes);
  assert.equal(snapshot.rootActions.length, 18);
  for (let index = 0; index < 18; index += 1) {
    const action = snapshot.rootActions[index];
    assert.deepEqual(action.address, { scope: 'root', actionIndex: index, branchIndex: null, branchActionIndex: null });
    assert.equal(action.canMoveUp, index > 0);
    assert.equal(action.canMoveDown, index < 17);
    assert.equal(action.canRemove, true);
    assert.equal(action.canDrag, true);
    for (const detail of ['link', 'variable', 'variableMode', 'animation', 'media', 'destination', 'overlay', 'transition', 'resetState']) {
      assert.equal(typeof action[detail], 'object', `complete ${action.type} ${detail}`);
    }
    assert.equal(Object.keys(action.menus).length, 15);
  }
  const byType = Object.fromEntries(snapshot.rootActions.map(action => [action.type, action]));
  assert.equal(byType.URL.link.value, 'https://example.com/specific');
  assert.equal(byType.URL.link.openInNewTab, false);
  assert.equal(byType.SET_VARIABLE.variable.value.value, 3.25);
  assert.equal(byType.SET_VARIABLE_MODE.variableMode.modeId, 'dark');
  assert.equal(byType.SET_VARIABLE_MODE.variableMode.modeLabel, 'Dark');
  assert.equal(byType.PLAY_PAUSE_ANIMATION.animation.behaviorLabel, 'Pause only');
  assert.equal(byType.SET_PLAYHEAD.animation.playhead.value, formatMotionPrototypeTimestamp(65.123456));
  assert.equal(byType.PLAY_PAUSE_MEDIA.media.behaviorLabel, 'Play only');
  assert.equal(byType.MUTE_UNMUTE_MEDIA.media.behaviorLabel, 'Mute only');
  assert.equal(byType.SET_MEDIA_TIME.media.timestamp.value, formatPrototypeMediaTimestamp(12.5));
  assert.equal(byType.JUMP_MEDIA_TIME.media.offset.value, '3.75s');
  assert.equal(byType.JUMP_MEDIA_TIME.media.directionLabel, 'Backward');
  assert.equal(byType.SWAP_STATE.destination.variantProperty, 'State');
  assert.equal(byType.SWAP_STATE.destination.variantValue, 'Active');
  assert.equal(byType.NAVIGATE.transition.matchingControl.visible, true);
  assert.equal(byType.NAVIGATE.transition.customBezier, true);
  assert.deepEqual(byType.NAVIGATE.transition.bezier, [0.1, -0.1, 0.8, 1.1]);
  assert.equal(byType.NAVIGATE.transition.duration.value, '450ms');
  assert.equal(byType.NAVIGATE.transition.graph.viewBox, '0 0 212 184');
  assert.equal(byType.NAVIGATE.resetState.scrollControl.visible, true);
  assert.equal(byType.NAVIGATE.resetState.videoControl.visible, true);
  assert.equal(byType.OVERLAY.overlay.position, 'TOP_RIGHT');
  assert.equal(byType.OVERLAY.overlay.backgroundHex, '#19324B');
  assert.equal(byType.OVERLAY.overlay.backgroundOpacity, '40');
  assert.equal(byType.OVERLAY.overlay.closeOutside, true);
});
check('both Then and Else retain every supported child detail family and explicit boundaries', () => {
  const childTypes = actionTypes.filter(type => type !== 'CONDITIONAL');
  const conditional = actionFor('CONDITIONAL');
  conditional.conditionalBlocks[0].actions = childTypes.map(actionFor);
  conditional.conditionalBlocks[1].actions = [...childTypes].reverse().map(actionFor);
  const f = fixture({ actions: [actionFor('BACK'), conditional] });
  f.input.activeAddress = { scope: 'branch', actionIndex: 1, branchIndex: 0, branchActionIndex: 4 };
  const snapshot = f.snapshot();
  const action = snapshot.activeAction;
  assert.equal(action.type, 'CONDITIONAL');
  assert.equal(action.active, true, 'root stays active when a child field owns focus');
  assert.equal(action.condition.variableId, 'number');
  assert.equal(action.condition.operator, 'GREATER_THAN');
  assert.equal(action.condition.value.value, 2.5);
  assert.equal(action.condition.variableOptions.some(option => option.value === 'color'), false);
  for (const [branchIndex, branch] of action.condition.branches.entries()) {
    const expected = branchIndex === 0 ? childTypes : [...childTypes].reverse();
    assert.deepEqual(branch.actions.map(child => child.type), expected);
    assert.equal(branch.actions.length, 17);
    assert.deepEqual(branch.appendAddress, { scope: 'branch', actionIndex: 1, branchIndex, branchActionIndex: 17 });
    assert.equal(branch.appendAction.draft, true);
    for (const [childIndex, child] of branch.actions.entries()) {
      assert.deepEqual(child.address, { scope: 'branch', actionIndex: 1, branchIndex, branchActionIndex: childIndex });
      assert.equal(child.canMoveUp, childIndex > 0);
      assert.equal(child.canMoveDown, childIndex < 16);
      assert.equal(child.canDrag, false);
      assert.equal(child.actionOptions.some(option => option.value === 'CONDITIONAL'), false);
      assert.equal(child.transition.control.visible, false, 'branch native controls do not invent transition authoring');
      assert.equal(child.resetState.visible, false);
    }
    const byType = Object.fromEntries(branch.actions.map(child => [child.type, child]));
    assert.equal(byType.URL.link.newTabControl.visible, false);
    assert.equal(byType.URL.link.value, 'https://example.com/specific');
    assert.equal(byType.SET_VARIABLE.variable.value.value, 3.25);
    assert.equal(byType.SET_VARIABLE.variable.value.selector, 'data-prototype-conditional-branch-variable-value');
    assert.equal(byType.SET_VARIABLE_MODE.variableMode.modeLabel, 'Dark');
    assert.equal(byType.PLAY_PAUSE_ANIMATION.animation.behaviorLabel, 'Pause only');
    assert.equal(byType.SET_PLAYHEAD.animation.playhead.value, formatMotionPrototypeTimestamp(65.123456));
    assert.equal(byType.PLAY_PAUSE_MEDIA.media.behaviorLabel, 'Play only');
    assert.equal(byType.MUTE_UNMUTE_MEDIA.media.behaviorLabel, 'Mute only');
    assert.equal(byType.SET_MEDIA_TIME.media.timestamp.value, formatPrototypeMediaTimestamp(12.5));
    assert.equal(byType.JUMP_MEDIA_TIME.media.offset.value, '3.75');
    assert.equal(byType.JUMP_MEDIA_TIME.media.offset.unit, 's');
    assert.equal(byType.NAVIGATE.destination.id, 'destination');
  }
});
check('typed literals and expression display are scalar while private expressions stay native', () => {
  const samples = [
    ['boolean', { type: 'BOOLEAN', boolValue: true }, 'BOOLEAN', true],
    ['number', { type: 'FLOAT', numberValue: 8.25 }, 'FLOAT', 8.25],
    ['string', { type: 'STRING', stringValue: 'Authored text' }, 'STRING', 'Authored text'],
    ['color', { type: 'COLOR', color: { r: 1, g: 0, b: 0, a: 0.5 } }, 'COLOR', 'rgba(255, 0, 0, 0.5)'],
  ];
  for (const [variableId, variableValue, resolvedType, expected] of samples) {
    const snapshot = fixture({ actions: [{ connectionType: 'SET_VARIABLE', variableId, variableValue }] }).snapshot();
    assert.equal(snapshot.activeAction.variable.value.resolvedType, resolvedType);
    assert.equal(snapshot.activeAction.variable.value.value, expected);
    if (resolvedType === 'COLOR') assert.equal(snapshot.activeAction.variable.value.hex, '#FF0000');
  }
  const expression = { type: 'EXPRESSION', expression: { function: 'ADDITION', arguments: [
    { type: 'ALIAS', aliasId: 'number' }, { type: 'FLOAT', numberValue: 2 },
  ] } };
  const snapshot = fixture({ actions: [{ connectionType: 'SET_VARIABLE', variableId: 'number', variableValue: expression }] }).snapshot();
  assert.equal(snapshot.activeAction.variable.value.value, null);
  assert.equal(snapshot.activeAction.variable.value.expressionLabel, 'Number + 2');
  assert.equal(snapshot.activeAction.variable.value.text, 'Number + 2');
});
check('unknown imported variable and condition types remain inspectable without advertising scalar edits', () => {
  const expression = { type: 'EXPRESSION', expression: { function: 'ADDITION', arguments: [
    { type: 'ALIAS', aliasId: 'number' }, { type: 'FLOAT', numberValue: 2 },
  ] } };
  const conditional = actionFor('CONDITIONAL');
  for (const branch of conditional.conditionalBlocks) branch.actions = [
    { connectionType: 'SET_VARIABLE', variableId: 'number', variableValue: expression },
  ];
  const f = fixture({ actions: [
    { connectionType: 'SET_VARIABLE', variableId: 'number', variableValue: expression },
    conditional,
  ] });
  f.variables[0].resolvedType = 'UNRECOGNIZED_IMPORTED_TYPE';
  const before = JSON.stringify([f.variables, f.interaction]);
  const snapshot = f.snapshot();
  const variableValue = snapshot.rootActions[0].variable.value;
  assert.equal(variableValue.visible, true);
  assert.equal(variableValue.resolvedType, 'UNKNOWN');
  assert.equal(variableValue.enabled, false);
  assert.equal(variableValue.expressionLabel, 'Number + 2');
  assert.equal(variableValue.text, 'Number + 2');
  const conditionValue = snapshot.rootActions[1].condition.value;
  assert.equal(conditionValue.visible, true);
  assert.equal(conditionValue.resolvedType, 'UNKNOWN');
  assert.equal(conditionValue.enabled, false);
  assert.equal(conditionValue.value, 2.5);
  assert.equal(conditionValue.text, '2.5');
  for (const branch of snapshot.rootActions[1].condition.branches) {
    assert.equal(branch.actions[0].variable.value.visible, true);
    assert.equal(branch.actions[0].variable.value.enabled, false);
    assert.equal(branch.actions[0].variable.value.expressionLabel, 'Number + 2');
  }
  assert.equal(JSON.stringify([f.variables, f.interaction]), before);
});
check('hidden video families remain scalar catalog entries and actual disabled native choices survive', () => {
  const f = fixture({ video: false, destinationEnabled: false, peerTrigger: 'ON_HOVER', actions: [actionFor('SWAP_STATE')] });
  const snapshot = f.snapshot();
  assert.equal(snapshot.trigger.menu.entries.find(option => option.value === 'ON_CLICK').disabled, true);
  assert.equal(snapshot.trigger.menu.entries.some(option => option.value === 'ON_MEDIA_HIT'), false);
  assert.equal(snapshot.catalogs.triggers.find(option => option.value === 'ON_MEDIA_HIT').visible, false);
  assert.equal(snapshot.catalogs.actions.find(option => option.value === 'PLAY_PAUSE_MEDIA').visible, false);
  assert.equal(snapshot.catalogs.actions.find(option => option.value === 'PLAY_PAUSE_MEDIA').disabled, true);
  assert.equal(snapshot.menus.action.entries.find(option => option.value === 'SWAP_STATE').disabled, true);
  assert.equal(snapshot.activeAction.destination.options[0].disabled, true);
  assert.equal(snapshot.activeAction.transition.options.find(option => option.value === 'PUSH').disabled, true);
  assert.equal(snapshot.activeAction.transition.options.find(option => option.value === 'SMART_ANIMATE').disabled, false);
});
check('readonly source and locked overlay destination capabilities are distinct', () => {
  for (const options of [{ editable: false }, { locked: true }]) {
    const snapshot = fixture({ ...options, actions: [actionFor('URL'), actionFor('OVERLAY')] }).snapshot();
    assert.equal(snapshot.editable, false);
    assert.equal(snapshot.canAdd, false);
    assert.equal(snapshot.rootActions[0].link.enabled, false);
    assert.equal(snapshot.rootActions[0].canRemove, false);
    assert.equal(snapshot.rootActions[1].overlay.color.enabled, false);
  }
  const snapshot = fixture({ destinationLocked: true, actions: [actionFor('OVERLAY')] }).snapshot();
  assert.equal(snapshot.editable, true);
  assert.equal(snapshot.activeAction.overlay.positionControl.visible, true);
  assert.equal(snapshot.activeAction.overlay.positionControl.enabled, false);
  assert.equal(snapshot.activeAction.destination.enabled, true, 'source can still choose a different destination');
});
check('conditional and branch empty placeholders are visual and disabled while actual None action stays assignable', () => {
  const conditional = actionFor('CONDITIONAL');
  conditional.conditionalBlocks[0].actions = actionTypes.filter(type => type !== 'CONDITIONAL').map(actionFor);
  const condition = fixture({ actions: [conditional] }).snapshot().activeAction.condition;
  assert.deepEqual(condition.variableOptions[0], {
    kind: 'option', value: '', label: 'None', menuLabel: 'None', icon: '',
    disabled: true, selected: false, visible: true, id: '',
  });
  assert.equal(condition.operatorOptions[0].value, '');
  assert.equal(condition.operatorOptions[0].label, 'Operator');
  assert.equal(condition.operatorOptions[0].disabled, true);
  for (const branch of condition.branches) {
    for (const action of [...branch.actions, branch.appendAction]) {
      for (const entries of [action.actionOptions, action.variable.options,
        action.variableMode.collectionOptions, action.variableMode.modeOptions,
        action.animation.targets, action.animation.behaviors, action.media.targets,
        action.media.behaviors, action.media.directions, action.destination.options]) {
        const placeholder = entries.find(entry => entry.value === '');
        assert.ok(placeholder, `${action.type} retains its empty display placeholder`);
        assert.equal(placeholder.label, 'None');
        assert.equal(placeholder.disabled, true, `${action.type} never advertises an unsupported empty write`);
      }
      assert.equal(action.actionOptions.find(entry => entry.value === 'NONE').disabled, false,
        'the actual native NONE action is separate from an empty placeholder');
    }
  }
  const missing = actionFor('CONDITIONAL');
  missing.conditionalBlocks[0].condition.expression.arguments[0].aliasId = 'missing-variable';
  const missingCondition = fixture({ actions: [missing] }).snapshot().activeAction.condition;
  assert.equal(missingCondition.variableOptions[0].selected, true);
  assert.equal(missingCondition.variableOptions[0].disabled, true);
});
check('overlay destination choices disable only locked initialization writes for root and both branches', () => {
  for (const type of ['OVERLAY', 'SWAP_OVERLAY']) {
    for (const destinationLocked of [false, true]) {
      for (const destinationIsOverlay of [false, true, 'true']) {
        const conditional = actionFor('CONDITIONAL');
        conditional.conditionalBlocks[0].actions = [actionFor(type)];
        conditional.conditionalBlocks[1].actions = [actionFor(type)];
        const f = fixture({ destinationLocked, destinationIsOverlay, actions: [actionFor(type), conditional] });
        const before = JSON.stringify(f.destination);
        const snapshot = f.snapshot();
        const cards = [snapshot.rootActions[0], ...snapshot.rootActions[1].condition.branches.flatMap(branch => branch.actions)];
        const disabled = destinationLocked && destinationIsOverlay !== true;
        for (const card of cards) {
          const choice = card.destination.options.find(option => option.value === 'destination');
          const menuChoice = card.menus.destination.entries.find(option => option.value === 'destination');
          assert.equal(choice.disabled, disabled, `${type} ${card.address.scope} exact initialization capability`);
          assert.equal(menuChoice.disabled, disabled);
          assert.equal(choice.label, 'State = Active');
          assert.equal(choice.selected, true, 'a disabled existing destination remains inspectable');
        }
        if (type === 'OVERLAY') assert.equal(snapshot.rootActions[0].overlay.positionControl.enabled, !destinationLocked);
        assert.equal(JSON.stringify(f.destination), before, 'projection never initializes a destination');
      }
    }
    const f = fixture({ destinationLocked: true, destinationIsOverlay: true,
      destinationEnabled: false, actions: [actionFor(type)] });
    assert.equal(f.snapshot().activeAction.destination.options[0].disabled, true,
      'initialization allowance never clears an existing native disabled entry');
  }
  const snapshot = fixture({ destinationLocked: true, destinationIsOverlay: false,
    actions: [actionFor('NAVIGATE')] }).snapshot();
  assert.equal(snapshot.activeAction.destination.options[0].disabled, false,
    'navigation does not require overlay destination initialization');
});
check('all 15 menus keep actual native focus IDs, grouped disabled choices and branch scalar selectors', () => {
  const f = fixture({ actions: [actionFor('NAVIGATE')] });
  const snapshot = f.snapshot();
  const owned = new Set(['media-target', 'media-playback-behavior', 'media-audio-behavior', 'media-jump-direction']);
  assert.equal(Object.keys(snapshot.menus).length, 15);
  for (const [kind, menu] of Object.entries(snapshot.menus)) {
    assert.equal(menu.kind, kind);
    assert.equal(menu.focusModel, owned.has(kind) ? 'active-descendant' : 'roving');
    assert.equal(menu.id, f.readers.prototypeInteractionOptionMenuId(kind));
    assert.equal(menu.activeOptionId, f.readers.prototypeInteractionOptionId(kind, menu.value));
    for (const option of menu.entries.filter(entry => entry.kind === 'option')) {
      assert.equal(option.id, f.readers.prototypeInteractionOptionId(kind, option.value));
      assert.equal(option.selected, option.value === menu.value);
      assert.equal(typeof option.disabled, 'boolean');
      assert.equal(typeof option.icon, 'string');
    }
    assert.deepEqual(menu.groups.flatMap(group => group.options), menu.entries.filter(entry => entry.kind === 'option'));
  }
  assert.equal(snapshot.menus.action.groups.length, 6);
  assert.equal(snapshot.menus.transition.groups.length, 2);
  assert.equal(snapshot.menus.action.scrollArrows, true);
  assert.equal(snapshot.menus['media-jump-direction'].entries[0].menuLabel, 'Jump forward');
  assert.equal(f.project({ ...f.input, node: { ...f.node } }).editable, false, 'synthetic same-ID records never acquire edit capability');
});
check('separate append cards, active address validation, matching and scalar placement do not embed UI drafts', () => {
  const f = fixture({ actions: [actionFor('SET_PLAYHEAD')] });
  f.input.activeAddress = { scope: 'root', actionIndex: 1, branchIndex: null, branchActionIndex: null };
  const snapshot = f.snapshot();
  assert.equal(snapshot.rootActions.length, 1);
  assert.equal(snapshot.appendAction.draft, true);
  assert.equal(snapshot.activeAction, snapshot.appendAction);
  assert.equal(snapshot.appendAction.canRemove, false);
  assert.equal(snapshot.matching.canSelect, true);
  assert.equal(snapshot.matching.label, 'Select 2 matching interactions');
  assert.equal(snapshot.layout.width, 242);
  assert.equal(snapshot.layout.canvasX, 13);
  assert.equal(snapshot.layout.canvasY, 27);
  assert.equal(snapshot.layout.anchorKind, 'canvas');
  assert.equal(JSON.stringify(snapshot).includes('private-native-draft'), false);
  f.input.activeAddress = { scope: 'branch', actionIndex: 0, branchIndex: 1, branchActionIndex: 999 };
  assert.equal(f.snapshot().activeAddress.scope, 'root');
  f.editor.matchingTargets = [{ nodeId: 'source', interactionId: 'interaction' }, { nodeId: 'peer', interactionId: 'peer' }];
  assert.equal(f.snapshot().matching.selected, true);
  assert.equal(f.snapshot().matching.canSelect, false);
  assert.equal(f.project({ ...f.input, authorityKey: '' }), null);
  assert.equal(f.project({ ...f.input, editor: { nodeId: 'foreign', interactionId: 'interaction' } }), null);
});
check('native legacy State and actual spring parameter presentation preserve supported capabilities', () => {
  const legacyAction = { ...actionFor('SWAP_STATE'), easingType: 'SPRING_PRESET_ONE', easingFunction: [1, 1200, 40, 0] };
  const snapshot = fixture({ stateManagementVersion: null, actions: [legacyAction] }).snapshot();
  assert.equal(snapshot.activeAction.resetState.legacy, true);
  assert.equal(snapshot.activeAction.resetState.scrollControl.visible, false);
  assert.equal(snapshot.activeAction.resetState.canUpdate, true);
  assert.equal(snapshot.layout.legacyState, true);
  assert.equal(snapshot.activeAction.transition.spring.label, 'Quick');
  assert.deepEqual(snapshot.activeAction.transition.spring.parameters,
    { mass: 1, stiffness: 1200, damping: 40, initialVelocity: 0 });
});
check('complete private records and unknown hidden branches are preserved exactly without leakage or mutation', () => {
  const conditional = actionFor('CONDITIONAL');
  conditional.conditionalBlocks.push({ condition: { privateExpression: true }, actions: [
    { navigationType: 'UNKNOWN_NATIVE_KIND', privateUnknownField: { keep: ['opaque', 17] } },
  ] });
  const f = fixture({ actions: [conditional, actionFor('NAVIGATE')] });
  const privateObjects = new Set();
  function retain(value) {
    if (!value || typeof value !== 'object' || privateObjects.has(value)) return;
    privateObjects.add(value);
    for (const child of Object.values(value)) retain(child);
    Object.freeze(value);
  }
  for (const value of [f.node, f.destination, f.interaction, f.variables, f.variableCollections, f.editor]) retain(value);
  const before = JSON.stringify([f.node, f.destination, f.variables, f.variableCollections, f.editor]);
  const snapshot = f.snapshot();
  function inspect(value) {
    assert.notEqual(typeof value, 'function', 'callbacks never cross the DTO');
    assert.notEqual(typeof value, 'undefined', 'DTO fields are explicit');
    if (!value || typeof value !== 'object') {
      if (typeof value === 'number') assert.equal(Number.isFinite(value), true);
      return;
    }
    assert.equal(privateObjects.has(value), false, 'no private record/expression/DOM identity crosses');
    assert.equal(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype, true, 'only scalar DTO containers');
    assert.equal(Object.isFrozen(value), true, 'every DTO array/object is frozen');
    for (const child of Object.values(value)) inspect(child);
  }
  inspect(snapshot);
  assert.equal(JSON.stringify([f.node, f.destination, f.variables, f.variableCollections, f.editor]), before);
  assert.equal(f.interaction.actions[0].conditionalBlocks.length, 3);
  assert.deepEqual(f.interaction.actions[0].conditionalBlocks[2].actions[0].privateUnknownField, { keep: ['opaque', 17] });
  for (const secret of ['private-native-record', 'destination-record', 'private-history', 'private-native-draft', 'unknown-action-record']) {
    assert.equal(JSON.stringify(snapshot).includes(secret), false, `${secret} stays private`);
  }
});
check('imported owned conditional blocks expose existing children but cannot append through unsupported native type', () => {
  const imported = { connectionType: 'URL', conditionalBlocks: [{ actions: [actionFor('BACK')] }, { actions: [] }] };
  const f = fixture({ actions: [imported] });
  const conditional = f.snapshot().activeAction.condition;
  assert.equal(conditional.visible, true);
  assert.equal(conditional.branches[0].actions[0].type, 'BACK');
  assert.deepEqual(conditional.branches.map(branch => branch.canAdd), [false, false]);
  f.interaction.actions[0].connectionType = 'CONDITIONAL';
  assert.deepEqual(f.snapshot().activeAction.condition.branches.map(branch => branch.canAdd), [true, true]);
});
process.stdout.write(`${groups} Prototype Interaction scalar presentation contract groups passed\n`);
