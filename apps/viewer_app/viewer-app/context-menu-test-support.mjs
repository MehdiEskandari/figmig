import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createEditorContextMenuReactAdapter } from './context-menu-react-adapter.js';

const { outputFiles } = await build({
  stdin: {
    contents: "export {editorContextMenuStore} from './src/features/context-menu/store'; export {contextMenuRovingKey, handleEditorContextMenuKeydown, shouldRestoreContextActionFocus} from './src/features/context-menu/policy'; export {EditorContextMenu} from './src/components/organisms/EditorContextMenu'; export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
const ui = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const { editorContextMenuStore: store, EditorContextMenu, createElement, renderToStaticMarkup } = ui;
export const { contextMenuRovingKey, handleEditorContextMenuKeydown, shouldRestoreContextActionFocus } = ui;

// Native contract suites render the actual React owner through its public adapter.
// No copied menu markup or alternate test renderer is used.
export function renderContextMenuRoot(items, options = {}) {
  const context = { scopeKey: 'native-contract', pageId: 'page', ownerKey: 'node', available: true };
  const adapter = createEditorContextMenuReactAdapter({
    getContext: () => context, resolveChildren: () => [], validateItem: () => true,
    executeItem: () => false, focusCanvas() {},
    editorUi: {
      connectEditorContextMenu: engine => store.getState().connect(engine),
      openEditorContextMenu: request => store.getState().open(request),
      closeEditorContextMenu: value => store.getState().close(value?.restoreFocus === true),
      publishEditorContextMenu: () => store.getState().publish(),
      isEditorContextMenuOpen: () => store.getState().isOpen(),
    },
  });
  try {
    if (!adapter.openContextMenu(20, 30, items, options)) throw new Error('Native menu fixture did not open');
    store.getInitialState = store.getState;
    return renderToStaticMarkup(createElement(EditorContextMenu));
  } finally {
    store.getState().disconnect();
  }
}
