import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const videosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function manifestNode(manifest, nodeId) {
  const node = manifest.nodes.find((entry) => entry.id === nodeId);
  assert.ok(node, `fixture must retain node ${nodeId}`);
  return node;
}

test('real iOS and Videos records lock regular, rotated, and Auto Layout nudge eligibility', () => {
  assert.equal(iosManifest.meta.file_name, 'iOS 16 UI Kit for Figma (Community)');
  assert.equal(videosManifest.meta.file_name, 'Videos in prototypes playground (Community)');

  const regular = manifestNode(videosManifest, '1307:2022');
  const rotated = manifestNode(videosManifest, '223:1888');
  const flowParent = manifestNode(iosManifest, '5:45');
  const flowChild = manifestNode(iosManifest, '5:16');
  const absoluteParent = manifestNode(iosManifest, '140:5391');
  const absoluteChild = manifestNode(iosManifest, '140:5394');

  assert.deepEqual(
    [regular.name, regular.type, regular.parentId, regular.x, regular.y, regular.rotation],
    ['002', 'INSTANCE', '1307:2011', 15700, 4752, 0],
  );
  assert.deepEqual(
    [
      rotated.name,
      rotated.type,
      rotated.parentId,
      rotated.x,
      rotated.y,
      rotated.rotation,
      rotated.absoluteTransform.m02,
      rotated.absoluteTransform.m12,
    ],
    ['Rectangle 55', 'VECTOR', '223:1885', 2168.87, 425.03, 90, 2168.866944, 425.027588],
  );
  assert.deepEqual(
    [flowParent.name, flowParent.layoutMode, flowChild.name, flowChild.parentId, flowChild.layoutPositioning],
    ['Kit Components', 'VERTICAL', '_Icon', '5:45', undefined],
  );
  assert.deepEqual(
    [
      absoluteParent.name,
      absoluteParent.layoutMode,
      absoluteChild.name,
      absoluteChild.parentId,
      absoluteChild.layoutPositioning,
    ],
    ['Header + Icon', 'HORIZONTAL', '_Icon', '140:5391', 'ABSOLUTE'],
  );
});

