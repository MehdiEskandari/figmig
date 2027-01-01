import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { selectionDistributionTranslations } from './selection-distribution-utils.js';

const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const videosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

function fixtureNodes(manifest, ids) {
  const byId = new Map(manifest.nodes.map((node) => [node.id, node]));
  return ids.map((id) => {
    const node = byId.get(id);
    assert.ok(node, `fixture must retain ${id}`);
    return node;
  });
}

test('Videos and iOS lock positive freeform, rotated, and Auto Layout exclusion records', () => {
  assert.equal(videosManifest.sourceFile, 'Videos in prototypes playground (Community).fig');
  assert.equal(iosManifest.sourceFile, 'iOS 16 UI Kit for Figma (Community).fig');

  const [freeformParent, ...freeformChildren] = fixtureNodes(videosManifest, [
    '1307:2011',
    '1307:2013',
    '1307:2022',
    '1307:2023',
    '1307:2021',
  ]);
  assert.deepEqual(
    {
      parent: [freeformParent.name, freeformParent.type, freeformParent.layoutMode || ''],
      children: freeformChildren.map((node) => [
        node.id,
        node.name,
        node.x,
        node.y,
        node.width,
        node.height,
      ]),
    },
    {
      parent: ['Example: Music and audio', 'FRAME', ''],
      children: [
        ['1307:2013', 'instructions', 15200, 4560, 391, 720],
        ['1307:2022', '002', 15700, 4752, 200, 332],
        ['1307:2023', '001', 15936, 4752, 200, 332],
        ['1307:2021', '003', 16172, 4752, 200, 332],
      ],
    },
  );
  assert.deepEqual(
    selectionDistributionTranslations(
      freeformChildren.map((node) => ({
        key: node.id,
        rect: {
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
        },
      })),
      'horizontal',
      { roundMetric: (value) => Math.round(value * 1000) / 1000 },
    ),
    [
      { key: '1307:2022', dx: -48.667, dy: 0 },
      { key: '1307:2023', dx: -24.333, dy: 0 },
    ],
  );

  const [rotatedParent, ...rotatedChildren] = fixtureNodes(videosManifest, [
    '223:1885',
    '223:1886',
    '223:1887',
    '223:1888',
  ]);
  assert.deepEqual(
    [rotatedParent.name, rotatedParent.type, rotatedChildren.map((node) => node.rotation || 0)],
    ['Group', 'FRAME', [0, 0, 90]],
  );

  const [autoLayoutParent, ...autoLayoutChildren] = fixtureNodes(iosManifest, [
    '5:45',
    '5:16',
    '5:25',
    '5:46',
  ]);
  assert.deepEqual(
    {
      parent: [autoLayoutParent.name, autoLayoutParent.type, autoLayoutParent.layoutMode],
      children: autoLayoutChildren.map((node) => [
        node.id,
        node.layoutPositioning || node.positioning || '',
      ]),
    },
    {
      parent: ['Kit Components', 'FRAME', 'VERTICAL'],
      children: [
        ['5:16', ''],
        ['5:25', ''],
        ['5:46', ''],
      ],
    },
  );

  const [instanceRoot, instanceMaster, virtualChild] = fixtureNodes(iosManifest, [
    '8:1981',
    '8:880',
    '8:882',
  ]);
  assert.deepEqual(
    {
      instance: [instanceRoot.name, instanceRoot.type, instanceRoot.symbolId],
      master: [instanceMaster.name, instanceMaster.type],
      virtualChild: [virtualChild.name, virtualChild.type, virtualChild.parentId],
    },
    {
      instance: ['_TabBar-tab', 'INSTANCE', '8:880'],
      master: ['Dark Mode=False, Position=1', 'SYMBOL'],
      virtualChild: ['✏️ Label', 'TEXT', '8:880'],
    },
  );
});

test('align and distribute share one guarded atomic command owner', () => {
  const selectionModel = sourceBetween(
    'function selectedInspectorSelectionModel(',
    'function inspectorSelectionPreviewRecords(',
  );
  const selectionGuard = sourceBetween(
    'function inspectorSelectionEntryOwnsIndependentPosition(',
    'function alignmentValueForRect(',
  );
  const align = sourceBetween(
    'function alignSelectionNodes(',
    'function transformDocumentInspectorSelectionAroundSharedCenter(',
  );
  const distribute = sourceBetween(
    'function distributeSelectedNodes(',
    'function autoLayoutAlignmentFromCell(',
  );
  const commit = sourceBetween(
    'function commitDiscreteInspectorSelectionTranslations(',
    'function commitInspectorSelectionTranslations(',
  );
  const choice = sourceBetween(
    "if (action === 'align-node')",
    "if (\n        (action === 'rotate-node'",
  );

  assert.match(selectionModel, /layerVirtual: layerTree\.byId\.get\(entry\.treeId\)\?\.layerVirtual === true/);
  assert.match(selectionGuard, /entry\?\.layerVirtual === true/);
  assert.match(selectionGuard, /documentNodeNestedInComponentInstance\(record\)/);
  assert.match(selectionGuard, /resolveAutoLayoutChildContext\(record, parent\)/);
  assert.match(selectionGuard, /!childContext\.isAutoLayoutChild \|\| childContext\.isAbsolute/);
  assert.match(align, /filter\(\(entry\) => \(\s*inspectorSelectionEntryOwnsIndependentPosition\(entry\)\s*\)\)/);
  assert.match(distribute, /filter\(\(entry\) => \(\s*inspectorSelectionEntryOwnsIndependentPosition\(entry\)\s*\)\)/);
  assert.match(commit, /nextImmediatePointerInteractionId\(/);
  assert.match(commit, /interactive: true/);
  assert.match(commit, /source: 'inspector-selection-arrange'/);
  assert.match(commit, /phase: 'commit'/);
  assert.match(commit, /scheduleInspectorMutationPreviewRelease\(\)/);
  assert.equal(
    (align.match(/commitDiscreteInspectorSelectionTranslations\(/g) || []).length,
    1,
  );
  assert.equal(
    (distribute.match(/commitDiscreteInspectorSelectionTranslations\(/g) || []).length,
    1,
  );
  assert.doesNotMatch(distribute, /renderInspector\(|renderQuickToolbar\(/);
  assert.match(distribute, /state\.activeDesignMenu = null;[\s\S]*renderDesignFlyouts\(\)/);
  assert.match(choice, /if \(selection\.isMulti\) \{[\s\S]*alignSelectionNodes\(property, value, selection\);[\s\S]*return;/);
});
