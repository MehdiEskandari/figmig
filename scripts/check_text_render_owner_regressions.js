#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const viewerPath = path.join(repoRoot, 'apps/viewer_app/viewer-app.js');
const source = fs.readFileSync(viewerPath, 'utf8');
const exactFontFaceStart = source.indexOf('function sceneDocumentHasExactFontFamily(family)');
const exactFontFaceEnd = source.indexOf('function sceneDocumentUsesHostAppleTextFace(family)', exactFontFaceStart);
const exactFontFaceSource = exactFontFaceStart >= 0 && exactFontFaceEnd > exactFontFaceStart
  ? source.slice(exactFontFaceStart, exactFontFaceEnd)
  : '';

const checks = [
  {
    name: 'DOM text overlay has a single feature gate',
    pass: /const\s+SCENE_DOCUMENT_USE_DOM_TEXT_OVERLAY\s*=\s*true\s*;/.test(source),
  },
  {
    name: 'ready 10px single-line labels keep decoded outlines unless a proven host SF Text owner applies',
    pass: /const\s+SCENE_DOCUMENT_DOM_TEXT_OVERLAY_MIN_FONT_SIZE\s*=\s*10\s*;/.test(source)
      && /\(autoResize\s*!==\s*'WIDTH_AND_HEIGHT'\s*&&\s*autoResize\s*!==\s*'HEIGHT'\)\s*\|\|\s*fontSize\s*<\s*SCENE_DOCUMENT_DOM_TEXT_OVERLAY_MIN_FONT_SIZE/.test(source)
      && /const\s+systemSfProTextOwner\s*=\s*documentDomTextOverlayUsesHostSfProText\(node\);/.test(source)
      && /if\s*\(sceneTextDecodedGlyphEntries\(node\)\.length\s*&&\s*!systemSfProTextOwner\)\s*\{\s*return\s+false;\s*\}/.test(source)
      && /return\s+sceneTextFontFamilyReady\(fontFamily\);/.test(source),
  },
  {
    name: 'missing SF Pro Text 11/400 uses the macOS system face without overriding an exact job font',
    pass: /function\s+documentDomTextOverlayUsesHostSfProText\(node\)/.test(source)
      && /primaryFontFamily\(node\?\.fontFamily\)\s*!==\s*'SF Pro Text'/.test(source)
      && /Number\(node\?\.fontSize\)[\s\S]*11/.test(source)
      && /textFontWeight\(node\)\s*!==\s*400/.test(source)
      && /!\/mac\/i\.test\(platform\)/.test(source)
      && /!sceneDocumentFontFaceDescriptors\(\)\.some\(\(descriptor\)\s*=>/.test(source)
      && /return\s+'-apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';/.test(source),
  },
  {
    name: 'converted font assets precede same-named local faces in synthetic scene aliases',
    pass: /function\s+sceneDocumentFontAliasSrc\(primaryFamily,\s*descriptor\)[\s\S]*parts\.push\(srcValue\);[\s\S]*parts\.push\(`local\(\$\{cssFontFamilyToken\(primary\)\}\)`\)/.test(source),
  },
  {
    name: 'exact converted families precede synthetic aliases while missing families still use the alias first',
    pass: /return\s+!!normalized\s*&&\s*sceneDocumentFontFaceDescriptors\(\)\.some\(\(descriptor\)\s*=>\s*\(\s*utils\.normalizeFontFamilyName\(descriptor\.family\)\s*===\s*normalized/.test(exactFontFaceSource)
      && /const\s+hasExactDocumentFace\s*=\s*sceneDocumentHasExactFontFamily\(primary\)/.test(source)
      && /hasExactDocumentFace[\s\S]*\?\s*\[stack\[0\]\s*\|\|\s*primary,\s*sceneFontAliasFamilyName\(primary\),\s*\.\.\.stack\.slice\(1\)\][\s\S]*:\s*\[sceneFontAliasFamilyName\(primary\),\s*\.\.\.stack\]/.test(source),
  },
  {
    name: 'multi-glyph width calibration keeps the 20px floor separate from host SF Text 11/400',
    pass: /function\s+documentDomTextOverlayLetterSpacingCss\(node,\s*renderedText,\s*nominalLetterSpacingCss\)/.test(source)
      && /const\s+SCENE_DOCUMENT_DOM_TEXT_OVERLAY_WIDTH_CALIBRATION_MIN_FONT_SIZE\s*=\s*20\s*;/.test(source)
      && /const\s+systemSfProTextCalibration\s*=\s*documentDomTextOverlayUsesHostSfProText\(node\);/.test(source)
      && /!systemSfProTextCalibration\s*&&\s*fontSize\s*<\s*SCENE_DOCUMENT_DOM_TEXT_OVERLAY_WIDTH_CALIBRATION_MIN_FONT_SIZE/.test(source)
      && /systemSfProTextCalibration\s*\?\s*Number\(node\?\.textLineWidth\)\s*:\s*Number\(node\?\.width\)/.test(source)
      && /const\s+naturalWidth\s*=\s*sceneDocumentTextMeasureContext\.measureText\(renderedText\)\.width;/.test(source)
      && /const\s+correctionPx\s*=\s*\(targetWidth\s*-\s*measuredWidth\)\s*\/\s*Math\.max\(glyphs\.length\s*-\s*1,\s*1\)/.test(source)
      && /letterSpacing\s*=\s*documentDomTextOverlayLetterSpacingCss\(/.test(source),
  },
  {
    name: 'DOM text flex layout cancels only the invisible terminal tracking unit',
    pass: /function\s+documentDomTextOverlayTrailingTrackingMarginCss\(renderedText,\s*letterSpacingValue\)/.test(source)
      && /splitSceneTextGraphemes\(renderedText\)\.length\s*<=\s*1/.test(source)
      && /return\s+`\$\{roundMetric\(-spacingPx\)\}px`;/.test(source)
      && /margin-inline-end:\$\{trailingTrackingMargin\}/.test(source)
      && /width:max-content;min-width:max-content;flex-shrink:0;/.test(source)
      && /content\.style\.marginInlineEnd\s*=\s*documentDomTextOverlayTrailingTrackingMarginCss\(/.test(source),
  },
  {
    name: 'promoted 14px and 16px Varela owners retain their decoded one-pixel baseline correction',
    pass: /primaryFontFamily\(node\?\.fontFamily\)\s*===\s*'Varela'\s*&&\s*fontSize\s*>=\s*14\s*&&\s*fontSize\s*<=\s*16\s*&&\s*fontWeight\s*===\s*400/.test(source)
      && /documentDomTextOverlayAutoBaselineShift\(node\)/.test(source)
      && /decodedAutoTextBaselineShift\s*\?\s*`translateY\(\$\{decodedAutoTextBaselineShift\}px\)`/.test(source),
  },
  {
    name: 'the 13/26 SF Pro Display auto-height symbol family retains its decoded one-pixel baseline residual',
    pass: /autoResize\s*===\s*'HEIGHT'[\s\S]*primaryFontFamily\(node\?\.fontFamily\)\s*===\s*'SF Pro Display'[\s\S]*fontSize\s*===\s*13[\s\S]*fontWeight\s*===\s*400[\s\S]*textAlignVertical[\s\S]*===\s*'TOP'[\s\S]*lineHeightCss\(node\)[\s\S]*26/.test(source),
  },
  {
    name: 'imported editors preserve decoded narrow widths and the resting DOM baseline residual',
    pass: /const\s+width\s*=\s*isDocumentTextEditor\s*\?\s*Math\.max\(Number\(editor\.width\)\s*\|\|\s*metrics\.width,\s*1\)/.test(source)
      && /const\s+editorBaselineShift\s*=\s*isDocumentTextEditor[\s\S]*documentDomTextOverlayAutoBaselineShift\(documentNode\)/.test(source)
      && /const\s+editorTransformParts\s*=\s*\[\s*editorBaselineShift\s*\?\s*`translateY\(\$\{editorBaselineShift\}px\)`/.test(source)
      && /transform:\$\{editorTransformParts\.join\(' '\)\};transform-origin:left top;/.test(source)
      && /box-shadow:0\s+\$\{roundMetric\(-editorBaselineShift\)\}px\s+0\s+1px/.test(source)
      && /\$\{editorMetricTransformStyle\}\$\{editorBaselineShadowStyle\}/.test(source),
  },
  {
    name: 'fixed centered and bottom text reuse decoded box-relative baselines without double alignment',
    pass: /\(decodedVerticalAlign\s*===\s*'CENTER'\s*\|\|\s*decodedVerticalAlign\s*===\s*'BOTTOM'\)/.test(source)
      && /autoResize\s*!==\s*'WIDTH_AND_HEIGHT'/.test(source)
      && /return\s+roundMetric\(decodedBaseline\s*-\s*blockOffsetY\);/.test(source),
  },
  {
    name: 'plausible decoded single-line origins own fixed text placement and auto-height preserves in-bounds asymmetric starts',
    pass: /function\s+sceneTextDecodedSingleLinePlacement\(node,\s*width,\s*lines,\s*horizontalAlign,\s*direction\s*=\s*'ltr'\)/.test(source)
      && /const\s+autoHeightOwnsDecodedLineOrigin\s*=\s*autoResize\s*===\s*'HEIGHT';/.test(source)
      && /!autoHeightOwnsDecodedLineOrigin\s*&&\s*Math\.abs\(decodedAnchor\s*-\s*expectedAnchor\)\s*>\s*placementTolerance/.test(source)
      && /Math\.abs\(decodedAnchor\s*-\s*expectedAnchor\)\s*>\s*placementTolerance/.test(source)
      && /textX:\s*roundMetric\(decodedStartX\),\s*horizontalAlign:\s*'left',\s*textAnchor:\s*'start'/.test(source)
      && (source.match(/sceneTextDecodedSingleLinePlacement\(/g) || []).length >= 6,
  },
  {
    name: 'auto-height DOM overlays editors and previews share decoded vertical and horizontal line origins',
    pass: /function\s+documentDomTextOverlayVerticalAlign\(node\)[\s\S]*textAutoResize[\s\S]*===\s*'HEIGHT'[\s\S]*\?\s*'flex-start'/.test(source)
      && (source.match(/documentDomTextOverlayVerticalAlign\(/g) || []).length >= 5
      && /const\s+decodedFixedTextTransform\s*=\s*decodedLinePlacement[\s\S]*translateX\(\$\{roundMetric\(decodedLinePlacement\.textX\)\}px\)/.test(source)
      && /const\s+editorDecodedLinePlacement\s*=\s*isDocumentTextEditor[\s\S]*sceneTextDecodedSingleLinePlacement\(/.test(source)
      && /text-indent:\$\{roundMetric\(editorDecodedLinePlacement\.textX\s*\/\s*editorMetricScaleX\)\}px/.test(source)
      && /scaleX\(\$\{roundScaleMetric\(editorMetricScaleX\)\}\)/.test(source)
      && /content\.style\.transform\s*=\s*textTransform/.test(source),
  },
  {
    name: 'decoded multi-line baselines own imported wrapping until text or layout changes',
    pass: /function\s+sceneTextDecodedLineEntries\(node\)[\s\S]*decodedTextLineSegments\(node,\s*\{[\s\S]*initialNode/.test(source)
      && /function\s+sceneDocumentWrappedTextLines\(node\)[\s\S]*decodedLines\.map\(\(line\)\s*=>\s*line\.text\)/.test(source),
  },
  {
    name: 'bitmap atlases and SVG raster fallbacks prefer exact decoded glyph outlines, including decoded affine text, while retaining decoded-line fallback geometry',
    pass: /function\s+rasterTextAtlasEntry\(entry,\s*rasterScale\)[\s\S]*decodedGlyphsRenderable[\s\S]*ctx\.translate\(glyph\.x,\s*glyph\.y\)[\s\S]*ctx\.scale\(glyph\.fontSize,\s*-glyph\.fontSize\)[\s\S]*ctx\.fill\(canvasPath,\s*'nonzero'\)/.test(source)
      && /renderPath:\s*decodedGlyphs\.length[\s\S]*\?\s*decodedTextAffine[\s\S]*\?\s*'decoded-glyph-outline-affine-svg'[\s\S]*:\s*'decoded-glyph-outline-svg'/.test(source)
      && /const\s+decodedTextAffine\s*=\s*sceneDocumentNodeDecodedTextAffineTransform\(node\)/.test(source)
      && /transform=\"matrix\(\$\{matrixTransform\}\)\"/.test(source)
      && source.includes('transform="translate(${glyph.x} ${glyph.y})${glyphRotation} scale(${glyph.fontSize} ${-glyph.fontSize})"')
      && /decodedTextLineHorizontalScale\(measuredWidth,\s*line\.lineWidth\)/.test(source)
      && source.includes('textLength="${roundMetric(line.lineWidth)}" lengthAdjust="spacingAndGlyphs"'),
  },
  {
    name: 'navigation cannot disable DOM text while the overlay gate is enabled',
    pass: /const\s+skipDomTextOverlayForNavigation\s*=\s*!SCENE_DOCUMENT_USE_DOM_TEXT_OVERLAY\s*&&\s*!editingDocumentTextNodeId\s*&&\s*\(/.test(source),
  },
  {
    name: 'DOM overlay and active text editor share one DOM-owned text exclusion set',
    pass: /const\s+domOwnedTextNodeIds\s*=\s*new\s+Set\(\[\s*\.\.\.domTextOverlayNodeIds,\s*\.\.\.\(editingDocumentTextNodeId\s*\?\s*\[editingDocumentTextNodeId\]\s*:\s*\[\]\),\s*\]\);/.test(source),
  },
  {
    name: 'tile raster snapshots exclude every DOM-owned text node',
    pass: /refreshSceneDocumentTileSnapshot\(domOwnedTextNodeIds,\s*\{/.test(source),
  },
  {
    name: 'full document GPU text snapshot excludes DOM-owned text nodes',
    pass: /buildSceneGpuTextSnapshot\(visibleSceneNodes,\s*\{\s*excludeTextNodeIds:\s*domOwnedTextNodeIds,\s*\}\)/.test(source),
  },
  {
    name: 'partial GPU snapshot builder receives DOM-owned text exclusions',
    pass: (source.match(/buildSceneDocumentNativeGpuSnapshot\(visibleSceneNodes,\s*\{[\s\S]*?excludeTextNodeIds:\s*(?:domOwnedTextNodeIds|sceneDocumentDomTextOverlayNodeIds),[\s\S]*?\}\)/g) || []).length >= 2,
  },
  {
    name: 'text atlas builder skips excluded text nodes before rasterizing',
    pass: /if\s*\(nodeId\s*&&\s*excludeTextNodeIds\?\.\has\(nodeId\)\)\s*\{\s*continue;\s*\}/.test(source),
  },
  {
    name: 'cached partial GPU snapshots are filtered before overlay application',
    pass: /applyPartialDocumentGpuOverlaySnapshot\(filterPartialDocumentGpuSnapshotTextOwners\(cachedSnapshot\)\)/.test(source),
  },
  {
    name: 'partial GPU snapshots drop text owners after promotion validation',
    pass: /textSnapshot\s*=\s*filterSceneGpuTextSnapshotByNodeIds\(textSnapshot,\s*promotedNodeIds\);/.test(source),
  },
  {
    name: 'final GPU snapshot enforces the text owner invariant before host upload',
    pass: /enforceSceneTextOwnerInvariant\(gpuSceneSnapshot,\s*domOwnedTextNodeIds\);/.test(source),
  },
  {
    name: 'stage DOM text owners are collected before render-host upload',
    pass: /function\s+activeDomOwnedTextNodeIds\(\)[\s\S]*sceneTextOwnerIdsFromStageDom\(\)[\s\S]*function\s+updateRenderHost[\s\S]*enforceSceneTextOwnerInvariant\(gpuSceneSnapshot,\s*activeDomTextOwners\);/.test(source),
  },
  {
    name: 'interactive fill preview text carries data-node-id ownership markers',
    pass: /class="\$\{classes\.join\(' '\)\}"\s*data-node-id="\$\{escapeHtml\(node\.id \|\| ''\)\}"/.test(source)
      && /document-node-preview-root--interactive-fill \[data-node-id\]/.test(source),
  },
  {
    name: 'interactive fill preview hides the normal DOM text source',
    pass: /function\s+syncInteractiveFillSourceVisibility\(board\)[\s\S]*document-node-preview-source--interactive-fill[\s\S]*text-overlay-node--interactive-fill\[data-node-id\][\s\S]*source\.classList\.add\('document-node-preview-source--interactive-fill'\)/.test(source)
      && /function\s+syncInteractiveFillSourceTextVisibility\(\)[\s\S]*syncInteractiveFillSourceVisibility\(board\);/.test(source),
  },
  {
    name: 'tile fallback images require matching text-owner signatures',
    pass: /function\s+sceneDocumentTileFallbackCompatible\(targetImageKey,\s*candidateImageKey\)[\s\S]*sceneDocumentTileOwnershipSignature\(targetImageKey\)\s*===\s*sceneDocumentTileOwnershipSignature\(candidateImageKey\)/.test(source)
      && (source.match(/sceneDocumentTileFallbackCompatible\(imageKey,\s*key\)/g) || []).length >= 2,
  },
];

const failed = checks.filter((check) => !check.pass);
if (failed.length) {
  console.error('Text render-owner regression check failed:');
  for (const check of failed) {
    console.error(`- ${check.name}`);
  }
  process.exit(1);
}

console.log(`Text render-owner regression checks passed (${checks.length}).`);
