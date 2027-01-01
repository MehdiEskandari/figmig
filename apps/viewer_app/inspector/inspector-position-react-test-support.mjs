import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createInspectorPositionPresentation } from '../viewer-app/inspector-position-presentation.js';
import { createInspectorPositionReactAdapter } from '../viewer-app/inspector-position-react-adapter.js';

const { outputFiles } = await build({
  stdin: {
    contents: "export * from './src/features/inspector-position/store';export * from './src/features/inspector-position/policy';export * from './src/components/organisms/InspectorPositionSection';export * from './src/components/molecules/InspectorPositionConstraints';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
const compiled = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const { inspectorPositionStore, InspectorPositionSection, InspectorPositionConstraintPreview, createElement, renderToStaticMarkup } = compiled;
export const { POSITION_CONSTRAINTS, POSITION_MORE, handlePositionMenuKey } = compiled;
export function createPositionTestPresentation(overrides = {}) {
  const nodeById = overrides.nodeById || new Map();
  return createInspectorPositionPresentation({
    positionValues: node => ({ x: node.x ?? 20, y: node.y ?? 13.5, relative: true }),
    rotationValue: node => node.rotation ?? 0,
    parentForInspector: node => nodeById.get(node.parentId) || null,
    childContext: (node, parent) => ({ isAutoLayoutChild: !!parent?.layoutMode, isAbsolute: node.layoutPositioning === 'ABSOLUTE' }),
    canMove: node => !node.locked,
    supportsConstraints: () => true,
    selectionBounds: selection => selection.entries?.length ? { x: 0, y: 0, width: 100, height: 100 } : null,
    autoLayoutInfo: node => node?.layoutMode ? { layoutMode: node.layoutMode } : null,
    nodeById, variantOwner: node => node.kind === 'VARIANT', formatMetric: String, formatDegrees: value => `${value}deg`,
    ...overrides,
  });
}
export function createPositionTestHarness(snapshot, { editable = true, previewOpen = false, menu = null, anchor = { left: 700, right: 724, top: 258, bottom: 282 }, keyboard = false } = {}) {
  const store = inspectorPositionStore, calls = [];
  const scope = { scopeKey: 'private-doc:actor', pageId: 'page', selectionKey: 'selection', available: true, editable };
  let value = snapshot;
  const adapter = createInspectorPositionReactAdapter({
    getContext: () => scope,
    read: () => { calls.push(['read']); return value; },
    format: (property, number) => property === 'rotation' ? `${number}deg` : String(number),
    begin: (property, kind, context) => { calls.push(['begin', property, kind, context]); return `token-${calls.length}`; },
    preview: (token, number, context) => { calls.push(['preview', token, number, context]); return true; },
    finish: (token, phase, context) => calls.push(['finish', token, phase, context]),
    execute: (command, context) => { calls.push(['execute', command, context]); return true; },
    uiChanged: (ui, context) => calls.push(['uiChanged', ui, context]),
    editorUi: {
      connectInspectorPosition: engine => store.getState().connect(engine),
      publishInspectorPosition: () => store.getState().publish(),
      readInspectorPositionUi: () => store.getState().readUi(),
      cancelInspectorPositionInteractions: () => store.getState().cancelInteractions(),
      disconnectInspectorPosition: () => store.getState().disconnect(),
    },
  });
  if (previewOpen) store.getState().togglePreview();
  if (menu) store.getState().openMenu(menu, anchor, keyboard);
  return {
    state: () => store.getState(), calls, scope,
    render() { store.getInitialState = store.getState; return renderToStaticMarkup(createElement(InspectorPositionSection)); },
    setSnapshot(next) { value = next; }, publish: adapter.publish, dispose: adapter.dispose,
  };
}
export function renderPositionSnapshot(snapshot, options) {
  const harness = createPositionTestHarness(snapshot, options);
  try { return harness.render(); } finally { harness.dispose(); }
}
export function renderPositionConstraintPreview(constraints) {
  return renderToStaticMarkup(createElement(InspectorPositionConstraintPreview, constraints));
}
