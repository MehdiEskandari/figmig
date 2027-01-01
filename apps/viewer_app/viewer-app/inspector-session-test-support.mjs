import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function between(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Native Inspector session boundary: ${start}`);
  return source.slice(a, b);
}

/** Execute the shipped coordinator, registration and forwarding callbacks in
 * older native-operation harnesses. Those harnesses supply their real Position
 * cancel callback and mutable state. Layout, Appearance, Fill, Stroke, Pencil,
 * Page, Prototype, Canvas Flows, Frame presets, Scale, Export, Effects, Guides and Text Style definitions are explicitly inactive here; active ownership is covered by
 * the integration suites.
 */
export function inspectorSessionHarnessSource({ positionInteractionDeclared = false, positionInteractionId = null } = {}) {
  return `
    const createInspectorSessionCoordinator = ${createInspectorSessionCoordinator.toString()};
    ${positionInteractionDeclared ? '' : `let inspectorPositionInteractionId = ${JSON.stringify(positionInteractionId)};`}
    let inspectorLayoutUi = null, inspectorLayoutTransactions = null;
    let inspectorLayoutEpoch = 0, inspectorLayoutWriting = 0, inspectorLayoutInteractionId = null;
    let inspectorAppearanceUi = null, inspectorAppearanceTransactions = null;
    let inspectorAppearanceReady = false, inspectorAppearanceEpoch = 0;
    let inspectorAppearanceWriting = 0, inspectorAppearanceInteractionId = null;
    let nativeInspectorFill = null, nativeNodePaintEditor = null;
    let inspectorFillReady = false, inspectorFillEpoch = 0, inspectorFillWriting = 0;
    let inspectorFillCancelPending = false, inspectorFillCancelQueued = false;
    let nativeSelectionColors = null, nativeSelectionColorsPaint = null, selectionColorsReady = false, selectionColorsEpoch = 0;
    let selectionColorsWriting = 0, selectionColorsCancelPending = false, selectionColorsCancelQueued = false;
    let nativeInspectorStroke = null, nativeInspectorStrokePaint = null, nativeStrokePaintEditor = null;
    let inspectorStrokeReady = false, inspectorStrokeEpoch = 0, inspectorStrokeWriting = 0;
    let inspectorStrokeCancelPending = false, inspectorStrokeCancelQueued = false;
    let nativeInspectorPencil = null, nativePencilPaintEditor = null, inspectorPencilReady = false, inspectorPencilEpoch = 0;
    let inspectorPencilWriting = 0, inspectorPencilCancelPending = false, inspectorPencilCancelQueued = false;
    let nativeInspectorPage = null, nativePagePaintEditor = null, inspectorPageReady = false, inspectorPageEpoch = 0;
    let inspectorPageWriting = 0, inspectorPageCancelPending = false, inspectorPageCancelQueued = false;
    // Prototype is not mounted in these other-domain coordinator fixtures.
    let nativeInspectorPrototype = null, inspectorPrototypeWriting = 0;
    let nativeCanvasPrototypeFlows = null, prototypeFlowStartingPointDrag = null, canvasPrototypeFlowsReady = false;
    ${canvasPrototypeFlowsFunctions()}
    function requestInspectorPrototypeCancellation() {}
    function cancelInspectorPrototypeBeforeTransition() { return true; }
    function publishInspectorPrototype() {}
    let nativeInspectorFramePresets = null, inspectorFramePresetsReady = false;
    ${framePresetsFunctions()}
    let nativeInspectorScale = null, inspectorScaleReady = false;
    ${scaleFunctions()}
    let inspectorExportOperation = null;
    let nativeInspectorExport = null, inspectorExportReady = false, inspectorExportEpoch = 0;
    let inspectorExportWriting = 0, inspectorExportCancelPending = false, inspectorExportCancelQueued = false;
    let nativeInspectorEffects = null, nativeEffectsPaintEditor = null, nativeEffectsStyles = null, inspectorEffectsReady = false, inspectorEffectsEpoch = 0;
    let inspectorEffectsWriting = 0, inspectorEffectsCancelPending = false, inspectorEffectsCancelQueued = false;
    let nativeInspectorGuides = null, nativeGuidesPaintEditor = null, inspectorGuidesReady = false, inspectorGuidesEpoch = 0;
    let inspectorGuidesWriting = 0, inspectorGuidesCancelPending = false, inspectorGuidesCancelQueued = false;
    let nativeTextStyleEditor = null, nativeColorStyleEditor = null, nativeVariableDefinitionEditor = null, nativeVariablesManager = null, nativeVariableBindingCreation = null;
    const {cancelInspectorGuidesBeforeTransition, publishInspectorGuides} = ((window) => {
      ${guidesFunctions()}
      return {cancelInspectorGuidesBeforeTransition, publishInspectorGuides};
    })(typeof window === 'undefined' ? {} : window);
    const {cancelInspectorEffectsBeforeTransition, publishInspectorEffects} = ((window) => {
      ${effectsFunctions()}
      return {cancelInspectorEffectsBeforeTransition, publishInspectorEffects};
    })(typeof window === 'undefined' ? {} : window);
    const {cancelInspectorFillBeforeTransition, publishInspectorFill} = ((window) => {
      ${fillFunctions()}
      return {cancelInspectorFillBeforeTransition, publishInspectorFill};
    })(typeof window === 'undefined' ? {} : window);
    const {cancelSelectionColorsBeforeTransition, publishSelectionColors} = ((window) => {
      ${selectionColorsFunctions()}
      return {cancelSelectionColorsBeforeTransition, publishSelectionColors};
    })(typeof window === 'undefined' ? {} : window);
    const {cancelInspectorPencilBeforeTransition, publishInspectorPencil} = ((window) => {
      ${pencilFunctions()}
      return {cancelInspectorPencilBeforeTransition, publishInspectorPencil};
    })(typeof window === 'undefined' ? {} : window);
    const {cancelInspectorStrokeBeforeTransition, publishInspectorStroke} = ((window) => {
      ${strokeFunctions()}
      return {cancelInspectorStrokeBeforeTransition, publishInspectorStroke};
    })(typeof window === 'undefined' ? {} : window);
    const {cancelInspectorPageBeforeTransition, publishInspectorPage} = ((window) => {
      ${pageFunctions()}
      return {cancelInspectorPageBeforeTransition, publishInspectorPage};
    })(typeof window === 'undefined' ? {} : window);
    const {cancelInspectorExportBeforeTransition, publishInspectorExport} = ((window) => {
      ${exportFunctions()}
      return {cancelInspectorExportBeforeTransition, publishInspectorExport};
    })(typeof window === 'undefined' ? {} : window);
    ${appearanceFunctions()}
    ${between('    function cancelInspectorLayoutBeforeTransition(', '    function getInspectorLayoutContext(')}
    ${between('    const inspectorSessions = createInspectorSessionCoordinator();', '    const inspectorPositionRecordVersions = new Map();')}
  `;
}

function appearanceFunctions() {
  return `${between('    function cancelInspectorAppearanceBeforeTransition(', '    function getInspectorAppearanceContext(')}
    ${between('    function publishInspectorAppearance(', '    function inspectorAppearanceSlotMarkup(')}`;
}

/** Install the actual native participant into record-operation harnesses.
 * Defaults model an unmounted section, not a no-op cancellation stub. Callers
 * can provide live ports to exercise the shared ownership boundary.
 */
export function installInspectorAppearanceHarness(env, options = {}) {
  if (!env.cancelInspectorPencilBeforeTransition) installInspectorPencilHarness(env);
  Object.assign(env, {
    inspectorAppearanceUi: null, inspectorAppearanceTransactions: null,
    inspectorAppearanceReady: false, inspectorAppearanceEpoch: 0,
    inspectorAppearanceWriting: 0, inspectorAppearanceInteractionId: null,
    ...options,
  });
  Object.assign(env, Function('env', `with(env){${appearanceFunctions()};return {
    cancelInspectorAppearanceBeforeTransition, publishInspectorAppearance
  };}`)(env));
}


function fillFunctions() {
  return `${between('    function cancelInspectorFillBeforeTransition(', '    function withInspectorPaintWrite(')}
    ${between('    function publishInspectorFill(', '    function inspectorFillSlotMarkup(')}`;
}

/** The actual newly registered Fill participant, with explicitly unmounted
 * state. Active Fill tests supply their real engine/store, not this fixture.
 */
export function installInspectorFillHarness(env, options = {}) {
  if (!env.cancelInspectorStrokeBeforeTransition) installInspectorStrokeHarness(env);
  Object.assign(env, {
    nativeInspectorFill: null, nativeNodePaintEditor: null,
    inspectorFillReady: false, inspectorFillEpoch: 0, inspectorFillWriting: 0,
    inspectorFillCancelPending: false, inspectorFillCancelQueued: false,
    ...options,
  });
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${fillFunctions()};return {
    cancelInspectorFillBeforeTransition, publishInspectorFill
  };}`)(env));
}

