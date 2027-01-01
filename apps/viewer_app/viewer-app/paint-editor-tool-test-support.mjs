import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { createInspectorPaintStyleSources } from './inspector-paint-targets.js';
import { createDrawPaintEditorAdapter } from './paint-editor-draw-adapter.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import * as documentRecords from '../core/document-records.js';
import * as variableManager from './variable-manager-model.js';
import * as contrast from './color-contrast-utils.js';
import * as utils from '../core/utils.js';
import { fontWeightForStyle } from './typography-mutation-utils.js';
import { createNodeTypeUtils } from './node-type-utils.js';
import { colorStylePreviewBackground } from './color-style-editor.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const bundle = await build({ entryPoints: [new URL('../src/features/paint-editor/store.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm' });
const { createPaintEditorStore } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
export const solid = color => ({ type: 'SOLID', color, opacity: 1, visible: true });
const target = Object.freeze({ collection: 'drawColor', index: 0 });
const deferred = () => { let resolve;const promise = new Promise(done => { resolve = done; });return { promise, resolve }; };

// Execute actual native functions and the installed Draw factory by default, including backing
// initialization, version allocation and silent auxiliary installation. Explicit
// ports below replace only browser/service/render observations. Missing native
// imports fail loudly rather than becoming generic success stubs.
export function createToolPaintTestHarness({ ready = true, player = false, gradient = false, eyedropper = false, catalog = false, createEngine = null, collection = 'drawColor' } = {}) {
  const page = { id: 'page', backgroundColor: 'rgba(255,255,255,1)', backgroundVisible: true };
  const state = { pageId: page.id, activeToolbarMode: 'illustration', activeDrawTool: 'pen', activeTool: 'pen', activePenTool: 'pen',
    drawColor: '#336699', drawOpacity: 1, drawToolPaints: { pen: solid('#336699'), brush: solid('#AABBCC'), pencil: solid('#8899AA') } };
  const calls = { toolbar: 0, canvas: 0, legacy: 0, publish: 0, reports: [], samples: [] };
  let actorEpoch = 0, permission = true, onPublish = null;
  const api = { ...documentRecords, ...variableManager, ...contrast, utils, fontWeightForStyle, colorStylePreviewBackground,
    paintColorVariableId, paintWithoutColorVariableBinding, createDrawPaintEditorAdapter, createInspectorPaintStyleSources, state,
    prototypePlayerSurface: player, inspectorAppearanceEpoch: 0, pageSwitchSettleToken: 0,
    versionHistory: { open: false }, viewerContext: { me: { id: 'actor' }, documentId: '' },
    currentPage: () => page, pageById: new Map([[page.id, page]]), nodeById: new Map(), nodes: [],
    variables: [], variableCollections: [], variableById: new Map(), variableCollectionById: new Map(),
    variableDefinitionRevision: 0, variableLibraries: [], providerFillStyles: [], providerFillStyleById: new Map(),
    contextMenuIdentities: new WeakMap(), contextMenuIdentitySequence: 0,
    paintAuxiliaryRecordVersions: new WeakMap(), inspectorPositionRecordVersions: new Map(),
    DESIGN_PENCIL_TOOL_NODE_ID: 'design-pencil-tool', DESIGN_SHADER_FILL_PRESETS: [],
    designVariablesPreviewImportedSignature: '', FIGMA_LEGACY_PAGE_BACKGROUND: '#F5F5F5',
    fileHeaderContextKey: () => 'manifest-fixture', styleNodeByRef: new Map(),
    viewerSessionAllowsMutation: () => permission,
    renderQuickToolbar: () => { calls.toolbar++; }, renderCanvas: () => { calls.canvas++; },
    renderDesignFlyouts: () => { calls.legacy++; },
    // Tool preferences must not rediscover a selected document node.
    selectedInspectorSelectionModel: () => { throw new Error('Tool paint rediscovered selection'); },
    sceneDocumentImageHref: () => '', sceneDocumentVideoHref: () => '',
    currentPageColorSwatches: () => [],
    wcagContrastRatio: contrast.contrastRatio,
    window: { FigmaViewerComments: { service: { getScopeEpoch: () => actorEpoch } } },
  };
  const env = new Proxy(api, {
    has: () => true,
    get(object, name) {
      if (name === Symbol.unscopables) return undefined;
      if (Object.hasOwn(object, name)) return object[name];
      if (name in globalThis) return globalThis[name];
      const body = viewerFunctionSource(source, String(name));
      if (!body) throw new Error(`Missing native port ${String(name)}`);
      return object[name] = Function('env', `with(env){return (${body});}`)(env);
    },
  });
  Object.assign(api, createLocalObjectRecordUtils({ state, currentPage: api.currentPage, pageById: api.pageById,
    currentPageBackgroundColor: env.currentPageBackgroundColor, rgbaParts: env.rgbaParts }));
  Object.assign(api, createNodeTypeUtils({ state, nodeById: api.nodeById, childrenById: new Map() }));
  if (catalog) {
    const style = { id: 'private-style', styleType: 'FILL', name: 'Private Blue', fills: [solid('#336699')] };
    api.nodes.push(style);api.nodeById.set(style.id, style);api.styleNodeByRef.set(style.id, style);
    api.variables.push({ id: 'private-color', name: 'Private/Blue', collectionId: 'private-colors', resolvedType: 'COLOR',
      valuesByMode: { default: { type: 'COLOR', color: { r: .2, g: .4, b: .6, a: 1 } } } });
    api.variableCollections.push({ id: 'private-colors', name: 'Private Colors', defaultModeId: 'default', modes: [{ id: 'default', name: 'Default' }] });
    api.variableById.set('private-color', api.variables[0]);api.variableCollectionById.set('private-colors', api.variableCollections[0]);
  }
  if (gradient) state.drawToolPaints.pen = env.defaultPaintForType('GRADIENT_LINEAR', state.drawToolPaints.pen);
  if (eyedropper) api.window.EyeDropper = class { open(options) { const held = deferred();calls.samples.push({ ...held, options });return held.promise; } };
  const store = createPaintEditorStore({ report: error => calls.reports.push(error) });
  const bridge = { isReady: () => ready, readUi: () => store.getState().ui,
    publish() { calls.publish++;store.getState().publish();onPublish?.(); } };
  const engine = createEngine ? createEngine({ api, env, state, calls, bridge, ready, player,
    actorEpoch: () => actorEpoch, permission: () => permission }) : env.createNativeDrawPaintEditor(bridge);
  store.getState().connect(engine);
  return { api, env, state, calls, engine, store, ui: () => store.getState(),
    open: (entrance = { ...target, collection }) => store.getState().open(entrance),
    paint: (index = 0) => collection === 'designPencilStrokes' ? state.designPencilStrokePaints[index] : state.drawToolPaints[state.activeDrawTool],
    edit(control, value) { assert.equal(store.getState().begin(control), true);assert.equal(store.getState().setDraft(value), true);
      return store.getState().finish('enter'); },
    switchTool(tool) { api.inspectorAppearanceEpoch++;state.activeDrawTool = tool;store.getState().publish(); },
    changeActor() { actorEpoch++;store.getState().publish(); },
    permission(value) { permission = value;api.inspectorAppearanceEpoch++;store.getState().publish(); },
    onPublish(callback) { onPublish = callback; },
  };
}
