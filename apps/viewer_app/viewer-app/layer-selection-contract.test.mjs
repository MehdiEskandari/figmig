import {layerRow,renderLayerControls,renderLayersRows} from './layers-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createPositionTestPresentation, createPositionTestHarness } from '../inspector/inspector-position-react-test-support.mjs';
import { selectionUsesPeerChrome } from './selection-peer-chrome-utils.js';
import { renderContextMenuRoot } from './context-menu-test-support.mjs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const componentsSource = await readFile(new URL('../src/components/organisms/ComponentBrowser.tsx', import.meta.url), 'utf8');
const viewerHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const selectionStateSource = await readFile(new URL('./selection-state-utils.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function layerOpening(html, id) {
  const opening = [...html.matchAll(/<div class="layer-row(?: [^"]*)?"[^>]*>/g)].find(match => match[0].includes(`data-node-id="${id}"`))?.[0];
  assert.ok(opening, `Missing React layer row ${id}`);
  return opening;
}

// Verify authored theme inheritance and dark fallback without pretending this is
// a browser layout/contrast measurement. Geometry remains asserted separately.
function assertThemedDeclaration(selector, property, token, fallback, dark, light, { prefix = '', suffix = '', darkMenu = false } = {}) {
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const bodies = [...viewerCss.matchAll(new RegExp(`^\\s*${escape(selector)}\\s*\\{([^}]+)\\}`, 'gm'))].map(match => match[1]);
  assert.ok(bodies.length, `Missing CSS owner ${selector}`);
  const declaration = bodies.flatMap(body => [...body.matchAll(new RegExp(`(?:^|;)\\s*${escape(property)}\\s*:\\s*([^;]+);`, 'g'))].map(match => match[1].trim())).at(-1);
  const reference = `var(${token}, ${fallback})`;
  assert.equal(declaration, `${prefix}${reference}${suffix}`, `${selector} must retain its theme token and exact fallback`);
  assert.equal(declaration.replace(reference, fallback), dark);
  const lightRoot = viewerCss.match(/:root\[data-resolved-theme="light"\]\s*\{([^}]+)\}/)?.[1];
  assert.ok(lightRoot, 'Light palette is declared');
  const value = lightRoot.match(new RegExp(`(?:^|;)\\s*${escape(token)}\\s*:\\s*([^;]+);`))?.[1].trim();
  assert.ok(value, `Light palette defines ${token}`);
  if (darkMenu) {
    const menu = viewerCss.match(/:where\(\.context-menu,[\s\S]*?\)\s*\{[^}]+\}/)?.[0];
    assert.ok(menu?.includes(selector), `${selector} explicitly keeps the dark menu palette`);
    assert.match(menu, new RegExp(`${escape(token)}:\\s*initial;`));
    assert.equal(declaration.replace(reference, fallback), light);
  } else {
    assert.equal(declaration.replace(reference, value), light);
  }
}

