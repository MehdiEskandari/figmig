import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorPrototypePresentation } from './inspector-prototype-presentation.js';
import { createInspectorPrototypeInteractionPresentation } from './inspector-prototype-interaction-presentation.js';
import * as utils from '../core/utils.js';
import { createNodeTypeUtils } from './node-type-utils.js';
import { orderedPrototypeFlowStartingPoints } from './prototype-flow-list.js';
import { prototypeInteractionDestinationLabel, prototypeVariantPropertyParts } from './prototype-interaction-labels.js';
import {
  formatPrototypeMediaTimestamp, prototypeKeyboardTriggerLabel,
  prototypeOpenLinkLabel, prototypeTopVisibleVideoPaint,
  prototypeKeyboardTriggerValueLabel, prototypeOverlaySettings, prototypeSpringEasingLabel,
  prototypeSpringParameters, partitionPrototypeInstanceInteractions,
} from './prototype-playback-utils.js';
import { prototypeActionOwnsConditionalBlocks, prototypeVariableExpressionLabel, prototypeVariableRecordValue } from './prototype-variable-actions.js';
import { formatMotionPrototypeTimestamp } from './motion-timeline-controller.js';
import { prototypeTransitionCanAnimateMatchingLayers } from './prototype-playback-matching-layers.js';
import { prototypeActionResetsScrollPosition, prototypeResetScrollPositionAuthoringAvailable, prototypeResetVideoStateAvailable } from './prototype-state-management.js';
import { prototypeTriggerCanAssign } from './prototype-trigger-cardinality.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const optionNames = new Set(['PROTOTYPE_SCROLL_DIRECTION_OPTIONS', 'PROTOTYPE_SCROLL_BEHAVIOR_OPTIONS',
  'PROTOTYPE_TRIGGER_OPTIONS', 'PROTOTYPE_ACTION_OPTIONS']);
const declarations = new Map();
const interactionCatalogNames = ['PROTOTYPE_TRIGGER_OPTIONS', 'PROTOTYPE_TRIGGER_EDITOR_LABELS', 'PROTOTYPE_TRIGGER_ICON_NAMES',
  'PROTOTYPE_ACTION_OPTIONS', 'PROTOTYPE_ACTION_ICON_NAMES', 'PROTOTYPE_TRANSITION_OPTIONS', 'PROTOTYPE_OVERLAY_TRANSITION_OPTIONS',
  'PROTOTYPE_SWAP_OVERLAY_TRANSITION_OPTIONS', 'PROTOTYPE_CHANGE_TRANSITION_OPTIONS', 'PROTOTYPE_NAVIGATE_TRANSITION_OPTIONS',
  'PROTOTYPE_EASING_OPTIONS', 'PROTOTYPE_OVERLAY_POSITION_OPTIONS'];
const interactionInitializers = new Map();
const pending = [parseAst(viewerSource)];
while (pending.length) {
  const node = pending.pop();
  if (!node || typeof node !== 'object') continue;
  if (node.type === 'VariableDeclarator' && interactionCatalogNames.includes(node.id?.name)) {
    assert.equal(interactionInitializers.has(node.id.name), false, `duplicate native Interaction catalog: ${node.id.name}`);
    interactionInitializers.set(node.id.name, viewerSource.slice(node.init.start, node.init.end));
  }
  if (node.type === 'VariableDeclarator' && optionNames.has(node.id?.name)) {
    assert.equal(declarations.has(node.id.name), false, `duplicate native options: ${node.id.name}`);
    assert.equal(node.init?.type, 'ArrayExpression', `native options must remain literal: ${node.id.name}`);
    declarations.set(node.id.name, viewerSource.slice(node.init.start, node.init.end));
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) pending.push(...value);
    else if (value && typeof value === 'object') pending.push(value);
  }
}
export const prototypeNativeOptions = Object.freeze(Object.fromEntries([...optionNames].map(name => {
  assert.ok(declarations.has(name), `missing native options: ${name}`);
  return [name, Function(`"use strict"; return (${declarations.get(name)});`)()];
})));

