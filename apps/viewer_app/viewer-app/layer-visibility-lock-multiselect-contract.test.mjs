import {layerRow,renderLayerControls,renderLayersRows} from './layers-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

function sourceBetween(startText, endText) {
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

test('direct and inherited hidden and locked rows keep their matching glyph persistent', () => {
  for (const suffix of ['direct', 'inherited']) {
    const row = renderLayersRows([layerRow('a', {
      visibility: 'hidden-' + suffix, lock: 'locked-' + suffix,
      directlyLocked: suffix === 'direct', directlyHidden: suffix === 'direct',
    })]);
    assert.ok(row.includes('layer-row--hidden-' + suffix));
    assert.ok(row.includes('layer-row--locked-' + suffix));
  }

  assert.match(
    viewerCss,
    /\.layer-row\.layer-row--hidden-direct \.layer-row-control--visibility,[\s\S]*?\.layer-row\.layer-row--locked-direct \.layer-row-control--lock,[\s\S]*?\.layer-row\.layer-row--hidden-inherited \.layer-row-control--visibility,[\s\S]*?\.layer-row\.layer-row--locked-inherited \.layer-row-control--lock\s*\{[\s\S]*?opacity:\s*1;[\s\S]*?visibility:\s*visible;/,
  );

  const inherited = renderLayerControls(layerRow('a',{visibility:'hidden-inherited',lock:'locked-inherited'}));
  const direct = renderLayerControls(layerRow('a',{visibility:'hidden-direct',lock:'locked-direct',directlyHidden:true,directlyLocked:true}));
  assert.notEqual(inherited,direct);
  assert.match(inherited,/aria-checked="false"/);
  assert.match(direct,/aria-checked="true"/);

});

test('Layers rows and lock/visibility controls publish exact selection and checkbox state', () => {
  const child = renderLayersRows([layerRow('child', { depth: 2 })]);
  assert.match(child, /role="row" aria-level="2" aria-selected="false"/);
  const html=renderLayersRows([layerRow('a',{directlyLocked:true,directlyHidden:true})],{primaryId:'a',directIds:['a'],paintedIds:['a'],ancestorIds:[]});
  assert.match(html,/role="row" aria-level="0" aria-selected="true"/);
  assert.match(html,/aria-label="Toggle layer locking" role="checkbox" aria-checked="true"/);
  assert.match(html,/aria-label="Toggle layer visibility" role="checkbox" aria-checked="true"/);

});

test('a Layers visibility or lock action applies to the selected batch only when its clicked row is selected', () => {
  const selectedTargets = sourceBetween(
    'function selectedLayerTreeIdsForAction(',
    'function selectLayerBatchMutationTarget(',
  );
  const visibility = sourceBetween(
    'function toggleLayerTreeVisibilitySelection(',
    'function toggleLayerTreeLockSelection(',
  );
  const lock = sourceBetween(
    'function toggleLayerTreeLockSelection(',
    'function toggleNodeAutoLayout(',
  );
  assert.match(selectedTargets, /selectedIds\.includes\(clickedLayerNodeId\)[\s\S]*return selectedIds\.filter/);
  assert.match(selectedTargets, /return clickedLayerNodeId[\s\S]*\? \[clickedLayerNodeId\] : \[\]/);
  assert.match(visibility, /const targetVisible = layerNode\.visible === false/);
  assert.match(visibility, /const layerNodeIds = selectedLayerTreeIdsForAction\(clickedLayerNodeId, layerTree\)/);
  assert.match(lock, /const targetLocked = !layerNode\.locked/);
  assert.match(lock, /const layerNodeIds = selectedLayerTreeIdsForAction\(clickedLayerNodeId, layerTree\)/);
});

test('Layers visibility and lock mutations return focus to the canvas application after rerendering', () => {
  const visibility = sourceBetween(
    'function toggleLayerTreeVisibilitySelection(',
    'function toggleLayerTreeLockSelection(',
  );
  const lock = sourceBetween(
    'function toggleLayerTreeLockSelection(',
    'function toggleNodeAutoLayout(',
  );

  for (const mutation of [visibility, lock]) {
    assert.match(mutation, /refreshAfterLayerBatchMutation\(\{/);
    assert.match(mutation, /window\.requestAnimationFrame\(\(\) => focusCanvasApplicationTarget\(\)\);[\s\S]*return true;/);
  }
});