function selectionColorsFunctions() {
  return ['cancelSelectionColorsBeforeTransition', 'publishSelectionColors']
    .map(name => viewerFunctionSource(source, name)).join('\n');
}

/** Actual callbacks with an explicitly unmounted palette in other-domain fixtures. */
export function installSelectionColorsHarness(env, options = {}) {
  Object.assign(env, {nativeSelectionColors: null, nativeSelectionColorsPaint: null, selectionColorsReady: false, selectionColorsEpoch: 0,
    selectionColorsWriting: 0, selectionColorsCancelPending: false, selectionColorsCancelQueued: false, ...options});
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${selectionColorsFunctions()};return {
    cancelSelectionColorsBeforeTransition, publishSelectionColors
  };}`)(env));
}

function strokeFunctions() {
  return `${between('    function publishInspectorStroke(', '    function withInspectorStrokeWrite(')}`;
}

/** Execute the newly mounted participant as explicitly inactive in fixtures for
 * other native domains. Mounted Stroke acceptance uses its actual connected UI. */
export function installInspectorStrokeHarness(env, options = {}) {
  if (!env.cancelSelectionColorsBeforeTransition) installSelectionColorsHarness(env);
  if (!env.cancelInspectorPencilBeforeTransition) installInspectorPencilHarness(env);
  Object.assign(env, { nativeInspectorStroke: null, nativeInspectorStrokePaint: null, nativeStrokePaintEditor: null,
    inspectorStrokeReady: false, inspectorStrokeEpoch: 0, inspectorStrokeWriting: 0,
    inspectorStrokeCancelPending: false, inspectorStrokeCancelQueued: false, ...options });
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${strokeFunctions()};return {
    cancelInspectorStrokeBeforeTransition, publishInspectorStroke
  };}`)(env));
}