test('moving the real Assets section translates every painted descendant without changing child-local geometry', () => {
  const rootId = '1535:2715';
  const nodeById = new Map(videosManifest.nodes.map((node) => [node.id, node]));
  const childIdsByParent = new Map();
  videosManifest.nodes.forEach((node) => {
    if (!node.parentId) return;
    if (!childIdsByParent.has(node.parentId)) childIdsByParent.set(node.parentId, []);
    childIdsByParent.get(node.parentId).push(node.id);
  });
  const branchIds = [];
  const collectBranch = (nodeId) => {
    branchIds.push(nodeId);
    (childIdsByParent.get(nodeId) || []).forEach(collectBranch);
  };
  collectBranch(rootId);

  assert.deepEqual(
    branchIds.map((nodeId) => nodeById.get(nodeId)?.name),
    [
      'Assets',
      'play : pause',
      'Play-Pause=Playing',
      'video',
      'play button',
      'Play-Pause=Paused',
      'video',
      'dark overlay',
      'play button',
    ],
    'the regression fixture must retain the exact section shown in the reported canvas',
  );

  const cloneNodeRecord = (node) => (node ? JSON.parse(JSON.stringify(node)) : node);
  const roundMetric = (value) => (
    typeof value === 'number' && Number.isFinite(value)
      ? Math.round(value * 100) / 100
      : value
  );
  const transformWithTranslatedOrigin = (transform, dx, dy) => (
    !transform || typeof transform !== 'object'
      ? transform
      : {
          ...transform,
          m02: roundMetric((Number(transform.m02) || 0) + dx),
          m12: roundMetric((Number(transform.m12) || 0) + dy),
        }
  );
  const moveNodeRecord = new Function(
    'isFigmaConnectorNode',
    'connectorNodeTranslated',
    'nodeById',
    'roundMetric',
    'transformWithTranslatedOrigin',
    'cloneNodeRecord',
    'normalizedNativeToolGeometryNode',
    `${sourceBetween(
      'function moveNodeRecord(node, dx, dy, options = {})',
      'function normalizedNativeToolGeometryNode(node, options = {})',
    )}\nreturn moveNodeRecord;`,
  )(
    () => false,
    (node) => node,
    nodeById,
    roundMetric,
    transformWithTranslatedOrigin,
    cloneNodeRecord,
    (node) => node,
  );
  const moveNodeBranchSnapshotsWithGroupFits = new Function(
    'moveNodeRecord',
    'cloneNodeRecord',
    'groupAncestorFitEntriesForDraft',
    `${sourceBetween(
      'function moveNodeBranchSnapshots(rootIds, snapshotById, dx, dy)',
      'function immediatePresentationRecordTransition(',
    )}\nreturn moveNodeBranchSnapshotsWithGroupFits;`,
  )(
    moveNodeRecord,
    cloneNodeRecord,
    () => [],
  );

  const snapshots = new Map(branchIds.map((nodeId) => [nodeId, cloneNodeRecord(nodeById.get(nodeId))]));
  const dx = 37;
  const dy = -19;
  const movedById = new Map(
    moveNodeBranchSnapshotsWithGroupFits([rootId], snapshots, dx, dy)
      .map((entry) => [entry.nodeId, entry.node]),
  );

  assert.equal(movedById.size, 9);
  branchIds.forEach((nodeId) => {
    const before = snapshots.get(nodeId);
    const after = movedById.get(nodeId);
    assert.ok(after, `translated branch must retain ${nodeId}`);
    assert.equal(after.x, roundMetric(before.x + dx), `${nodeId} x`);
    assert.equal(after.y, roundMetric(before.y + dy), `${nodeId} y`);
    assert.equal(
      after.absoluteTransform.m02,
      roundMetric(before.absoluteTransform.m02 + dx),
      `${nodeId} absolute m02`,
    );
    assert.equal(
      after.absoluteTransform.m12,
      roundMetric(before.absoluteTransform.m12 + dy),
      `${nodeId} absolute m12`,
    );
    if (nodeId !== rootId) {
      assert.deepEqual(
        after.localTransform,
        before.localTransform,
        `${nodeId} must keep its parent-relative transform`,
      );
    }
  });

  const rootBefore = snapshots.get(rootId);
  const rootAfter = movedById.get(rootId);
  assert.equal(rootAfter.localTransform.m02, roundMetric(rootBefore.localTransform.m02 + dx));
  assert.equal(rootAfter.localTransform.m12, roundMetric(rootBefore.localTransform.m12 + dy));

  const rotatedPlayButtonId = '451:2393';
  assert.equal(snapshots.get(rotatedPlayButtonId).rotation, 90);
  assert.equal(
    movedById.get(rotatedPlayButtonId).absoluteTransform.m02,
    roundMetric(snapshots.get(rotatedPlayButtonId).absoluteTransform.m02 + dx),
  );
  assert.deepEqual(
    movedById.get(rotatedPlayButtonId).localTransform,
    snapshots.get(rotatedPlayButtonId).localTransform,
  );
});

test('Arrow uses small nudge, Shift uses big nudge, and document or local selections enter the route', () => {
  const runner = sourceBetween(
    "case 'selection.nudge-left':",
    "case 'selection.group':",
  );
  const resolver = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function handleEditorShortcutKeydown(event)',
  );

  assert.match(runner, /event\?\.shiftKey \? 10 : 1/);
  assert.equal((runner.match(/event\?\.shiftKey \? 10 : 1/g) || []).length, 4);
  assert.match(
    resolver,
    /noPrimary[\s\S]*?!event\.altKey[\s\S]*?directionalKey[\s\S]*?\(selectedDocumentCommandIds\(\)\.length \|\| selectedLocalCommandIds\(\)\.length\)[\s\S]*?!layerNavigationTarget/,
  );
  assert.match(resolver, /directionalKey === 'ArrowLeft'[\s\S]*selection\.nudge-left/);
  assert.match(resolver, /directionalKey === 'ArrowRight'[\s\S]*selection\.nudge-right/);
  assert.match(resolver, /directionalKey === 'ArrowUp'[\s\S]*selection\.nudge-up/);
  assert.match(resolver, /directionalKey === 'ArrowDown'[\s\S]*selection\.nudge-down/);
});

test('nudge rejects locked, flow-owned, and instance-nested roots while accepting local roots', () => {
  const eligibility = sourceBetween(
    'function documentNudgeSelectionModel()',
    'let documentNudgeShortcutBurst = null',
  );

  assert.match(eligibility, /selectedInspectorSelectionModel\(\)/);
  assert.match(eligibility, /entry\.movable !== true/);
  assert.match(eligibility, /!inspectorSelectionEntryOwnsIndependentPosition\(entry\)/);
  assert.match(eligibility, /entry\.owner === 'document'[\s\S]*?documentNodeNestedInComponentInstance\(entry\.record\)/);
  assert.match(eligibility, /entry\.owner === 'local'/);
});

