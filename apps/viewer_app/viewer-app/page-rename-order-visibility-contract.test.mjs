import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf(`function ${nextName}`, start + name.length);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('page rename keeps Figma commit, cancel, blur, and duplicate-name semantics', () => {
  const rename = functionSource('renamePageCommand', 'cloneNodeBranchToPage');
  const row = fs.readFileSync(new URL('../src/components/molecules/SidebarPageRow.tsx', import.meta.url), 'utf8');
  const ui = fs.readFileSync(new URL('../src/features/sidebar/store.ts', import.meta.url), 'utf8');
  assert.match(rename, /const cleanName = String\(nextName \|\| ''\)\.trim\(\)/);
  assert.match(rename, /if \(!cleanName \|\| cleanName === page\.name\) \{\s*return false/);
  assert.doesNotMatch(rename, /some\(|find\(|duplicate|unique/i);
  assert.match(rename, /pushLocalHistorySnapshot\('rename page'\)/);
  assert.match(ui, /commitRename\(\{ focusPage = false, session \} = \{\}\)/);
  assert.match(ui, /set\(\{ rename: null,[\s\S]*type: 'rename-page'/);
  assert.match(row, /event\.key === 'Enter'[\s\S]*commitRename\(/);
  assert.match(row, /event\.key === 'Escape'[\s\S]*cancelRename\(/);
  assert.match(row, /onBlur=\{\(\) => store\.getState\(\)\.commitRename\(\{ session: rename\.session \}\)/);
  assert.doesNotMatch(viewerSource, /function commitPageRenameInput|function cancelPageRenameInput|state\.renamingPageId/);

});

test('page rows expose the same supported menu surface and no hidden-page toggle', () => {
  const menu = fs.readFileSync(new URL('../src/components/organisms/SidebarPageContextMenu.tsx', import.meta.url), 'utf8');
  const rows = fs.readFileSync(new URL('../src/components/organisms/SidebarPages.tsx', import.meta.url), 'utf8');
  assert.match(menu, /Copy link to page/); assert.match(menu, /Rename page/);
  assert.match(menu, /Duplicate page/); assert.match(menu, /Delete page/);
  assert.doesNotMatch(menu, /hide-page|toggle-page-visibility/);
  assert.match(viewerSource, /sidebarPagePresentation = Object\.freeze\(userVisiblePages\(\)\.map/);
  assert.doesNotMatch(rows, /draggable/);

});

test('hidden pages cannot become active through history or persisted reload', () => {
  const restore = functionSource('restoreLocalHistorySnapshot', 'undoLocalHistory');
  const applyPersisted = functionSource('applyPersistedPageState', 'buildPersistenceKey');
  const applyLocation = functionSource('applyViewerLocationState', 'setFileName');

  assert.match(
    restore,
    /pageById\.has\(snapshot\.pageId\)\s*&& isUserVisiblePage\(pageById\.get\(snapshot\.pageId\)\)/,
  );
  assert.match(
    restore,
    /restoredSelectedNode\?\.pageId === state\.pageId\s*\|\| restoredSelectedPage\?\.id === state\.pageId/,
  );
  assert.match(
    applyPersisted,
    /pageById\.has\(pageState\.currentPageId\)\s*&& isUserVisiblePage\(pageById\.get\(pageState\.currentPageId\)\)/,
  );
  assert.match(
    applyPersisted,
    /persistedCurrentPage \|\| activePage \|\| userVisiblePages\(\)\[0\] \|\| null/,
  );
  assert.match(
    applyLocation,
    /nextPageId[\s\S]*pageById\.has\(nextPageId\)[\s\S]*!isUserVisiblePage\(pageById\.get\(nextPageId\)\)[\s\S]*syncViewerLocationFromCurrentSelection\(\)/,
  );
});

test('local page insertion anchors survive local-scene persistence and reload', () => {
  const build = functionSource('buildPersistedPageState', 'buildTrackedPersistedDocumentState');
  const apply = functionSource('applyPersistedPageState', 'buildPersistenceKey');

  assert.match(
    build,
    /insertAfterPageId: typeof page\.insertAfterPageId === 'string'\s*\? page\.insertAfterPageId/,
  );
  assert.match(
    apply,
    /insertAfterPageId: typeof pageRecord\.insertAfterPageId === 'string'\s*\? pageRecord\.insertAfterPageId\s*: sourcePage\.insertAfterPageId/,
  );
  assert.match(
    build,
    /sort_index: typeof page\.sort_index === 'number' && Number\.isFinite\(page\.sort_index\)/,
  );
  assert.match(
    apply,
    /sort_index: typeof pageRecord\.sort_index === 'number' && Number\.isFinite\(pageRecord\.sort_index\)/,
  );
});
