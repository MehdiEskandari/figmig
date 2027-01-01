import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createInspectorAppearancePresentation } from '../viewer-app/inspector-appearance-presentation.js';

// SSR executes the actual Atomic components and Zustand hooks. Only the portal
// transport is inline: effect-driven focus/position/resource behavior requires
// the existing executed lifecycle and mounted browser tests, not this helper.
const { outputFiles } = await build({
  stdin: {
    contents: "export * from './src/features/inspector-appearance/store';export * from './src/features/inspector-appearance/policy';export * from './src/features/inspector-appearance/menu-position';export * from './src/components/organisms/InspectorAppearanceSection';export * from './src/components/molecules/InspectorAppearanceBody';export * from './src/components/molecules/InspectorAppearanceMenus';export * from './src/components/atoms/InspectorAppearanceField';export * from './src/components/atoms/InspectorAppearanceIcon';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
  plugins: [{ name: 'appearance-test-portal', setup(builder) {
    builder.onResolve({ filter: /^react-dom$/ }, args => args.importer.includes('/node_modules/react-dom/') ? undefined : { path: args.path, namespace: 'appearance-test-portal' });
    builder.onLoad({ filter: /.*/, namespace: 'appearance-test-portal' }, () => ({ contents: 'export const createPortal = children => children;export const flushSync = callback => callback();', loader: 'js' }));
  } }],
});
export const appearanceReactApi = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
export const { createInspectorAppearanceStore, inspectorAppearanceStore } = appearanceReactApi;
export const appearanceTestAnchor = Object.freeze({ left: 1000, right: 1024, top: 420, bottom: 444 });
export const appearanceTestViewport = Object.freeze({ width: 1440, height: 1000, inspectorLeft: 1200 });

export function createAppearanceTestPresentation(overrides = {}) {
  return createInspectorAppearancePresentation({
    nodeById: new Map(), childrenById: new Map(), variableById: new Map(), variableCollectionById: new Map(),
    formatMetric: String, formatPercent: value => `${Math.round(Number(value) * 100)}%`,
    variableDisplayName: variable => variable?.name || variable?.id || 'Variable',
    selectionHasVariantOwner: () => false,
    activeVariableModesForNode: node => new Map((node?.variableModeBySet || []).map(row => [row.setId, row.modeId])),
    inheritedVariableModesForNode: () => new Map(), ...overrides,
  });
}

function render(Component, props, state) {
  const store = inspectorAppearanceStore, before = store.getState(), initial = store.getInitialState;
  store.setState({ ...initial(), scope: { scopeKey: 'test:actor', pageId: 'page', pageRevision: 0, selectionKey: 'shape', available: true, editable: state?.editable !== false }, ...state }, true);
  store.getInitialState = store.getState;
  try { return appearanceReactApi.renderToStaticMarkup(appearanceReactApi.createElement(Component, props)); }
  finally { store.setState(before, true);store.getInitialState = initial; }
}
export function renderAppearanceSnapshot(snapshot, state = {}) {
  return render(appearanceReactApi.InspectorAppearanceSection, { portalHost: { ownerDocument: { defaultView: { innerWidth: 1440, innerHeight: 1000 } } } }, { ...state, snapshot });
}
export function renderAppearanceMenuSnapshot(menu, state = {}, viewport = appearanceTestViewport) {
  const openMenu = menu?.descriptor ? menu : { descriptor: menu?.kind === 'blend' ? { kind: 'blend', source: menu.source } : menu?.kind === 'variable-mode' ? { kind: 'variable-mode', source: menu.source, collectionId: menu.collectionId } : { kind: menu.kind }, snapshot: menu, anchor: appearanceTestAnchor, index: 0 };
  return render(appearanceReactApi.InspectorAppearanceMenu, { menu: openMenu, depth: state.depth || 0, viewport }, { ...state, menus: state.menus || [openMenu] });
}

export function createAppearanceTestHarness(initialNode, { deps = {}, expanded = false, context = {}, route = 'node', engine: extraEngine = {} } = {}) {
  let node = initialNode, nextToken = 0;
  const calls = [], scope = { scopeKey: 'test:actor', pageId: 'page', pageRevision: 0, selectionKey: initialNode?.id || 'shape', available: true, editable: true, ...context };
  const projector = createAppearanceTestPresentation(deps), store = createInspectorAppearanceStore({ report: error => { throw error; } });
  const input = () => ({ active: scope.available, route, node, editable: scope.editable });
  // Command/mutation ports are explicitly observed, not simulated history.
  const engine = {
    context: () => scope, read: ui => projector.read(input(), ui), menu: menu => projector.menu(input(), menu),
    visibilityVariables: () => ({ rows: [], collections: [], sources: [], detachable: false }),
    parse: value => { const text = String(value).trim().replace(/%$/, '');return text && Number.isFinite(Number(text)) ? Number(text) : null; },
    format: (target, value) => ['opacity', 'starRatio', 'smoothing'].includes(target) ? `${value}%` : String(value),
    begin: (target, kind, operation) => { calls.push(['begin', target, kind, operation.isCurrent()]);return String(++nextToken); },
    preview: (token, value, operation) => { calls.push(['preview', token, value, operation.isCurrent()]);return operation.isCurrent(); },
    finish: (token, phase, operation) => { calls.push(['finish', token, phase, operation.isCurrent()]);return operation.isCurrent(); },
    completion: () => null,
    beginBlend: operation => { calls.push(['begin-blend', operation.isCurrent()]);return String(++nextToken); },
    chooseBlend: (token, value, operation) => { calls.push(['choose-blend', token, value, operation.isCurrent()]);return operation.isCurrent(); },
    cancelBlend: (token, operation) => { calls.push(['cancel-blend', token, operation.isCurrent()]);return true; },
    execute: (command, operation) => { calls.push(['command', command, operation.isCurrent()]);return operation.isCurrent(); },
    uiChanged: (ui, operation) => calls.push(['ui', ui, operation.isCurrent()]), ...extraEngine,
  };
  store.getState().connect(engine);
  if (expanded) store.getState().changeUi({ individualCornersOpen: true });
  return { store, get: store.getState, projector, engine, calls, context: scope,
    render: () => renderAppearanceSnapshot(store.getState().snapshot, store.getState()),
    renderMenu: (depth = 0, viewport = appearanceTestViewport) => renderAppearanceMenuSnapshot(store.getState().menus[depth], { ...store.getState(), depth }, viewport),
    setNode(value) { node = value;store.getState().publish(); }, dispose: () => store.getState().disconnect(),
  };
}
