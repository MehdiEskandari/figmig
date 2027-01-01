import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const viewerCss = await readFile(
  new URL('../viewer.css', import.meta.url),
  'utf8',
);

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('document preview owner index keeps every raw and virtual paint owner', () => {
  assert.match(
    viewerSource,
    /function appendDocumentSceneNodeToIndex[\s\S]*sceneNode\?\.interactionSourceId,[\s\S]*source\?\.originInstanceId,[\s\S]*source\?\.layerSelectionTargetId,[\s\S]*const owners = index\.get\(key\) \|\| \[\];[\s\S]*owners\.push\(sceneNode\)/,
  );
  assert.match(
    viewerSource,
    /function buildDocumentSceneNodeOwnerIndex[\s\S]*appendDocumentSceneNodeToIndex\(index, sceneNode\)/,
  );
  assert.match(
    viewerSource,
    /documentPreviewState && documentSceneNodeById[\s\S]*documentSceneNodesFromIndex\(documentSceneNodeById, documentPreviewState\.branchNodeIds\)/,
  );
  assert.match(
    viewerSource,
    /function buildBranchDocumentPreviewSceneNodes[\s\S]*documentSceneNodesFromIndex\(currentDocumentSceneNodeById, branchNodeIds\)[\s\S]*indexedSceneNodes\.length[\s\S]*canonicalSceneNodes\.filter/,
  );
  assert.match(
    viewerSource,
    /function appendDocumentSceneNodeToIndex[\s\S]*nodeById\.has\(parentId\)[\s\S]*keys\.add\(parentId\)[\s\S]*cursor = sceneSourceNodeById\(parentId\)/,
  );
});

