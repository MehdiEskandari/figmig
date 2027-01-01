import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function functionSource(name, nextName) {
  const start = source.indexOf(`    function ${name}(`), end = source.indexOf(`    function ${nextName}(`, start + 1);
  assert.ok(start >= 0 && end > start, `${name} boundary`); return source.slice(start, end);
}
test('native scalar publication reuses page presentation until document chrome actually refreshes', () => {
  let projections = 0, readyReads = 0;
  const pages = [{ id: 'a', name: 'First' }, { id: 'b', name: 'Second' }];
  const context = vm.createContext({
    sidebarPagePresentation: [], sidebarSectionPresentation: { title: 'Layers', count: '2 visible' },
    userVisiblePages: () => { projections++; return pages; }, isFigmaPageDivider: () => false,
    pageReadyDevModeTargetNode: page => { readyReads++; return page.id === 'a' ? { id: 'ready-frame' } : null; },
    fileHeaderContextKey: () => 'actor:file', viewerSessionAllowsMutation: () => true, isMissingFontsOpen: () => false,
    window: { FigmigEditorUI: { isSidebarFindVisible: () => false } }, isDrawModeSidebar: () => false,
    sidebarWidthBounds: () => ({ min: 298, max: 501 }), sidebarPagesHeightBounds: () => ({ min: 0, max: 600 }),
    state: { pageId: 'a', sidebarWidth: 298, sidebarPagesHeight: 180, overlayMode: 'focus' }, CONST: { SIDEBAR_CHROME_WIDTH: 58 },
  });
  vm.runInContext(functionSource('refreshSidebarPagePresentation', 'renderSidebar') + functionSource('getSidebarSnapshot', 'executeSidebarCommand'), context);
  context.refreshSidebarPagePresentation(); const first = context.getSidebarSnapshot();
  assert.equal(projections, 1); assert.equal(readyReads, 2); assert.equal(first.pages[0].readyTargetId, 'ready-frame');
  for (let n = 0; n < 20; n++) { context.state.sidebarWidth++; assert.equal(context.getSidebarSnapshot().pages, first.pages); }
  assert.equal(projections, 1); assert.equal(readyReads, 2);
  pages[0].name = 'Renamed'; context.refreshSidebarPagePresentation(); const renamed = context.getSidebarSnapshot();
  assert.notEqual(renamed.pages, first.pages); assert.equal(renamed.pages[0].name, 'Renamed'); assert.equal(first.pages[0].name, 'First');
});
test('native snapshot and shared publisher do not read or rebuild React-owned presentation', () => {
  const snapshot = functionSource('getSidebarSnapshot', 'executeSidebarCommand');
  assert.doesNotMatch(snapshot, /querySelector|innerHTML|textContent|userVisiblePages|pageReadyDevModeTargetNode/);
  assert.doesNotMatch(source, /el\.pageTabs\.(?:innerHTML|addEventListener)|el\.sidebarSwitcher\.(?:innerHTML|addEventListener)|state\.renamingPageId|state\.sidebarPagesResize/);
  const state = readFileSync(new URL('../state/create-state.js', import.meta.url), 'utf8');
  assert.doesNotMatch(state, /^\s+(?:query|sidebarMode|sidebarTab|sidebarUtilitiesOpen|renamingPageId|sidebarPagesResize):/m);
});
test('Sidebar and Inspector retain numeric geometry ports after their UI and pointer owners migrate', () => {
  const layout = readFileSync(new URL('../core/aside-layout-utils.js', import.meta.url), 'utf8');
  assert.doesNotMatch(layout, /el\.sidebarWidthResizer|el\.sidebarPagesLayersResizer|pageTabs\.style\.(?:height|minHeight|maxHeight)\s*=|sidebarPagesResize|beginAsideResize|reactSidebar/);
  assert.doesNotMatch(layout, /beginInspectorResize|el\.inspectorWidthResizer|state\.asideResize/);
  assert.match(layout, /const inspectorResize = createInspectorResizeController\(/);
  assert.match(layout, /const resizeInspectorLayout = \(value, phase, context\)/);
  assert.match(layout, /const resizeSidebarLayout =/);
  assert.match(layout, /preserveViewportScreenPosition\(beforeRect,[\s\S]*beforeInsets, canvasChromeInsets\(\)\)/);
  assert.match(layout, /onSidebarLayout\(\)/);
});