test('canvas and layer-row selection both reveal deep document ancestry', () => {
  const canvasSelection = sourceBetween(
    'function focusDocumentSelection(nodeId, options = {})',
    'function selectCurrentPageForInspector(options = {})',
  );
  const layerSelection = sourceBetween(
    'function navigateLayerTreeSelection(clickedLayerNodeId, layerTree = buildLayerTreeForPage(currentPage()), options = {})',
    'buildComponentBrowserEntries();',
  );

  assert.match(canvasSelection, /selectionController\.commit\(\{/);
  assert.match(canvasSelection, /targetKind: 'doc'/);
  assert.match(canvasSelection, /expandSelectionTrail\(node\.id\)/);
  assert.match(canvasSelection, /pendingScrollNodeId: options\.scroll \? node\.id : null/);
  assert.match(canvasSelection, /syncSelectionSurfaces\(/);
  assert.match(layerSelection, /setMixedSceneCommandSelection\(nextIds,/);
  assert.match(layerSelection, /toggleMixedSceneCommandSelection\(\[clickedLayerNodeId\],/);
  assert.match(layerSelection, /allowNonMovable: true/);
  assert.match(layerSelection, /primaryTreeId: layerNodeId/);
  assert.match(layerSelection, /forceInspector: true/);
  assert.doesNotMatch(layerSelection, /selectionController\.commit\(/);
});

test('selection-only canvas changes repaint the overlay without resubmitting the base scene', () => {
  const fastPath = sourceBetween(
    'function refreshSelectionChromeFast(options = {})',
    'function liveDesignFieldForTarget(target)',
  );

  assert.match(fastPath, /updateRenderHostOverlayOnly\(\)/);
  assert.doesNotMatch(fastPath, /\bupdateRenderHost\(\)/);
});

test('single document selections use the DOM frame and do not resubmit the mixed overlay', () => {
  const owner = sourceBetween(
    'function selectedNodeUsesDomSelectionChrome(node = selectedNode(), page = currentPage())',
    'function nativeLineSelectionPlacement(node, sceneBounds)',
  );
  const fastPath = sourceBetween(
    'function refreshSelectionChromeFast(options = {})',
    'function liveDesignFieldForTarget(target)',
  );

  assert.match(owner, /selectedDocumentCommandIds\(\)/);
  assert.match(owner, /if \(selectedDocumentIds\.length > 1\) \{\s*return false;\s*\}/);
  assert.match(owner, /selectedDocumentIds\.length > 1[\s\S]*nativeToolNodeUsesDomSelectionChrome/);
  assert.match(owner, /selectedDocumentIds\.length <= 1/);
  assert.match(fastPath, /refreshDocumentSelectionFrameDom\(sceneChromeSnapshot\.bounds\)/);
  assert.match(fastPath, /shouldUpdateOverlayForChromeTransition\(\{/);
  assert.match(fastPath, /previousHover: previousGpuHoverActive/);
  assert.match(fastPath, /nextHover: nextGpuHoverActive/);
  assert.match(fastPath, /updateRenderHostOverlayOnly\(\)/);
  assert.doesNotMatch(fastPath, /if \(selectedDomSelectionChrome\) \{\s*return false;/);
});

test('DOM selection chrome keeps its outline and size badge screen-stable while zooming', () => {
  const markup = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
    'function refreshDocumentSelectionFrameDom(sceneBounds = sceneChromeSnapshot?.bounds)',
  );

  assert.match(markup, /\(domSelectionChrome \|\| showHandles \|\| showRadiusHandles \|\| showTextPathControls\) \? localChromeCustomPropertyStyle\(\) : ''/);
  assert.match(viewerCss, /\.document-selection-frame\s*\{[^}]*box-shadow:\s*0 0 0 calc\(1\.5px \* var\(--local-chrome-inverse-scale, 1\)\)/s);
  assert.match(viewerCss, /\.local-frame-size-pill\s*\{[^}]*top:\s*calc\(100% \+ \(8px \* var\(--local-label-inverse-scale, 1\)\)\);/s);
  assert.doesNotMatch(viewerCss, /\.local-frame-size-pill\s*\{[^}]*bottom:/s);
  assert.match(viewerSource, /function localChromeInverseScale\(\) \{\s*const inverseScale = 1 \/ Math\.max\(Number\(state\.viewport\.scale\) \|\| 1, 0\.001\);\s*return Math\.round\(inverseScale \* 1_000_000\) \/ 1_000_000;/);
  assert.match(viewerCss, /\.local-resize-handle,[\s\S]*?width:\s*8px;[\s\S]*?border:\s*1px solid var\(--document-selection-color, #0d99ff\);[\s\S]*?transform:\s*scale\(var\(--local-chrome-inverse-scale, 1\)\);/);
  assert.match(viewerCss, /\.document-radius-handle\s*\{[^}]*width:\s*8px;[^}]*border:\s*1px solid var\(--document-selection-color, #0d99ff\);[^}]*transform:\s*scale\(var\(--local-chrome-inverse-scale, 1\)\);/s);
  assert.match(viewerCss, /\.local-resize-handle\[data-local-handle="start"\],[^}]*transform:\s*scale\(var\(--local-chrome-inverse-scale, 1\)\) rotate\(45deg\);/s);
});

test('the visible selected DOM frame label remains a document drag target', () => {
  const labelHit = sourceBetween(
    'function frameLabelAtClientPoint(clientX, clientY, options = {})',
    'function isHugSizingToken(value)',
  );

  assert.match(labelHit, /\.document-selection-frame \.local-frame-label--selected/);
  assert.match(labelHit, /selectedLabelClientRect\?\.width > 0/);
  assert.match(labelHit, /localX >= selectedLabelRect\.x - hitPaddingX/);
  assert.match(labelHit, /node: selected,/);
  assert.match(labelHit, /selectedDomLabel: true/);
  assert.match(labelHit, /frameLabelLayoutEntries\(stageRect, \{ includeOverlapping: true \}\)/);
});

test('DOM selection chrome keeps a rectangular transform box around rounded document paint', () => {
  const markup = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
    'function refreshDocumentSelectionFrameDom(sceneBounds = sceneChromeSnapshot?.bounds)',
  );
  const sync = sourceBetween(
    'function syncDocumentSelectionFrameDomForNode(',
    'function localDraftFrameHandlesMarkup(width, height)',
  );

  assert.match(markup, /height:\$\{height\}px;border-radius:0;/);
  assert.doesNotMatch(markup, /border-radius:\$\{radiusCss\(/);
  assert.match(sync, /selectionFrame\.style\.borderRadius = '0';/);
  assert.doesNotMatch(sync, /selectionFrame\.style\.borderRadius = radiusCss\(/);
});

test('DOM-owned imported selection badges preserve sizing-mode suffixes', () => {
  const markup = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
    'function refreshDocumentSelectionFrameDom(sceneBounds = sceneChromeSnapshot?.bounds)',
  );
  const pill = sourceBetween(
    'function localFrameSizePillMarkup(width, height, options = {})',
    'function selectedRotatedNodeUsesDomSelectionChrome(',
  );

  assert.match(markup, /text: selectionSizeText\(selected\)/);
  assert.match(pill, /String\(options\.text \|\| ''\)\.trim\(\)/);
  assert.match(pill, /\$\{widthLabel\} × \$\{heightLabel\}/);
});

test('resting imported instance selections keep numeric size without a canvas name', () => {
  const markup = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
    'function refreshDocumentSelectionFrameDom(sceneBounds = sceneChromeSnapshot?.bounds)',
  );
  const frameLabelEligibility = sourceBetween(
    'function isFrameLabelNode(node)',
    'function frameLabelEntries(page, viewportWorldBounds)',
  );
  const frameLabelPublication = sourceBetween(
    'const appendChromeFrameLabel = (node, worldRect, options = {}) => {',
    'if (!state.prototypePlaybackActive)',
  );

  assert.match(markup, /const showRestingSelectionLabel = restingSelectionMetadataVisible\(selected\)/);
  assert.match(markup, /const showSizePill = \(\s*!canvasOwnsSelectionLabels[\s\S]*domSelectionChrome/);
  assert.match(markup, /showRestingSelectionLabel && frameEligible && !canvasOwnsSelectionLabels/);
  assert.match(frameLabelEligibility, /restingSelectionMetadataVisible\(node\)/);
  assert.match(frameLabelPublication, /restingSelectionMetadataVisible\(node\)/);
});

test('imported text keeps Figma sizing-mode badges without generic transform handles', () => {
  const handleEligibility = sourceBetween(
    'function nodeSupportsDocumentResizeHandles(node)',
    'function nodeSupportsDocumentRotation(node)',
  );
  const sizeSuffix = sourceBetween(
    'function selectionSizeAxisSuffix(node, axis)',
    'function selectionSizeText(node)',
  );

  assert.match(handleEligibility, /node\.type === 'TEXT'[\s\S]*documentTextSelectionLineMetric\(node, node\.width, node\.height\)/);
  assert.doesNotMatch(sizeSuffix, /node\.type === 'TEXT'/);
  assert.match(sizeSuffix, /effectiveLayoutSizingModeForAxis\(node, axis, layout\)/);
});

test('imported text selection paints the bounded decoded baseline span', () => {
  const baselineMarkup = sourceBetween(
    'function documentTextSelectionLineMetrics(node, width = node?.width, height = node?.height)',
    'function componentSetCanvasAddVariantOwner(node)',
  );
  const selectionMarkup = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
    'function refreshDocumentSelectionFrameDom(sceneBounds = sceneChromeSnapshot?.bounds)',
  );

  assert.match(baselineMarkup, /sceneTextDecodedLineEntries\(node\)/);
  assert.match(baselineMarkup, /line\.baselineX \+ line\.lineWidth <= safeWidth \+ tolerance/);
  assert.match(baselineMarkup, /documentTextSelectionLineMetrics\(node, width, height\)/);
  assert.match(baselineMarkup, /lines\.map\(\(line, lineIndex\) =>/);
  assert.match(baselineMarkup, /data-document-text-selection-line="\$\{lineIndex\}"/);
  assert.match(baselineMarkup, /left:\$\{roundMetric\(line\.baselineX\)\}px;top:\$\{roundMetric\(line\.baselineY\)\}px;width:\$\{roundMetric\(line\.lineWidth\)\}px/);
  assert.match(selectionMarkup, /documentTextSelectionBaselineMarkup\(chromeNode, width, height\)/);
  assert.match(viewerCss, /\.document-text-selection-baseline\s*\{[^}]*box-shadow:\s*0 0 0 calc\(0\.5px \* var\(--local-chrome-inverse-scale, 1\)\)/s);
});

test('Layers-origin single selections expose position-constraint guides', () => {
  const visibility = sourceBetween(
    'function selectedConstraintGuidesShouldRender(node)',
    'function refreshGradientChromeForPicker()',
  );
  const node = { id: 'child', parentId: 'parent', type: 'RECTANGLE' };
  const state = { layerKeyboardNavigationActive: false };
  const ui = createPositionTestHarness(createPositionTestPresentation().read({ node }));
  const visible = Function('state', 'nodeById', 'nodeSupportsPositionConstraints',
    'resolveAutoLayoutChildContext', 'inspectorPositionUi', `${visibility};return selectedConstraintGuidesShouldRender;`)(
    state, new Map(), () => true, () => null, { readUi: () => ui.state().readUi() },
  );
  try {
    assert.equal(visible(node), false, 'resting canvas selection stays clean');
    state.layerKeyboardNavigationActive = true;
    assert.equal(visible(node), true, 'Layers-origin selection exposes constraints');
    state.layerKeyboardNavigationActive = false;
    ui.state().togglePreview();
    assert.equal(visible(node), true, 'React diagram preview exposes native guides');
    ui.state().togglePreview();
    assert.equal(visible(node), false);
    for (const axis of ['horizontal', 'vertical']) {
      ui.state().openMenu(axis, { left: 700, right: 884, top: 250, bottom: 274 });
      assert.equal(visible(node), true, `${axis} typed menu owns guides`);
      ui.state().closeMenu();
      assert.equal(visible(node), false);
    }
  } finally { ui.dispose(); }
});

test('resting Auto Layout selections keep internal guides hidden until a real hover target exists', () => {
  const autoLayoutChrome = sourceBetween(
    'function autoLayoutChromeForSelectedNode(node, worldRect = null)',
    'function selectionHierarchyChromeForNode(',
  );

  assert.match(autoLayoutChrome, /if \(!hover\) \{\s*return null;\s*\}/);
  assert.match(autoLayoutChrome, /if \(hover\?\.kind === 'padding'\)/);
  assert.match(autoLayoutChrome, /if \(hover\?\.kind === 'gap'\)/);
});

test('canvas Auto Layout gap hover preserves the active gap and paints Figma hatch plus value badge', () => {
  const hoverNormalization = sourceBetween(
    'function normalizeAutoLayoutHover(nextHover)',
    'function setAutoLayoutHover(nextHover)',
  );
  const autoLayoutChrome = sourceBetween(
    'function autoLayoutChromeForSelectedNode(node, worldRect = null)',
    'function selectionHierarchyChromeForNode(',
  );
  const controlsPaint = sourceBetween(
    'function drawSceneAutoLayoutControls(ctx, chromeSnapshot, stageRect, scale, panX, panY)',
    'function drawSceneSelectionDevIcon(',
  );
  const regionPaint = controlsPaint.slice(
    controlsPaint.indexOf('if (regions.length)'),
    controlsPaint.indexOf('if (guides.length)'),
  );

  assert.match(hoverNormalization, /index: Number\.isInteger\(Number\(nextHover\.index\)\)/);
  assert.match(hoverNormalization, /previousId: nextHover\.previousId \|\| null/);
  assert.match(hoverNormalization, /nextId: nextHover\.nextId \|\| null/);
  assert.match(hoverNormalization, /left\?\.index === right\?\.index/);
  assert.match(autoLayoutChrome, /const activeGapRegion = activeGapIndex >= 0 \? gapRegions\[activeGapIndex\] : null/);
  assert.match(autoLayoutChrome, /hover\.source === 'canvas' && activeGapRegion/);
  assert.match(autoLayoutChrome, /currentAutoLayoutGapValue\(node, layout\)/);
  assert.match(autoLayoutChrome, /activeGapRegion\.width \?\? activeGapRegion\.w/);
  assert.match(autoLayoutChrome, /activeGapRegion\.height \?\? activeGapRegion\.h/);
  assert.match(autoLayoutChrome, /\{ kind: 'gap' \}/);
  assert.match(regionPaint, /ctx\.fillStyle = `rgba\(\$\{rgb\}, 0\.08\)`/);
  assert.match(regionPaint, /const hatchGap = 5/);
  assert.doesNotMatch(regionPaint, /strokeRect/);
  assert.match(controlsPaint, /const gapBadge = badge\.kind === 'gap'/);
  assert.match(controlsPaint, /const badgeHeight = gapBadge \? 18 : 20/);
});

test('high-zoom pixel grid uses Figma cadence and adaptive 6% contrast paint', () => {
  const pixelGrid = sourceBetween(
    'function drawScenePixelGrid(ctx, stageRect, scale, panX, panY, insets)',
    'function rulerGuidesForCurrentPage()',
  );

  assert.match(pixelGrid, /positiveModulo\(\(Number\(panX\) \|\| 0\) \+ \(Number\(insets\?\.left\) \|\| 0\), safeScale\)/);
  assert.match(pixelGrid, /\['rgba\(255, 255, 255, 0\.06\)', 'rgba\(0, 0, 0, 0\.06\)'\]/);
  assert.match(pixelGrid, /Math\.round\(startX \+ \(index \* safeScale\)\) \+ 0\.5/);
  assert.match(pixelGrid, /Math\.round\(startY \+ \(index \* safeScale\)\) \+ 0\.5/);
});

test('ruler labels stay on their ticks instead of drifting half an interval', () => {
  const rulers = sourceBetween(
    'function drawSceneRulers(ctx, stageRect, scale, panX, panY, insets)',
    'function drawSceneChromeLayer()',
  );

  assert.match(rulers, /const labelX = utils\.clamp\(screenX, gutter \+ 14, stageRect\.width - 14\)/);
  assert.match(rulers, /const labelY = utils\.clamp\(screenY, gutter \+ 14, stageRect\.height - 14\)/);
  assert.doesNotMatch(rulers, /majorSpacingPx \* 0\.5/);
});

test('ruler selection bands label all parent-relative edges', () => {
  const rulers = sourceBetween(
    'function drawSceneRulers(ctx, stageRect, scale, panX, panY, insets)',
    'function drawSceneChromeLayer()',
  );

  assert.match(rulers, /rulerSelectionCoordinateEdges\([\s\S]*sceneChromeSnapshot\.rulerSelectionRect,[\s\S]*activeScopeRect/);
  assert.match(rulers, /rulerSelectionCoordinates\.left/);
  assert.match(rulers, /rulerSelectionCoordinates\.right/);
  assert.match(rulers, /rulerSelectionCoordinates\.top/);
  assert.match(rulers, /rulerSelectionCoordinates\.bottom/);
  assert.match(rulers, /ctx\.fillStyle = `rgba\(\$\{FIGMA_CANVAS_CHROME_BLUE_RGB\}, 0\.26\)`/);
  assert.match(rulers, /const leftLabelExtent = Math\.max\([\s\S]*, 24\)/);
  assert.match(rulers, /ctx\.fillRect\(selectionLeft - leftLabelExtent, 0, leftLabelExtent, gutter\)/);
  assert.match(rulers, /ctx\.fillRect\(selectionRight, 0, rightLabelExtent, gutter\)/);
  assert.match(rulers, /ctx\.fillStyle = FIGMA_CANVAS_CHROME_BLUE/);
});

test('shared Layers rows expose Figma treegrid selection and expansion state', () => {
  const renderLayers = viewerFunctionSource(viewerSource, 'renderLayers');
  const updateSelectionDom = sourceBetween(
    'function updateLayerSelectionDom(layerTree = buildLayerTreeForPage(currentPage()))',
    '\n    function ',
  );

  assert.match(updateSelectionDom, /row\.setAttribute\('aria-selected', sel \? 'true' : 'false'\)/);
  assert.match(renderLayers, /layersUi\.publishLayersTree\(\)/);
  const normal = renderLayersRows([
    layerRow('parent', { hasChildren: true, expanded: true }),
    layerRow('child', { parentId: 'parent', depth: 1 }),
    layerRow('leaf'),
  ], { primaryId: 'child', directIds: ['child'], paintedIds: ['child'], ancestorIds: ['parent'] });
  assert.match(normal, /class="layer-tree" role="treegrid" aria-label="Layers"/);
  assert.match(layerOpening(normal, 'parent'), /role="row" aria-level="0" aria-selected="false" aria-expanded="true"/);
  assert.match(layerOpening(normal, 'child'), /role="row" aria-level="1" aria-selected="true"/);
  assert.doesNotMatch(layerOpening(normal, 'child'), /aria-expanded=/);
  assert.doesNotMatch(layerOpening(normal, 'leaf'), /aria-expanded=/);
  assert.match(layerOpening(normal, 'child'), /tabindex="0"/);
  assert.deepEqual(['parent', 'child', 'leaf'].filter(id => /tabindex="0"/.test(layerOpening(normal, id))), ['child']);
  assert.equal((normal.match(/class="layer-main" role="gridcell"/g) || []).length, 3);
  const collapsed = renderLayersRows([layerRow('parent', { hasChildren: true, expanded: false }), layerRow('leaf')]);
  assert.match(layerOpening(collapsed, 'parent'), /aria-selected="false" aria-expanded="false"/);
  assert.match(componentsSource, /className="layer-tree" role="treegrid" aria-label="Components"/);
});

test('resting Layers rows retain current live Figma spacing and default cursor', () => {
  assertThemedDeclaration('.layer-toggle', '--fpl-icon-color', '--ui-neutral-channel', '255, 255, 255', 'rgba(255, 255, 255, 0.4)', 'rgba(0, 0, 0, 0.4)', { prefix: 'rgba(', suffix: ', 0.4)' });
  assertThemedDeclaration('.layer-toggle:hover', 'color', '--ui-text', '#ffffff', '#ffffff', 'rgba(0, 0, 0, .9)');
  assertThemedDeclaration('.layer-row-control:hover', 'background', '--ui-selection-soft', '#4a5878', '#4a5878', '#e5f4ff');
  const expanded = renderLayersRows([layerRow('parent', { depth: 2, hasChildren: true, expanded: true })]);
  const collapsed = renderLayersRows([layerRow('parent', { depth: 2, hasChildren: true, expanded: false })]);
  const leaf = renderLayersRows([layerRow('leaf', { depth: 2 })]);
  assert.match(expanded, /class="layer-toggle"[^>]*tabindex="-1"[^>]*aria-hidden="true"/);
  assert.doesNotMatch(expanded, /aria-label="(?:Collapse|Expand) layer"/);
  assert.match(expanded, /data-fpl-icon-size="16"/);
  assert.match(expanded, /fill="var\(--fpl-icon-color, var\(--color-icon\)\)"/);
  assert.equal((expanded.match(/class="layer-indent"/g) || []).length, 2);
  assert.match(expanded, /d="M9\.768 6\.768/);
  assert.match(collapsed, /d="M6\.768 5\.525/);
  assert.match(leaf, /class="layer-spacer"/);
  assert.doesNotMatch(leaf, /class="layer-toggle"/);
  assert.match(
    viewerCss,
    /\.layer-tree\s*\{[^}]*padding:\s*4px 0 16px;/s,
  );
  assert.match(
    viewerCss,
    /\.layer-row\s*\{[^}]*padding:\s*0 8px;[^}]*cursor:\s*default;/s,
  );
  assert.match(
    viewerCss,
    /\.layer-row::before\s*\{[^}]*left:\s*8px;[^}]*right:\s*0;/s,
  );
  assert.doesNotMatch(
    viewerCss,
    /\.layer-row\[draggable="true"\]\s*\{[^}]*cursor:\s*grab;/s,
  );
  assert.match(
    viewerCss,
    /\.layer-toggle,\s*\.layer-spacer\s*\{[^}]*width:\s*24px;/s,
  );
  assert.match(
    viewerCss,
    /\.layer-toggle\s*\{[^}]*--fpl-icon-color:\s*rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.4\);[^}]*cursor:\s*default;[^}]*padding:\s*0 4px;[^}]*justify-content:\s*normal;[^}]*transition:\s*none;/s,
  );
  assert.match(
    viewerCss,
    /\.layer-toggle:hover\s*\{[^}]*background:\s*transparent;[^}]*color:\s*var\(--ui-text, #ffffff\);/s,
  );
  assert.doesNotMatch(
    viewerCss,
    /\.layer-toggle:(?:hover|focus|focus-visible|active)[^{]*\{[^}]*--fpl-icon-color:/s,
  );
  assert.match(
    viewerCss,
    /\.layer-icon-wrap\s*\{[^}]*height:\s*var\(--selection-height\);[^}]*margin-left:\s*-4px;/s,
  );
  assert.match(
    viewerCss,
    /\.layer-main\s*\{[^}]*height:\s*var\(--selection-height\);/s,
  );
  assert.match(
    viewerCss,
    /\.layer-name\s*\{[^}]*height:\s*16px;[^}]*padding:\s*0;[^}]*line-height:\s*16px;/s,
  );
  assert.match(
    viewerCss,
    /\.layer-name\s*\{[^}]*height:\s*16px;[^}]*line-height:\s*16px;/s,
  );
  assert.match(
    viewerCss,
    /\.layer-row-control\s*\{[^}]*cursor:\s*default;/s,
  );
  assert.match(
    viewerCss,
    /\.layer-row-control\s*\{[^}]*--fpl-icon-color:\s*var\(--ui-text, #ffffff\);[^}]*--fpl-icon-color-3:\s*rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.4\);[^}]*border-radius:\s*5px;[^}]*transition:\s*none;/s,
  );
  assert.match(
    viewerCss,
    /\.layer-row-control:hover\s*\{[^}]*background:\s*var\(--ui-selection-soft, #4a5878\);/s,
  );
  assert.match(
    viewerCss,
    /\.layer-row-control:active\s*\{[^}]*background:\s*rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.1\);/s,
  );
  assert.match(
    viewerCss,
    /\.layer-row-control:focus-visible\s*\{[^}]*outline:\s*1px solid #0c8ce9;[^}]*outline-offset:\s*1px;/s,
  );
});

test('document and local canvas modifier clicks share the owner-qualified selection pipeline', () => {
  const setup = sourceBetween(
    'const {\n      selectedLocalObjectIds,',
    'const renderHosts = {',
  );
  const documentSelection = sourceBetween(
    'function setDocumentCommandSelection(ids, options = {})',
    'function selectAllDocumentNodesOnCurrentPage()',
  );
  assert.match(setup, /setMixedSceneCommandSelection,/);
  assert.match(setup, /toggleMixedSceneCommandSelection,/);
  assert.match(documentSelection, /return setMixedSceneCommandSelection\(unique,/);
  assert.match(documentSelection, /return toggleMixedSceneCommandSelection\(ids, options\)/);
  assert.match(selectionStateSource, /function toggleLocalObjectCommandSelection[\s\S]*return toggleMixedSceneCommandSelection\(treeIds, options\)/);
  assert.match(selectionStateSource, /selectedLayerTreeIds: entries\.map\(\(entry\) => entry\.treeId\)/);
});

test('ordinary multi-selection outlines every affine member without peer badges', () => {
  const set = { id: 'set', type: 'COMPONENT_SET' };
  const entries = ['a', 'b'].map((id, index) => ({
    nodeId: id,
    node: { id, name: id, type: 'RECTANGLE', parentId: 'set', width: 200, height: 100 },
    worldRect: { x: index * 300, y: 0, width: 220, height: 150 },
    worldQuad: [{ x: index * 300, y: 30 }, { x: index * 300 + 190, y: 0 }, { x: index * 300 + 220, y: 120 }, { x: index * 300 + 30, y: 150 }],
  }));
  const buildHierarchy = new Function(
    'selectedDocumentUsesLayerPeerChrome', 'selectedDocumentUsesPrototypeInteractionPeerChrome',
    'state', 'shortType', 'CONST', 'selectionChromeStrokeColorForNode', 'selectedDocumentPeerSelectionSizeText',
    `${sourceBetween('function selectedDocumentMultiChromeHierarchy(', 'function selectedNodeResizeRect(')}; return selectedDocumentMultiChromeHierarchy;`,
  )(
    (selected) => selectionUsesPeerChrome({
      entries: selected,
      layerKeyboardNavigationActive: true,
      nodeById: new Map([[set.id, set]]),
      isVariantNode: (node) => node?.type === 'VARIANT',
      isComponentSetNode: (node) => node?.type === 'COMPONENT_SET',
    }),
    () => false, {}, (type) => type,
    { FIGMA_COMPONENT_CHROME_COLOR: '#9747ff' }, () => '#3f8ae2', () => '200 × 100',
  );
  const members = buildHierarchy(entries, 'b');
  assert.deepEqual(members.map((entry) => entry.kind), ['selected-member', 'selected-member']);
  assert.deepEqual(members.map((entry) => entry.badgeText), ['', '']);
  assert.deepEqual(members.map((entry) => entry.worldQuad), entries.map((entry) => entry.worldQuad));
  assert.deepEqual(members.map((entry) => entry.primary), [false, true]);
  assert.deepEqual(buildHierarchy(entries.slice(0, 1), 'a'), []);
  const variants = entries.map((entry) => ({ ...entry, node: { ...entry.node, type: 'VARIANT' } }));
  assert.deepEqual(buildHierarchy(variants, 'b').map((entry) => [entry.kind, entry.badgeText]), [
    ['selected-peer', '200 × 100'], ['selected-peer', '200 × 100'],
  ]);
});

test('the union paints corner handles while preserving invisible edge hit targets', () => {
  const modes = new Function(`${sourceBetween('function selectionHandleModeForNode(', 'function selectionHandlePositionsForScreenRect(')}; return { hit: selectionHandleModeForNode, paint: selectionPaintHandleModeForNode };`)();
  assert.equal(modes.hit({ type: 'RECTANGLE' }), 'all');
  assert.equal(modes.paint({}, [{}, {}]), 'corners');
  assert.equal(modes.paint({}, [{}]), 'all');
});

test('sibling-variant multi-selection publishes peers while ordinary Layers and canvas selection keep union handles', () => {
  const unionChrome = sourceBetween(
    'function selectedDocumentUnionChromeRect(',
    'function selectedDocumentMultiChromeHierarchy(',
  );
  const peerChrome = sourceBetween(
    'function selectedDocumentMultiChromeHierarchy(',
    'function selectedNodeResizeRect(',
  );
  const handleHit = sourceBetween(
    'function selectionHandleAtClientPoint(',
    'function selectionRotationHandleAtClientPoint(',
  );
  const renderHostSignature = sourceBetween(
    'function renderHostSnapshotSignature(',
    'function buildRenderHostSnapshots(',
  );
  const previewChrome = sourceBetween(
    'function syncDocumentNodePreviewInteractionVisuals(',
    'function updateDesignPropertyFieldPreview(',
  );
  const hierarchyPaint = sourceBetween(
    'function drawSceneSelectionHierarchyBadge(',
    'function drawSceneConstraintGuides(',
  );

  assert.match(unionChrome, /unionRenderRects\(entries\.map/);
  assert.match(unionChrome, /selectedDocumentEffectiveChromeRect/);
  assert.match(unionChrome, /selectedDocumentSelectionSizeText/);
  assert.doesNotMatch(unionChrome, /layerKeyboardNavigationActive/);
  assert.match(unionChrome, /selectionUsesPeerChrome\(\{/);
  assert.match(unionChrome, /isVariantNode,/);
  assert.match(unionChrome, /isComponentSetNode,/);
  assert.match(peerChrome, /selectedDocumentUsesLayerPeerChrome\(entries\)/);
  assert.match(peerChrome, /kind: prototypeInteractionPeerChrome[\s\S]*'selected-prototype-interaction'[\s\S]*peerChrome \? 'selected-peer' : 'selected-member'/);
  assert.match(peerChrome, /worldQuad: entry\.worldQuad/);
  assert.match(peerChrome, /badgeText: \([\s\S]*prototypeInteractionPeerChrome[\s\S]*state\.componentVariantMultiEdit === true[\s\S]*state\.showDimensionsOnObjects === false[\s\S]*selectedDocumentPeerSelectionSizeText\(entry\.node\)/);
  assert.match(peerChrome, /strokeColor: prototypeInteractionPeerChrome \|\| state\.componentVariantMultiEdit === true[\s\S]*CONST\.FIGMA_COMPONENT_CHROME_COLOR[\s\S]*selectionChromeStrokeColorForNode\(entry\.node\)/);
  assert.match(viewerSource, /function selectedDocumentPeerSizeAxisText\(node, axis\)[\s\S]*minValue > 0 && Math\.abs\(value - minValue\) <= 0\.01[\s\S]*' \(min\)'/);
  assert.match(viewerSource, /function selectedDocumentPeerSelectionSizeText\(node\)[\s\S]*selectedDocumentPeerSizeAxisText\(node, 'width'\)[\s\S]*selectedDocumentPeerSizeAxisText\(node, 'height'\)/);
  assert.doesNotMatch(peerChrome, /badgeText: selectionSizeText\(entry\.node\)/);
  assert.match(viewerSource, /selectedCornerRadius: selectedChromeEntries\.length > 1 \? 0/);
  assert.match(viewerSource, /selectedDocumentSelectionSizeText\(selectedChromeEntries, selected\)/);
  assert.match(viewerSource, /function selectedNodeResizeRect\(node\)[\s\S]*selectedDocumentEffectiveChromeRect\(entries, selectionChromeRectForNode\(node\)\)/);
  assert.match(previewChrome, /effectiveSelectedPreviewRect = selectedDocumentEffectiveChromeRect\(selectedChromeEntries, selectedPreviewRect\)/);
  assert.match(previewChrome, /gpuSceneSnapshot\.selectedRect = suppressSelectionChrome \|\| selectedDomSelectionChrome \|\| usesLayerPeerChrome \? null : effectiveSelectedPreviewRect/);
  assert.match(handleHit, /selectedDocumentUsesLayerPeerChrome\(\)/);
  assert.match(viewerSource, /showSelectionHandles: !state\.prototypePlaybackActive && !suppressSelectionChromeForPreview && !selectedDomSelectionChrome && !usesLayerPeerChrome/);
  assert.match(hierarchyPaint, /entry\.kind === 'selected-peer'/);
  assert.match(hierarchyPaint, /screenQuad\.slice\(1\)\.forEach\(\(point\) => ctx\.lineTo/);
  assert.match(hierarchyPaint, /drawSceneSelectionHierarchyBadge\(ctx, entry, screenRect, stageRect\)/);
  assert.match(viewerSource, /layerPeerChromeNodeIds\.has\(entry\?\.nodeId\)/);
  assert.match(viewerSource, /!usesLayerPeerChrome &&[\s\S]*!sceneChromeSnapshot\.frameLabels\.some/);
  assert.match(renderHostSignature, /selectedStrokeColor/);
});

test('mixed inspector selection retains owner identity and commits one atomic branch translation', () => {
  const selectionModel = sourceBetween(
    'function selectedInspectorSelectionModel()',
    'function commitInspectorSelectionTranslations(',
  );
  const translationCommit = sourceBetween(
    'function commitInspectorSelectionTranslations(',
    'function inspectorMultiSelectionBounds(',
  );

  assert.match(selectionModel, /selectedMixedSceneEntries\(layerTree, \{ allowNonMovable: true \}\)/);
  assert.match(selectionModel, /sceneNodeKey\('local', record\.id\)/);
  assert.match(selectionModel, /sceneNodeKey\('document', record\.id\)/);
  assert.match(selectionModel, /primary: entries\.find\(\(entry\) => entry\.primary\)/);
  assert.match(translationCommit, /hierarchy\.childKeys\(key\)/);
  assert.match(translationCommit, /moveNodeRecord\(cloneNodeRecord\(record\), dx, dy, \{/);
  assert.match(translationCommit, /visitBranch\(childKey, dx, dy, false, seen\)/);
  assert.match(translationCommit, /visitBranch\(rootEntry\.key, dx, dy, true\)/);
  assert.match(translationCommit, /moveLocalObject\(cloneLocalObject\(record\), dx, dy\)/);
  assert.match(translationCommit, /withRealtimeNodeMirrorSuppressed/);
  assert.match(translationCommit, /mirrorNodeMutationBatchToRealtime/);
  assert.match(translationCommit, /renderCanvas\(false, \{\s*skipInspector: true/);
  assert.match(viewerSource, /keys: auditInspectorSelection\.entries\.map\(\(entry\) => entry\.key\)/);
  assert.match(viewerSource, /rootCount: auditInspectorSelection\.rootEntries\.length/);
});

test('deep-link bootstrap seeds the complete selection through the shared controller', () => {
  const normalizeLocationId = sourceBetween(
    'function normalizedViewerLocationId(value)',
    'function viewerLocationState()',
  );
  const locationSelection = sourceBetween(
    'function applyViewerLocationState(options = {})',
    'function setFileName(',
  );

  assert.match(normalizeLocationId, /nodeById\.has\(raw\) \|\| pageById\.has\(raw\)/);
  assert.match(normalizeLocationId, /return normalizeViewerLocationId\(raw\)/);
  assert.match(locationSelection, /selectionController\.commit\(\{/);
  assert.match(locationSelection, /!isUserVisiblePage\(pageById\.get\(nextPageId\)\)/);
  assert.match(locationSelection, /targetKind: 'doc'/);
  assert.match(locationSelection, /resolveViewerLayerTreeSelection\(\{/);
  assert.match(locationSelection, /requestedLayerTreeId: locationState\.layerTreeId/);
  assert.match(locationSelection, /selectedLayerTreeId: restoredLayerTreeId/);
  assert.match(locationSelection, /selectedLayerTreeIds: \[restoredLayerTreeId\]/);
  assert.doesNotMatch(locationSelection, /expandSelectionTrail\(nextSelectedId\)/);
  assert.match(locationSelection, /layerTree && restoredLayerTreeId !== nextSelectedId[\s\S]*expandLayerSelectionTrail\(layerTree, restoredLayerTreeId\)/);
  assert.match(locationSelection, /restoreSelectionCamera: restoredNodeSelection && options\.preserveSelectionZoom !== false/);
  assert.doesNotMatch(locationSelection, /state\.viewport\.pageId = nextPageId/);
  assert.match(locationSelection, /targetKind: 'page'/);
  assert.doesNotMatch(locationSelection, /state\.selectedId\s*=/);
  assert.doesNotMatch(locationSelection, /state\.selectedLayerTreeId\s*=/);
});

test('restored URL node selection preserves zoom without skipping the cold full-scene render', () => {
  const hashRestore = sourceBetween(
    "window.addEventListener('hashchange', () => {",
    'const imageUploadController = createImageUploadController({',
  );
  const bootstrapRestore = sourceBetween(
    'state.persistenceKey = buildPersistenceKey();',
    '// Inspector modules',
  );
  const zoomSelection = sourceBetween(
    "case 'view.zoom-selection': {",
    "case 'view.previous-page':",
  );
  const fitTarget = sourceBetween(
    'function fitTarget(page, pageBoundsValue, options = {})',
    'function focusRootNode(node, page)',
  );
  const visiblePageFitBounds = sourceBetween(
    'function visiblePageFitBounds(page)',
    'function pageBounds(page)',
  );

  assert.match(hashRestore, /preserveSelectionZoom: true/);
  assert.match(bootstrapRestore, /const restoredNodeSelection = !!\(/);
  assert.match(
    bootstrapRestore,
    /const viewportCameraRestored = \(\s*localHistoryReloadSelectionApplied\s*\|\| restoreViewportCamera\(\)\s*\)/,
  );
  assert.match(
    bootstrapRestore,
    /renderInitialBootstrapFrame\(\{[\s\S]*?restoreSelectionCamera: restoredNodeSelection,[\s\S]*?preserveViewportCamera: viewportCameraRestored && !restoredNodeSelection/,
  );
  assert.doesNotMatch(bootstrapRestore, /render\(!restoredNodeSelection\)/);
  assert.match(viewerSource, /fitViewport\(forceFit, \{\s*preserveViewportZoom: options\.restoreSelectionCamera === true/);
  assert.match(viewerSource, /options\.restoreSelectionCamera === true[\s\S]*centerNodeInViewport\(selected\)[\s\S]*state\.pendingCenterNodeId = null/);
  assert.match(
    zoomSelection,
    /String\(selection\.entries\[0\]\?\.record\?\.type \|\| ''\)\.toUpperCase\(\) === 'SECTION'[\s\S]*singleSectionEntry\?\.worldRect \|\| selectionVisibleWorldBounds\(/,
  );
  assert.match(viewerSource, /function fitSceneRectInViewport\(sceneRect, options = \{\}\)[\s\S]*: 40;/);
  assert.match(
    zoomSelection,
    /singleTextEntry[\s\S]*fitSceneRectInViewport\(sceneRect, \{[\s\S]*paddingX: singleTextEntry \? 37 : 40,/,
  );
  assert.match(fitTarget, /options\.fullPage === true[\s\S]*key: `page:\$\{page\.id\}:full`/);
  assert.match(
    visiblePageFitBounds,
    /childrenById\.get\(page\.id\)[\s\S]*nodeEffectivelyVisible\(node\)[\s\S]*unionWorldRects\(visibleTopLevelRects\)/,
  );
  assert.match(
    visiblePageFitBounds,
    /clipRectFromNode\(node\) \|\| displayRectForNode\(node\)/,
    'page fit must use authored top-level bounds before paint overflow',
  );
  assert.match(
    fitTarget,
    /options\.fullPage === true[\s\S]*const paintBounds = visiblePageFitBounds\(page\)[\s\S]*if \(pageSelectionActive\(page\)\)[\s\S]*const paintBounds = visiblePageFitBounds\(page\)/,
  );
  assert.match(viewerSource, /case 'view\.zoom-fit':[\s\S]*renderCanvas\(true, \{ fitFullPage: true \}\)/);
});

test('every visited page camera survives a same-tab reload independently from local scene persistence', () => {
  const viewportPersistence = sourceBetween(
    'function buildViewportPersistenceKey()',
    'function buildSidebarUiPrefsKey()',
  );
  const viewportLifecycle = sourceBetween(
    "window.addEventListener('hashchange', () => {",
    'const imageUploadController = createImageUploadController({',
  );

  assert.match(viewportPersistence, /figma-viewer:viewport:/);
  assert.match(viewportPersistence, /const documentId = String\(viewerContext\.documentId \|\| ''\)\.trim\(\)/);
  assert.match(viewportPersistence, /documentId\s*\? `document:\$\{documentId\}`\s*:\s*\(viewerContext\.manifestUrl/);
  assert.match(viewportPersistence, /serializePageViewportCameraState\(/);
  assert.match(viewportPersistence, /pageViewportCameraByPageId,\s*state\.pageId,\s*state\.viewport/);
  assert.match(viewportPersistence, /window\.sessionStorage\.setItem/);
  assert.match(viewportPersistence, /hydratePageViewportCameraState\(parsed, pageViewportCameraByPageId\)/);
  assert.match(viewportPersistence, /restorePageViewportCamera\(pageViewportCameraByPageId, state\.pageId, state\.viewport\)/);
  assert.match(viewportLifecycle, /window\.addEventListener\('pagehide', persistViewportCamera\)/);
  assert.match(
    viewerSource,
    /const viewportCameraRestored = \(\s*localHistoryReloadSelectionApplied\s*\|\| restoreViewportCamera\(\)\s*\)/,
  );
  assert.match(viewerSource, /preserveViewportCamera: viewportCameraRestored/);
  assert.doesNotMatch(viewportPersistence, /persistLocalScene/);
});

test('realtime-only deep-link selections restore after their node snapshot hydrates', () => {
  const viewerLocation = sourceBetween(
    'let pendingViewerLocationSelectionId',
    'function setFileName(',
  );
  const nodeSync = viewerFunctionSource(viewerSource, 'syncNodeRecord');

  assert.match(viewerLocation, /pendingViewerLocationSelectionId = requestedSelectionId/);
  assert.match(viewerLocation, /if \(!applyViewerLocationState\(\{ center: false, render: true \}\)\) \{/);
  assert.match(viewerLocation, /focusDocumentSelection\(requestedNodeId, \{\s*center: false,\s*scroll: false/);
  assert.match(nodeSync, /nodeById\.set\(nodeId, nextNode\)[\s\S]*schedulePendingViewerLocationSelectionRestore\(nodeId\)/);
});

test('realtime page hydration preserves the camera unless it actually switches pages', () => {
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const realtimePageRender = sourceBetween(
    'function renderAfterRealtimePageMutation(previousPageId)',
    'function applyRealtimeNodeSnapshot(nodesMap)',
  );

  assert.match(realtimeBinding, /const previousPageId = state\.pageId;[\s\S]*applyRealtimePagesSnapshot\(rt\.pages\)[\s\S]*renderAfterRealtimePageMutation\(previousPageId\)/);
  assert.match(realtimeBinding, /rt\.pages\.observeDeep[\s\S]*const previousPageId = state\.pageId;[\s\S]*renderAfterRealtimePageMutation\(previousPageId\)/);
  assert.match(realtimePageRender, /const activePageChanged = previousPageId !== state\.pageId/);
  assert.match(realtimePageRender, /if \(activePageChanged\) \{\s*render\(true\)/);
  assert.match(realtimePageRender, /render\(false, \{\s*preserveViewportCamera: true/);
});

test('browser viewport resize preserves the active camera and visible raster', () => {
  const viewportResize = sourceBetween(
    'let viewportResizeRenderFrame = 0;',
    "window.addEventListener('hashchange', () => {",
  );

  assert.match(viewportResize, /invalidateSceneStageRectCache\(\);[\s\S]*syncAsideLayout/);
  assert.match(viewportResize, /renderCanvas\(false, \{/);
  assert.match(viewportResize, /skipInspector: true/);
  assert.match(viewportResize, /preserveViewportCamera: true/);
  assert.match(viewportResize, /preserveSceneDocumentRaster: true/);
  assert.match(viewportResize, /preservePendingSceneDocumentRaster: true/);
  assert.match(viewportResize, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(viewportResize, /requestAnimationFrame/);
  assert.doesNotMatch(viewportResize, /renderCanvas\(true/);
  assert.match(viewerSource, /preserveViewportZoom: options\.restoreSelectionCamera === true \|\| options\.preserveViewportCamera === true/);
  assert.match(viewerSource, /options\.preserveViewportCamera !== true &&\s*!fullPagePaint/);
  assert.match(viewerCss, /html\s*\{[^}]*overflow:\s*hidden;/s);
});

test('created native and local nodes enter the authoritative layer tree before selection', () => {
  const nativeCreation = sourceBetween(
    'function createNativeDocumentNodeFromDraft(draft, options = {})',
    'function nativeVectorPathRecord(',
  );
  const localCreation = sourceBetween(
    'function finishDraft(event)',
    'function cancelDraftInteraction(event = null)',
  );

  assert.match(nativeCreation, /syncNodeRecord\(nextNode\.id, nextNode\)/);
  assert.match(nativeCreation, /childrenById\.set\(parentId, siblingIds\)/);
  assert.match(nativeCreation, /structuralMutationFinalize\(nextNode\.id,/);

  const appendIndex = localCreation.indexOf('appendLocalObjectToCachedLayerTree(nextObject)');
  const selectIndex = localCreation.indexOf('focusLocalObjectSelection(nextObject.id, { render: false, skipLayerTree: true })');
  assert.notEqual(appendIndex, -1);
  assert.notEqual(selectIndex, -1);
  assert.ok(appendIndex < selectIndex, 'local creation must update the cached tree before selecting without a rebuild');
  assert.match(localCreation, /layerTreeCacheByPageId\.clear\(\)/);
});

test('layer visibility and lock batches dispatch imported, virtual, and local ownership correctly', () => {
  const visibility = sourceBetween(
    'function toggleLayerTreeVisibilitySelection(',
    'function toggleLayerTreeLockSelection(',
  );
  const lock = sourceBetween(
    'function toggleLayerTreeLockSelection(',
    'function toggleNodeAutoLayout(',
  );

  assert.match(visibility, /setNodeVisibility\(nodeId, targetVisible\)/);
  assert.match(visibility, /setVirtualLayerVisibility\(virtualId, targetVisible/);
  assert.match(visibility, /setLocalObjectVisibility\(objectId, targetVisible\)/);
  assert.match(visibility, /withLocalHistorySuppressed\(/);
  assert.match(visibility, /const previousSelectionState = captureInspectorSelectionState\(\)/);
  assert.match(visibility, /selectLayerBatchMutationTarget\(layerNode, layerTree\)/);
  assert.match(visibility, /refreshAfterLayerBatchMutation\(\{\s*previousSelectionState,/);

  assert.match(lock, /setNodeLock\(nodeId, targetLocked\)/);
  assert.match(lock, /setLocalObjectLock\(objectId, targetLocked\)/);
  assert.match(lock, /withLocalHistorySuppressed\(/);
  assert.match(lock, /const previousSelectionState = captureInspectorSelectionState\(\)/);
  assert.match(lock, /selectLayerBatchMutationTarget\(layerNode, layerTree\)/);
  assert.match(lock, /refreshAfterLayerBatchMutation\(\{\s*previousSelectionState,/);
});

test('layer batch mutations use the shared atomic selection and surface pipeline', () => {
  const selection = sourceBetween(
    'function selectLayerBatchMutationTarget(',
    'function refreshAfterLayerBatchMutation(',
  );
  const refresh = sourceBetween(
    'function refreshAfterLayerBatchMutation(',
    'function toggleLayerTreeVisibilitySelection(',
  );

  assert.match(selection, /focusDocumentSelection\(layerNode\.id,/);
  assert.match(selection, /focusLocalObjectSelection\(layerNode\.layerLocalObjectId,/);
  assert.match(selection, /selectionController\.commit\(\{/);
  assert.match(refresh, /syncSelectionSurfaces\(\{/);
  assert.doesNotMatch(refresh, /state\.selectedLayerTreeId\s*=/);
  assert.doesNotMatch(refresh, /renderInspector\(\)/);
  assert.doesNotMatch(refresh, /renderCanvas\(/);
});

test('Enter selects every direct child while ArrowRight enters the first visibly rendered child', () => {
  const navigation = sourceBetween(
    'function runLayerNavigationShortcutCommand(commandId, event = null)',
    'function handleEditorShortcutKeydown(event)',
  );

  assert.match(navigation, /const visibleChildIds = displayLayerOrder\([\s\S]*?activeLayerTree\.byId\.get\(currentId\) \|\| null,[\s\S]*?\);/);
  assert.match(navigation, /const firstVisibleChildId = visibleChildIds\[0\]/);
  assert.match(navigation, /event\?\.key === 'Enter'[\s\S]*?setMixedSceneCommandSelection\(visibleChildIds,[\s\S]*?primaryTreeId: firstVisibleChildId,[\s\S]*?renderSidebar: true/);
  assert.match(navigation, /navigateLayerTreeSelection\(firstVisibleChildId, activeLayerTree\)/);
  assert.doesNotMatch(navigation, /layerTreeDisplayOrder\(childIds\)/);
  assert.match(
    viewerSource,
    /directionalKey[\s\S]*?\(selectedDocumentCommandIds\(\)\.length \|\| selectedLocalCommandIds\(\)\.length\)[\s\S]*?!layerNavigationTarget[\s\S]*?directionalKey === 'ArrowLeft'[\s\S]*?selection\.nudge-left/,
  );
});

test('Shift+Enter selects the parent through the shared Layers selection owner', () => {
  const parentCommand = sourceBetween(
    "function selectParentLayerCommand(sourceLayerNodeId = '')",
    'function selectedLayerTreeActionId()',
  );
  const shortcutMap = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(commandId, event = null)',
  );
  const commandDispatch = sourceBetween(
    'function runEditorShortcutCommand(commandId, event = null)',
    'function shortcutCommandForKeydown(event)',
  );

  assert.match(shortcutMap, /event\.key === 'Enter'[\s\S]*event\.shiftKey[\s\S]*selectedDocumentCommandIds\(\)\.length \|\| selectedLocalCommandIds\(\)\.length[\s\S]*return 'selection\.select-parent'/);
  assert.match(commandDispatch, /case 'selection\.select-parent':[\s\S]*return selectParentLayerCommand\(\)/);
  assert.match(parentCommand, /explicitSourceId \|\| currentLayerSelectionId\(layerTree\) \|\| state\.selectedId/);
  assert.match(parentCommand, /const parentId = currentEntry\?\.parentId \|\| ''/);
  assert.match(parentCommand, /navigateLayerTreeSelection\(parentId, layerTree, \{[\s\S]*center: false/);
  assert.doesNotMatch(parentCommand, /renderCanvas\(true|pendingCenterNodeId|centerNodeInViewport/);
});

test('Layers keyboard range navigation preserves the anchor through the shared selection owner', () => {
  const commandDispatch = sourceBetween(
    "case 'layer.navigate-down':",
    'function shortcutCommandForKeydown(event)',
  );
  const navigation = sourceBetween(
    'function runLayerNavigationShortcutCommand(commandId, event = null)',
    'function handleEditorShortcutKeydown(event)',
  );

  assert.match(commandDispatch, /runLayerNavigationShortcutCommand\(commandId, event\)/);
  assert.match(navigation, /navigateLayerTreeSelection\(visible\[index \+ 1\], activeLayerTree, viewerShortcutLayerNavigationOptions\(event\)\)/);
  assert.match(navigation, /navigateLayerTreeSelection\(visible\[index - 1\], activeLayerTree, viewerShortcutLayerNavigationOptions\(event\)\)/);
  assert.match(navigation, /navigateLayerTreeSelection\(visible\[0\], activeLayerTree, viewerShortcutLayerNavigationOptions\(event\)\)/);
  assert.match(navigation, /navigateLayerTreeSelection\(visible\[visible\.length - 1\], activeLayerTree, viewerShortcutLayerNavigationOptions\(event\)\)/);
});

test('Delete resolves mixed imported and local branches in one command', () => {
  const deleteGuard = sourceBetween(
    'function mixedSelectionDeleteBlockedReason(entries, layerTree)',
    'function deleteMixedSelectionCommand()',
  );
  const mixedDelete = sourceBetween(
    'function deleteMixedSelectionCommand()',
    'function deleteDocumentSelectionCommand()',
  );
  const shortcutDelete = sourceBetween(
    "case 'selection.delete': {",
    "case 'selection.duplicate':",
  );

  assert.match(deleteGuard, /localObjectEffectivelyLocked\(object\)/);
  assert.match(deleteGuard, /nodeEffectivelyLocked\(node\)/);
  assert.match(deleteGuard, /node\.originInstanceId/);
  assert.match(deleteGuard, /findMatchingAncestor\(node\.parentId, isComponentInstanceNode\)/);
  assert.match(mixedDelete, /selectedMixedSceneEntries\(layerTree, \{ allowNonMovable: true \}\)/);
  assert.match(mixedDelete, /mixedSelectionDeleteBlockedReason\(rootEntries, layerTree\)/);
  assert.ok(
    mixedDelete.indexOf('mixedSelectionDeleteBlockedReason(rootEntries, layerTree)')
      < mixedDelete.indexOf('deleteMixedHierarchyBranches(hierarchy, requestedKeys)'),
    'locked and instance-owned branches must reject the whole selection before mutation',
  );
  assert.match(mixedDelete, /deleteMixedHierarchyBranches\(hierarchy, requestedKeys\)/);
  assert.match(mixedDelete, /pushLocalHistorySnapshot\('delete selection', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(mixedDelete, /removedDocumentRootEntries\.forEach\(\(entry\) => deleteNodeBranch\(entry\.id\)\)/);
  assert.match(mixedDelete, /replaceLocalObjectsState\(nextLocalObjects, \{ persist: false \}\)/);
  assert.match(mixedDelete, /autoLayoutReflowEntriesForDraft\(cloneNodeRecord\(parent\), \{\s*includeAncestors: true,/);
  assert.match(mixedDelete, /structuralMutationFinalize\(fallbackDocumentId, \{[\s\S]*render: false,/);
  assert.match(mixedDelete, /syncSelectionSurfaces\(\{[\s\S]*previousSelectionState,[\s\S]*renderSidebar: true,[\s\S]*forceInspector: true,[\s\S]*fullCanvas: true,/);
  assert.match(shortcutDelete, /return deleteMixedSelectionCommand\(\)/);
  assert.doesNotMatch(shortcutDelete, /return deleteDocumentSelectionCommand\(\)/);
});

test('Layers context Delete converges on the same atomic mixed-selection command', () => {
  const contextDelete = sourceBetween(
    "} else if (contextAction === 'delete-layer') {",
    "} else if (contextAction === 'reveal-layer') {",
  );

  assert.match(contextDelete, /if \(!layerNode\)[\s\S]*return;/);
  assert.doesNotMatch(contextDelete, /closeContextMenu\(/);
  assert.match(contextDelete, /if \(!state\.selectedLayerTreeIds\?\.includes\(id\)\)/);
  assert.match(contextDelete, /navigateLayerTreeSelection\(id, activeLayerTree\)/);
  assert.match(contextDelete, /deleteMixedSelectionCommand\(\)/);
  assert.doesNotMatch(contextDelete, /removeLocalObjectBranch\(/);
  assert.doesNotMatch(contextDelete, /deleteNodeBranch\(/);
});

test('Layers row action menus converge selection before exposing context actions', () => {
  const sidebarClick = sourceBetween(
    "el.sidebarNativePanel.addEventListener('click', (event) => {",
    "el.sidebarNativePanel.addEventListener('contextmenu', (event) => {",
  );
  const menuBranch = sidebarClick.slice(sidebarClick.indexOf("const menuButton = event.target.closest('[data-node-menu]');"));

  assert.match(menuBranch, /const alreadySelected = Array\.isArray\(state\.selectedLayerTreeIds\)/);
  assert.match(menuBranch, /state\.selectedLayerTreeIds\.includes\(layerNode\.id\)/);
  assert.match(menuBranch, /if \(!alreadySelected\)[\s\S]*navigateLayerTreeSelection\(layerNode\.id, activeLayerTree\)/);
  assert.match(menuBranch, /layerContextMenuItemsForTreeNode\(layerNode, activeLayerTree\)[\s\S]*returnFocusTarget: 'canvas-application'/);
});

test('Layers context menus use the React menu owner, compact inventory, and canvas Escape target', () => {
  const documentMenu = sourceBetween(
    'function layerContextMenuItems(node, options = {})',
    'function localLayerContextMenuItems(',
  );
  const sidebarContext = sourceBetween(
    "el.sidebarNativePanel.addEventListener('contextmenu', (event) => {",
    "el.sceneStage.addEventListener('pointerdown', (event) => {",
  );

  assert.match(viewerHtml, /id="editor-context-menu-root"/);
  assert.doesNotMatch(viewerHtml, /id="context-menu"/);
  const menu = renderContextMenuRoot([{ action: 'copy-layer', id: 'node', label: 'Copy' }, { action: 'plain', label: 'Plain action', role: 'menuitem' }]);
  assert.match(menu, /id="context-menu"[^>]*role="menu"/);
  assert.match(menu, /role="menuitemcheckbox"[^>]*data-context-action="copy-layer"/);
  assert.match(menu, /role="menuitem"[^>]*data-context-action="plain"/);
  assert.doesNotMatch(documentMenu, /label: 'Bring forward'|label: 'Send backward'|label: 'Convert to section'|label: 'Publish selected components'/);
  assert.match(sidebarContext, /returnFocusTarget: 'canvas-application'/);
});

test('Layers drag/drop commits through the owner-qualified mixed hierarchy', () => {
  const reparent = sourceBetween(
    'function reparentLayerNodes(layerNodeIds, targetParentKey, displayIndex, primaryLayerNodeId = null)',
    'function structuralMutationFinalize(selectedId, options = {})',
  );
  const dropTarget = viewerFunctionSource(viewerSource, 'sidebarLayerDropTargetFromPoint');
  const adapter = sourceBetween('const layersUi = createLayersReactAdapter({', 'function beginLayerRename(');
  assert.match(reparent, /reparentMixedHierarchyKey\(hierarchy, sourceKeys\[0\], targetParentKey, displayIndex\)/);
  assert.match(reparent, /reparentMixedHierarchyKeys\(hierarchy, sourceKeys, targetParentKey, displayIndex\)/);
  assert.match(reparent, /layerNodeLockState\(targetLayerNode, layerTree\.byId\)\.effectiveLocked/);
  assert.doesNotMatch(reparent, /sourceLocked|layerNodes\.some\(\(layerNode\) => layerNodeLockState/);
  assert.match(reparent, /pushLocalHistorySnapshot\('reorder layer', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(reparent, /applyMixedHierarchyMutationRecords\(mutation, page, affectedParentKeys\)/);
  assert.match(reparent, /finalizeMixedHierarchyMutationSelection\(sourceKeys, targetParentKey, page, primarySourceKey\)/);
  assert.doesNotMatch(reparent, /normalizeSiblingOrder\(/);
  assert.match(dropTarget, /layerNode\.layerSelectionKind === 'local'/);
  assert.match(dropTarget, /localObjectAcceptsChildren\(record\)/);
  assert.match(dropTarget, /targetParentKey = sceneKeyForLayerTreeNode\(layerNode\)/);
  assert.match(dropTarget, /const pointerDepth = sidebarLayerDropDepthFromPoint\(/);
  assert.match(dropTarget, /while \(orderAnchorDepth > desiredDepth && orderAnchorNode\?\.parentId\)/);
  assert.match(dropTarget, /draggedBranchLayerIds\.has\(orderAnchorNode\.id\)/);
  assert.match(dropTarget, /displayDepth = orderAnchorDepth/);
  assert.match(dropTarget, /const branchStack = \[\.\.\.draggedLayerIds\]/);
  assert.match(dropTarget, /draggedBranchLayerIds\.has\(targetParentLayerId\)/);
  const rows=renderLayersRows([layerRow('local',{owner:'local',lock:'locked-direct',directlyLocked:true}),layerRow('virtual',{owner:'virtual',canDrag:false,canLock:false})]);
  assert.match(rows,/data-node-id="local" draggable="true"/);
  assert.doesNotMatch(rows,/data-node-id="virtual" draggable="true"/);
  assert.match(adapter,/const ids = selected\.length \? selected : \[id\]/);
  assert.match(adapter,/!node\.layerVirtual && tree\.sceneHierarchy\?\.entry/);
  assert.doesNotMatch(adapter,/effectiveLocked/);
  assert.doesNotMatch(dropTarget,/querySelector|getBoundingClientRect|\.dataset/);
  assert.match(dropTarget,/return \{ rowId: nodeId, parentKey: targetParentKey, placement, index: displayIndex, depth: displayDepth \}/);
  assert.match(viewerSource,/layersUi\.isLayersDragging\(\)[\s\S]*?layersUi\.cancelLayersDrag\(\)/);
  assert.match(viewerSource, /layersPipeline: \{ \.\.\.sidebarLayerDragAudit \}/);
  assert.match(viewerSource, /String\(snapshot\.historyDomain \|\| ''\)\.startsWith\('layers-'\)/);
});

test('Arrange eligibility resolves visibility and lock through owner-qualified Layers ancestry', () => {
  const selection = sourceBetween(
    'function selectedMixedHierarchyKeys(',
    'function canArrangeSelectionMode(',
  );

  assert.match(selection, /layerTreeIdForSceneKey\(key\)/);
  assert.match(selection, /layerNodeVisibilityState\(layerNode, layerTree\.byId\)\.effectiveVisible/);
  assert.match(selection, /layerNodeLockState\(layerNode, layerTree\.byId\)\.effectiveLocked/);
  assert.doesNotMatch(selection, /localObjectEffectivelyVisible\(entry\.record\)/);
  assert.doesNotMatch(selection, /nodeEffectivelyVisible\(entry\?\.record\)/);
});

test('Ungroup promotes one or many mixed containers and Arrange shares mixed sibling order', () => {
  const ungroup = sourceBetween(
    'function mixedHierarchyEntryCanUngroup(entry)',
    'function deleteNodeBranch(nodeId, options = {})',
  );
  const arrange = sourceBetween(
    'function arrangeSelectionCommand(mode)',
    'function createComponentSelectionCommand()',
  );

  assert.match(ungroup, /promoteMixedHierarchyChildrenKeys\(hierarchy, containerKeys\)/);
  assert.match(ungroup, /promotedSelectionKeysForUngroup\(hierarchy, containerKeys\)/);
  assert.match(ungroup, /removedDocumentIds: containerEntries\.filter/);
  assert.match(ungroup, /removedLocalIds: containerEntries\.filter/);
  assert.match(ungroup, /removedDocumentIds:/);
  assert.match(ungroup, /removedLocalIds:/);
  assert.match(ungroup, /finalizeMixedHierarchyMutationSelection\(promotedKeys, affectedParentKeys\[0\] \|\| '', page, preferredKey\)/);
  assert.match(arrange, /arrangeMixedHierarchyKeys\(hierarchy, selectedKeys, mode\)/);
  assert.match(arrange, /applyMixedHierarchyMutationRecords\(mutation, page, affectedParentKeys\)/);
  assert.match(arrange, /finalizeMixedHierarchyMutationSelection\(selectedKeys, hierarchy\.entry\(primaryKey\)\?\.parentKey \|\| '', page, primaryKey\)/);
  assert.doesNotMatch(arrange, /normalizeSiblingOrder\(/);
  assert.doesNotMatch(viewerSource, /function arrangeSelectionChangesForMode\(/);
});

test('Group multi-edit partitions selected roots by parent and keeps every wrapper selected', () => {
  const grouping = sourceBetween(
    'function wrapMultipleNodeSelection(nodeIds, wrapperType = \'GROUP\')',
    'function cloneVectorPathList(paths)',
  );

  assert.match(grouping, /planDocumentGroupSelection\(\{ nodeById, childrenById, selectedIds: unique \}\)/);
  assert.match(grouping, /plan\.partitions\.forEach\(\(partition, partitionIndex\) =>/);
  assert.match(grouping, /groupSelectionWrapperMemberIds\(/);
  assert.match(grouping, /pageById\.has\(partition\.parentId\) \|\| !!autoLayoutInfo\(sourceParent\)/);
  assert.match(grouping, /partition\.memberIds\.forEach/);
  assert.match(grouping, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(grouping, /if \(type === 'GROUP' \|\| type === 'SYMBOL'\) \{[\s\S]*layersUi\.changeLayerDisclosure\(\{ pageId: state\.pageId, remove: \[id\] \}\)/);
  assert.match(grouping, /setDocumentCommandSelection\(orderedWrapperIds,/);
  assert.doesNotMatch(grouping, /parentCount/);
  assert.doesNotMatch(grouping, /Choose the parent shared by the most selected nodes/);
});

test('normal local Layers rows expose active lock, context lock, and rename wiring', () => {
  const renderTree = renderLayersRows([layerRow('local',{owner:'local'}),layerRow('document')]);
  const localMenu = sourceBetween(
    'function localLayerContextMenuItems(item, layerNodeId = layerTreeLocalId(item?.id || \'\'))',
    'function layerContextMenuItemsForTreeNode(',
  );

  assert.match(renderTree, /data-local-object-lock=/);
  assert.doesNotMatch(renderTree, /data-local-object-lock=[^>]+disabled/);
  assert.match(renderTree, /tabindex="0" title="Toggle layer locking" aria-label="Toggle layer locking" role="checkbox" aria-checked="false" data-local-object-lock=/);
  assert.match(renderTree, /tabindex="0" title="Toggle layer locking" aria-label="Toggle layer locking" role="checkbox" aria-checked="false" data-node-lock=/);
  assert.match(renderTree, /tabindex="0" title="Toggle layer visibility" aria-label="Toggle layer visibility" role="checkbox" aria-checked="false"/);
  assert.match(renderTree, /data-testid="unlocked-icon"/);
  assert.match(renderTree, /data-testid="visible-icon"/);
  assert.match(renderTree, /var\(--fpl-icon-color, var\(--color-icon\)\)/);
  assert.match(localMenu, /action: 'toggle-layer-lock'/);
  assert.match(localMenu, /action: 'ungroup-selection'/);
  assert.match(localMenu, /\.\.\.arrangeContextMenuItems\(layerNodeId\)/);
  assert.equal((renderTree.match(/draggable="true"/g)||[]).length,2);

  assert.match(viewerCss, /\.layer-tree\s*\{[^}]*width:\s*100%;[^}]*min-width:\s*0;[^}]*max-width:\s*100%/s);
  assert.doesNotMatch(viewerCss, /\.layer-tree\s*\{[^}]*width:\s*max-content/s);
});

test('component-set Layers menus match the live nested command surface', () => {
  const layerMenu = sourceBetween(
    'function layerContextMenuItems(node, options = {})',
    'function localLayerContextMenuItems(',
  );
  const submenu = sourceBetween(
    'function mainComponentContextMenuItems(nodeId)',
    'function submenuContextMenuItems(',
  );

  assert.match(layerMenu, /componentFamily/);
  assert.match(layerMenu, /action: 'main-component-menu'.+label: 'Main component'.+submenu: true/);
  assert.match(layerMenu, /const nonComponentTopItems = componentFamily\s*\? \[\]\s*: \[[\s\S]*label: 'Send to Figmig Make'[\s\S]*label: 'Add motion'/);
  assert.doesNotMatch(layerMenu, /label: 'Publish selected components'/);
  assert.match(layerMenu, /\.\.\.nonComponentTopItems/);
  assert.match(submenu, /label: 'Publish selected components'/);
  assert.match(submenu, /label: 'Add variant'/);
  assert.match(viewerSource, /function addComponentVariantToSet\(componentSetId\)/);
  assert.match(viewerSource, /contextAction === 'add-component-variant'/);
});

// Grid menu, keyboard and drag behavior runs against the active React owner in
// inspector-layout-react.test.mjs. Retain the native model and theme contracts here.
test('Grid track removal preserves spacing and tooltip paint stays scoped to the section header', () => {
  const withTracks = viewerFunctionSource(viewerSource, 'nodeWithGridTracks');
  const disable = viewerFunctionSource(viewerSource, 'disableAutoLayoutNode');
  assert.match(withTracks, /options\.disableWhenEmpty === true[\s\S]*disableAutoLayoutNode\(node\)/);
  assert.match(disable, /itemSpacing: node\.itemSpacing/);
  assert.match(disable, /counterAxisSpacing: node\.counterAxisSpacing/);
  assertThemedDeclaration('.design-grid-track-section-header button[data-grid-track-tooltip]::after', 'background', '--ui-surface', '#1e1e1e', '#1e1e1e', '#fff');
  assert.match(viewerCss, /button\[data-grid-track-tooltip\]::after[\s\S]*height:\s*24px[\s\S]*padding:\s*4px 8px[\s\S]*border-radius:\s*5px[\s\S]*background:\s*var\(--ui-surface, #1e1e1e\)/s);
  assert.match(viewerCss, /\.design-grid-track-section-header button\[data-grid-track-tooltip\]::after/);
  assert.doesNotMatch(viewerCss, /\.design-grid-track-remove\[data-grid-track-tooltip\]::after/);
});

test('an expanded selected parent exposes selected descendant semantics without duplicating primary paint', () => {
  const selectionSet = sourceBetween(
    'function currentDirectLayerSelectionIdSet(',
    'function layerSelectionTrail(',
  );
  const connections = sourceBetween(
    'function applyLayerRowSelectionConnections()',
    'function updateLayerSelectionDom(',
  );
  const update = sourceBetween(
    'function updateLayerSelectionDom(',
    '\n    function ',
  );
  const render = viewerFunctionSource(viewerSource, 'renderLayers');

  assert.doesNotMatch(connections, /row\.classList\.contains\('is-ancestor'\)/);
  assert.match(connections, /row\?\.classList\.contains\('is-selected'\)/);
  assert.match(viewerCss, /\.layer-row\.is-ancestor::before\s*\{[^}]*background:\s*transparent;/s);
  assert.match(selectionSet, /function addExpandedLayerSelectionDescendants/);
  assert.match(selectionSet, /layersUi\.hasExpandedLayer\(state\.pageId, nodeId\)/);
  assert.match(selectionSet, /set\.add\(childId\)/);
  assert.match(selectionSet, /addExpandedLayerSelectionDescendants\(layerTree, childId, set\)/);
  assert.match(selectionSet, /for \(const id of Array\.from\(set\)\)/);
  assert.match(update, /currentDirectLayerSelectionIdSet\(layerTree\)/);
  assert.match(update, /row\.classList\.toggle\('is-selected-descendant', sel && !directSelectedIds\.has\(id\)\)/);
  assert.match(update, /row\.setAttribute\('aria-selected', sel \? 'true' : 'false'\)/);
  assert.match(render, /layersUi\.publishLayersTree\(\)/);
  const html=renderLayersRows([layerRow('parent',{hasChildren:true,expanded:true}),layerRow('child',{parentId:'parent',depth:1})],{primaryId:'parent',directIds:['parent'],paintedIds:['parent','child'],ancestorIds:['parent']});
  assert.equal((html.match(/aria-selected="true"/g)||[]).length,2);
  assert.equal((html.match(/is-selected-descendant/g)||[]).length,1);
  assert.match(html,/is-linked-below/); assert.match(html,/is-linked-above/);
  assert.match(viewerCss, /\.layer-row\.is-selected:not\(\.is-selected-descendant\) \.layer-row-content::before/);
});

test('the directly selected Layers row keeps Figma primary paint over its linked descendant block', () => {
  assertThemedDeclaration('.layer-row.is-selected:not(.is-selected-descendant) .layer-row-content::before', 'background', '--ui-selection-soft', 'rgb(57, 67, 96)', 'rgb(57, 67, 96)', '#e5f4ff');
  assertThemedDeclaration('.layer-row.is-selected:is(.is-linked-above, .is-linked-below)::before', 'background', '--ui-selection-soft', 'rgb(50, 57, 77)', 'rgb(50, 57, 77)', '#e5f4ff');
  assert.match(
    viewerCss,
    /\.layer-row\.is-selected:not\(\.is-selected-descendant\) \.layer-row-content::before\s*\{[^}]*left:\s*0;[^}]*right:\s*-8px;[^}]*top:\s*var\(--row-gap\);[^}]*height:\s*var\(--selection-height\);[^}]*z-index:\s*-1;[^}]*background:\s*var\(--ui-selection-soft, rgb\(57, 67, 96\)\);/s,
  );
  assert.match(
    viewerCss,
    /\.layer-row\.is-selected:is\(\.is-linked-above, \.is-linked-below\)::before\s*\{[^}]*background:\s*var\(--ui-selection-soft, rgb\(50, 57, 77\)\);/s,
  );
});

test('shared Layers rows reserve the live Figma icon column before every label', () => {
  assert.match(viewerCss, /\.layer-icon-wrap\s*\{[^}]*width:\s*16px;[^}]*margin-left:\s*-4px;[^}]*justify-content:\s*center;/s);
  assert.match(viewerCss, /\.layer-name\s*\{[^}]*padding:\s*0;/s);
});
