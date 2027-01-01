import {layerRow,renderLayerControls} from './layers-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';
import { computeAutoLayoutReflow } from './auto-layout-reflow-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(await readFile(new URL(
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));
const videosManifest = JSON.parse(await readFile(new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
), 'utf8'));
const iosNodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));
const videosNodeById = new Map(videosManifest.nodes.map((node) => [node.id, node]));

function sourceBetween(startText, endText) {
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

test('real iOS and Videos records preserve direct versus inherited lock and instance visibility overrides', () => {
  const iosVisibilityLock = createVisibilityLockUtils({
    getNodeById: (nodeId) => iosNodeById.get(nodeId) || null,
  });
  const lockedParent = iosNodeById.get('40:2524');
  const inheritedChild = iosNodeById.get('40:2525');
  const instance = iosNodeById.get('5:46');
  const videosLocalSource = videosNodeById.get('438:1985');

  assert.deepEqual({
    parentName: lockedParent?.name,
    parentLocked: lockedParent?.locked,
    childName: inheritedChild?.name,
    childLocked: inheritedChild?.locked,
  }, {
    parentName: 'Left Handle',
    parentLocked: true,
    childName: 'Handle / Left',
    childLocked: false,
  });
  assert.deepEqual(iosVisibilityLock.nodeLockState(inheritedChild), {
    directLocked: false,
    inheritedLocked: true,
    effectiveLocked: true,
    lockedAncestorId: '40:2524',
  });
  assert.deepEqual(
    instance?.instanceOverrides
      ?.filter((entry) => entry?.visible === false)
      .map((entry) => entry.pathKey),
    ['5:21', '5:23'],
  );
  assert.deepEqual({
    id: videosLocalSource?.id,
    name: videosLocalSource?.name,
    type: videosLocalSource?.type,
    visible: videosLocalSource?.visible,
    locked: videosLocalSource?.locked,
  }, {
    id: '438:1985',
    name: 'Ellipse 8',
    type: 'ELLIPSE',
    visible: true,
    locked: false,
  });
});

test('hiding a real iOS Auto Layout child removes it from the vertical flow', () => {
  const parentId = '8:888';
  const childIds = [
    '8:889',
    '8:1941',
    '8:1960',
    '8:1979',
    '8:3127',
    '8:3135',
    '8:3142',
    '8:3591',
  ];
  const records = new Map([
    [parentId, structuredClone(iosNodeById.get(parentId))],
    ...childIds.map((nodeId) => [nodeId, structuredClone(iosNodeById.get(nodeId))]),
  ]);
  records.set('8:1941', {
    ...records.get('8:1941'),
    visible: false,
  });

  const result = computeAutoLayoutReflow({
    rootKey: parentId,
    rootDraft: records.get(parentId),
    getRecord: (nodeId) => records.get(nodeId) || null,
    getChildKeys: (nodeId) => nodeId === parentId ? childIds : [],
    resolveLayout: (record) => record,
    isVisible: (record) => record?.visible !== false,
    includeAncestors: false,
  });

  assert.equal(iosNodeById.get('8:1960').y, 1769);
  assert.equal(result.drafts.has('8:1941'), false);
  assert.equal(result.drafts.get('8:1960')?.y, 1653);
  assert.equal(result.drafts.get('8:3591')?.y, 2233);
  assert.equal(result.drafts.get(parentId)?.height, 960);
});

test('the visibility batch reflows only concrete and local Auto Layout parents before publication', () => {
  const reflow = sourceBetween(
    'function reflowLayerVisibilityAutoLayoutParents(',
    'function toggleLayerTreeVisibilitySelection(',
  );
  const visibility = sourceBetween(
    'function toggleLayerTreeVisibilitySelection(',
    'function toggleLayerTreeLockSelection(',
  );
  const lock = sourceBetween(
    'function toggleLayerTreeLockSelection(',
    'function toggleNodeAutoLayout(',
  );

  assert.match(reflow, /sceneNodeKey\('document', nodeId\)/);
  assert.match(reflow, /sceneNodeKey\('local', objectId\)/);
  assert.match(reflow, /hierarchy\.entry\(targetKey\)\?\.parentKey/);
  assert.match(reflow, /autoLayoutInfo\(parentRecord\)/);
  assert.match(reflow, /parentKeys\.sort\(\(left, right\) => hierarchyDepth\(right\) - hierarchyDepth\(left\)\)/);
  assert.match(reflow, /autoLayoutReflowEntriesForDraft\(cloneNodeRecord\(currentParent\), \{/);
  assert.match(reflow, /rootOwner: parentEntry\.owner/);
  assert.match(reflow, /includeAncestors: true/);
  assert.match(reflow, /applyMixedAutoLayoutEntries\(entries, \{[\s\S]*persistLocalEntries: false/);

  assert.match(visibility, /withLocalHistorySuppressed\(\(\) => \{[\s\S]*setNodeVisibility/);
  assert.match(visibility, /setVirtualLayerVisibility/);
  assert.match(visibility, /setLocalObjectVisibility/);
  assert.match(
    visibility,
    /if \(changed\) \{\s*reflowLayerVisibilityAutoLayoutParents\(concreteIds, localObjectIds\);\s*\}/,
  );
  assert.match(
    visibility,
    /reflowLayerVisibilityAutoLayoutParents[\s\S]*selectLayerBatchMutationTarget[\s\S]*refreshAfterLayerBatchMutation/,
  );
  assert.doesNotMatch(lock, /reflowLayerVisibilityAutoLayoutParents/);
});

test('visibility and lock commands remain one-history, selection-preserving, and no-op safe', () => {
  const visibility = sourceBetween(
    'function toggleLayerTreeVisibilitySelection(',
    'function toggleLayerTreeLockSelection(',
  );
  const lock = sourceBetween(
    'function toggleLayerTreeLockSelection(',
    'function toggleNodeAutoLayout(',
  );
  const refresh = sourceBetween(
    'function refreshAfterLayerBatchMutation(',
    'function reflowLayerVisibilityAutoLayoutParents(',
  );

  assert.match(visibility, /pushLocalHistorySnapshot\('toggle layer visibility', \{ historyDomain: 'layers-visibility' \}\)/);
  assert.match(lock, /pushLocalHistorySnapshot\('toggle layer lock', \{ historyDomain: 'layers-lock' \}\)/);
  for (const owner of [visibility, lock]) {
    assert.match(owner, /const previousSelectionState = captureInspectorSelectionState\(\)/);
    assert.match(owner, /if \(!changed\) \{\s*restoreLocalHistoryCursor\(historyCursor\);\s*return false;/);
    assert.match(owner, /selectLayerBatchMutationTarget\(layerNode, layerTree\)/);
    assert.match(owner, /refreshAfterLayerBatchMutation\(\{\s*previousSelectionState/);
  }
  assert.match(
    refresh,
    /syncSceneMetadata\(\)[\s\S]*clearDerivedNodeCaches\(\)[\s\S]*persistLocalScene\(\)[\s\S]*syncSelectionSurfaces\(\{/,
  );
  assert.match(refresh, /renderSidebar: true/);
  assert.match(refresh, /forceInspector: true/);
  assert.match(refresh, /fullCanvas: true/);
});

test('Canvas context, Layers controls, shortcuts, and accessibility share the batch owners', () => {
  const contextItems = sourceBetween(
    'function layerContextMenuItems(node, options = {})',
    'function layerContextMenuItemsForTreeNode(',
  );
  const contextDispatch = sourceBetween(
    "contextAction === 'toggle-layer-visibility'",
    "contextAction === 'flip-layer-horizontal'",
  );
  const shortcutDispatch = sourceBetween(
    "case 'selection.toggle-visibility':",
    "case 'selection.opacity-0':",
  );
  const shortcutResolver = sourceBetween(
    "if (primary && !event.altKey && event.shiftKey && code === 'KeyH')",
    "if (event.ctrlKey && event.metaKey",
  );
  const layerRows = renderLayerControls(layerRow('virtual',{owner:'virtual',canLock:false}));

  assert.match(contextItems, /action: 'toggle-layer-visibility'[\s\S]*label: 'Show\/Hide'/);
  assert.match(contextItems, /action: 'toggle-layer-lock'[\s\S]*label: 'Lock\/Unlock'/);
  assert.match(contextDispatch, /toggleLayerTreeVisibilitySelection\(id, activeLayerTree\)/);
  assert.match(contextDispatch, /toggleLayerTreeLockSelection\(id, activeLayerTree\)/);
  assert.match(shortcutDispatch, /toggleSelectionVisibilityCommand\(\)/);
  assert.match(shortcutDispatch, /toggleSelectionLockCommand\(\)/);
  assert.match(shortcutResolver, /'selection\.toggle-visibility'/);
  assert.match(shortcutResolver, /'selection\.toggle-lock'/);
  assert.match(layerRows, /aria-label="Toggle layer locking" role="checkbox" aria-checked=/);
  assert.match(layerRows, /aria-label="Toggle layer visibility" role="checkbox" aria-checked="false/);
  assert.match(layerRows, /data-virtual-node-visibility=/);
  assert.match(
    layerRows,
    /title="Toggle layer locking" aria-label="Toggle layer locking" role="checkbox" aria-checked="false" disabled="">/,
  );
});
