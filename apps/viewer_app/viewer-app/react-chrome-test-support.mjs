import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { actions, fixture, inline, props } from './player-fixture.mjs';
import { createSelectionHeaderPresentation } from './selection-header-presentation.js';
import { createSelectionHeaderNativeAdapter } from './selection-header-native-adapter.js';

const { outputFiles } = await build({
  stdin: { resolveDir: fileURLToPath(new URL('../', import.meta.url)), contents: `
    export { createElement } from 'react';
    export { renderToStaticMarkup } from 'react-dom/server';
    export { PrototypeInlinePreview } from './src/components/organisms/PrototypeInlinePreview';
    export { PrototypePlayerChrome } from './src/components/organisms/PrototypePlayerChrome';
    export { SelectionHeaderHost, InspectorMaskHost } from './src/components/organisms/SelectionHeaderHost';
    export { selectionHeaderStore } from './src/features/selection-header/store';
  ` },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  // The server renderer has no portal target. Inline only the menu subtree
  // so its actual controls can be checked without a browser or DOM.
  plugins: [{ name: 'inline-header-portal', setup(builder) {
    builder.onResolve({ filter: /^react-dom$/ }, args => /\/SelectionHeaderHost\.tsx$/.test(args.importer)
      ? { path: 'portal', namespace: 'inline-header' } : null);
    builder.onLoad({ filter: /.*/, namespace: 'inline-header' }, () => ({
      loader: 'js', contents: 'export const createPortal = children => children;',
    }));
  } }],
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
const ui = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const render = (component, properties = {}) => ui.renderToStaticMarkup(ui.createElement(component, properties));

export function renderPlayer(snapshot = {}, changes = {}) {
  return render(ui.PrototypePlayerChrome, props(fixture(snapshot), actions(), changes));
}

export function renderInline(patch = {}) {
  return render(ui.PrototypeInlinePreview, inline(patch));
}

export function headerHarness({ node = {}, scope = {}, ports = {}, commands = {} } = {}) {
  const store = ui.selectionHeaderStore;
  const context = { scopeKey: 'file', selectionKey: 'node', pageId: 'page', available: true,
    headerActive: true, maskActive: false, editable: true, ...scope };
  const projection = createSelectionHeaderPresentation({
    route: () => 'primitive', primitiveFamily: () => 'rectangle', primitiveTitle: () => 'Rectangle',
    primitiveMulti: () => false, multiEdit: () => false, video: () => false, isBoolean: () => false, ...ports,
  });
  const adapter = createSelectionHeaderNativeAdapter({
    context: () => context, read: () => projection.read(node, context), node: () => node, ...commands,
  });
  // SSR should read the connected snapshot instead of the initial disconnected store.
  store.getInitialState = store.getState;
  store.getState().connect(adapter);
  return {
    context, state: store.getState,
    markup: () => render(ui.SelectionHeaderHost, { portal: {} }) + render(ui.InspectorMaskHost),
    disconnect: () => store.getState().disconnect(),
  };
}

export function renderHeader(options) {
  const h = headerHarness(options);
  try { return h.markup(); } finally { h.disconnect(); }
}

// Minimal native read ports for rendering the same control set on each route.
export function renderRouteHeader(route, overrides = {}, scope = {}) {
  return renderHeader({
    scope,
    ports: {
      route: () => route, title: () => 'Layer', menuOpen: () => false,
      variantOwned: () => false, textLink: () => false, textVariable: () => null,
      localPrimitiveTitle: () => 'Rectangle', localVectorTitle: () => 'Vector path',
      mixed: () => ({ count: 2, editing: false }), frameFeatures: () => ({ nested: false, native: false }),
      readySupported: () => false, ready: () => false, vector: () => ({ editing: false, editable: true }),
      kindLabel: () => 'Layer', kindIcon: () => 'move', ...overrides,
    },
  });
}