function pencilFunctions() {
  return ['cancelInspectorPencilBeforeTransition', 'publishInspectorPencil']
    .map(name => viewerFunctionSource(source, name)).join('\n');
}

/** Real participant callbacks with an explicitly unmounted Pencil owner. These
 * fixtures exercise other native domains; active Pencil lives in its own suite. */
export function installInspectorPencilHarness(env, options = {}) {
  if (!env.cancelInspectorPageBeforeTransition) installInspectorPageHarness(env);
  Object.assign(env, { nativeInspectorPencil: null, nativePencilPaintEditor: null, inspectorPencilReady: false, inspectorPencilEpoch: 0,
    inspectorPencilWriting: 0, inspectorPencilCancelPending: false, inspectorPencilCancelQueued: false, ...options });
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${pencilFunctions()};return {
    cancelInspectorPencilBeforeTransition, publishInspectorPencil
  };}`)(env));
}

function pageFunctions() {
  return ['cancelInspectorPageBeforeTransition', 'publishInspectorPage']
    .map(name => viewerFunctionSource(source, name)).join('\n');
}
/** Other-domain fixtures run the actual new participant with its owner unmounted. */
export function installInspectorPageHarness(env, options = {}) {
  if (!env.cancelInspectorExportBeforeTransition) installInspectorExportHarness(env);
  Object.assign(env, { inspectorExportOperation: null, nativeInspectorPage: null, nativePagePaintEditor: null, inspectorPageReady: false, inspectorPageEpoch: 0,
    inspectorPageWriting: 0, inspectorPageCancelPending: false, inspectorPageCancelQueued: false, ...options });
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${pageFunctions()};return {
    cancelInspectorPageBeforeTransition, publishInspectorPage
  };}`)(env));
}

function exportFunctions() {
  return ['cancelInspectorExportBeforeTransition', 'publishInspectorExport']
    .map(name => viewerFunctionSource(source, name)).join('\n');
}

/** Other-domain captures include the actual Export UI participant, explicitly
 * unmounted. The connected native writer/store has its own integration suite. */
export function installInspectorExportHarness(env, options = {}) {
  if (!env.publishInspectorEffects) installInspectorEffectsHarness(env);
  Object.assign(env, { nativeInspectorExport: null, inspectorExportReady: false, inspectorExportEpoch: 0,
    inspectorExportWriting: 0, inspectorExportCancelPending: false, inspectorExportCancelQueued: false, ...options });
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${exportFunctions()};return {
    cancelInspectorExportBeforeTransition, publishInspectorExport
  };}`)(env));
}

function effectsFunctions() {
  return ['cancelInspectorEffectsBeforeTransition', 'publishInspectorEffects']
    .map(name => viewerFunctionSource(source, name)).join('\n');
}

/** Other-domain fixtures execute the native callbacks with Effects unmounted. */
export function installInspectorEffectsHarness(env, options = {}) {
  if (!env.publishInspectorGuides) installInspectorGuidesHarness(env);
  Object.assign(env, { nativeInspectorEffects: null, nativeEffectsPaintEditor: null, nativeEffectsStyles: null, inspectorEffectsReady: false, inspectorEffectsEpoch: 0,
    inspectorEffectsWriting: 0, inspectorEffectsCancelPending: false, inspectorEffectsCancelQueued: false, ...options });
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${effectsFunctions()};return {
    cancelInspectorEffectsBeforeTransition, publishInspectorEffects
  };}`)(env));
}

