import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { parseAst } from 'rolldown/parseAst';
import { chromium } from 'playwright';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

// An isolated, empty browser document supplies real portal/closest/contains
// behavior. No viewer bootstrap, user document, network fixture or mutation
// bridge is installed. The native factory callback and destination functions,
// capture/navigation, typed store/router and React Host are the actual owners.
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
let methods;
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'CallExpression' && node.callee?.name === 'createInspectorPaintDefinitionNavigation') {
    assert.equal(methods, undefined, 'One installed navigation factory');
    methods = Object.fromEntries(node.arguments[0].properties.filter(prop => ['anchorCurrent', 'destinationCurrent'].includes(prop.key?.name))
      .map(prop => [prop.key.name, `({${source.slice(prop.start, prop.end)}}).${prop.key.name}`]));
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
assert.deepEqual(Object.keys(methods).sort(), ['anchorCurrent', 'destinationCurrent']);
const names = ['createNativeColorStyleDefinition', 'openColorStyleEditor'];
const functions = Object.fromEntries(names.map(name => [name, viewerFunctionSource(source, name)]));
const bundle = await build({ stdin: { resolveDir: new URL('../', import.meta.url).pathname, contents: `
export {createElement} from 'react';export {createRoot} from 'react-dom/client';export {flushSync} from 'react-dom';
export {PaintEditorHost} from './src/features/paint-editor/host';
export {createPaintEditorStore} from './src/features/paint-editor/store';
export {createPaintEditorEngineRouter} from './src/features/paint-editor/engine-router';
export {createPaintEditorEngine} from './viewer-app/paint-editor-engine.js';
export {createInspectorPaintDefinitionNavigation} from './viewer-app/inspector-paint-definition-navigation.js';
export {createNativeColorStyleEditor} from './viewer-app/native-color-style-editor.js';
export {colorStylePreviewBackground} from './viewer-app/color-style-editor.js';
export {documentStyleDescription} from './viewer-app/document-style-metadata.js';
export {ColorStyleEditor} from './src/components/organisms/ColorStyleEditor';
export {colorStyleEditorStore} from './src/features/color-style-editor/store';
export * as utils from './core/utils.js';` }, bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'testApi' });

test('installed Style navigation accepts its actual body portal, rejects other owners, and outlives parent closure', async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.FIGMIG_QA_BROWSER_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="editor-paint-editor-root"></div><div id="editor-color-style-editor-root"></div><div id="inspector"></div>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const result = await page.evaluate(({ methods, functions }) => {
      const api = window.testApi, mount = document.getElementById('editor-paint-editor-root');
      const hostStore = api.createPaintEditorStore(), reactRoot = api.createRoot(mount);
      const colorRoot = api.createRoot(document.getElementById('editor-color-style-editor-root'));
      api.flushSync(() => colorRoot.render(api.createElement(api.ColorStyleEditor)));
      api.flushSync(() => reactRoot.render(api.createElement(api.PaintEditorHost, { store: hostStore,
        ports: { returnFocus: () => null } })));
      const host = document.querySelector('[data-editor-paint-host="react"]');
      const make = (parent, attrs) => { const element = document.createElement('div');
        for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);parent.append(element);return element; };
      const main = make(host, { 'data-paint-host-surface': 'main' });
      const picker = make(main, { 'data-paint-editor-root': 'true', class: 'design-color-picker-popover' });
      const anchor = document.createElement('button');picker.append(anchor);
      const topology = { emptyMount: mount.childNodes.length === 0, bodyPortal: host.parentElement === document.body,
        mountedOwner: host.dataset.editorPaintHost, outsideMount: !mount.contains(anchor) };
      const evaluate = (text, env) => Function('env', `with(env){return (${text});}`)(env);
      const scope = { scopeKey: 'file', documentId: 'doc', actorKey: 'actor', pageId: 'page', selectionKey: 'selection',
        routeKey: 'design:design', generation: 1, permissionEpoch: 1, editorEpoch: 1, available: true, editable: true };
      const env = { nativeTextStyleEditor: null, inspectorPageReady: false, document, window, utils: api.utils, state: { pageId: 'page', activeToolbarMode: 'design', activeColorEditor: null },
        prototypePlayerSurface: false, versionHistory: { open: false }, getContext: () => scope, inspectorUiValue: () => ({ tab: 'design' }) };
      const anchorCurrent = evaluate(methods.anchorCurrent, env), destinationCurrent = evaluate(methods.destinationCurrent, env);
      const policy = { valid: anchorCurrent(anchor) };
      const stop = make(host, { 'data-paint-host-surface': 'stop' });
      const stopPicker = make(stop, { 'data-paint-editor-root': 'true' });
      policy.stop = anchorCurrent(make(stopPicker, {}));stop.remove();
      const custom = make(host, { 'data-paint-definition-custom-host': 'true' });
      const customMain = make(custom, { 'data-paint-host-surface': 'main' });
      policy.custom = anchorCurrent(make(make(customMain, { 'data-paint-editor-root': 'true' }), {}));custom.remove();
      const foreign = make(document.body, { 'data-paint-editor-root': 'true' });
      policy.foreign = anchorCurrent(make(foreign, {}));foreign.remove();
      const duplicate = make(document.body, { 'data-editor-paint-host': 'react' });
      policy.duplicate = anchorCurrent(anchor);duplicate.remove();
      const otherDocument = document.implementation.createHTMLDocument('other');
      policy.wrongDocument = anchorCurrent(otherDocument.body.appendChild(otherDocument.createElement('button')));
      anchor.remove();policy.disconnected = anchorCurrent(anchor);picker.append(anchor);

      const paint = { type: 'SOLID', color: '#123456', opacity: 1 };
      const node = { id: 'node', type: 'RECTANGLE', pageId: 'page', fills: [paint] };
      const style = { id: 'style', styleType: 'FILL', name: 'Style', fills: [paint] };
      const sources = [{ owner: 'document', id: node.id, record: node, version: 1 },
        { owner: 'style', id: style.id, record: style, version: 1 }];
      const slots = [{ owner: 'document', id: node.id, collection: 'fills', index: 0, exists: true, item: paint, version: 1 }];
      const request = { collection: 'fills', index: 0 }, errors = [], store = api.createPaintEditorStore({ report: error => errors.push(error.stack || String(error)) });
      Object.assign(env, { nodeById: new Map([[node.id, node], [style.id, style]]), nativeColorStyleEditor: null,
        createNativeColorStyleEditor: api.createNativeColorStyleEditor, colorStylePreviewBackground: api.colorStylePreviewBackground,
        documentStyleDescription: api.documentStyleDescription, shortType: String, fileHeaderContextKey: () => scope.scopeKey,
        currentPage: () => ({ id: scope.pageId }), contextMenuIdentity: () => scope.generation, viewerSessionAllowsMutation: () => scope.editable,
        el: { inspectorBody: document.getElementById('inspector') }, assetPreviewUrlForPaint: () => '',
        paintDisplayColor: paint => paint.color, paintCssColorWithOpacity: paint => paint.color, colorHexToken: color => color.slice(1),
        syncEndpointMenuInitialScroll() {}, selectedNode: () => null,
        selectedLocalInspectorTarget: () => null, designFramePresetToolPanelIsActive: () => false, designPencilToolPanelIsActive: () => false });
      for (const [name, text] of Object.entries(functions)) env[name] = evaluate(text, env);
      window.FigmigEditorUI = { publishPaintEditor: () => store.getState().publish(),
        connectColorStyleEditor: engine => api.flushSync(() => api.colorStyleEditorStore.getState().connect(engine)),
        publishColorStyleEditor: () => api.flushSync(() => api.colorStyleEditorStore.getState().publish()),
        disconnectColorStyleEditor: () => api.flushSync(() => api.colorStyleEditorStore.getState().disconnect()) };
      env.createNativeColorStyleDefinition();
      const navigation = api.createInspectorPaintDefinitionNavigation({
        transfer: () => ({ targets: [{ owner: 'document', id: node.id }], primary: { owner: 'document', id: node.id },
          dependencies: [], catalog: { styles: [sources[1]], variables: [], collections: [] } }),
        contextCurrent: value => Object.keys(scope).every(key => scope[key] === value[key]),
        readSource: (owner, id) => sources.find(row => row.owner === owner && row.id === id),
        readSlot: () => slots[0], readDependency: () => null,
        readCatalog: () => ({ styles: [style], variables: [], collections: [] }), canInspectSource: () => true, canNavigate: () => true,
        captureAnchor: (_snapshot, _target, _command, protocol) => protocol.anchor, anchorCurrent, destinationCurrent,
        openVariable: () => { throw Error('Not a variable route'); }, openStyle: env.openColorStyleEditor,
      });
      const forbidden = () => { throw Error('Navigation must not mutate records/history'); };
      const engine = api.createPaintEditorEngine({ capture: { getContext: () => scope, resolveTarget: () => ({ sources, slots }),
        readSource: (owner, id) => sources.find(row => row.owner === owner && row.id === id), readSlot: () => slots[0],
        cloneRecord: (_owner, record) => structuredClone(record), canUse: () => true },
      navigation, commands: { 'edit-definition': navigation.stage }, values: { value: forbidden, command: forbidden },
      project: () => ({ target: { collection: 'fills', sourceIndex: 0 }, metrics: { width: 240, height: 400 } }),
      readUi: () => store.getState().ui, planRecords: forbidden, planAuxiliary: forbidden, install: forbidden,
      begin: forbidden, finish: forbidden, releaseGesture: forbidden, publish: () => store.getState().publish(),
      report: error => errors.push(error.stack || String(error)) });
      const router = api.createPaintEditorEngineRouter();router.register(['fills'], engine);store.getState().connect(router.engine);
      const opened = store.getState().open(request), before = JSON.stringify([node, style]);
      const accepted = store.getState().execute({ kind: 'edit-definition', entryType: 'style', id: style.id }, anchor);
      const destination = !!document.querySelector('[data-paint-nested-local-style]');
      const parentClosed = store.getState().editorToken === null, currentDestination = env.nativeColorStyleEditor.current();
      picker.remove();scope.editorEpoch++;scope.selectionKey = 'next selection';env.nativeColorStyleEditor.reconcile();
      const afterParentRemoval = !!document.querySelector('[data-paint-nested-local-style]');
      scope.generation++;env.nativeColorStyleEditor.reconcile();scope.generation--;env.nativeColorStyleEditor.reconcile();
      const afterPageAba = !!document.querySelector('[data-paint-nested-local-style]');
      const recordsUnchanged = JSON.stringify([node, style]) === before;
      env.nativeColorStyleEditor.dispose();api.flushSync(() => { colorRoot.unmount();reactRoot.unmount(); });
      return { topology, policy, opened, accepted, destination, parentClosed, currentDestination,
        afterParentRemoval, afterPageAba, recordsUnchanged, errors };
    }, { methods, functions });
    assert.deepEqual(result.topology, { emptyMount: true, bodyPortal: true, mountedOwner: 'react', outsideMount: true });
    assert.deepEqual(result.policy, { valid: true, stop: false, custom: false, foreign: false, duplicate: false, wrongDocument: false, disconnected: false });
    assert.equal(result.opened, true);assert.deepEqual(result.errors, []);
    assert.equal(result.accepted, true, JSON.stringify(result));assert.equal(result.destination, true);
    assert.equal(result.parentClosed, true);assert.equal(result.currentDestination, true);
    assert.equal(result.afterParentRemoval, true);assert.equal(result.afterPageAba, false);assert.equal(result.recordsUnchanged, true);
  } finally { await browser.close(); }
});
