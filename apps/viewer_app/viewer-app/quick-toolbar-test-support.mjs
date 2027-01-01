import { createOpacityShortcut } from './selection-shortcut-utils.js';
import { createDuplicatePlacement } from './document-duplicate-placement.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createQuickToolbarReactAdapter } from './quick-toolbar-react-adapter.js';
import { quickActionsToggleShortcutFromEditableTarget } from './quick-actions-keyboard-utils.js';

const { outputFiles } = await build({
  stdin: { contents: `export * from './src/features/quick-toolbar/store'; export * from './src/features/quick-toolbar/policy'; export * from './src/features/quick-toolbar/catalog'; export * from './src/components/organisms/QuickToolbar'; export * from './src/components/atoms/QuickToolbarIcon'; export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';`, resolveDir: fileURLToPath(new URL('../', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module'; const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
export const react = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
export const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
export function nativeFunction(name) {
  const start = viewerSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} exists`);
  const next = viewerSource.indexOf('\n    function ', start + 24);
  // The global keyboard handler is followed by a variable declaration.
  const end = name === 'handleEditorShortcutKeydown' ? viewerSource.indexOf('\n    let viewportZoomModifierActive', start) : next;
  assert.ok(end > start, `${name} boundary exists`);
  return viewerSource.slice(start, end);
}
export const eventFor = (key, target = {}, modifiers = {}) => ({
  key, target, prevented: false, stopped: false, defaultPrevented: false,
  preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...modifiers,
});

/** Actual store, adapter, renderer and native keyboard ingress. Browser focus is checked separately. */
export function toolbarHarness(value = {}) {
  const store = react.quickToolbarStore;
  store.getState().disconnect();
  // React's server renderer asks for the server snapshot; expose the current tested publication.
  store.getInitialState = store.getState;
  const scope = { scopeKey: 'fixture:actor:document', pageId: 'page', ownerKey: 'selection', available: true };
  let presentation = { activeTool: 'move', mode: 'design', ...value };
  const calls = [], state = () => store.getState();
  const adapter = createQuickToolbarReactAdapter({
    getContext: () => scope, getPresentation: () => presentation, validateCommand: () => true,
    executeCommand(command) { calls.push(command); return true; }, beginCropDrag: () => true, importFiles() {},
    editorUi: {
      connectQuickToolbar: engine => state().connect(engine), publishQuickToolbar: () => state().publish(),
      openQuickToolbarMenu: (...args) => state().openMenu(...args), closeQuickToolbarMenus: options => state().closeMenus(options),
      readQuickToolbarMenus: () => state().readMenus(), publishQuickToolbarCropZoom: input => state().publishCropZoom(input),
    },
  });
  const search = { editable: true, closest: selector => selector === '[data-toolbar-menu="actions"]' ? {} : null };
  const input = { editable: true, closest: () => null };
  const deps = {
    opacityShortcut: createOpacityShortcut(), duplicatePlacement: createDuplicatePlacement(),
    state: {}, toolbarUi: adapter, isVectorEditToolbarMode: () => false,
    readKeyboardShortcutFeedbackEvent: () => null,
    quickActionsToggleShortcutFromEditableTarget, viewerShortcutEditableTarget: target => target?.editable === true,
    shortcutCommandForKeydown: event => (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k' ? 'toolbar.actions' : '',
  };
  const ingress = new Function('deps', `
    const { opacityShortcut, duplicatePlacement } = deps;
    const {state,toolbarUi,isVectorEditToolbarMode,readKeyboardShortcutFeedbackEvent,quickActionsToggleShortcutFromEditableTarget,viewerShortcutEditableTarget,shortcutCommandForKeydown}=deps;
    let documentNudgeShortcutBurst=null,localTextShortcutBurst=null,localDuplicateShortcutBurst=null;
    const finishLocalTextShortcutBurst=()=>false,finishLocalDuplicateShortcutBurst=()=>false,finishDocumentNudgeShortcutBurst=()=>false;
    const cancelLocalTextShortcutBurst=()=>false,cancelLocalDuplicateShortcutBurst=()=>false,cancelDocumentNudgeShortcutBurst=()=>false;
    const LOCAL_TEXT_REPEAT_SHORTCUT_COMMANDS=new Set();
    ${nativeFunction('setToolbarMenuOpen')}
    ${nativeFunction('handleEditorShortcutKeydown')}
    function runEditorShortcutCommand(id){if(id!=='toolbar.actions')return false;setToolbarMenuOpen('actions');return true;}
    return {setToolbarMenuOpen,handleEditorShortcutKeydown};
  `)(deps);
  const rows = () => react.visibleQuickActions(state().query, state().category);
  const markup = () => react.renderToStaticMarkup(react.createElement(react.QuickToolbar));
  const keys = (key, kind = 'search', id = '', extra = {}) => {
    const event = eventFor(key, {}, extra), pending = [];
    react.handleToolbarActionsKeydown(event, { kind, id }, {
      activeId: state().activeAction, close: restore => state().closeMenus({ restore }),
      category: category => state().setCategory(category, true), move: (key, fromSearch) => state().moveAction(key, fromSearch),
      activate: id => { const item = react.QUICK_ACTIONS.find(item => item.id === id); if (item) pending.push(state().dispatch({ kind: item.plugin ? 'plugin' : 'action', id, modifiers: react.toolbarModifiers(event) })); },
    });
    return { event, done: () => Promise.all(pending) };
  };
  return { state, scope, calls, adapter, search, input, rows, markup, keys, ...ingress,
    update(value) { presentation = { ...presentation, ...value }; adapter.publish(); },
  };
}
