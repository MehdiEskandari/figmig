import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { SIDEBAR_MAIN_SUBMENUS } from './menu-data.js';
import { createSidebarMainMenuUtils } from './sidebar-main-menu-utils.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf(`function ${nextName}`, start + name.length);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('page reorder is one history-owned durable order mutation without a page switch', () => {
  const reorder = functionSource('reorderPageCommand', 'renamePageCommand');

  assert.match(reorder, /viewerSessionAllowsMutation\(\)/);
  assert.match(reorder, /reorderVisiblePagesInDocumentOrder\(\{/);
  assert.match(reorder, /pages: orderedDocumentPagesForMutation\(\)/);
  assert.match(reorder, /visiblePageIds: visiblePages\.map\(\(page\) => page\.id\)/);
  assert.match(reorder, /pushLocalHistorySnapshot\('reorder page'\)/);
  assert.match(reorder, /materializePageMutationOrder\(reordered\.pages\)/);
  assert.match(reorder, /persistLocalScene\(\)/);
  assert.match(reorder, /mirrorAllPagesToRealtime\(\)/);
  assert.match(reorder, /renderSidebar\(\)/);
  assert.doesNotMatch(reorder, /switchToPage|renderCanvas|render\(/);
});

test('page reorder uses pointer capture and a movement threshold, not native HTML drag', () => {
  const pages = fs.readFileSync(new URL('../src/components/organisms/SidebarPages.tsx', import.meta.url), 'utf8');
  const store = fs.readFileSync(new URL('../src/features/sidebar/store.ts', import.meta.url), 'utf8');
  assert.match(pages, /event\.button !== 0/);
  assert.match(pages, /event\.pointerType === 'touch'/);
  assert.match(pages, /button\.setPointerCapture\(event\.pointerId\)/);
  assert.match(store, /Math\.hypot\([^;]*< 4/);
  assert.match(store, /pageReorderTargetIndex\(rows, reorder\.pageId, y\)/);
  assert.match(store, /if \(!reorder\.active \|\| cancel\) return false/);
  assert.match(store, /type: 'reorder-page', pageId: reorder\.pageId, targetIndex: reorder\.targetIndex/);
  for (const event of ['onPointerDown', 'onPointerMove', 'onPointerUp', 'onPointerCancel', 'onLostPointerCapture']) assert.ok(pages.includes(event));
  assert.doesNotMatch(pages, /draggable/);
  assert.doesNotMatch(viewerSource, /function handlePageReorderPointer|el\.pageTabs\.addEventListener/);

});

test('page reorder feedback is transient and stays inside the Pages carrier', () => {
  assert.match(
    viewerCss,
    /\.page-button-row\.is-page-reorder-source\s*\{\s*opacity: 0\.5;/,
  );
  assert.match(
    viewerCss,
    /\.page-button-row\.is-page-reorder-before::before,[\s\S]*\.page-button-row\.is-page-reorder-after::after\s*\{[\s\S]*background: #0d99ff;/,
  );
  assert.match(viewerCss, /body\.is-page-reordering,[\s\S]*cursor: grabbing !important;/);
});

test('page order persists and reloads through complete sort indexes', () => {
  const materialize = functionSource(
    'materializePageMutationOrder',
    'pageMutationSortIndex',
  );
  const build = functionSource(
    'buildPersistedPageState',
    'buildTrackedPersistedDocumentState',
  );
  const apply = functionSource('applyPersistedPageState', 'buildPersistenceKey');

  assert.match(materialize, /page\.sort_index = index/);
  assert.match(materialize, /data\.pages = nextPages/);
  assert.match(build, /orderedDocumentPagesForMutation\(\)\.map\(\(page, sortIndex\) =>/);
  assert.match(build, /sort_index: typeof page\.sort_index === 'number'/);
  assert.match(apply, /sort_index: typeof pageRecord\.sort_index === 'number'/);
});

test('page history restores repaint the Pages carrier when page records or active page change', () => {
  const restore = functionSource('restoreLocalHistorySnapshot', 'undoLocalHistory');

  assert.match(
    restore,
    /const previousHistoryPagesSignature = persistenceSignature\(data\.pages \|\| \[\]\)/,
  );
  assert.match(restore, /const previousHistoryPageId = state\.pageId/);
  assert.match(
    restore,
    /previousHistoryPageId !== state\.pageId[\s\S]*previousHistoryPagesSignature !== persistenceSignature\(data\.pages \|\| \[\]\)[\s\S]*renderSidebar\(\)[\s\S]*else \{[\s\S]*renderSidebarPanel\(\)/,
  );
});

test('Edit menu Undo and Redo share editor history commands and resolve availability dynamically', () => {
  const editItems = SIDEBAR_MAIN_SUBMENUS.edit.items.filter((item) => item !== 'separator');
  const undoItem = editItems.find((item) => item.label === 'Undo');
  const redoItem = editItems.find((item) => item.label === 'Redo');
  assert.equal(undoItem?.action, 'history.undo');
  assert.equal(redoItem?.action, 'history.redo');
  assert.equal(Object.hasOwn(undoItem || {}, 'disabled'), false);
  assert.equal(Object.hasOwn(redoItem || {}, 'disabled'), false);

  let menuEngine;
  createSidebarMainMenuUtils({
    editorUi: { connectMainMenu(engine) { menuEngine = engine; } },
    state: { pageId: 'page-1' },
    el: {},
    escapeHtml: (value) => String(value),
    SIDEBAR_MAIN_SUBMENUS,
    SIDEBAR_MAIN_NESTED_SUBMENUS: {},
    MENU_SUBMENU_CHEVRON_MARKUP: '',
    MENU_CHECK_ICON_MARKUP: '',
    canArrangeSelectionMode: () => false,
    canApplyBooleanOperation: () => false,
    canUndoHistory: () => false,
    canRedoHistory: () => true,
    userVisiblePages: () => [{ id: 'page-1' }],
    selectedNode: () => null,
  });
  const published = menuEngine.snapshot().submenus.edit.items.filter(item => item !== 'separator');
  assert.equal(published.find(item => item.action === 'history.undo').disabled, true);
  assert.equal(published.find(item => item.action === 'history.redo').disabled, false);

  const action = functionSource('runSidebarMainItemAction', 'runEditorShortcutCommand');
  assert.match(action, /case 'history\.undo':[\s\S]*case 'history\.redo':[\s\S]*runEditorShortcutCommand\(action\)/);
});