test('held arrows publish one stable start-update-commit lifecycle and one history record', () => {
  const owner = sourceBetween(
    'let documentNudgeShortcutBurst = null',
    'function groupSelectionCommand()',
  );

  assert.equal((owner.match(/pushLocalHistorySnapshot\(/g) || []).length, 1);
  assert.match(owner, /historyDomain: source/);
  assert.match(owner, /nextImmediatePointerInteractionId\(\s*'selection-nudge-shortcut'/);
  assert.match(owner, /phase: burst\.changed \? 'update' : 'start'/);
  assert.match(owner, /syncInspectorSelectionRecordsFast\(/);
  assert.match(owner, /'canvas-local-nudge-shortcut'/);
  assert.match(owner, /'canvas-document-nudge-shortcut'/);
  assert.match(owner, /'canvas-selection-nudge-shortcut'/);
  assert.match(owner, /kind: 'position'/);
  assert.match(owner, /publishWhenUnchanged: true/);
  assert.match(owner, /publishDocumentNudgeShortcutBurst\(\s*burst,\s*'commit'/);
  assert.equal((owner.match(/persist: true/g) || []).length, 1);
  assert.doesNotMatch(owner, /syncNodeBranchRecords\(/);
  assert.doesNotMatch(owner, /renderInspector\(|renderSidebarPanel\(|renderCanvas\(/);
});

test('Escape, keyup, focus transfer, and blur close the nudge burst without text-input hijack', () => {
  const handler = sourceBetween(
    'function handleEditorShortcutKeydown(event)',
    "el.viewport.addEventListener('wheel'",
  );

  assert.ok(
    handler.indexOf('viewerShortcutEditableTarget(event.target)')
      < handler.indexOf('shortcutCommandForKeydown(event)'),
    'editable targets must exit before resolving a nudge command',
  );
  assert.match(handler, /viewerShortcutEditableTarget\(event\.target\)[\s\S]*finishDocumentNudgeShortcutBurst\(\)/);
  assert.match(handler, /event\.key === 'Escape' && cancelDocumentNudgeShortcutBurst\(\)/);
  assert.match(handler, /documentNudgeShortcutBurst[\s\S]*!commandId\.startsWith\('selection\.nudge-'\)[\s\S]*finishDocumentNudgeShortcutBurst\(\)/);
  assert.match(handler, /window\.addEventListener\('blur', \(\) => \{[\s\S]*finishDocumentNudgeShortcutBurst\(\)/);
  assert.match(handler, /viewerKeyboardIsTextInputTarget\(event\.target\)[\s\S]*finishDocumentNudgeShortcutBurst\(\)/);
  assert.match(handler, /finishDocumentNudgeShortcutBurstForKeyup\(event\)/);
});

test('document and local nudge preserve their geometry and share one atomic presentation sink', () => {
  const move = sourceBetween(
    'function moveNodeRecord(node, dx, dy, options = {})',
    'function normalizedNativeToolGeometryNode(node, options = {})',
  );
  const owner = sourceBetween(
    'let documentNudgeShortcutBurst = null',
    'function groupSelectionCommand()',
  );
  const fastSink = sourceBetween(
    'function syncInspectorSelectionRecordsFast(',
    'function commitDiscreteInspectorSelectionTranslations(',
  );

  assert.match(move, /node\.affineTransformOwned === true/);
  assert.match(move, /transformWithTranslatedOrigin\(node\.absoluteTransform, dx, dy\)/);
  assert.match(move, /translateLocalTransform: options\.translateLocalTransform !== false|const translateLocalTransform = options\.translateLocalTransform !== false/);
  assert.match(move, /syncTransform: false/);
  assert.match(move, /normalizedNativeToolGeometryNode\(nextNode/);
  assert.match(owner, /moveNodeBranchSnapshotsWithGroupFits\(/);
  assert.match(owner, /localObjectBranchIds\(rootId\)/);
  assert.match(owner, /moveLocalObject\(cloneLocalObject\(record\), deltaX, deltaY\)/);
  assert.match(owner, /syncInspectorSelectionRecordsFast\(\s*documentRecords,\s*localRecords/);
  assert.match(fastSink, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(fastSink, /publishImmediateDocumentPresentation\(\{/);
  assert.match(fastSink, /relatedChanges: publicationChanges/);
});
