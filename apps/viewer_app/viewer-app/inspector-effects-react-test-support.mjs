import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorEffectsReactAdapter } from './inspector-effects-react-adapter.js';
import { createInspectorEffectsNativeCommands } from './inspector-effects-native-commands.js';
import { DESIGN_SHADER_FILL_PRESETS } from './shader-presets.js';
import { projectInspectorEffects, restoreInspectorEffects } from './inspector-effects-presentation.js';
import { installInspectorExportRecords } from './inspector-export-record-install.js';
import { planInspectorRecords } from './inspector-record-plan.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { EFFECT_TYPE_OPTIONS } from './inspector-options-data.js';
import { createEffectStylesReactAdapter } from './effect-styles-react-adapter.js';
import { documentStyleNodeWithDescription } from './document-style-metadata.js';
import { effectStyleDefaultName } from '../inspector/effect-style-create-dialog.js';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/inspector-effects/store';export * from './src/features/effect-styles/store';export * from './src/features/inspector-effects/host';export * from './src/components/organisms/InspectorEffectsSettings';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';", resolveDir: fileURLToPath(new URL('..', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
export const effectsReactApi = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

/** Installed capture, commands, writer and ACK kernel. Renderer and persistence
 * observation ports are bounded; real rendering/history/reload need a browser. */
