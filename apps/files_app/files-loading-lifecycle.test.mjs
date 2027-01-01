import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('./modules/docs/stars.js', import.meta.url), 'utf8');
function element() {
  const classes = new Set(); const attributes = {};
  return { classes, attributes, classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); } }, setAttribute(name, value) { attributes[name] = value; } };
}
test('only the initial load skeletonizes navigation; later tab requests keep the shell stable', () => {
  const filesApp = element(), filesMain = element(), grid = element();
  const ctx = vm.createContext({filesApp, filesMain, grid, filesRouteLoading: true});
  ctx.window = { FigmigFilesReact: { setCollectionLoading(value) { ctx.filesRouteLoading = value; } } };
  vm.runInContext(source.slice(source.indexOf('let filesShellHasLoaded'), source.indexOf('const pageTitleNode')), ctx);
  assert.equal(filesApp.classes.has('is-files-loading'), true);
  assert.equal(filesMain.attributes['aria-busy'], 'true');
  ctx.setFilesRouteLoading(false);
  for (let switchTab = 0; switchTab < 5; switchTab++) {
    ctx.setFilesRouteLoading(true);
    assert.equal(filesApp.classes.has('is-files-loading'), false, 'sidebar remains usable');
    assert.equal(filesMain.classes.has('is-files-loading'), false, 'tabs retain their labels and sizes');
    assert.equal(grid.attributes['aria-busy'], 'true', 'new list still announces loading');
    ctx.setFilesRouteLoading(false);
    assert.equal(grid.attributes['aria-busy'], 'false');
  }
});
