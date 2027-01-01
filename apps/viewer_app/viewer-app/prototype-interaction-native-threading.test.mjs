/** Actual installed native setters, conditional/root mutation chain, matching
 * planner, opening authority and Inspector coordinator. Canonical install,
 * history, publication, permission/catalog availability and owned-ACK scheduling
 * are explicit fixture ports. This does not establish mounted React lifecycle,
 * the compound destination installer, full browser authoring or canvas latency. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { createPrototypeInteractionAuthority } from './prototype-interaction-authority.js';
import { planPrototypeInteractionMutation } from './prototype-interaction-mutation-plan.js';
import { prototypeReorderedActions } from './prototype-action-order.js';
import { createNodeTypeUtils } from './node-type-utils.js';
import { prototypeScrollDestinationNodes } from './prototype-scroll-destinations.js';
import { parseMotionPrototypeTimestamp } from './motion-timeline-controller.js';
import { normalizePrototypeKeyboardTrigger } from './prototype-keyboard-trigger-authoring.js';
import { prototypeTriggerCanAssign } from './prototype-trigger-cardinality.js';
import { prototypeTransitionCanAnimateMatchingLayers } from './prototype-playback-matching-layers.js';
import { prototypeActionOwnsConditionalBlocks, prototypeVariableDataForLiteral,
  prototypeVariableRecordValue } from './prototype-variable-actions.js';
import { resolvePrototypeInstanceInteractions, partitionPrototypeInstanceInteractions,
  prototypeTopVisibleVideoPaint, prototypePresentationFrameForNode, parsePrototypeMediaTimestamp,
  prototypeSpringPresetDefinition, prototypeSpringEasingLabel } from './prototype-playback-utils.js';
import { prototypeActionWithResetScrollPosition, prototypeActionWithResetVideoState,
  prototypeResetScrollPositionAvailable, prototypeResetVideoStateAvailable } from './prototype-state-management.js';
import { prototypeVariantPropertyParts } from './prototype-interaction-labels.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const clone = value => structuredClone(value);
const unknown = tag => ({ vendorTag: tag, nested: { keep: [1, { opaque: 'unrecognized imported payload' }] },
  importedFlags: { future: true, value: null } });
const tagged = (value, tag) => ({ ...clone(value), unknownNative: unknown(tag) });
const nav = { connectionType: 'INTERNAL_NODE', navigationType: 'NAVIGATE', destinationId: 'destination',
  transitionType: 'MOVE_FROM_BOTTOM', transitionDuration: 0.3, easingType: 'OUT_CUBIC',
  easingFunction: [0.2, 0.4, 0.6, 0.8], transitionShouldSmartAnimate: false, resetVideoPosition: false, preserveScroll: true };
const link = { connectionType: 'URL', url: 'https://old.example/', openInNewTab: true };
const setVariable = { connectionType: 'SET_VARIABLE', variableId: 'variable-a',
  variableValue: { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: true } };
const setMode = { connectionType: 'SET_VARIABLE_MODE', variableCollectionId: 'collection-a', variableModeId: 'mode-a1' };
const playhead = { animationTimelineAction: 'SET_PLAYHEAD', animationTimelineDefId: 'motion-a', animationSkipToTime: 0.5 };
const animation = { animationTimelineAction: 'PLAY', animationTimelineDefId: 'motion-a' };
const media = { connectionType: 'UPDATE_MEDIA_RUNTIME', mediaAction: 'PLAY', destinationId: null };
const mediaTime = { connectionType: 'UPDATE_MEDIA_RUNTIME', mediaAction: 'SKIP_TO', mediaSkipToTime: 0.25 };
const mediaJump = { connectionType: 'UPDATE_MEDIA_RUNTIME', mediaAction: 'SKIP_FORWARD', mediaSkipByAmount: 1 };
const condition = { type: 'EXPRESSION', resolvedType: 'BOOLEAN', expression: { function: 'LESS_THAN',
  arguments: [{ type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'variable-b' },
    { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 2 }] } };
function conditional(child = link) {
  return { connectionType: 'CONDITIONAL', rootFuture: unknown('conditional-root'), conditionalBlocks: [
    { condition: clone(condition), branchFuture: unknown('Then'), actions: [tagged(child, 'then-first'), tagged(child, 'then-second')] },
    { branchFuture: unknown('Else'), actions: [tagged(child, 'else-first'), tagged(child, 'else-second')] },
  ] };
}

const scalarRoots = [
  ['setPrototypeInteractionLink', link, ' https://new.example/path ', value => assert.equal(value.url, 'https://new.example/path')],
  ['setPrototypeInteractionOpenInNewTab', link, false, value => assert.equal(value.openInNewTab, false)],
  ['setPrototypeInteractionAnimationTarget', animation, 'motion-b', value => assert.equal(value.animationTimelineDefId, 'motion-b')],
  ['setPrototypeInteractionAnimationBehavior', animation, 'PAUSE', value => assert.equal(value.animationTimelineAction, 'PAUSE')],
  ['setPrototypeInteractionPlayheadTime', playhead, '00:03.250000', value => assert.equal(value.animationSkipToTime, 3.25)],
  ['setPrototypeInteractionMediaTarget', media, 'media-b', value => assert.equal(value.destinationId, 'media-b')],
  ['setPrototypeInteractionMediaBehavior', media, 'PAUSE', value => assert.equal(value.mediaAction, 'PAUSE')],
  ['setPrototypeInteractionMediaTime', mediaTime, '00:04.50', value => assert.equal(value.mediaSkipToTime, 4.5)],
  ['setPrototypeInteractionMediaSkipAmount', mediaJump, '6.5s', value => assert.equal(value.mediaSkipByAmount, 6.5)],
  ['setPrototypeInteractionVariableTarget', { ...setVariable, variableId: 'variable-b' }, 'variable-a', value => {
    assert.equal(value.variableId, 'variable-a');assert.deepEqual(value.variableValue, { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: false });
  }],
  ['setPrototypeInteractionVariableValue', setVariable, false, value => assert.equal(value.variableValue.boolValue, false)],
  ['setPrototypeInteractionVariableCollection', setMode, 'collection-b', value => {
    assert.equal(value.variableCollectionId, 'collection-b');assert.equal(value.variableModeId, 'mode-b1');
  }],
  ['setPrototypeInteractionVariableMode', setMode, 'mode-a2', value => assert.equal(value.variableModeId, 'mode-a2')],
  ['setPrototypeInteractionTransition', nav, 'DISSOLVE', value => assert.equal(value.transitionType, 'DISSOLVE')],
  ['setPrototypeInteractionEasing', nav, 'LINEAR', value => { assert.equal(value.easingType, 'LINEAR');assert.equal('easingFunction' in value, false); }],
  ['setPrototypeInteractionEasingFunction', nav, [0.1, 0.3, 0.7, 0.9], value => {
    assert.equal(value.easingType, 'CUSTOM_CUBIC');assert.deepEqual(value.easingFunction, [0.1, 0.3, 0.7, 0.9]);
  }],
  ['setPrototypeInteractionDuration', nav, '750', value => assert.equal(value.transitionDuration, 0.75)],
  ['setPrototypeInteractionTransitionDirection', nav, 'MOVE_FROM_RIGHT', value => assert.equal(value.transitionType, 'MOVE_FROM_RIGHT')],
  ['setPrototypeInteractionSmartAnimate', nav, true, value => assert.equal(value.transitionShouldSmartAnimate, true)],
  ['setPrototypeInteractionResetVideoState', nav, true, value => assert.equal(value.resetVideoPosition, true)],
  ['setPrototypeInteractionResetScrollPosition', nav, true, value => assert.equal(value.preserveScroll, false)],
];
const scalarChildren = [
  ['setPrototypeConditionalBranchVariable', { ...setVariable, variableId: 'variable-b' }, 'variable-a', value => assert.equal(value.variableId, 'variable-a')],
  ['setPrototypeConditionalBranchVariableValue', setVariable, false, value => assert.equal(value.variableValue.boolValue, false)],
  ['setPrototypeConditionalBranchCollection', setMode, 'collection-b', value => {
    assert.equal(value.variableCollectionId, 'collection-b');assert.equal(value.variableModeId, 'mode-b1');
  }],
  ['setPrototypeConditionalBranchMode', setMode, 'mode-a2', value => assert.equal(value.variableModeId, 'mode-a2')],
  ['setPrototypeConditionalBranchDestination', { ...nav, destinationId: '' }, 'destination', value => assert.equal(value.destinationId, 'destination')],
  ['setPrototypeConditionalBranchLink', link, ' https://child.example/ ', value => assert.equal(value.url, 'https://child.example/')],
  ['setPrototypeConditionalBranchAnimationTarget', animation, 'motion-b', value => assert.equal(value.animationTimelineDefId, 'motion-b')],
  ['setPrototypeConditionalBranchAnimationBehavior', animation, 'PAUSE', value => assert.equal(value.animationTimelineAction, 'PAUSE')],
  ['setPrototypeConditionalBranchPlayheadTime', playhead, '00:02.750000', value => assert.equal(value.animationSkipToTime, 2.75)],
  ['setPrototypeConditionalBranchMediaTarget', media, 'media-b', value => assert.equal(value.destinationId, 'media-b')],
  ['setPrototypeConditionalBranchMediaBehavior', media, 'PAUSE', value => assert.equal(value.mediaAction, 'PAUSE')],
  ['setPrototypeConditionalBranchMediaTime', mediaTime, '00:05.25', value => assert.equal(value.mediaSkipToTime, 5.25)],
  ['setPrototypeConditionalBranchMediaSkipAmount', mediaJump, '8s', value => assert.equal(value.mediaSkipByAmount, 8)],
];
const helpers = ['prepareInspectorSessionMutation', 'prototypeResolvedInteractions', 'prototypeInteractionById',
  'prototypeInteractionMutationTargets', 'prototypeInteractionEditorState', 'inspectorPrototypeInteractionScopeKey',
  'deferPrototypeInteractionUi', 'mutatePrototypeInteractions', 'mutatePrototypeInteractionAction',
  'prototypeInteractionActionAt', 'prototypeEditorActionIndex', 'prototypeInteractionActionType',
  'prototypeOwnedInteractionsForAuthoring', 'prototypeSettableVariables', 'prototypeVariableCollectionOptions',
  'prototypeVariableModeOptions', 'prototypeVariableDefaultData', 'variableResolvedType',
  'prototypeConditionalConditionForVariable', 'prototypeConditionalConditionParts', 'prototypeConditionalOperatorOptions',
  'mutatePrototypeConditional', 'mutatePrototypeConditionalBranch', 'prototypeConditionalBranchActionOptions',
  'prototypeConditionalDefaultBranchAction', 'prototypeMediaActionTypes', 'prototypeAnimationTargetOptions',
  'prototypeAnimationBehaviorOptions', 'prototypeMediaPlaybackBehaviorOptions', 'prototypeMediaAudioBehaviorOptions',
  'prototypeMediaJumpDirectionOptions', 'prototypePlaybackParentNode', 'prototypeTopLevelFrameId',
  'prototypeNavigateDestinationOptions', 'prototypeChangeDestinationContext', 'prototypeChangeDestinationOptions',
  'prototypeScrollDestinationOptions', 'prototypeDestinationOptions', 'normalizedPrototypeScrollDirection',
  'prototypePlaybackFrameForNode', 'prototypeVideoPaint', 'prototypeVideoTargetOptions',
  'prototypeTransitionOptions', 'prototypeOverlayAnimatedTransition', 'prototypeAnimatedTransition',
  'prototypeTransitionShouldSmartAnimate', 'prototypeEasingFunction', 'prototypeEasingFunctionFromInput',
  'prototypeAfterDelaySeconds', 'clearPrototypeConditionalBranchDraft'];
const commandNames = ['beginPrototypeInteractionAction', 'selectPrototypeInteractionAction', 'selectPrototypeMatchingInteractions',
  'removePrototypeInteractionAction', 'reorderPrototypeInteractionAction', 'movePrototypeInteractionAction',
  'beginPrototypeConditionalBranchAction', 'removePrototypeConditionalBranchAction', 'movePrototypeConditionalBranchAction',
  'setPrototypeInteractionAction', 'setPrototypeConditionalBranchAction', 'flipPrototypeInteractionEasingFunction',
  'setPrototypeInteractionTrigger', 'setPrototypeInteractionKeyboardTrigger', 'setPrototypeInteractionAfterDelay',
  'setPrototypeInteractionMediaHitTime', 'updatePrototypeInteractionStateManagement',
  'setPrototypeConditionalVariable', 'setPrototypeConditionalOperator', 'setPrototypeConditionalValue',
  ...scalarRoots.map(([name]) => name), ...scalarChildren.map(([name]) => name)];
const functionNames = [...new Set([...helpers, ...commandNames])];
const declarations = functionNames.map(name => viewerFunctionSource(source, name)).join('\n');

// Read the actual native option initializers, including dependent tables, so
// setter eligibility cannot silently drift to a test-maintained option copy.
const constantNames = ['PROTOTYPE_TRIGGER_OPTIONS', 'PROTOTYPE_ACTION_OPTIONS', 'PROTOTYPE_TRANSITION_OPTIONS',
  'PROTOTYPE_OVERLAY_TRANSITION_OPTIONS', 'PROTOTYPE_SWAP_OVERLAY_TRANSITION_OPTIONS',
  'PROTOTYPE_CHANGE_TRANSITION_OPTIONS', 'PROTOTYPE_NAVIGATE_TRANSITION_OPTIONS',
  'PROTOTYPE_EASING_OPTIONS', 'PROTOTYPE_SCROLL_DIRECTION_OPTIONS'];
const constantInitializers = new Map(), pendingAst = [parseAst(source)];
while (pendingAst.length) {
  const node = pendingAst.pop();if (!node || typeof node !== 'object') continue;
  if (node.type === 'VariableDeclarator' && constantNames.includes(node.id?.name)) {
    assert.equal(constantInitializers.has(node.id.name), false, `Duplicate actual native option ${node.id.name}`);
    constantInitializers.set(node.id.name, source.slice(node.init.start, node.init.end));
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) pendingAst.push(...value);
    else if (value && typeof value === 'object') pendingAst.push(value);
  }
}

function harness(action = link, { matching = false, event = { interactionType: 'ON_CLICK' } } = {}) {
  const page = { id: 'page', topLevelIds: ['source', 'destination'] };
  const row = { id: 'row', event: clone(event), interactionFuture: unknown('interaction'), actions: [
    tagged(action, 'active-root-0'), tagged(action, 'inactive-root-1'), tagged(link, 'tail-root-2'),
  ] };
  const makeNode = (id, interaction) => ({ id, pageId: page.id, parentId: page.id, type: 'FRAME', name: id,
    x: 11.5, y: -8.25, width: 512.5, height: 256.75, nodeFuture: unknown(`record-${id}`),
    fills: [{ type: 'VIDEO', videoHash: `video-${id}`, visible: true, futurePaint: unknown('paint') }],
    prototypeInteractions: [interaction, { id: 'unrelated', event: { interactionType: 'NONE' },
      interactionFuture: unknown('other-interaction'), actions: [tagged(link, 'other-action')] }] });
  const record = makeNode('source', row);
  const peer = makeNode('peer', { ...clone(row), id: 'peer-row' });
  const mediaNode = { id: 'media-b', parentId: 'source', pageId: page.id, type: 'RECTANGLE', name: 'Media B',
    fills: [{ type: 'VIDEO', videoHash: 'media-b', visible: true }] };
  const destination = { id: 'destination', parentId: page.id, pageId: page.id, type: 'FRAME', name: 'Destination',
    nodeFuture: unknown('destination') };
  const motions = ['motion-a', 'motion-b'].map(id => ({ id, parentId: 'source', pageId: page.id, type: 'GROUP', name: id }));
  const nodes = [record, ...(matching ? [peer] : []), destination, mediaNode, ...motions];
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const childrenById = new Map([['source', ['media-b', 'motion-a', 'motion-b']], [page.id, [...page.topLevelIds]]]);
  const calls = { plans: [], installs: [], mutators: 0, history: [], prepared: [], publications: [],
    queue: [], legacyDraftCommits: 0, cancelled: 0, events: [] };
  const env = { nodeById, nodes, childrenById, pageById: new Map([[page.id, page]]),
    initialNodeById: new Map(nodes.map(node => [node.id, clone(node)])),
    state: { pageId: page.id,
      prototypeInteractionEditor: { nodeId: 'source', interactionId: 'row', actionIndex: 0,
        conditionalBranchIndex: 0, conditionalBranchActionIndex: 0,
        ...(matching ? { matchingTargets: [{ nodeId: 'source', interactionId: 'row' }, { nodeId: 'peer', interactionId: 'peer-row' }] } : {}) },
      motionKeyframes: { 'motion-a': { x: [{ time: 0, value: 1 }] }, 'motion-b': { x: [{ time: 0, value: 2 }] } } },
    localHistory: { applying: false, suppressRecordDepth: 0 }, readonly: false, leaseRetired: false,
    writing: false, actor: 'actor-1', installFailure: false,
    currentPage: () => page, cloneLocalObject: clone, documentRecordsEquivalent,
    viewerSessionAllowsMutation: () => !env.readonly,
    nodeEffectivelyLocked: node => node?.locked === true, nodeEffectivelyVisible: node => node?.visible !== false,
    getInspectorPrototypeContext: () => ({ scopeKey: 'fixture-file', documentId: 'document', actorKey: env.actor,
      pageId: page.id, routeKey: 'prototype', selectionKey: 'source', generation: 1, permissionEpoch: 1,
      editorEpoch: 1, permissionKey: 'editable', initialIdentity: 1 }),
    resolvePrototypeInstanceInteractions, partitionPrototypeInstanceInteractions,
    prototypeReorderedActions, prototypeScrollDestinationNodes, prototypeTopVisibleVideoPaint,
    prototypePresentationFrameForNode, prototypeVariantPropertyParts,
    prototypeActionOwnsConditionalBlocks, prototypeVariableDataForLiteral, prototypeVariableRecordValue,
    prototypeActionWithResetScrollPosition, prototypeActionWithResetVideoState,
    prototypeResetScrollPositionAvailable, prototypeResetVideoStateAvailable,
    parsePrototypeMediaTimestamp, parseMotionPrototypeTimestamp, prototypeTriggerCanAssign,
    normalizePrototypeKeyboardTrigger, prototypeTransitionCanAnimateMatchingLayers,
    prototypeSpringPresetDefinition, prototypeSpringEasingLabel,
    utils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) },
    variables: [{ id: 'variable-a', resolvedType: 'BOOLEAN', name: 'Boolean' }, { id: 'variable-b', resolvedType: 'FLOAT', name: 'Number' }],
    variableCollections: [{ id: 'collection-a', name: 'First', modes: [{ id: 'mode-a1' }, { id: 'mode-a2' }] },
      { id: 'collection-b', name: 'Second', modes: [{ id: 'mode-b1' }] }],
    variableResolver: { getVariableDefaultValue: id => id === 'variable-a'
      ? { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: false }
      : { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 10 } },
    // Definition eligibility is an explicit fixture port; actual option
    // filtering, scalar construction and native setters remain installed code.
    variableDefinitionAvailableForBinding: () => true, variableCollectionAvailableForBinding: () => true,
    commitPrototypePlayheadDraft: () => { calls.legacyDraftCommits++;return true; },
    updateNodeById: () => assert.fail('A captured command entered the unguarded legacy record writer'),
    createLocalHistorySnapshot: label => ({ label, opaqueHistory: unknown(label) }),
    nodeMutationNeedsComponentRefresh: () => false,
    commitInspectorCapturedHistory: history => { calls.history.push(history); },
    refreshAfterNodeMutation: () => { calls.events.push('refresh'); },
    persistLocalScene: () => { calls.events.push('persist'); },
    renderInspector: () => { calls.publications.push({ surface: 'inspector', editor: env.state.prototypeInteractionEditor }); },
    renderDesignFlyouts: () => { calls.publications.push({ surface: 'flyout', editor: env.state.prototypeInteractionEditor }); },
    renderCanvas: () => { calls.publications.push({ surface: 'canvas', editor: env.state.prototypeInteractionEditor }); },
    inspectorPrototypeInteractionAuthority: createPrototypeInteractionAuthority(),
    inspectorPrototypeInteractionOpeningReceipt: null,
    prototypeProvisionalHistoryReceipts: new WeakMap(),
  };
  env.variableById = new Map(env.variables.map(value => [value.id, value]));
  env.variableCollectionById = new Map(env.variableCollections.map(value => [value.id, value]));
  Object.assign(env, createNodeTypeUtils({ nodeById, childrenById, state: env.state, hasVectorData: () => false }));
  for (const name of constantNames) {
    assert.ok(constantInitializers.has(name), `Missing actual native option ${name}`);
    env[name] = Function('env', `with(env){return (${constantInitializers.get(name)});}`)(env);
  }
  env.planPrototypeInteractionMutation = ports => {
    calls.plans.push(ports);
    return planPrototypeInteractionMutation({ ...ports, mutate(items) { calls.mutators++;return ports.mutate(items); } });
  };
  env.applyMixedAutoLayoutEntries = (entries, options) => {
    calls.installs.push({ entries, options });
    const metadata = options.inspectorMutationMetadata;
    if (!metadata?.isCurrent() || env.installFailure) return { installed: false };
    for (const entry of entries) assert.equal(nodeById.get(entry.nodeId), entry.before, 'Exact canonical input remains current');
    env.writing = true;
    try {
      for (const entry of entries) {
        nodeById.set(entry.nodeId, entry.node);
        const index = nodes.findIndex(node => node.id === entry.nodeId);nodes[index] = entry.node;
      }
      calls.events.push('installed');options.commitHistory();return { installed: true };
    } finally { env.writing = false; }
  };
  env.inspectorSessions = createInspectorSessionCoordinator();
  const ownToken = Symbol('fixture opaque Prototype transaction');
  env.inspectorSessions.register('prototype', { interactionId: () => ownToken, writing: () => env.writing,
    requestCancel: () => { env.leaseRetired = true;calls.cancelled++; },
    cancel: () => { env.leaseRetired = true;calls.cancelled++;return true; } });
  const api = Function('env', `with(env){${declarations};return {${functionNames.join(',')}};}`)(env);
  const scope = api.inspectorPrototypeInteractionScopeKey();
  const openingKey = env.inspectorPrototypeInteractionAuthority.observe(env.state.prototypeInteractionEditor, scope);
  const metadata = Object.freeze({ interactionId: ownToken,
    isCurrent: () => !env.leaseRetired && !env.readonly
      && env.inspectorPrototypeInteractionAuthority.isCurrent(openingKey, env.state.prototypeInteractionEditor,
        api.inspectorPrototypeInteractionScopeKey()),
    deferUi(callback) { if (!metadata.isCurrent()) return false;calls.queue.push(callback);return true; },
  });
  function flushOwn() {
    assert.equal(env.writing, false, 'Only the owning ACK callback publishes UI after the native writer ends');
    const callbacks = calls.queue.splice(0);calls.events.push('owned-ack');return callbacks.map(callback => callback());
  }
  return { api, env, calls, metadata, openingKey, scope, record, peer, flushOwn,
    current: () => nodeById.get('source'),
    foreign: () => Object.freeze({ ...metadata, interactionId: Symbol('foreign transaction') }),
    reopen() {
      env.state.prototypeInteractionEditor = { ...env.state.prototypeInteractionEditor };
      return env.inspectorPrototypeInteractionAuthority.observe(env.state.prototypeInteractionEditor, api.inspectorPrototypeInteractionScopeKey());
    } };
}

function assertOneCapturedWrite(h, metadata = h.metadata, members = 1) {
  assert.equal(h.calls.plans.length, 1);assert.equal(h.calls.mutators, members);
  assert.equal(h.calls.installs.length, 1);assert.equal(h.calls.installs[0].entries.length, members);
  assert.equal(h.calls.installs[0].options.inspectorMutationMetadata, metadata, 'Exact lease reaches the one captured installer');
  assert.equal(h.calls.history.length, 1, 'One guarded history receipt covers the complete batch');
  assert.equal(h.calls.legacyDraftCommits, 0);
}
function assertOtherRootsAndRecord(h, before, changedRoot = 1) {
  const after = h.current();
  assert.deepEqual({ ...after, prototypeInteractions: before.prototypeInteractions }, before,
    'All unknown node geometry, paint and future metadata survive');
  assert.deepEqual(after.prototypeInteractions[1], before.prototypeInteractions[1]);
  assert.deepEqual({ ...after.prototypeInteractions[0], actions: before.prototypeInteractions[0].actions }, before.prototypeInteractions[0]);
  after.prototypeInteractions[0].actions.forEach((action, index) => {
    if (index !== changedRoot) assert.deepEqual(action, before.prototypeInteractions[0].actions[index], `Unaddressed root ${index}`);
  });
}
function assertNoCapturedWrite(h, before) {
  assert.deepEqual(h.current(), before);assert.equal(h.calls.plans.length, 0);
  assert.equal(h.calls.installs.length, 0);assert.equal(h.calls.history.length, 0);
  assert.equal(h.calls.queue.length, 0);assert.equal(h.calls.legacyDraftCommits, 0);
}

for (const [name, seed, value, verify] of scalarRoots) {
  test(`${name} forwards the exact lease and edits inactive explicit root 1 with complete unknown record preservation`, () => {
    const h = harness(seed), before = clone(h.current());
    assert.equal(h.api[name]('source', 'row', value, 1, h.metadata), true);
    assertOneCapturedWrite(h);assertOtherRootsAndRecord(h, before);
    verify(h.current().prototypeInteractions[0].actions[1]);
    assert.deepEqual(h.current().prototypeInteractions[0].actions[1].unknownNative, before.prototypeInteractions[0].actions[1].unknownNative);
    assert.equal(h.env.state.prototypeInteractionEditor.actionIndex, 0, 'Mutable active UI index was not used');
    for (const failure of ['expired', 'foreign']) {
      const denied = harness(seed), original = clone(denied.current());
      if (failure === 'expired') denied.env.leaseRetired = true;
      const lease = failure === 'foreign' ? denied.foreign() : denied.metadata;
      assert.equal(denied.api[name]('source', 'row', value, 1, lease), false);
      assertNoCapturedWrite(denied, original);
    }
  });
}

for (const [name, seed, value, verify] of scalarChildren) {
  for (const branch of [0, 1]) test(`${name} retains explicit inactive root and ${branch === 0 ? 'Then' : 'Else'} child address through real native chain`, () => {
    const h = harness(conditional(seed)), before = clone(h.current());
    assert.equal(h.api[name]('source', 'row', branch, 1, value, h.metadata, 1), true);
    assertOneCapturedWrite(h);assertOtherRootsAndRecord(h, before);
    const afterRoot = h.current().prototypeInteractions[0].actions[1], beforeRoot = before.prototypeInteractions[0].actions[1];
    assert.deepEqual({ ...afterRoot, conditionalBlocks: beforeRoot.conditionalBlocks }, beforeRoot);
    for (const branchIndex of [0, 1]) {
      if (branchIndex !== branch) assert.deepEqual(afterRoot.conditionalBlocks[branchIndex], beforeRoot.conditionalBlocks[branchIndex]);
      else {
        const afterBranch = afterRoot.conditionalBlocks[branch], beforeBranch = beforeRoot.conditionalBlocks[branch];
        assert.deepEqual({ ...afterBranch, actions: beforeBranch.actions }, beforeBranch);
        assert.deepEqual(afterBranch.actions[0], beforeBranch.actions[0]);
        assert.deepEqual(afterBranch.actions[1].unknownNative, beforeBranch.actions[1].unknownNative);verify(afterBranch.actions[1]);
      }
    }
    assert.equal(h.env.state.prototypeInteractionEditor.actionIndex, 0);
    for (const failure of ['expired', 'foreign']) {
      const denied = harness(conditional(seed)), original = clone(denied.current());
      if (failure === 'expired') denied.env.leaseRetired = true;
      const lease = failure === 'foreign' ? denied.foreign() : denied.metadata;
      assert.equal(denied.api[name]('source', 'row', branch, 1, value, lease, 1), false);
      assertNoCapturedWrite(denied, original);
    }
  });
}

for (const [name, value, verify] of [
  ['setPrototypeConditionalVariable', 'variable-a', action => assert.equal(action.conditionalBlocks[0].condition.expression.arguments[0].aliasId, 'variable-a')],
  ['setPrototypeConditionalOperator', 'GREATER_THAN', action => assert.equal(action.conditionalBlocks[0].condition.expression.function, 'GREATER_THAN')],
  ['setPrototypeConditionalValue', 123.5, action => assert.equal(action.conditionalBlocks[0].condition.expression.arguments[1].numberValue, 123.5)],
]) test(`${name} uses explicit root 1 rather than active conditional root 0`, () => {
  const h = harness(conditional()), before = clone(h.current());
  assert.equal(h.api[name]('source', 'row', value, 1, h.metadata), true);
  assertOneCapturedWrite(h);assertOtherRootsAndRecord(h, before);
  const changed = h.current().prototypeInteractions[0].actions[1], original = before.prototypeInteractions[0].actions[1];
  assert.deepEqual(changed.conditionalBlocks[1], original.conditionalBlocks[1]);
  assert.deepEqual(changed.conditionalBlocks[0].actions, original.conditionalBlocks[0].actions);
  assert.deepEqual(changed.conditionalBlocks[0].branchFuture, original.conditionalBlocks[0].branchFuture);verify(changed);
  const denied = harness(conditional()), deniedBefore = clone(denied.current());denied.env.leaseRetired = true;
  assert.equal(denied.api[name]('source', 'row', value, 1, denied.metadata), false);assertNoCapturedWrite(denied, deniedBefore);
});

test('Bezier flip preserves inactive explicit root, exact metadata and all unaddressed data', () => {
  const h = harness(nav), before = clone(h.current());
  assert.equal(h.api.flipPrototypeInteractionEasingFunction('source', 'row', 1, h.metadata), true);
  assertOneCapturedWrite(h);assertOtherRootsAndRecord(h, before);
  assert.deepEqual(h.current().prototypeInteractions[0].actions[1].easingFunction, [1 - 0.6, 1 - 0.8, 1 - 0.2, 1 - 0.4]);
});

test('actual matching planner translates interaction IDs and installs both complete records in one captured batch', () => {
  const h = harness(link, { matching: true }), before = clone(h.current()), peerBefore = clone(h.peer);
  assert.equal(h.api.setPrototypeInteractionLink('source', 'row', 'https://matching.example/', 1, h.metadata), true);
  assertOneCapturedWrite(h, h.metadata, 2);assertOtherRootsAndRecord(h, before);
  const peer = h.env.nodeById.get('peer');
  assert.equal(peer.prototypeInteractions[0].id, 'peer-row');
  assert.equal(peer.prototypeInteractions[0].actions[1].url, 'https://matching.example/');
  assert.deepEqual(peer.prototypeInteractions[0].actions[0], peerBefore.prototypeInteractions[0].actions[0]);
  assert.deepEqual(peer.nodeFuture, peerBefore.nodeFuture);assert.deepEqual(peer.prototypeInteractions[1], peerBefore.prototypeInteractions[1]);
  assert.equal(h.current().prototypeInteractions[0].id, 'row');
});

for (const gate of ['same-id-reopen', 'scope-change', 'readonly', 'applying-history', 'suppressed-records', 'missing-peer', 'foreign-page-peer', 'locked-peer']) {
  test(`captured native record mutation fails before planning for ${gate}`, () => {
    const matching = gate.endsWith('peer'), h = harness(link, { matching }), before = clone(h.current());
    if (gate === 'same-id-reopen') assert.notEqual(h.reopen(), h.openingKey);
    if (gate === 'scope-change') h.env.actor = 'actor-2';
    if (gate === 'readonly') h.env.readonly = true;
    if (gate === 'applying-history') h.env.localHistory.applying = true;
    if (gate === 'suppressed-records') h.env.localHistory.suppressRecordDepth = 1;
    if (gate === 'missing-peer') h.env.nodeById.delete('peer');
    if (gate === 'foreign-page-peer') h.env.nodeById.get('peer').pageId = 'foreign-page';
    if (gate === 'locked-peer') h.env.nodeById.get('peer').locked = true;
    assert.equal(h.api.setPrototypeInteractionLink('source', 'row', 'https://denied.example/', 1, h.metadata), false);
    assertNoCapturedWrite(h, before);
  });
}

for (const [name, initialEvent, invoke, verify] of [
  ['trigger', { interactionType: 'ON_CLICK' }, h => h.api.setPrototypeInteractionTrigger('source', 'row', 'DRAG', h.metadata),
    row => assert.equal(row.event.interactionType, 'DRAG')],
  ['keyboard', { interactionType: 'ON_KEY_DOWN', keyTrigger: { keyCodes: [13], triggerDevice: 'KEYBOARD' } },
    h => h.api.setPrototypeInteractionKeyboardTrigger('source', 'row', [16, 65], 'KEYBOARD', h.metadata),
    row => assert.deepEqual(row.event.keyTrigger, { keyCodes: [16, 65], triggerDevice: 'KEYBOARD' })],
  ['delay', { interactionType: 'AFTER_TIMEOUT', transitionTimeout: 0.8 },
    h => h.api.setPrototypeInteractionAfterDelay('source', 'row', '1250ms', h.metadata),
    row => assert.equal(row.event.transitionTimeout, 1.25)],
  ['media hit', { interactionType: 'ON_MEDIA_HIT', mediaHitTime: 0 },
    h => h.api.setPrototypeInteractionMediaHitTime('source', 'row', '00:04.50', h.metadata),
    row => assert.equal(row.event.mediaHitTime, 4.5)],
]) test(`interaction ${name} setter forwards exact captured metadata without touching ordered root actions`, () => {
  const h = harness(conditional(), { event: initialEvent }), before = clone(h.current());
  assert.equal(invoke(h), true);assertOneCapturedWrite(h);verify(h.current().prototypeInteractions[0]);
  assert.deepEqual(h.current().prototypeInteractions[0].actions, before.prototypeInteractions[0].actions);
  assert.deepEqual(h.current().prototypeInteractions[0].interactionFuture, before.prototypeInteractions[0].interactionFuture);
  assert.deepEqual(h.current().prototypeInteractions[1], before.prototypeInteractions[1]);
});

const uiCommands = [
  ['select matching', h => h.api.selectPrototypeMatchingInteractions(h.metadata)],
  ['begin root', h => h.api.beginPrototypeInteractionAction('source', 'row', h.metadata)],
  ['select root', h => h.api.selectPrototypeInteractionAction('source', 'row', 1, h.metadata)],
  ['remove root', h => h.api.removePrototypeInteractionAction('source', 'row', 1, h.metadata)],
  ['reorder root', h => h.api.reorderPrototypeInteractionAction('source', 'row', 1, 2, h.metadata)],
  ['move root', h => h.api.movePrototypeInteractionAction('source', 'row', 1, 1, h.metadata)],
  ['set root action', h => h.api.setPrototypeInteractionAction('source', 'row', 'URL', 1, h.metadata)],
  ['begin child', h => h.api.beginPrototypeConditionalBranchAction('source', 'row', 1, 1, h.metadata)],
  ['remove child', h => h.api.removePrototypeConditionalBranchAction('source', 'row', 1, 1, h.metadata, 1)],
  ['move child', h => h.api.movePrototypeConditionalBranchAction('source', 'row', 1, 1, -1, h.metadata, 1)],
  ['set child action', h => h.api.setPrototypeConditionalBranchAction('source', 'row', 1, 1, 'URL', h.metadata, 1)],
];
for (const captured of [true,false]) for (const [name, invoke] of uiCommands) test(`${captured?'captured':'ordinary'} ${name} rejects an unleased legacy playhead draft before any mutation or publication`, () => {
  const h = harness(conditional()), before = clone(h.current()), editor = h.env.state.prototypeInteractionEditor;
  if(!captured)h.metadata=null;
  editor.playheadDraft = { actionIndex: 0, value: '00:09', conditionalBranchIndex: 0, conditionalBranchActionIndex: 0 };
  assert.equal(invoke(h), false);assertNoCapturedWrite(h, before);
  assert.equal(h.env.state.prototypeInteractionEditor, editor);assert.equal(h.calls.publications.length, 0);
});

for (const [name, invoke, expectedIndex, expectedBranch] of [
  ['select inactive root', h => h.api.selectPrototypeInteractionAction('source', 'row', 1, h.metadata), 1, null],
  ['append root draft', h => h.api.beginPrototypeInteractionAction('source', 'row', h.metadata), 3, null],
  ['append Then draft under inactive root', h => h.api.beginPrototypeConditionalBranchAction('source', 'row', 0, 1, h.metadata), 1, 0],
  ['append Else draft under inactive root', h => h.api.beginPrototypeConditionalBranchAction('source', 'row', 1, 1, h.metadata), 1, 1],
]) test(`${name} publishes and adopts its UI successor only from the exact owned callback`, () => {
  const h = harness(conditional()), before = h.env.state.prototypeInteractionEditor;
  const cursor = Object.freeze({ nativeCursor: true });
  before.provisional = true;before.provisionalHistoryCursor = cursor;
  const provisionalReceipt = Object.freeze({ undoBefore: [], redoBefore: [],
    undoAfter: [Object.freeze({ nativeHistory: 'provisional' })], redoAfter: [] });
  h.env.prototypeProvisionalHistoryReceipts.set(cursor, provisionalReceipt);
  const openingReceipt = Object.freeze({ key: h.openingKey, referenceIds: Object.freeze(['destination']) });
  h.env.inspectorPrototypeInteractionOpeningReceipt = openingReceipt;
  assert.equal(invoke(h), true);assert.equal(h.env.state.prototypeInteractionEditor, before);
  assert.equal(h.calls.publications.length, 0);assert.equal(h.calls.installs.length, 0);assert.equal(h.calls.queue.length, 1);
  assert.equal(h.env.prototypeProvisionalHistoryReceipts.get(cursor), provisionalReceipt,
    'Queue registration does not replace the exact private provisional receipt');
  assert.deepEqual(h.flushOwn(), [true]);
  const after = h.env.state.prototypeInteractionEditor;assert.notEqual(after, before);assert.equal(after.actionIndex, expectedIndex);
  if (expectedBranch !== null) { assert.equal(after.conditionalBranchIndex, expectedBranch);assert.equal(after.conditionalBranchActionIndex, 2); }
  assert.equal(h.env.inspectorPrototypeInteractionAuthority.isCurrent(h.openingKey, after, h.scope), true,
    'Actual authority requires explicit adoption; equal source IDs do not infer it');
  assert.equal(after.provisional, true);assert.equal(after.provisionalHistoryCursor, cursor);
  assert.equal(h.env.prototypeProvisionalHistoryReceipts.get(cursor), provisionalReceipt,
    'The original native history cursor retains its exact rollback receipt');
  assert.equal(h.env.inspectorPrototypeInteractionOpeningReceipt, openingReceipt,
    'An own action/address transition keeps its existing opening reference receipt');
  assert.ok(h.calls.publications.length > 0);assert.ok(h.calls.publications.every(entry => entry.editor === after));
});

for (const transition of ['editor-replacement', 'scope-change']) test(`queued UI successor is fenced against ${transition} before its owned callback`, () => {
  const h = harness(conditional()), before = h.env.state.prototypeInteractionEditor;
  const cursor = Object.freeze({ nativeCursor: true });
  before.provisional = true;before.provisionalHistoryCursor = cursor;
  const provisionalReceipt = Object.freeze({ undoBefore: [], redoBefore: [], undoAfter: [], redoAfter: [] });
  h.env.prototypeProvisionalHistoryReceipts.set(cursor, provisionalReceipt);
  assert.equal(h.api.selectPrototypeInteractionAction('source', 'row', 1, h.metadata), true);
  if (transition === 'editor-replacement') h.env.state.prototypeInteractionEditor = { ...h.env.state.prototypeInteractionEditor, actionIndex: 2 };
  else h.env.actor = 'actor-2';
  const external = h.env.state.prototypeInteractionEditor;assert.deepEqual(h.flushOwn(), [false]);
  assert.equal(h.env.state.prototypeInteractionEditor, external);assert.equal(h.calls.publications.length, 0);
  assert.equal(before.provisionalHistoryCursor, cursor);
  assert.equal(external.provisionalHistoryCursor, cursor,
    'A rejected callback cannot replace the current external editor cursor');
  assert.equal(h.env.prototypeProvisionalHistoryReceipts.get(cursor), provisionalReceipt);
});

test('a new opening retires the reference receipt and cannot inherit the previous editor provisional receipt', () => {
  const h = harness(conditional()), before = h.env.state.prototypeInteractionEditor;
  const cursor = Object.freeze({ nativeCursor: true });
  before.provisional = true;before.provisionalHistoryCursor = cursor;
  const provisionalReceipt = Object.freeze({ undoBefore: [], redoBefore: [], undoAfter: [], redoAfter: [] });
  h.env.prototypeProvisionalHistoryReceipts.set(cursor, provisionalReceipt);
  h.env.inspectorPrototypeInteractionOpeningReceipt = Object.freeze({ key: h.openingKey });
  const next = { nodeId: 'source', interactionId: 'unrelated', actionIndex: 0 };
  assert.equal(h.api.deferPrototypeInteractionUi(h.metadata, () => {
    h.env.state.prototypeInteractionEditor = next;
  }), true);
  assert.equal(h.env.state.prototypeInteractionEditor, before);
  assert.deepEqual(h.flushOwn(), [true]);
  assert.equal(h.env.state.prototypeInteractionEditor, next);
  assert.equal(h.env.inspectorPrototypeInteractionOpeningReceipt, null);
  assert.equal('provisionalHistoryCursor' in next, false);
  assert.equal(h.env.prototypeProvisionalHistoryReceipts.get(cursor), provisionalReceipt);
  assert.equal(h.env.inspectorPrototypeInteractionAuthority.isCurrent(h.openingKey, next, h.scope), false);
});

test('root removal installs exact inactive address first, then publishes its successor only after native ACK', () => {
  const h = harness(link), before = clone(h.current()), editor = h.env.state.prototypeInteractionEditor;
  assert.equal(h.api.removePrototypeInteractionAction('source', 'row', 1, h.metadata), true);assertOneCapturedWrite(h);
  assert.deepEqual(h.current().prototypeInteractions[0].actions,
    [before.prototypeInteractions[0].actions[0], before.prototypeInteractions[0].actions[2]]);
  assert.equal(h.env.state.prototypeInteractionEditor, editor);
  assert.ok(h.calls.publications.every(entry => entry.editor === editor), 'Record publication cannot expose a premature UI ref');
  assert.deepEqual(h.flushOwn(), [true]);assert.equal(h.env.state.prototypeInteractionEditor.actionIndex, 1);
  assert.equal(h.metadata.isCurrent(), true);
});

for (const move of [false, true]) test(`root ${move ? 'move' : 'reorder'} forwards one captured batch and defers the selected successor`, () => {
  const h = harness(link), before = clone(h.current()), editor = h.env.state.prototypeInteractionEditor;
  const result = move ? h.api.movePrototypeInteractionAction('source', 'row', 1, 1, h.metadata)
    : h.api.reorderPrototypeInteractionAction('source', 'row', 1, 2, h.metadata);
  assert.equal(result, true);assertOneCapturedWrite(h);
  const expected = clone(before);expected.prototypeInteractions[0].actions = [before.prototypeInteractions[0].actions[0],
    before.prototypeInteractions[0].actions[2], before.prototypeInteractions[0].actions[1]];
  assert.deepEqual(h.current(), expected, 'Only complete ordered action records move');
  assert.equal(h.env.state.prototypeInteractionEditor, editor);assert.deepEqual(h.flushOwn(), [true]);
  assert.equal(h.env.state.prototypeInteractionEditor.actionIndex, 2);assert.equal(h.metadata.isCurrent(), true);
});

for (const move of [false, true]) test(`conditional child ${move ? 'move' : 'removal'} keeps explicit inactive root and complete opposite branch`, () => {
  const h = harness(conditional()), before = clone(h.current()), editor = h.env.state.prototypeInteractionEditor;
  const result = move ? h.api.movePrototypeConditionalBranchAction('source', 'row', 1, 1, -1, h.metadata, 1)
    : h.api.removePrototypeConditionalBranchAction('source', 'row', 1, 1, h.metadata, 1);
  assert.equal(result, true);assertOneCapturedWrite(h);assertOtherRootsAndRecord(h, before);
  const after = h.current().prototypeInteractions[0].actions[1], original = before.prototypeInteractions[0].actions[1];
  assert.deepEqual(after.conditionalBlocks[0], original.conditionalBlocks[0]);
  assert.deepEqual(after.conditionalBlocks[1].actions, move ? [...original.conditionalBlocks[1].actions].reverse()
    : [original.conditionalBlocks[1].actions[0]]);
  assert.equal(h.env.state.prototypeInteractionEditor, editor);assert.deepEqual(h.flushOwn(), [true]);
  assert.equal('conditionalBranchIndex' in h.env.state.prototypeInteractionEditor, false);
  assert.equal('conditionalBranchActionIndex' in h.env.state.prototypeInteractionEditor, false);
  assert.equal(h.metadata.isCurrent(), true);
});

test('State upgrade writes one complete interaction then adopts only its exact owned authority terminal', () => {
  const h = harness(conditional()), before = clone(h.current()), editor = h.env.state.prototypeInteractionEditor;
  assert.equal(h.api.updatePrototypeInteractionStateManagement('source', 'row', h.metadata), true);assertOneCapturedWrite(h);
  assert.equal(h.current().prototypeInteractions[0].stateManagementVersion, 1);
  assert.deepEqual(h.current().prototypeInteractions[0].actions, before.prototypeInteractions[0].actions);
  assert.equal(h.env.state.prototypeInteractionEditor, editor);assert.equal(editor.stateManagementExpanded, undefined);
  assert.deepEqual(h.flushOwn(), [true]);assert.strictEqual(h.env.state.prototypeInteractionEditor, editor);
  assert.equal(editor.stateManagementExpanded, undefined, 'React owns expansion; native terminal preserves the canonical opening');
  assert.equal(h.metadata.isCurrent(), true);
});

test('native action selection and append use explicit addresses; branch replacement defers only its UI draft cleanup', () => {
  const root = harness(link), rootBefore = clone(root.current());
  assert.equal(root.api.setPrototypeInteractionAction('source', 'row', 'BACK', 1, root.metadata), true);
  assertOneCapturedWrite(root);assertOtherRootsAndRecord(root, rootBefore);
  assert.deepEqual(root.current().prototypeInteractions[0].actions[1], { connectionType: 'BACK' });
  const append = harness(link), appendBefore = clone(append.current());
  assert.equal(append.api.setPrototypeInteractionAction('source', 'row', 'URL', 3, append.metadata), true);
  assertOneCapturedWrite(append);assert.deepEqual(append.current().prototypeInteractions[0].actions.slice(0, 3), appendBefore.prototypeInteractions[0].actions);
  assert.deepEqual(append.current().prototypeInteractions[0].actions[3], { connectionType: 'URL', url: '', openInNewTab: true });
  const branch = harness(conditional()), branchBefore = clone(branch.current()), editor = branch.env.state.prototypeInteractionEditor;
  assert.equal(branch.api.setPrototypeConditionalBranchAction('source', 'row', 1, 1, 'BACK', branch.metadata, 1), true);
  assertOneCapturedWrite(branch);assertOtherRootsAndRecord(branch, branchBefore);
  const after = branch.current().prototypeInteractions[0].actions[1];
  assert.deepEqual(after.conditionalBlocks[0], branchBefore.prototypeInteractions[0].actions[1].conditionalBlocks[0]);
  assert.deepEqual(after.conditionalBlocks[1].actions[0], branchBefore.prototypeInteractions[0].actions[1].conditionalBlocks[1].actions[0]);
  assert.deepEqual(after.conditionalBlocks[1].actions[1], { connectionType: 'BACK' });
  assert.equal(branch.env.state.prototypeInteractionEditor, editor);assert.deepEqual(branch.flushOwn(), [true]);
});

for (const branchIndex of [0, 1]) test(`native ${branchIndex === 0 ? 'Then' : 'Else'} action append retains both roots and all existing children`, () => {
  const h = harness(conditional()), before = clone(h.current());
  assert.equal(h.api.setPrototypeConditionalBranchAction('source', 'row', branchIndex, 2, 'URL', h.metadata, 1), true);
  assertOneCapturedWrite(h);assertOtherRootsAndRecord(h, before);
  const root = h.current().prototypeInteractions[0].actions[1], original = before.prototypeInteractions[0].actions[1];
  assert.deepEqual(root.conditionalBlocks[1 - branchIndex], original.conditionalBlocks[1 - branchIndex]);
  assert.deepEqual(root.conditionalBlocks[branchIndex].actions.slice(0, 2), original.conditionalBlocks[branchIndex].actions);
  assert.deepEqual(root.conditionalBlocks[branchIndex].actions[2], { connectionType: 'URL', url: '', openInNewTab: true });
  assert.deepEqual(h.flushOwn(), [true]);
});

test('actual None action removes the addressed record while empty menu placeholders cannot author a child action', () => {
  const root = harness(link), beforeRoot = clone(root.current());
  assert.equal(root.api.setPrototypeInteractionAction('source', 'row', 'NONE', 1, root.metadata), true);assertOneCapturedWrite(root);
  assert.deepEqual(root.current().prototypeInteractions[0].actions,
    [beforeRoot.prototypeInteractions[0].actions[0], beforeRoot.prototypeInteractions[0].actions[2]]);
  assert.deepEqual(root.flushOwn(), [true]);
  const child = harness(conditional()), beforeChild = clone(child.current());
  assert.equal(child.api.setPrototypeConditionalBranchAction('source', 'row', 1, 1, 'NONE', child.metadata, 1), true);
  assertOneCapturedWrite(child);assertOtherRootsAndRecord(child, beforeChild);
  assert.deepEqual(child.current().prototypeInteractions[0].actions[1].conditionalBlocks[1].actions,
    [beforeChild.prototypeInteractions[0].actions[1].conditionalBlocks[1].actions[0]]);
  assert.deepEqual(child.flushOwn(), [true]);
  const placeholder = harness(conditional()), beforePlaceholder = clone(placeholder.current());
  assert.equal(placeholder.api.setPrototypeConditionalBranchAction('source', 'row', 1, 1, '', placeholder.metadata, 1), false);
  assertNoCapturedWrite(placeholder, beforePlaceholder);
});

test('invalid explicit root, branch and child addresses cannot fall back to mutable active selection', () => {
  for (const address of ['negative-root', 'past-root', 'past-branch', 'past-child']) {
    const h = harness(conditional()), before = clone(h.current());
    const result = address === 'negative-root' ? h.api.setPrototypeConditionalBranchLink('source', 'row', 1, 1, 'https://bad.example/', h.metadata, -1)
      : address === 'past-root' ? h.api.setPrototypeConditionalBranchLink('source', 'row', 1, 1, 'https://bad.example/', h.metadata, 4)
        : address === 'past-branch' ? h.api.setPrototypeConditionalBranchLink('source', 'row', 16, 1, 'https://bad.example/', h.metadata, 1)
          : h.api.setPrototypeConditionalBranchLink('source', 'row', 1, 3, 'https://bad.example/', h.metadata, 1);
    assert.equal(result, false);assert.deepEqual(h.current(), before);
    assert.equal(h.calls.installs.length, 0);assert.equal(h.calls.history.length, 0);assert.equal(h.calls.queue.length, 0);
  }
});

test('native captured install refusal cannot publish a UI successor or commit history', () => {
  const h = harness(link), before = clone(h.current()), editor = h.env.state.prototypeInteractionEditor;h.env.installFailure = true;
  assert.equal(h.api.removePrototypeInteractionAction('source', 'row', 1, h.metadata), false);
  assert.equal(h.calls.installs.length, 1);assert.deepEqual(h.current(), before);assert.equal(h.calls.history.length, 0);
  assert.equal(h.calls.queue.length, 0);assert.equal(h.calls.publications.length, 0);assert.equal(h.env.state.prototypeInteractionEditor, editor);
});