export function createInspectorEffectsNativeTestHarness(options = {}) {
  const effect = { type: 'DROP_SHADOW', visible: true, blendMode: 'NORMAL', radius: 6.25, spread: -1.5, offset: { x: 2.125, y: 7.25 },
    color: 'rgba(16, 32, 64, 0.4)', showShadowBehindNode: false, privateEffect: { kept: true } };
  const document = { id: 'rect', pageId: 'page', type: 'RECTANGLE', name: 'Rect', x: 11.125, y: -24.75, width: 140.375, height: 19.875,
    effects: [effect, { ...effect, radius: 80, type: 'BACKGROUND_BLUR' }], privateNode: { retained: true }, fills: [{ type: 'SOLID', color: '#336699' }] };
  const local = { id: 'local', localObjectId: 'local', pageId: 'page', kind: 'rectangle', x: -20.5, y: 9.125, width: 21.95, height: 21,
    rotation: 21.5, effects: structuredClone(document.effects), privateLocal: { kept: true } };
  const documents = options.documents || [document], locals = options.locals || [local];
  const scope = { editable: true, locked: false, ids: options.selectedIds || [documents[0].id] }, events = [], errors = [], versions = new Map();
  const store = effectsReactApi.createInspectorEffectsStore(error => errors.push(error));
  const env = { createInspectorEffectsReactAdapter, createInspectorEffectsNativeCommands, createEffectStylesReactAdapter, projectInspectorEffects, restoreInspectorEffects, installInspectorExportRecords, planInspectorRecords,
    utils, EFFECT_TYPE_OPTIONS, DESIGN_SHADER_FILL_PRESETS, flashToolHint: (...args) => events.push(['hint', ...args]), shortType: value => value, nativeInspectorEffects: null, nativeEffectsPaintEditor: null, nativeEffectsStyles: null, inspectorEffectsReady: true, inspectorEffectsAttached: true,
    inspectorEffectsEpoch: 0, inspectorEffectsWriting: 0, inspectorEffectsCancelPending: false, inspectorEffectsCancelQueued: false,
    inspectorAppearanceEpoch: 0, inspectorPositionEpoch: 0, inspectorPositionRollbackDepth: 0, inspectorRecordBatchDepth: 0, pageSwitchSettleToken: 0,
    prototypePlayerSurface: false, versionHistory: { open: false }, viewerContext: { me: { id: 'actor' } },
    state: { pageId: 'page', selectedId: scope.ids[0], selectedLayerTreeIds: scope.ids.slice(), activeTool: 'move', activeToolbarMode: 'design', activeMoveTool: 'move', localObjects: locals },
    nodeById: new Map(documents.map(record => [record.id, record])), localHistory: { undo: [], redo: ['retained-redo'], applying: false, suppressRecordDepth: 0 }, CONST: { LOCAL_HISTORY_LIMIT: 20 },
    styles: new Map(), styleNodeByRef: new Map(), documentStyleNodeWithDescription, effectStyleDefaultName,
    localObjectForId: id => env.state.localObjects.find(record => record.id === id),
    viewerSessionAllowsMutation: () => scope.editable, fileHeaderContextKey: () => 'doc:manifest:branch', inspectorUiValue: () => ({ tab: 'design' }),
    contextMenuIdentity: record => record ? 1 : 0,
    readInspectorPositionTarget(owner, id) { return { record: owner === 'local' ? env.localObjectForId(id) : env.nodeById.get(id), version: versions.get(`${owner}:${id}`) || 0 }; },
    selectedInspectorSelectionModel() {
      const entries = scope.ids.map(id => { const record = env.localObjectForId(id) || env.nodeById.get(id), owner = env.localObjectForId(id) ? 'local' : 'document';
        return { owner, sourceId: id, locked: scope.locked, inspectorNode: owner === 'local' ? { ...record, width: record.width + 100, height: record.height + 100, type: 'RECTANGLE' } : record }; });
      return { entries, primary: entries[0], isMulti: entries.length > 1 };
    },
    resolveStyleNode: ref => env.styles.get(ref?.nodeId), styleRefMatchesNode: (ref, style) => ref?.nodeId === style?.id,
    localStyleNodes: () => [...new Map([...env.styles, ...env.nodeById]).values()].filter(record => record?.styleType === 'EFFECT'),
    renderPaintedBoxSvgNode: node => `<g data-effect-count="${node.effects.length}"></g>`,
    documentStyleDescription: style => String(style.styleDescription || style.description || ''),
    syncNodeRecord(id, record) { if (record) env.nodeById.set(id, record);else env.nodeById.delete(id);versions.set(`document:${id}`, (versions.get(`document:${id}`) || 0) + 1);return true; },
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    withRealtimeNodeMirrorSuppressed: fn => fn(), withLocalHistorySuppressed: fn => fn(),
    createLocalHistorySnapshot: label => ({ label, document: structuredClone([...env.nodeById.values()]), locals: structuredClone(env.state.localObjects) }),
    refreshAfterNodeMutation: () => events.push(['render', env.nativeInspectorEffects.isCurrent(store.getState().token)]),
    persistLocalScene: () => events.push(['persist', env.nativeInspectorEffects.isCurrent(store.getState().token), env.localHistory.undo.length]),
    mirrorNodeMutationBatchToRealtime: (next, previous) => events.push(['nodes', next, previous, env.nativeInspectorEffects.isCurrent(store.getState().token)]),
    publishInspectorSections: () => env.publishInspectorEffects(), publishContextMenu: () => events.push(['context', env.nativeInspectorEffects.isCurrent(store.getState().token)]),
    parseInspectorNumericValue: parseInspectorNumericExpression, designMenuIsOpen: () => false,
    closeActiveDesignFlyouts: () => {}, selectedLocalInspectorTarget: () => null, selectedNode: () => env.nodeById.get(scope.ids[0]),
    designInspectorSidePopoverPosition: rect => ({ left: rect.left - 257, top: rect.top - 3 }),
    window: { innerWidth: 1440, innerHeight: 1000, FigmaViewerComments: { service: { getScopeEpoch: () => 0 } }, FigmigEditorUI: {
      connectInspectorEffects: engine => store.getState().connect(engine), publishInspectorEffects: () => store.getState().publish(), cancelInspectorEffectsInteractions: () => store.getState().cancelInteractions(),
    } },
  };
  Object.assign(env, options.ports || {});
  if (options.stylesStore) {
    env.window.FigmigEditorUI.connectEffectStyles = engine => options.stylesStore.getState().connect(engine);
    env.window.FigmigEditorUI.publishEffectStyles = () => options.stylesStore.getState().publish();
    env.window.FigmigEditorUI.cancelInspectorEffectsInteractions = () => { store.getState().cancelInteractions();options.stylesStore.getState().close(); };
  }
  const names = ['effectTypeValue', 'effectDefaultColorForType', 'effectSupportsColor', 'normalizeEffectRecord', 'effectKindLabel', 'effectOpacityValue', 'effectMenuMeta', 'rgbaParts', 'rgbaFromParts', 'rgbaToHex', 'figmaColorChannelByte', 'colorHexToken', 'cloneEffectList', 'styleRefForNode', 'effectStylePatch', 'createLocalStyleNode', 'syncStyleNodeRecord',
    'inspectorMixedEffectsPresentationAction', 'sharedSelectionEffectStyle', 'getInspectorEffectsContext', 'withInspectorEffectsWrite', 'cancelInspectorEffectsBeforeTransition', 'publishInspectorEffects',
    'preparePaintRecordPlan', 'installInspectorRecordPlan', 'createNativeEffectStyles', 'createNativeInspectorEffects'];
  Object.assign(env, new Function('env', `with(env) { ${names.map(name => viewerFunctionSource(source, name)).join('\n')}return {${names.join(',')}}; }`)(env));
  env.inspectorEffectsCommands = createInspectorEffectsNativeCommands({ normalize: env.normalizeEffectRecord, parseColor: utils.parseColorString,
    rgbaParts: env.rgbaParts, rgbaFromParts: env.rgbaFromParts, defaultColor: env.effectDefaultColorForType, typeOf: env.effectTypeValue, clamp: utils.clamp, shaderPresets: () => DESIGN_SHADER_FILL_PRESETS });
  const sessions = options.sessions || createInspectorSessionCoordinator();
  env.inspectorSessions = sessions;env.prepareInspectorSessionMutation = metadata => sessions.beforeMutation(metadata);env.createNativeInspectorEffects();
  return { env, scope, store, events, errors, sessions, document: documents[0], local: locals[0], effect, token: store.getState().token };
}
