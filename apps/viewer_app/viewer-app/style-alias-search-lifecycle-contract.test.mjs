import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  buildPageStyleCatalogTree,
  styleCatalogIdentityEntries,
} from './page-style-catalog-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/ios16-nested-props-20260728/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

const aliasIds = ['5:3624', '10:2544', '839:7543'];
const aliases = aliasIds.map((id) => iosManifest.nodes.find((node) => node.id === id));

test('iOS System Background aliases preserve three identities, equal paint, and their exact consumers', () => {
  assert.ok(aliases.every(Boolean));
  assert.deepEqual(
    aliases.map((style) => style.name),
    [
      'System Background/Light/Primary',
      'System Background / Light / Primary',
      'System Background/Light/Primary',
    ],
  );
  assert.deepEqual(
    aliases.map((style) => style.fills),
    [aliases[0].fills, aliases[0].fills, aliases[0].fills],
  );

  const consumerCounts = aliases.map((style) => iosManifest.nodes.filter((node) => (
    node.fillStyleRef?.nodeId === style.id
    || (
      style.key
      && node.fillStyleRef?.assetId === `${style.key}@${style.version}`
    )
  )).length);
  assert.deepEqual(consumerCounts, [279, 0, 4]);
});

test('slash-whitespace aliases share one catalog identity group without collapsing their references', () => {
  const identities = styleCatalogIdentityEntries(aliases);
  assert.deepEqual(
    identities.map((entry) => entry.identityMeta),
    ['1/3', '2/3', '3/3'],
  );
  assert.deepEqual(
    identities.map((entry) => entry.accessibleName),
    [
      'System Background/Light/Primary, style 1 of 3',
      'System Background / Light / Primary, style 2 of 3',
      'System Background/Light/Primary, style 3 of 3',
    ],
  );

  const tree = buildPageStyleCatalogTree(aliases);
  const primaryRows = tree[0].children[0].children;
  assert.deepEqual(primaryRows.map((row) => row.style.id), aliasIds);
});

test('Color picker normalizes slash whitespace for search and grouping while dispatching exact style ids', () => {
  const pickerSource = functionSource('designFillColorPickerMarkup', 'designEffectColorPickerMarkup');
  assert.match(
    pickerSource,
    /normalizeStyleCatalogSearch\(style\.name\)\.includes\(styleLibrarySearchQuery\)/,
  );
  assert.match(
    pickerSource,
    /const nameParts = styleCatalogPathSegments\(style\.name \|\| 'Color style'\)/,
  );
  assert.match(
    pickerSource,
    /data-design-action="apply-document-style" data-design-value="\$\{escapeHtml\(style\.id\)\}"/,
  );
});

test('alias apply and rename retain same-turn canvas/inspector, history, reload, and realtime owners', () => {
  const applySource = functionSource('applyDocumentStyleToSelection', 'updateLinkedNodesForStyle');
  const renameSource = functionSource('renameDocumentStyle', 'deleteDocumentStyle');
  const hydrateSource = functionSource('applyNodeStyleRefs', 'rgbaParts');

  assert.match(applySource, /paintStylePatch\(styleNode, collection\)/);
  assert.match(applySource, /pushLocalHistorySnapshot\('apply style'\)/);
  assert.match(applySource, /refreshAfterNodeMutation\(\{ rebuildComponents: true \}\)/);
  assert.match(applySource, /persistLocalScene\(\)/);
  assert.match(applySource, /renderInspector\(\)/);
  assert.match(renameSource, /pushLocalHistorySnapshot\('rename style'\)/);
  assert.match(renameSource, /styleRefMatchesNode\(node\.fillStyleRef, nextStyle\)/);
  assert.match(renameSource, /refreshAfterNodeMutation\(\{ rebuildComponents: true \}\)/);
  assert.match(renameSource, /persistLocalScene\(\)/);
  assert.match(renameSource, /renderInspector\(\)/);
  const refreshSource = functionSource('refreshAfterNodeMutation', 'updateNodeById');
  const realtimeSource = functionSource('applyRealtimeNodeEntry', 'handleRealtimeMutationsAcknowledged');
  assert.match(refreshSource, /renderCanvas\(false,/);
  assert.match(hydrateSource, /resolvePaintStyleRef\(node\.fillStyleRef\)/);
  assert.match(realtimeSource, /nextNode = applyNodeStyleRefs\(clone\)/);
  assert.match(viewerSource, /restoreLocalHistorySnapshot\([\s\S]*rebuildNodeCollections\(\)/);
});
