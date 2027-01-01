import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { installInspectorEffectsHarness } from './inspector-session-test-support.mjs';
import { createInspectorExportReactAdapter } from './inspector-export-react-adapter.js';
import { inspectorExportSettingSignature, planInspectorExportCommand, restoreInspectorExportSettings } from './inspector-export-command-plan.js';
import { installInspectorExportRecords } from './inspector-export-record-install.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { planInspectorRecords } from './inspector-record-plan.js';
import { buildExportSelectionModel } from './export-selection-utils.js';
import { inspectorNumericArrowAdjustment } from './numeric-input-step-utils.js';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { resolveExportSettingsOwner } from './export-utils.js';
import { EXPORT_CONSTRAINT_OPTIONS, EXPORT_FORMAT_OPTIONS, EXPORT_COLOR_PROFILE_OPTIONS, EXPORT_RESAMPLING_OPTIONS } from './inspector-options-data.js';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/inspector-export/store';export * from './src/features/inspector-export/host';export * from './src/features/inspector-export/keyboard';export * from './src/components/organisms/InspectorExportMenus';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';", resolveDir: fileURLToPath(new URL('..', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
export const exportReactApi = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const {createInspectorExportStore} = exportReactApi;

export function createInspectorExportNativeTestHarness(options = {}) {
  const preset = { constraint: '2x', format: 'PNG', suffix: '@2x', colorProfile: 'sRGB', ignoreOverlappingLayers: true,
    rawConstraint: { type: 'CONTENT_SCALE', value: 2, privateAlias: 'kept' }, contentsOnly: true,
    useAbsoluteBounds: false, useBicubicSampler: true, privatePreset: { kept: [1, 2] } };
  const document = { id: 'rect', pageId: 'page', type: 'RECTANGLE', name: 'Rect', width: 100, height: 60,
    fills: [{ type: 'SOLID', color: '#336699' }], exportSettings: [preset, { format: 'JPG', suffix: '-other', privateRow: { same: true } }] };
  const local = { localObjectId: 'local', id: 'local', pageId: 'page', kind: 'rectangle', name: 'Local', width: 40, height: 30,
    privateLocal: { kept: true }, exportSettings: structuredClone(document.exportSettings) };
  const page = { id: 'page', type: 'CANVAS', name: 'Page', exportSettings: [structuredClone(preset)], privatePage: ['retained'] };
  const documents = options.documents || [document], locals = options.locals || [local], canonicalPage = options.page || page;
  const scope = { editable: true, ids: options.selectedIds || [documents[0]?.id].filter(Boolean), locked: false }, events = [], errors = [], versions = new Map(), identities = new WeakMap();let identity = 0;
  const store = createInspectorExportStore(error => errors.push(error));
  const env = { createInspectorExportReactAdapter, inspectorExportSettingSignature, restoreInspectorExportSettings, planInspectorRecords, installInspectorExportRecords,
    buildExportSelectionModel, inspectorNumericArrowAdjustment, resolveExportSettingsOwner, utils,
    EXPORT_CONSTRAINT_OPTIONS, EXPORT_FORMAT_OPTIONS, EXPORT_COLOR_PROFILE_OPTIONS, EXPORT_RESAMPLING_OPTIONS,
    nativeInspectorExport: null, inspectorExportReady: true, inspectorExportAttached: true, inspectorExportEpoch: 0,
    inspectorExportWriting: 0, inspectorExportCancelPending: false, inspectorExportCancelQueued: false,
    inspectorAppearanceEpoch: 0, inspectorPositionEpoch: 0, inspectorPositionRollbackDepth: 0, inspectorRecordBatchDepth: 0, pageSwitchSettleToken: 0,
    prototypePlayerSurface: false, documentContentRevision: 0, versionHistory: { open: false },
    state: { pageId: canonicalPage.id, selectedId: scope.ids[0] || '', selectedLayerTreeIds: scope.ids.slice(), activeTool: 'move', activeToolbarMode: 'design',
      activeMoveTool: 'move', localObjects: locals }, viewerContext: { documentId: 'doc', me: { id: 'actor' } },
    data: { pages: [canonicalPage] }, pageById: new Map([[canonicalPage.id, canonicalPage]]), nodeById: new Map(documents.map(record => [record.id, record])),
    localHistory: { undo: [], redo: ['retained-redo'], applying: false, suppressRecordDepth: 0 }, CONST: { LOCAL_HISTORY_LIMIT: 20 },
    localObjectForId: id => env.state.localObjects.find(record => record.id === id),
    viewerSessionAllowsMutation: () => scope.editable, fileHeaderContextKey: () => 'doc:manifest:branch',
    inspectorUiValue: () => ({ tab: 'design' }), currentPage: () => env.pageById.get(env.state.pageId),
    contextMenuIdentity(record) { if (!record || typeof record !== 'object') return 0;
      if (!identities.has(record)) identities.set(record, ++identity);return identities.get(record); },
    readInspectorPositionTarget(owner, id) { return { record: owner === 'local' ? env.localObjectForId(id) : env.nodeById.get(id), version: versions.get(`${owner}:${id}`) || 0 }; },
    selectedInspectorSelectionModel() {
      const entries = scope.ids.map(id => { const isLocal = !!env.localObjectForId(id), record = isLocal ? env.localObjectForId(id) : env.nodeById.get(id);
        return { sourceId: id, owner: isLocal ? 'local' : 'document', locked: scope.locked,
          inspectorNode: isLocal ? { ...record, type: record.type || 'RECTANGLE', sourceLocalObjectId: id } : record }; });
      return { entries, isMulti: entries.length > 1 };
    },
    syncNodeRecord(id, record) { env.nodeById.set(id, record);versions.set(`document:${id}`, (versions.get(`document:${id}`) || 0) + 1);return true; },
    normalizeLocalObjectRecord: record => record, documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    withRealtimeNodeMirrorSuppressed: fn => fn(), withLocalHistorySuppressed: fn => fn(),
    createLocalHistorySnapshot: label => ({ label, document: structuredClone([...env.nodeById.values()]), pages: structuredClone(env.data.pages), locals: structuredClone(env.state.localObjects) }),
    persistLocalScene: () => events.push(['persist', store.getState().token, env.nativeInspectorExport.isCurrent(store.getState().token), env.localHistory.undo.length]),
    mirrorPageMutationToRealtime: (id, record) => events.push(['page', id, record, env.nativeInspectorExport.isCurrent(store.getState().token)]),
    mirrorNodeMutationBatchToRealtime: (next, previous) => events.push(['nodes', next, previous, env.nativeInspectorExport.isCurrent(store.getState().token)]),
    publishInspectorSections: () => env.publishInspectorExport(), publishContextMenu: () => events.push(['context', env.nativeInspectorExport.isCurrent(store.getState().token)]),
    parseInspectorNumericValue: parseInspectorNumericExpression,
    runSelectedNodeExport: async node => { events.push(['download', node.id]);return true; },
    buildCurrentFrameExportPayload: node => ({ target: { width: node.width || 100, height: node.height || 60 }, svgMarkup: '<svg xmlns="http://www.w3.org/2000/svg" />' }),
    closeActiveDesignFlyouts: () => {},
    window: { innerWidth: 1440, innerHeight: 1000, FigmaViewerComments: { service: { getScopeEpoch: () => 0 } },
      FigmigEditorUI: { connectInspectorExport: engine => store.getState().connect(engine), publishInspectorExport: () => store.getState().publish(),
        cancelInspectorExportInteractions: () => store.getState().cancelInteractions() } },
  };
  Object.assign(env, options.ports || {});
  installInspectorEffectsHarness(env);
  const names = ['normalizeExportSetting', 'createDefaultExportSetting', 'selectedNodeExportSettings', 'exportSettingsOwnerForSource',
    'designExportOwnerNode', 'nodeSupportsExportSettings', 'getInspectorExportContext', 'withInspectorExportWrite', 'cancelInspectorExportBeforeTransition',
    'publishInspectorExport', 'prepareInspectorRecordPlan', 'installInspectorRecordPlan', 'createNativeInspectorExport', 'designExportScaleFactor'];
  const runtime = new Function('env', `with(env) { ${names.map(name => viewerFunctionSource(source, name)).join('\n')}
    return {${names.join(',')}}; }`)(env);Object.assign(env, runtime);
  const sessions = options.sessions || createInspectorSessionCoordinator();
  sessions.register('export-ui', { interactionId: () => env.nativeInspectorExport?.interaction(), writing: () => env.inspectorExportWriting > 0,
    requestCancel: () => { env.inspectorExportCancelPending = true; }, cancel: env.cancelInspectorExportBeforeTransition });
  env.prepareInspectorSessionMutation = metadata => sessions.beforeMutation(metadata);
  env.createNativeInspectorExport();
  return { env, scope, store, events, errors, sessions, preset, document: documents[0], local: locals[0], page: canonicalPage, token: store.getState().token };
}

export function renderInspectorExportHost(store) {
  // SSR reads getInitialState; expose the captured native projection, rather
  // than the pre-connect empty state that the vanilla store constructed with.
  const serverStore={...store,getInitialState:store.getState};
  return exportReactApi.renderToStaticMarkup(exportReactApi.createElement(exportReactApi.InspectorExportHost, {store:serverStore}));
}
export function renderInspectorExportMenus(store, menu) {
  const state=store.getState();return exportReactApi.renderToStaticMarkup(exportReactApi.createElement(exportReactApi.InspectorExportMenus,{store,token:state.token,snapshot:state.snapshot,menu,advancedStyle:{},choiceStyle:{},advancedRef:{current:null},choiceRef:{current:null},open:()=>{},close:()=>{},choose:()=>{}}));
}
export function renderInspectorExportNode(node) {
  const h=createInspectorExportNativeTestHarness({documents:[{pageId:'page',type:'RECTANGLE',width:100,height:60,...node}],locals:[],selectedIds:[node.id]});
  return renderInspectorExportHost(h.store);
}