const { outputFiles } = await build({
  stdin: {
    contents: `export * from './src/features/inspector-prototype/store';
      export * from './src/components/organisms/InspectorPrototype';
      export * from './src/components/organisms/InspectorPrototypePortals';
      export * from './src/components/molecules/InspectorPrototypeSettings';
      export * from './src/components/molecules/InspectorPrototypeFlows';
      export * from './src/components/molecules/InspectorPrototypeNodeSections';
      export * from './src/components/molecules/InspectorPrototypeOptionMenu';
      export * from './src/components/atoms/InspectorPrototypeVideoIcon';
      export * from './src/components/organisms/PrototypeInteractionEditor';
      export * from './src/components/molecules/PrototypeInteractionActionDetails';
      export * from './src/components/molecules/PrototypeInteractionActionStack';
      export * from './src/components/molecules/PrototypeInteractionConditional';
      export * from './src/components/molecules/PrototypeInteractionContext';
      export * from './src/components/molecules/PrototypeInteractionEasing';
      export * from './src/components/molecules/PrototypeInteractionMenu';
      export * from './src/components/atoms/PrototypeInteractionIcon';
      export * from './src/features/inspector-prototype/InteractionHost';
      export { createElement } from 'react'; export { renderToStaticMarkup } from 'react-dom/server';`,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module'; const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
/** Actual compiled Atomic owners, exposed for both SSR and captured handlers. */
export const prototypeTestUi = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
export function renderPrototypeComponent(name, props) {
  assert.equal(typeof prototypeTestUi[name], 'function', `missing actual Prototype component: ${name}`);
  return prototypeTestUi.renderToStaticMarkup(prototypeTestUi.createElement(prototypeTestUi[name], props));
}
const noop = () => {};
export function renderPrototypeSnapshot(snapshot, ui = {}, actions = {}) {
  return renderPrototypeComponent('InspectorPrototype', {
    state: { token: 'test-presentation', snapshot, settingsExpanded: false, dismissedHints: [], menu: null,
      titleEditing: false, titleDraft: '', descriptionEditing: false, descriptionText: '', descriptionHtml: '', ...ui },
    actions: { command: noop, open: noop, choose: noop, keydown: noop, showSettings: noop, dismiss: noop,
      beginTitle: noop, updateTitle: noop, finishTitle: noop, beginDescription: noop, ...actions },
    rootRef: null, menuRef: null,
  });
}

/** Fixture collaborators provide record lookup/visibility and observable ports;
 * eligibility, labels, option catalogs and video normalization execute the
 * retained native declarations. No legacy markup is reproduced here. */
export function projectPrototypeFixture({ page = { id: 'page' }, node = null, nodes = [],
  initialNodes = nodes, editable = true, interactionEditor = null, ports: overrides = {} } = {}) {
  const records = !node || nodes.some(record => record.id === node.id) ? nodes : [...nodes, node];
  const nodeById = new Map(records.map(record => [record.id, record]));
  const initialNodeById = new Map(initialNodes.map(record => [record.id, record]));
  const childrenById = new Map(records.map(record => [record.id, []]));
  for (const record of records) childrenById.get(record.parentId)?.push(record.id);
  const { isComponentSetNode } = createNodeTypeUtils({ nodeById, childrenById, state: {}, hasVectorData: () => false });
  const ports = {
    ...prototypeNativeOptions, currentPage: () => page, nodeById, childrenById, isComponentSetNode,
    pageNodeIds: new Map([[page.id, records.filter(record => record.pageId === page.id).map(record => record.id)]]),
    orderedPrototypeFlowStartingPoints, prototypeInteractionDestinationLabel, prototypeKeyboardTriggerLabel,
    prototypeOpenLinkLabel, formatPrototypeMediaTimestamp, prototypeActionOwnsConditionalBlocks,
    prototypeVariableExpressionLabel, variableById: new Map(), variableCollectionById: new Map(),
    prototypeVideoPaint: record => prototypeTopVisibleVideoPaint(record?.fills),
    ...overrides,
  };
  for (const name of ['normalizedPrototypeScrollDirection', 'normalizedPrototypeScrollBehavior',
    'prototypeNodeCanOwnOverflow', 'prototypeNodeShowsOverflowControl', 'prototypeNodeShowsPositionControl',
    'prototypeNodeCanUseFixedPosition', 'prototypeNodeCanOwnFlowStartingPoint', 'prototypeFlowDestinationOptions',
    'prototypeStartingPointsForPage', 'normalizedPrototypeVideoPlayback', 'prototypeInteractionActionAt',
    'prototypeInteractionActionType', 'prototypeTriggerLabelForType', 'prototypeInteractionEventLabel',
    'prototypeInteractionActionLabel']) {
    if (Object.hasOwn(overrides, name)) continue;
    ports[name] = Function(...Object.keys(ports), `"use strict"; ${viewerFunctionSource(viewerSource, name)}; return ${name};`)(...Object.values(ports));
  }
  const project = createInspectorPrototypePresentation({
    ...ports, getNodeById: id => nodeById.get(id) || null, getInitialNodeById: id => initialNodeById.get(id) || null,
    nodeEffectivelyLocked: record => record?.locked === true,
    prototypeBackgroundHex: record => String(record.prototypeBackgroundColor || '#000000').replace(/^#/, '').toUpperCase(),
    // Rich-content tests must supply their sanitizer owner explicitly; an empty
    // fixture never substitutes an identity sanitizer for authored markup.
    sanitizePrototypeFlowDescriptionMarkup: markup => { assert.equal(markup, '', 'supply a sanitizer port for rich fixture content'); return ''; },
    prototypeNodeHasCanvasConnection: () => false,
    scrollBehaviorOptions: prototypeNativeOptions.PROTOTYPE_SCROLL_BEHAVIOR_OPTIONS,
    scrollDirectionOptions: prototypeNativeOptions.PROTOTYPE_SCROLL_DIRECTION_OPTIONS,
    ...overrides,
  });
  return project({ page, node, visible: true, editable, interactionEditor });
}

/** Isolated records are fixture inputs. All Interaction catalogs, grouping,
 * cardinality, scalar parsers, labels and capabilities execute the installed
 * native declarations and projector. No deleted renderer is reproduced. */
export function projectPrototypeInteractionFixture({ actions = [{ navigationType: 'NONE' }],
  interactionType = 'ON_CLICK', event = {}, stateManagementVersion = 1, editable = true,
  actionIndex = 0, matching = 2, editor: editorOverrides = {}, ports: overrides = {} } = {}) {
  const frame = { id: 'frame', type: 'FRAME', pageId: 'page', name: 'Frame' };
  const destination = { id: 'destination', type: 'FRAME', pageId: 'page', name: 'State = Active',
    destinationIsOverlay: true, overlayPositionType: 'TOP_RIGHT', overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE',
    overlayBackgroundAppearance: { backgroundType: 'SOLID_COLOR', backgroundColor: 'rgba(25, 50, 75, 0.4)' } };
  const animation = { id: 'animation', type: 'FRAME', pageId: 'page', name: 'Motion target' };
  const video = { id: 'video', type: 'RECTANGLE', parentId: frame.id, pageId: 'page', name: 'Video',
    fills: [{ type: 'VIDEO', visible: true, opacity: 1, videoHash: 'fixture-video' }] };
  const interaction = { id: 'interaction', stateManagementVersion, event: { interactionType, ...event }, actions };
  const node = { id: 'source', type: 'RECTANGLE', pageId: 'page', parentId: frame.id, name: 'Source',
    fills: video.fills, prototypeInteractions: [interaction] };
  const variables = [{ id: 'number', name: 'Number', resolvedType: 'FLOAT' },
    { id: 'boolean', name: 'Boolean', resolvedType: 'BOOLEAN' }, { id: 'string', name: 'String', resolvedType: 'STRING' },
    { id: 'color', name: 'Color', resolvedType: 'COLOR' }];
  const variableCollections = [{ id: 'collection', name: 'Collection', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] }];
  const nodes = [frame, node, destination, animation, video], nodeById = new Map(nodes.map(record => [record.id, record]));
  const variableById = new Map(variables.map(record => [record.id, record]));
  const variableCollectionById = new Map(variableCollections.map(record => [record.id, record]));
  const editor = { nodeId: node.id, interactionId: interaction.id, actionIndex, ...editorOverrides };
  const ports = {
    utils, nodes, nodeById, initialNodeById: nodeById, variables, variableById, variableCollections, variableCollectionById,
    state: { prototypeInteractionEditor: editor, motionKeyframes: { animation: { x: [{ time: 0, value: 0 }] } } },
    prototypeTriggerCanAssign, partitionPrototypeInstanceInteractions, prototypeActionOwnsConditionalBlocks,
    prototypeVariableExpressionLabel, prototypeVariableRecordValue, prototypeInteractionDestinationLabel,
    prototypeVariantPropertyParts, prototypeOpenLinkLabel, formatPrototypeMediaTimestamp,
    prototypeKeyboardTriggerValueLabel, prototypeTopVisibleVideoPaint, formatMotionPrototypeTimestamp,
    prototypeOverlaySettings, prototypeSpringEasingLabel, prototypeSpringParameters,
    prototypeTransitionCanAnimateMatchingLayers, prototypeResetScrollPositionAuthoringAvailable,
    prototypeResetVideoStateAvailable, prototypeActionResetsScrollPosition,
    // Explicit fixture readers: available canonical variables, frame ancestry,
    // destination membership, and matching enumeration. These do not mutate.
    variableDefinitionAvailableForBinding: record => record?.available !== false,
    variableCollectionAvailableForBinding: record => record?.available !== false,
    prototypePlaybackFrameForNode: record => record?.parentId === frame.id ? frame : record?.type === 'FRAME' ? record : null,
    prototypeNavigateDestinationOptions: () => [{ value: destination.id, label: destination.name }],
    prototypeChangeDestinationOptions: () => [{ value: destination.id, label: 'Active' }],
    prototypeScrollDestinationOptions: () => [{ value: destination.id, label: destination.name }],
    prototypeMatchingInteractionTargetsForEditor: () => Array.from({ length: matching }, (_, index) => ({ nodeId: `match-${index}`, interactionId: `matched-${index}` })),
    ...overrides,
  };
  const names = ['prototypeInteractionActionAt', 'prototypeInteractionActionType', 'prototypeInteractionActionLabel',
    'prototypeTriggerEditorLabelForType', 'prototypeTriggerOptionsForSource', 'prototypeOwnedInteractionsForAuthoring',
    'prototypeActionOptionsForSource', 'prototypeConditionalBranchActionOptions', 'prototypeDestinationOptions',
    'prototypeTransitionOptions', 'prototypeTransitionMenuValue', 'prototypeTransitionLabel', 'prototypeTransitionDirectionOptions',
    'prototypeTransitionShouldSmartAnimate', 'prototypeAnimatedTransition', 'prototypeOverlayAnimatedTransition',
    'prototypeSettableVariables', 'prototypeVariableOptions', 'prototypeVariableCollectionOptions', 'prototypeVariableModeOptions',
    'variableResolvedType', 'prototypeAnimationTargetOptions', 'prototypeAnimationBehaviorOptions', 'prototypeVideoPaint',
    'prototypeVideoTargetOptions', 'prototypeMediaTargetNode', 'prototypeMediaActionTypes', 'prototypeMediaPlaybackBehaviorOptions',
    'prototypeMediaAudioBehaviorOptions', 'prototypeMediaJumpDirectionOptions', 'prototypeConditionalConditionParts',
    'prototypeConditionalOperatorOptions', 'normalizedPrototypeOverlayPositionType', 'rgbaToHex', 'rgbaParts',
    'figmaColorChannelByte', 'roundMetric', 'prototypeInteractionUsesLegacyStateManagement', 'prototypeEasingFunction',
    'prototypeEasingFunctionInputValue', 'prototypeAfterDelayInputValue', 'prototypeInteractionActionEditorHeight',
    'prototypeInteractionUsesActiveDescendant', 'prototypeInteractionOptionDomToken', 'prototypeInteractionOptionMenuId', 'prototypeInteractionOptionId'];
  const catalogs = interactionCatalogNames.map(name => {
    assert.ok(interactionInitializers.has(name), `missing actual native Interaction catalog: ${name}`);
    return `const ${name} = ${interactionInitializers.get(name)};`;
  }).join('\n');
  const installed = Function(...Object.keys(ports), `"use strict"; ${catalogs}\n${names.map(name => viewerFunctionSource(viewerSource, name)).join('\n')}\nreturn {${[...interactionCatalogNames, ...names].join(',')}};`)(...Object.values(ports));
  const readers = { ...ports, ...installed, getNodeById: id => nodeById.get(id) || null,
    getVariableById: id => variableById.get(id) || null, getVariableCollectionById: id => variableCollectionById.get(id) || null,
    nodeEffectivelyLocked: record => record?.locked === true, ...overrides };
  return createInspectorPrototypeInteractionPresentation(readers).project({ node, interaction, editor,
    authorityKey: 'fixture-native-opening', editable, viewportHeight: 600,
    anchor: editor.canvasAnchor ? { canvasX: editor.canvasAnchor.x, canvasY: editor.canvasAnchor.y } : null });
}
export function prototypeInteractionContext(snapshot, ui = {}, callbacks = {}) {
  return { snapshot, ui: { menu: null, menuActiveOptionId: '', stateExpanded: false, keyboardCapture: false, drafts: {}, drag: null, ...ui },
    onCommand: noop, onField: noop, onUi: noop, ...callbacks };
}
export function renderPrototypeInteraction(snapshot, ui = {}, callbacks = {}) {
  const context = prototypeInteractionContext(snapshot, ui, callbacks);
  return renderPrototypeComponent('PrototypeInteractionEditor', { snapshot, ui: context.ui, ...callbacks,
    onCommand: context.onCommand, onField: context.onField, onUi: context.onUi });
}

/** Authored native record shapes used only as contract fixture inputs. */
export function prototypeInteractionActionFixture(type) {
  if (type === 'NONE') return { navigationType: 'NONE' };
  if (type === 'BACK') return { connectionType: 'BACK' };
  if (type === 'CLOSE_OVERLAY') return { connectionType: 'CLOSE' };
  if (type === 'URL') return { connectionType: 'URL', url: 'https://example.com/specific', openInNewTab: true };
  if (type === 'SET_VARIABLE') return { connectionType: 'SET_VARIABLE', variableId: 'number', variableValue: { type: 'FLOAT', numberValue: 3.25 } };
  if (type === 'SET_VARIABLE_MODE') return { connectionType: 'SET_VARIABLE_MODE', variableCollectionId: 'collection', variableModeId: 'dark' };
  if (type === 'PLAY_PAUSE_ANIMATION') return { animationTimelineDefId: 'animation', animationTimelineAction: 'PAUSE' };
  if (type === 'SET_PLAYHEAD') return { animationTimelineDefId: 'animation', animationTimelineAction: 'SET_PLAYHEAD', animationSkipToTime: 65.123456 };
  const media = { PLAY_PAUSE_MEDIA: 'PLAY', MUTE_UNMUTE_MEDIA: 'MUTE', SET_MEDIA_TIME: 'SKIP_TO', JUMP_MEDIA_TIME: 'SKIP_BACKWARD' };
  if (media[type]) return { destinationId: 'video', mediaAction: media[type], mediaSkipToTime: 12.5, mediaSkipByAmount: 3.75 };
  if (type === 'CONDITIONAL') return { connectionType: 'CONDITIONAL', conditionalBlocks: [
    { condition: { type: 'EXPRESSION', expression: { function: 'GREATER_THAN', arguments: [{ type: 'ALIAS', aliasId: 'number' }, { type: 'FLOAT', numberValue: 2.5 }] } },
      actions: ['URL', 'SET_VARIABLE', 'SET_VARIABLE_MODE', 'NAVIGATE', 'PLAY_PAUSE_ANIMATION', 'SET_PLAYHEAD', 'SET_MEDIA_TIME'].map(prototypeInteractionActionFixture) },
    { actions: ['URL', 'SET_VARIABLE', 'SET_VARIABLE_MODE', 'NAVIGATE', 'PLAY_PAUSE_ANIMATION', 'SET_PLAYHEAD', 'SET_MEDIA_TIME'].map(prototypeInteractionActionFixture) },
  ] };
  return { navigationType: type === 'SWAP_OVERLAY' ? 'SWAP' : type, destinationId: 'destination',
    transitionType: type === 'SCROLL_TO' ? 'SCROLL_ANIMATE' : 'PUSH_FROM_RIGHT', transitionDuration: 0.45,
    easingType: 'CUSTOM_CUBIC', easingFunction: [0.1, -0.1, 0.8, 1.1], resetVideoPosition: true };
}
