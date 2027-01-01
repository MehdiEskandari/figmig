import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { scaleToolTargetEligible } from './scale-tool-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const videosManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('Videos fixture locks Scale eligibility for locked and Auto Layout document targets', () => {
  const lockedFrame = videosManifest.nodes.find((node) => node.id === '557:1758');
  const autoLayoutFrame = videosManifest.nodes.find((node) => node.id === '897:4058');

  assert.deepEqual({
    id: lockedFrame?.id,
    name: lockedFrame?.name,
    pageId: lockedFrame?.pageId,
    type: lockedFrame?.type,
    locked: lockedFrame?.locked,
    layoutMode: lockedFrame?.layoutMode,
  }, {
    id: '557:1758',
    name: 'Copy',
    pageId: '32:1260',
    type: 'FRAME',
    locked: true,
    layoutMode: 'VERTICAL',
  });
  assert.deepEqual({
    id: autoLayoutFrame?.id,
    name: autoLayoutFrame?.name,
    pageId: autoLayoutFrame?.pageId,
    type: autoLayoutFrame?.type,
    locked: autoLayoutFrame?.locked,
    layoutMode: autoLayoutFrame?.layoutMode,
  }, {
    id: '897:4058',
    name: 'middle content',
    pageId: '32:1260',
    type: 'FRAME',
    locked: false,
    layoutMode: 'HORIZONTAL',
  });

  assert.equal(scaleToolTargetEligible({
    effectivelyVisible: true,
    effectivelyLocked: lockedFrame.locked,
    nestedInInstance: false,
  }), false);
  assert.equal(scaleToolTargetEligible({
    effectivelyVisible: true,
    effectivelyLocked: autoLayoutFrame.locked,
    nestedInInstance: false,
  }), true);
  assert.equal(scaleToolTargetEligible({
    effectivelyVisible: true,
    effectivelyLocked: false,
    nestedInInstance: true,
  }), false);
});

test('Scale session target applies effective lock and instance-boundary guards', () => {
  const eligibility = sourceBetween(
    'function documentNodeNestedInComponentInstance(node)',
    'function beginScaleToolSession(options = {})',
  );

  assert.match(
    eligibility,
    /!isComponentInstanceNode\(node\)[\s\S]*?node\.originInstanceId[\s\S]*?findMatchingAncestor\(node\.parentId, isComponentInstanceNode\)/,
  );
  assert.match(
    eligibility,
    /function documentNodeScaleEligible[\s\S]*?effectivelyVisible: nodeEffectivelyVisible\(node\)[\s\S]*?effectivelyLocked: nodeEffectivelyLocked\(node\)[\s\S]*?nestedInInstance: documentNodeNestedInComponentInstance\(node\)/,
  );
  assert.match(
    eligibility,
    /localObjectEffectivelyLocked\(localObject\)[\s\S]*?return null/,
  );
  assert.match(
    eligibility,
    /selectedDocumentIds\.some\(\(nodeId\) => !documentNodeScaleEligible\(nodeById\.get\(nodeId\)\)\)[\s\S]*?return null/,
  );

  const startNodeResize = sourceBetween(
    'function startNodeResize(handle, event)',
    'function cancelNodeResize(event = null)',
  );
  assert.match(
    startNodeResize,
    /const scaleSession = scaleMode \? ensureScaleToolSession\(\) : null;\s*if \(scaleMode && !scaleSession\) \{\s*return false;/,
  );
});

test('Scale-only tool switch, Escape, and focus loss cancel to the baseline', () => {
  const cancelScale = sourceBetween(
    'function cancelActiveScalePointerInteraction()',
    'function beginScaleToolSession(options = {})',
  );
  assert.match(cancelScale, /state\.localResize\?\.scaleMode === true/);
  assert.match(cancelScale, /stopInteractionEdgeAutoPan\(state\.localResize\.pointerId\)[\s\S]*?cancelLocalResize\(\)/);
  assert.match(cancelScale, /state\.nodeResize\?\.scaleMode === true/);
  assert.match(cancelScale, /stopInteractionEdgeAutoPan\(state\.nodeResize\.pointerId\)[\s\S]*?cancelNodeResize\(\)/);

  const setActiveTool = sourceBetween(
    'function setActiveTool(nextTool, options = {})',
    'function setActiveToolbarGroupItem(groupKey, itemValue, options = {})',
  );
  assert.ok(
    setActiveTool.indexOf('cancelActiveScalePointerInteraction();')
      < setActiveTool.indexOf('state.activeTool = nextTool;'),
  );
  assert.match(
    viewerSource,
    /window\.addEventListener\('blur', \(\) => \{\s*cancelCanvasTransformPointerSessions\(\);[\s\S]*?cancelViewportPanForFocusLoss\(\);[\s\S]*?cancelActiveScalePointerInteraction\(\);/,
  );
  assert.match(
    viewerSource,
    /case 'selection\.clear':[\s\S]*?if \(cancelPrimaryPointerAction\(\)\) \{\s*return true;/,
  );
});

test('no-op local Scale handle release restores history instead of persisting', () => {
  const finishLocalResize = sourceBetween(
    'function finishLocalResize(event)',
    'function pixelSnappedDraftPoint(point, tool, frameTool =',
  );
  assert.match(
    finishLocalResize,
    /if \(resizeState\.scaleMode && !changed\) \{\s*restoreLocalHistoryCursor\(resizeState\.historyCursor\);\s*\} else if \(resizeState\.connectorEndpoint && !changed\)/,
  );
  assert.ok(
    finishLocalResize.indexOf('if (resizeState.scaleMode && !changed)')
      < finishLocalResize.indexOf('persistLocalScene();'),
  );
});