function guidesFunctions() {
  return ['cancelInspectorGuidesBeforeTransition', 'publishInspectorGuides']
    .map(name => viewerFunctionSource(source, name)).join('\n');
}

function framePresetsFunctions() {
  return viewerFunctionSource(source, 'publishInspectorFramePresets');
}

/** Other-domain fixtures run the installed publisher with the Frame root cold. */
export function installInspectorFramePresetsHarness(env, options = {}) {
  Object.assign(env, { nativeInspectorFramePresets: null, inspectorFramePresetsReady: false, ...options });
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${framePresetsFunctions()};return {
    publishInspectorFramePresets
  };}`)(env));
}

function scaleFunctions() {
  return viewerFunctionSource(source, 'publishInspectorScale');
}

function canvasPrototypeFlowsFunctions() {
  return viewerFunctionSource(source, 'publishCanvasPrototypeFlows');
}

/** Execute the shipped publisher with an explicitly cold persistent carrier.
 * Its own early guard keeps other-domain publication fixtures cheap. Active
 * callers can supply readiness and their concrete camera/context ports through
 * options/env; the publisher itself is always the actual native declaration. */
export function installCanvasPrototypeFlowsHarness(env, options = {}) {
  Object.assign(env, { nativeCanvasPrototypeFlows: null, prototypeFlowStartingPointDrag: null,
    canvasPrototypeFlowsReady: false, ...options });
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${canvasPrototypeFlowsFunctions()};return {publishCanvasPrototypeFlows};}`)(env));
}

/** Other-domain harnesses use the installed Scale publisher with its root cold. */
export function installInspectorScaleHarness(env, options = {}) {
  Object.assign(env, { nativeInspectorScale: null, inspectorScaleReady: false, ...options });
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${scaleFunctions()};return {publishInspectorScale};}`)(env));
}

/** Other domains execute the installed Guide participant with its React root
 * unmounted. Guide capture/record/ACK behavior has a separate active suite. */
export function installInspectorGuidesHarness(env, options = {}) {
  installInactiveInspectorPrototypeHarness(env);
  if (!env.publishInspectorFramePresets) installInspectorFramePresetsHarness(env);
  if (!env.publishInspectorScale) installInspectorScaleHarness(env);
  if (!Object.hasOwn(env, 'nativeTextStyleEditor')) env.nativeTextStyleEditor = null;
  if (!Object.hasOwn(env, 'nativeColorStyleEditor')) env.nativeColorStyleEditor = null;
  if (!Object.hasOwn(env, 'nativeVariableDefinitionEditor')) env.nativeVariableDefinitionEditor = null;
  if (!Object.hasOwn(env, 'nativeVariablesManager')) env.nativeVariablesManager = null;
  if (!Object.hasOwn(env, 'nativeVariableBindingCreation')) env.nativeVariableBindingCreation = null;
  Object.assign(env, { nativeInspectorGuides: null, nativeGuidesPaintEditor: null, inspectorGuidesReady: false, inspectorGuidesEpoch: 0,
    inspectorGuidesWriting: 0, inspectorGuidesCancelPending: false, inspectorGuidesCancelQueued: false, ...options });
  if (!env.window) env.window = {};
  Object.assign(env, Function('env', `with(env){${guidesFunctions()};return {
    cancelInspectorGuidesBeforeTransition, publishInspectorGuides
  };}`)(env));
}

/** Explicit cold Prototype ports for fixtures that exercise another section.
 * The real Prototype publisher, history and coordinator have dedicated suites.
 * Preserve any live ports a fixture has already supplied. */
export function installInactiveInspectorPrototypeHarness(env) {
  const ports = {
    nativeInspectorPrototype: null, inspectorPrototypeWriting: 0,
    requestInspectorPrototypeCancellation() {},
    cancelInspectorPrototypeBeforeTransition() { return true; },
    publishInspectorPrototype() {},
  };
  for (const [name, value] of Object.entries(ports)) {
    if (!Object.hasOwn(env, name)) env[name] = value;
  }
}