test('branch preview preserves one identity per materialized scene owner', () => {
  assert.match(
    viewerSource,
    /const previewOwnerId = `preview-owner:\$\{page\.id\}:\$\{sortOrder\}:\$\{sourceId\}`;[\s\S]*id: `preview:\$\{page\.id\}:\$\{sortOrder\}:\$\{sourceId\}`/,
  );
  assert.match(
    viewerSource,
    /function renderCachedOrFreshSceneDocumentNodeMarkup[\s\S]*sceneDocumentPreviewOwnerMarkup\(sceneNode, renderSceneDocumentNode\(/,
  );
  assert.match(
    viewerSource,
    /function renderSceneDocumentNodeMarkup[\s\S]*renderCachedOrFreshSceneDocumentNodeMarkup\(/,
  );
  assert.match(
    viewerSource,
    /markup: sceneDocumentPreviewOwnerMarkup\(sceneNode, renderTextOverlayNode\(/,
  );

  const ownerMarkup = new Function(
    'escapeHtml',
    `${sourceBetween(
      'function sceneDocumentPreviewOwnerMarkup(sceneNode, markup)',
      'function sceneDocumentOpacityScopeRanges(',
    )}\nreturn sceneDocumentPreviewOwnerMarkup;`,
  )((value) => String(value));
  const first = ownerMarkup(
    { previewOwnerId: 'preview-owner:page:0:shared', sourceId: 'shared' },
    '<path d="M0 0h1v1z"/>',
  );
  const second = ownerMarkup(
    { previewOwnerId: 'preview-owner:page:1:shared', sourceId: 'shared' },
    '<path d="M0 0h1v1z"/>',
  );
  assert.match(first, /data-preview-owner-id="preview-owner:page:0:shared"/);
  assert.match(second, /data-preview-owner-id="preview-owner:page:1:shared"/);
  assert.match(first, /data-preview-source-id="shared"/);
  assert.notEqual(first, second);
});

test('document preview branch membership includes materialized descendants', () => {
  assert.match(
    viewerSource,
    /function sceneNodeBelongsToPreviewBranch[\s\S]*node\.originInstanceId,[\s\S]*node\.layerSelectionTargetId,[\s\S]*while \(cursor\?\.parentId && guard\+\+ < 128\)[\s\S]*if \(branchSet\.has\(parentId\)\) \{\s*return true;/,
  );
  assert.match(
    viewerSource,
    /function filterDocumentSceneNodesByIds[\s\S]*sceneNodeBelongsToPreviewBranch\(sceneNode, nodeIds\)/,
  );
});

test('source cover queries only overlapping spatial owners without collapsing instances', () => {
  assert.match(
    viewerSource,
    /function documentPreviewSourceCoverSceneNodes[\s\S]*documentPreviewSpatialBuckets[\s\S]*canonicalSceneNodes === currentDocumentSceneNodes[\s\S]*documentTileNodesForRect\(spatialBuckets, sourceQueryRect,[\s\S]*preserveMaterializedOwners: true,[\s\S]*!sceneNodeBelongsToPreviewBranch\(sceneNode, branchSet\)/,
  );
  assert.match(
    viewerSource,
    /function documentPreviewSourceCoverSceneNodes[\s\S]*buildPageRenderableDocumentSceneNodes\(page\)[\s\S]*sourceQueryRect\.x \+ sourceQueryRect\.width[\s\S]*sceneNodeSortOrder\(left\) - sceneNodeSortOrder\(right\)/,
  );
  assert.match(
    viewerSource,
    /function renderPreviewBranchSourceCover[\s\S]*documentPreviewSourceCoverSceneNodes\(page, sourceRect, branchSet\)/,
  );
  assert.match(
    viewerSource,
    /function buildDocumentSceneSpatialBuckets[\s\S]*sceneNodeEffectiveVisibleBounds\(sceneNode\)[\s\S]*documentSpatialCellsForRect\(bounds/,
  );
  assert.match(
    viewerSource,
    /function renderDocumentNodePreviewSourceCover[\s\S]*sceneDocumentRasterState\.drawnCacheKey[\s\S]*baseOwnerSignature,[\s\S]*documentPreviewSourceCoverCache\.has\(cacheKey\)[\s\S]*documentPreviewSourceCoverCache\.size > 32/,
  );
});

test('drag preview moves DOM text and frame-label owners from stable base geometry', () => {
  assert.match(
    viewerSource,
    /function syncDocumentNodePreviewInteractionVisuals[\s\S]*querySelectorAll\('\.text-overlay-node\[data-node-id\]'\)[\s\S]*sceneNodeBelongsToPreviewBranch[\s\S]*classList\.add\('text-overlay-node--document-preview-branch'\)/,
  );
  assert.match(
    viewerSource,
    /previewReplacementComplete === 'true'[\s\S]*branchOwned && previewReplacesBranch[\s\S]*classList\.add\('text-overlay-node--document-preview-source-hidden'\)/,
  );
  assert.match(
    viewerCss,
    /\.text-overlay-node--document-preview-source-hidden\s*\{\s*opacity:\s*0 !important;/,
  );
  assert.match(
    viewerSource,
    /function syncInteractiveInspectorSourceVisibility[\s\S]*sceneElementsForNode\(nodeId\)[\s\S]*syncDocumentNodePreviewInteractionVisuals\(state\.documentNodePreview\)/,
  );
  assert.match(
    viewerSource,
    /function renderInteractiveInspectorPreviewLayer[\s\S]*syncDocumentNodePreviewInteractionVisuals\(state\.documentNodePreview\)[\s\S]*return previews\.length > 0/,
  );
  assert.match(
    viewerSource,
    /sceneChromeSnapshot\.frameLabels = sceneChromeSnapshot\.frameLabels\.map[\s\S]*documentPreviewBaseWorldRect[\s\S]*sceneNodeBelongsToPreviewBranch[\s\S]*translatedPreviewWorldRect\(baseWorldRect, preview\)/,
  );
  assert.match(
    viewerSource,
    /function endInspectorMutationPreview[\s\S]*syncDocumentNodePreviewInteractionVisuals\(null\)/,
  );
});
