import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

test('Auto Layout inspector preview promotes every visible branch text node', () => {
  assert.match(
    viewerSource,
    /const promoteAllTextToOverlay = options\.promoteAllTextToOverlay === true;[\s\S]*node\?\.type === 'TEXT'[\s\S]*renderTextOverlayNode\(/,
  );
  assert.match(
    viewerSource,
    /previewBounds: layoutPreviewBounds,[\s\S]*promoteAllTextToOverlay: true,[\s\S]*requireCompleteTextReplacement: true/,
  );
  assert.match(
    viewerSource,
    /function buildBranchDocumentPreviewSceneNodes[\s\S]*sceneNodeBelongsToPreviewBranch\(sceneNode, branchNodeIds\)/,
  );
  assert.match(
    viewerSource,
    /function sceneNodeBelongsToPreviewBranch[\s\S]*node\.originInstanceId,[\s\S]*node\.layerSelectionTargetId,/,
  );
  assert.match(
    viewerSource,
    /node\?\.type === 'TEXT'[\s\S]*sceneNodeEffectiveVisibleBounds\(sceneNode\)/,
  );
});

test('Auto Layout source cover waits for complete text replacement', () => {
  assert.match(
    viewerSource,
    /const completeTextReplacement = !promoteAllTextToOverlay \|\| \([\s\S]*textOverlayEntries\.every\(\(entry\) => !!entry\.markup\)/,
  );
  assert.match(
    viewerSource,
    /data-preview-replacement-complete="\$\{replacementComplete \? 'true' : 'false'\}"/,
  );
  assert.match(
    viewerSource,
    /previewKind === 'layout' && branchReplacementComplete[\s\S]*renderInspectorPositionSourceCover/,
  );
});

test('single leaf layout resize atomically replaces the committed raster during pointer movement', () => {
  assert.match(
    viewerSource,
    /standalonePreviewMarkup &&\s*previewKind === 'layout' &&\s*branchIds\.length === 1/,
  );
  assert.match(
    viewerSource,
    /reuseConnectedSourceCover = !!\([\s\S]*painted-box-node--interactive-inspector[\s\S]*const sourceCoverMarkup = reuseConnectedSourceCover[\s\S]*renderInspectorPositionSourceCover\(sceneBounds, branchSet\)/,
  );
  assert.match(
    viewerSource,
    /data-preview-replacement-complete="true" data-node-id=/,
  );
  assert.match(
    viewerSource,
    /completeLayoutPreview = Array\.from\(replacements\)\.find[\s\S]*replacement\.dataset\.previewReplacementComplete === 'true'/,
  );
});

test('single leaf resize keeps flipped CSS preview paint and clipping inside normalized bounds', () => {
  assert.match(
    viewerSource,
    /function renderPaintedBoxNode[\s\S]*sceneDocumentCssTransformForNode\(node, node\.width, node\.height, \{[\s\S]*compensateFlip: true,[\s\S]*clipInsetStyle\(node, \{ compensateFlip: true \}\)/,
  );
});

test('layout source cover uses the nearest painted ancestor and overlaps the raster edge by one screen pixel', () => {
  assert.match(
    viewerSource,
    /function renderPreviewBranchSourceBackdrop[\s\S]*const color = layoutPreviewBackdropColor\(selected\)/,
  );
  assert.match(
    viewerSource,
    /const originalPaintRect = originalSelectionNode[\s\S]*nodeRenderableWorldRect\([\s\S]*originalSelectionNode,[\s\S]*documentRenderClass\(originalSelectionNode\)/,
  );
  assert.match(
    viewerSource,
    /const sourcePaintRect = unionRenderRects\(\[[\s\S]*preview\?\.originalRect,[\s\S]*originalPaintRect,/,
  );
  assert.match(
    viewerSource,
    /const screenPixelWorldOutset = Math\.max\([\s\S]*1 \/ Math\.max\(Number\(state\.viewport\.scale\) \|\| 1, 0\.01\)[\s\S]*sourcePaintRect\.x - screenPixelWorldOutset[\s\S]*sourcePaintRect\.w \+ \(screenPixelWorldOutset \* 2\)/,
  );
  assert.match(
    viewerSource,
    /for \(const clipRect of effectiveClipRects\(originalSelectionNode \|\| selected\)\)[\s\S]*width: sourceRect\.w,[\s\S]*height: sourceRect\.h,[\s\S]*clipRect/,
  );
});

test('Auto Layout gap and padding previews resolve reflowed child geometry from live records', () => {
  assert.match(
    viewerSource,
    /function refreshBranchDocumentPreviewSceneNodeGeometry\(sceneNode\)[\s\S]*nodeById\.get\(sourceId\)[\s\S]*visibleRectForNode\(sourceNode\)[\s\S]*sceneDocumentInheritedWorldRect\(sourceNode, baseWorldRect\)/,
  );
  assert.match(
    viewerSource,
    /buildBranchDocumentPreviewSceneNodes\(page, branchSet, \{\s*refreshLiveGeometry: previewKind === 'layout',\s*\}\)/,
  );
  assert.match(
    viewerSource,
    /function interactiveInspectorLayoutPreviewPlan\(\)[\s\S]*buildBranchDocumentPreviewSceneNodes\(page, branchSet, \{\s*refreshLiveGeometry: true,\s*\}\)/,
  );
});

test('Auto Layout geometry reuse skips proven structural translations but fails closed for paint and resize owners', () => {
  assert.match(
    viewerSource,
    /const geometryChanged = !!\([\s\S]*delta\.resized[\s\S]*Math\.abs\(Number\(delta\.dx\) \|\| 0\) > 0\.001[\s\S]*if \(!geometryChanged\) \{\s*continue;/,
  );
  assert.match(
    viewerSource,
    /const ownerlessEntryIds = new Set\([\s\S]*!domState\.ownerById\.has\(ownerId\)/,
  );
  assert.match(
    viewerSource,
    /const owner = cache\.ownerById\.get\(delta\.id\) \|\| null;\s*if \(!owner\) \{[\s\S]*delta\.resized !== true[\s\S]*cache\.ownerlessEntryIds\.has\(delta\.id\)[\s\S]*continue;[\s\S]*return failFastPreview\('missing-changed-owner'\);/,
  );
  assert.match(
    viewerSource,
    /if \(patchPlans\.length !== changedPaintOwnerCount\) \{\s*return failFastPreview\('incomplete-patch-coverage'\);/,
  );
});

test('Auto Layout geometry cache keeps each materialized paint owner independent', () => {
  assert.match(
    viewerSource,
    /function buildBranchDocumentPreviewSceneNodes[\s\S]*const previewOwnerId = `preview-owner:\$\{page\.id\}:\$\{sortOrder\}:\$\{sourceId\}`;[\s\S]*previewOwnerId,/,
  );
  assert.match(
    viewerSource,
    /function sceneDocumentPreviewOwnerMarkup[\s\S]*data-preview-owner-id=[\s\S]*transform="translate\(0 0\)"/,
  );
  assert.match(
    viewerSource,
    /function interactiveInspectorLayoutPreviewOwnerId[\s\S]*sceneNode\?\.previewOwnerId[\s\S]*id: ownerId,[\s\S]*sourceId,/,
  );
  assert.match(
    viewerSource,
    /querySelectorAll\('g\[data-preview-owner-id\]'\)[\s\S]*ownerById\.set\(ownerId,[\s\S]*paint: \{ group: ownerGroup, transform \}/,
  );
  assert.match(
    viewerSource,
    /querySelectorAll\(':scope > \.text-overlay-node\[data-preview-owner-id\]'\)[\s\S]*ownerById\.set\(ownerId,[\s\S]*text: \{ element: textNode, left, top \}/,
  );
});

test('layout preview never reuses only a shell when the complete branch owns paint', () => {
  assert.match(
    viewerSource,
    /function updateReusableInteractiveInspectorGeometryPreview[\s\S]*previousPreviewNodes\.some\(\(node\) => node\?\.matches\?\.\('\.document-node-preview-root--interactive-inspector'\)\)[\s\S]*previewNodes\.some\(\(node\) => node\?\.matches\?\.\('\.document-node-preview-root--interactive-inspector'\)\)[\s\S]*return false;/,
  );
});

test('Auto Layout never hides its source branch for an incomplete preview', () => {
  assert.match(
    viewerSource,
    /if \(previewKind === 'layout' && !branchReplacementComplete\) \{\s*return '';\s*\}/,
  );
  assert.match(
    viewerSource,
    /state\.inspectorMutationPreview\?\.kind === 'layout'[\s\S]*replacement\.dataset\.previewReplacementComplete === 'true'[\s\S]*if \(!completeLayoutPreview\) \{\s*return false;/,
  );
  assert.match(
    viewerSource,
    /if \(!inspectorPreviewHasRenderableReplacement\(\)\) \{[\s\S]*classList\.remove\('document-node-preview-source--interactive-inspector'\)/,
  );
});

test('pending component layout keeps its existing raw and virtual DOM text owner through a stage commit', () => {
  assert.match(
    viewerSource,
    /function activePendingLayoutTextContinuity\(\)[\s\S]*kind === 'layout'[\s\S]*overlayReady !== true[\s\S]*sceneDocumentRasterState\.pendingMarkup/,
  );
  assert.match(
    viewerSource,
    /function preservePendingLayoutTextOverlaysAcrossStageRender[\s\S]*sceneNodeBelongsToPreviewBranch\(sceneNode, branchNodeIds\)[\s\S]*source\?\.type === 'TEXT'/,
  );
  assert.match(
    viewerSource,
    /sceneNodeEffectiveVisibleBounds\(sceneNode\)[\s\S]*node\.style\.left[\s\S]*node\.style\.top/,
  );
  assert.match(
    viewerSource,
    /preservePendingLayoutTextOverlaysAcrossStageRender\(previousBoard, bounds\)[\s\S]*sceneStageContent\.innerHTML = nextSceneStageHtml[\s\S]*restorePendingLayoutTextOverlaysAfterStageRender/,
  );
  assert.match(
    viewerSource,
    /document\.querySelectorAll\('\.text-overlay-node--pending-layout-continuity'\)\.forEach\(\(node\) => node\.remove\(\)\)/,
  );
});
