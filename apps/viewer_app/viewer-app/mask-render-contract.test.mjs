import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing ${name}`);
  const next = viewerSource.indexOf('\n    function ', start + 1);
  return viewerSource.slice(start, next === -1 ? viewerSource.length : next);
}

test('Alpha, Vector, and Luminance masks preserve their distinct Figma semantics', () => {
  const positiveAlpha = functionSource('maskPaintHasPositiveAlpha');
  const vectorGeometry = functionSource('vectorMaskGeometryNode');
  const tree = functionSource('sceneDocumentMaskTreeMarkup');
  const bundle = functionSource('sceneDocumentMaskBundle');
  const wrapper = functionSource('wrapSceneDocumentMarkupWithMaskNodes');

  assert.match(positiveAlpha, /clampUnitOpacity\(paint\.opacity, 1\) <= 0/);
  assert.match(positiveAlpha, /rgbaParts\(paint\.color/);
  assert.match(positiveAlpha, /paint\.stops/);
  assert.match(positiveAlpha, /isMediaAssetPaint\(paint\)/);
  assert.match(vectorGeometry, /filter\(maskPaintHasPositiveAlpha\)/);
  assert.match(vectorGeometry, /rgba\(255, 255, 255, 1\)/);
  assert.match(vectorGeometry, /effects: \[\]/);
  assert.match(tree, /maskType === 'VECTOR' \? 1 : nodeOpacity/);
  assert.match(bundle, /normalizedMaskType\(maskNode\)/);
  assert.match(wrapper, /maskBundle\.maskType === 'LUMINANCE' \? 'luminance' : 'alpha'/);
  assert.match(wrapper, /color-interpolation:sRGB/);
});

test('one shared mask wrapper covers every document render class and nested mask scope', () => {
  const render = functionSource('renderSceneDocumentNode');
  const activeMasks = functionSource('activeMaskNodes');
  const activeMask = functionSource('activeMaskNode');
  const sourceMembership = functionSource('nodeBelongsToRenderMaskSource');
  const internalSource = functionSource('nodeHasInternalRenderMaskAncestor');
  const maskTree = functionSource('sceneDocumentMaskTreeMarkup');

  assert.match(render, /renderBooleanOperationSvgNode/);
  assert.match(render, /renderTextSvgNode/);
  assert.match(render, /renderVectorSvgNode/);
  assert.match(render, /renderLineSvgNode/);
  assert.match(render, /renderPaintedBoxSvgNode/);
  assert.match(render, /wrapSceneDocumentNodeWithActiveMasks/);
  assert.match(activeMasks, /while \(cursor\?\.parentId\)/);
  assert.match(activeMasks, /masks\.push\(sibling\)/);
  assert.match(activeMask, /activeMaskNodes\(node\)\[0\]/);
  assert.match(sourceMembership, /cursor = cursor\.parentId \? prototypePlaybackMaskNodeById\(cursor\.parentId\) : null/);
  assert.match(internalSource, /cursor\.id !== rootMaskNode\?\.id/);
  assert.match(maskTree, /nodeHasInternalRenderMaskAncestor\(maskNode, rootMaskNode\)/);
  assert.match(maskTree, /wrapSceneDocumentMarkupWithMaskNodes/);
  assert.match(maskTree, /maskNodeInsideSourceRoot/);
  assert.match(maskTree, /booleanOperationOwnsVisualResult\(maskNode\)/);
  assert.match(maskTree, /booleanResultNeedsComposedRendering\(maskNode\)/);
});

test('materialized instance masks use the current design render hierarchy', () => {
  const buildDocumentScene = functionSource('buildPageRenderableDocumentSceneNodes');
  const hierarchy = functionSource('prototypePlaybackMaskHierarchy');

  assert.match(buildDocumentScene, /const renderableNodes = collectPageRenderableNodes\(page\)/);
  assert.match(buildDocumentScene, /setPrototypePlaybackMaskHierarchyNodes\(renderableNodes\)/);
  assert.doesNotMatch(hierarchy, /state\.prototypePlaybackActive/);
});

test('Alpha and Luminance masks composite blur and shadow effects around the complete source tree', () => {
  const compositeEffects = functionSource('maskSourceCompositeEffects');
  const effectFilter = functionSource('sceneDocumentMaskEffectFilterMarkup');
  const rawNode = functionSource('sceneDocumentMaskRawNodeMarkup');
  const maskTree = functionSource('sceneDocumentMaskTreeMarkup');

  assert.match(compositeEffects, /maskType === 'VECTOR'/);
  assert.match(compositeEffects, /'DROP_SHADOW', 'INNER_SHADOW', 'LAYER_BLUR'/);
  assert.match(effectFilter, /feGaussianBlur/);
  assert.match(effectFilter, /blurRadius \* 0\.5/);
  assert.match(effectFilter, /feMorphology/);
  assert.match(effectFilter, /feOffset/);
  assert.match(effectFilter, /feFlood/);
  assert.match(effectFilter, /feComposite/);
  assert.match(effectFilter, /filterUnits="userSpaceOnUse"/);
  assert.match(rawNode, /effects: \(node\.effects \|\| \[\]\)\.filter/);
  assert.match(rawNode, /maskSourceCompositeEffects/);
  assert.match(maskTree, /sceneDocumentMaskEffectFilterMarkup/);
  assert.match(maskTree, /<g\$\{effectFilterMarkup\.filterAttr\}>\$\{bodyMarkup\}<\/g>/);
});

test('the shared SVG mask owns mask geometry without a second hard ancestor clip', () => {
  const renderClipRects = functionSource('sceneDocumentRenderClipRects');
  const renderVisibleRect = functionSource('sceneDocumentRenderVisibleRect');
  const textRender = functionSource('renderTextSvgNode');
  const lineRender = functionSource('renderLineSvgNode');

  assert.match(renderClipRects, /inheritedClipRectsForNode/);
  assert.doesNotMatch(renderClipRects, /maskClipRect/);
  assert.match(renderVisibleRect, /sceneDocumentRenderClipRects/);
  assert.match(textRender, /sceneDocumentRenderVisibleRect/);
  assert.match(lineRender, /sceneDocumentRenderClipRects/);
  assert.match(viewerSource, /visibleRectForNode: sceneDocumentRenderVisibleRect/);
  assert.match(viewerSource, /effectiveClipRects: sceneDocumentRenderClipRects/);
});

test('mask hit testing follows source geometry, ignores effect-only output, and gives Mask group first-click ownership', () => {
  const ownGeometry = functionSource('maskNodeOwnInteractionGeometryHit');
  const sourceGeometry = functionSource('maskSourceInteractionGeometryHit');
  const interactionContext = functionSource('maskInteractionContextAtWorldPoint');
  const rawCandidates = functionSource('rawDocumentHitCandidatesAtWorldPoint');
  const selectionChain = functionSource('documentSelectionChainFromLeadCandidate');
  const hitTest = functionSource('hitTestNodeAtWorldPoint');
  const resizeToFit = functionSource('resizeNodeToFitChildren');
  const displayRect = functionSource('displayRectForNode');

  assert.match(ownGeometry, /maskInteractionPointInsideVectorPaths/);
  assert.match(ownGeometry, /gpuPaintedShapeKind\(node\) === 'ellipse'/);
  assert.match(ownGeometry, /maskInteractionPointInsideRoundedRect/);
  assert.doesNotMatch(ownGeometry, /effects/);
  assert.match(sourceGeometry, /nodeHasInternalRenderMaskAncestor/);
  assert.match(sourceGeometry, /activeMaskNodes\(maskNode\)/);
  assert.match(sourceGeometry, /childrenById\.get\(maskNode\.id\)/);
  assert.match(interactionContext, /node\.isMaskGroup === true/);
  assert.match(interactionContext, /find\(\(child\) => nodeActsAsRenderMask\(child\)\)/);
  assert.match(interactionContext, /maskNodes\.every/);
  assert.match(interactionContext, /maskSourceInteractionGeometryHit/);
  assert.match(interactionContext, /ownershipParent\?\.isMaskGroup === true/);
  assert.match(rawCandidates, /maskInteractionContextAtWorldPoint/);
  assert.match(rawCandidates, /maskInteraction && !maskInteraction\.hit/);
  assert.match(rawCandidates, /maskInteraction\?\.ownerId \|\|/);
  assert.match(rawCandidates, /interactionChainStartId: maskInteraction\?\.ownerId/);
  assert.match(selectionChain, /lead\?\.interactionChainStartId/);
  assert.match(hitTest, /maskInteraction\?\.ownerNode \|\| hitNode/);
  assert.match(hitTest, /const exactVisibleRect = visibleRectForNode\(hitNode\) \|\| displayRectForNode\(hitNode\)/);
  assert.match(hitTest, /intersectRects\(exactVisibleRect, worldPointRect\(worldX, worldY\)\)/);
  assert.match(resizeToFit, /node\?\.isMaskGroup === true/);
  assert.match(resizeToFit, /nodeActsAsRenderMask\(recordOverrides\?\.get\(childId\) \|\| nodeById\.get\(childId\)\)/);
  assert.match(resizeToFit, /const fitChildIds = maskSourceId \? \[maskSourceId\] : childIds/);
  assert.match(displayRect, /clipRectFromNode\(node\) && effectiveClipRects\(node\)\.length/);
  assert.match(displayRect, /return null/);
});

test('GPU, atlas, canvas, and DOM promotions cannot bypass a document mask', () => {
  for (const name of [
    'sceneDocumentCanvasPaintEntry',
    'documentTextAtlasEntry',
    'nativeGpuDocumentPrimitiveForNode',
    'partialGpuCoveragePrimitiveForEntry',
    'buildSceneDocumentNativeGpuSnapshot',
    'buildSceneDocumentNodeImageSnapshot',
    'buildSceneDocumentPromotionPlan',
    'documentDomTextOverlayEligible',
    'collectDocumentDomTextOverlaySceneNodes',
  ]) {
    const source = functionSource(name);
    assert.match(source, /nodeBelongsToRenderMaskSource/);
    assert.match(source, /activeMaskNode/);
  }
});

test('selected Text masks keep document paint suppressed while selection chrome owns decoded blue glyph ink', () => {
  const selectionInk = functionSource('documentTextMaskSelectionInkMarkup');
  const selectionFrame = functionSource('renderDocumentSelectionFrameMarkup');

  assert.match(selectionInk, /String\(node\?\.type \|\| ''\)\.toUpperCase\(\) !== 'TEXT'/);
  assert.match(selectionInk, /nodeActsAsRenderMask\(node\)/);
  assert.match(selectionInk, /sceneTextDecodedGlyphEntries\(node\)\.filter/);
  assert.match(selectionInk, /fill="var\(--document-selection-color, #0d99ff\)"/);
  assert.match(selectionInk, /data-document-text-mask-selection-ink="true"/);
  assert.doesNotMatch(selectionInk, /renderTextSvgNode|documentDomTextOverlayEligible/);
  assert.match(selectionFrame, /documentTextMaskSelectionInkMarkup\(chromeNode, width, height\)/);
  assert.match(viewerCss, /\.document-text-mask-selection-ink\s*\{[\s\S]*?pointer-events:\s*none;/);
});

test('legacy box and vector-local mask branches are removed in favor of the shared wrapper', () => {
  assert.doesNotMatch(functionSource('renderPaintedBoxSvgNode'), /activeMaskNode/);
  assert.doesNotMatch(functionSource('renderVectorSvgNode'), /activeMaskNode/);
  assert.doesNotMatch(functionSource('renderVectorOverlayNode'), /mask-type:/);
});
