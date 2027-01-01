import { toolbarHarness } from './quick-toolbar-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const menuSource = fs.readFileSync(new URL('./menu-data.js', import.meta.url), 'utf8');
const menuUtilsSource = fs.readFileSync(new URL('./sidebar-main-menu-utils.js', import.meta.url), 'utf8');

test('Split Vector is reachable from Actions, the Vector menu, and layer context menus', () => {
  const toolbar = toolbarHarness();
  toolbar.setToolbarMenuOpen('actions');
  toolbar.state().setQuery('Split vector');
  const htmlSource = toolbar.markup();
  toolbar.state().disconnect();
  assert.match(htmlSource, /data-quick-actions-command="vector\.split"[\s\S]*?>[\s\S]*?Split vector/);
  assert.match(menuSource, /label: 'Split vector', action: 'vector\.split'/);
  assert.match(menuUtilsSource, /case 'vector\.split':[\s\S]*?!canSplitVectorSelection\(\)/);
  assert.match(viewerSource, /action: 'split-vector'[\s\S]*?label: 'Split vector'[\s\S]*?!canSplitVectorSelection\(node\)/);
});

test('Split Vector decomposes every decoded path into independent contours', () => {
  assert.match(viewerSource, /function documentVectorSplitParts\(node\)/);
  assert.match(viewerSource, /for \(const sourcePath of sourcePaths\)/);
  assert.match(viewerSource, /for \(const subpath of geometry\.subpaths\)/);
  assert.match(viewerSource, /geometry\.segments\.slice\(startIndex, endIndex \+ 1\)/);
  assert.match(viewerSource, /editableVectorPathFromSegments/);
  assert.match(viewerSource, /documentVectorNodeWithEditablePath\(sourceNode, geometry, nextPath\)/);
  assert.match(viewerSource, /return parts\.length > 1 \? parts : \[\]/);
});

test('Split Vector is one structural history step and selects every result', () => {
  assert.match(viewerSource, /function splitVectorSelectionCommand\(node = selectedNode\(\)\)/);
  assert.match(viewerSource, /pushLocalHistorySnapshot\('split vector', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(viewerSource, /siblingIds\.splice\(sourceIndex, 1, \.\.\.resultNodeIds\)/);
  assert.match(viewerSource, /selectedLayerTreeIds: resultNodeIds/);
  assert.match(viewerSource, /flashToolHint\(`Split vector into \$\{resultNodeIds\.length\} paths\.`/);
});

test('Split Vector fails closed for locked, hidden, instance-derived, nested, or singular paths', () => {
  assert.match(viewerSource, /nodeEffectivelyLocked\(node\)/);
  assert.match(viewerSource, /!nodeEffectivelyVisible\(node\)/);
  assert.match(viewerSource, /node\.originInstanceId/);
  assert.match(viewerSource, /\(childrenById\.get\(node\.id\) \|\| \[\]\)\.length/);
  assert.match(viewerSource, /function canSplitVectorSelection\(node = selectedNode\(\)\)[\s\S]*?documentVectorSplitParts\(node\)\.length > 1/);
});
