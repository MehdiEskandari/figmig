import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const constantsSource = readFileSync(new URL('../core/constants.js', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source start: ${start}`);
  assert.notEqual(endIndex, -1, `missing source end: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

function frameLabelSnapshotHarness({ selectedId = '', query = true, inheritedX = 0 } = {}) {
  // Keyboard's live frame is 1779,0 / 1541x7317. Its radius-40 shadow
  // extends 80px left and 76px up; the coarse query adds another 8px.
  const frame = { id: '5:291', name: 'Keyboard', type: 'FRAME', pageId: '5:54',
    x: 1779, y: 0, width: 1541, height: 7317 };
  const child = { id: '107:9916', name: 'Light / Primary', type: 'TEXT', pageId: '5:54' };
  const nodeById = new Map([[frame.id, frame], [child.id, child]]);
  const ink = { x: 1699, y: -76, width: 1701, height: 7477 };
  const coarse = { x: 1691, y: -84, width: 1717, height: 7493 };
  const normalize = r => r && ({ x: r.x, y: r.y, w: r.w ?? r.width, h: r.h ?? r.height });
  const context = {
    page: { id: '5:54', topLevelIds: [frame.id] }, nodeById,
    state: { prototypePlaybackActive: false }, renderDeriveCache: null,
    selected: nodeById.get(selectedId) || null, hovered: null,
    selectedTrailIds: selectedId ? [frame.id, selectedId] : [], selectedWorldRect: null,
    viewportWorldBounds: null, frameLabelQueryNodes: [], visibleFrameLabelIndices: [],
    frameLabelCandidates: query ? [{ sourceNode: frame }] : [],
    sourceEntriesForVisibleCanvasQueryIndices: entries => entries,
    sceneNodeExactVisibleBounds: () => coarse,
    displayRectForNode: () => ink,
    clipRectFromNode: n => ({ x: n.x, y: n.y, width: n.width, height: n.height }),
    sceneDocumentInheritedWorldRect: (n, r) => r && ({ ...r, x: r.x + inheritedX }),
    collectPageDocumentNodes: () => [frame],
    persistentNestedComponentLabelEligible: () => false,
    isFrameLabelNode: n => n.type === 'FRAME',
    CONST: { MAX_VISIBLE_FRAME_LABELS: 200, FRAME_LABEL_TYPES: new Set(['FRAME', 'SECTION', 'COMPONENT']) },
    normalizedRenderRect: normalize, topLevelRootId: () => frame.id,
    restingSelectionMetadataVisible: () => true,
    topLevelFrameLabelCoveredBySiblingPaint: () => false,
    canvasFrameLabelEligible: () => true, nodeDevModeReady: () => false,
    shortType: s => s,
  };
  vm.createContext(context);
  vm.runInContext([
    sourceBetween('function selectionChromeRectForNode(node)', 'function selectedDocumentChromeEntries('),
    sourceBetween('function frameLabelEntries(page, viewportWorldBounds)', 'function colorCloseToChromeComponentPurple('),
    sourceBetween('const queriedFrameLabels = sourceEntriesForVisibleCanvasQueryIndices(', 'const layerPeerChromeNodeIds = usesLayerPeerChrome'),
    'result = Array.from(chromeFrameLabelById.values());',
  ].join('\n'), context);
  return JSON.parse(JSON.stringify(context.result));
}

test('frame title anchors exclude shadow and coarse-query outsets in every selection path', () => {
  for (const selectedId of ['', '107:9916', '5:291']) {
    for (const query of [false, true]) {
      const [label] = frameLabelSnapshotHarness({ selectedId, query });
      assert.deepEqual(label.worldRect, { x: 1779, y: 0, w: 1541, h: 7317 }, `${selectedId || 'resting'} / query=${query}`);
    }
  }
});

test('resting, queried and ancestor labels apply the same inherited frame transform', () => {
  for (const query of [false, true]) {
    for (const selectedId of ['', '107:9916']) {
      const [label] = frameLabelSnapshotHarness({ query, selectedId, inheritedX: 125 });
      assert.equal(label.worldRect.x, 1904, `${selectedId || 'resting'} / query=${query}`);
      assert.equal(label.worldRect.y, 0);
    }
  }
});

function labelLayoutAt(x, y, scale = 1) {
  const context = {
    sceneChromeSnapshot: { bounds: { x: 0, y: 0 }, frameLabels: [
      { nodeId: '5:291', text: 'Keyboard', worldRect: { x: 1779, y: 0, w: 1541, h: 7317 } },
    ] },
    state: { viewport: { scale, panX: x - 1779 * scale, panY: y } },
    nodeById: new Map([['5:291', { type: 'FRAME' }]]),
    canvasChromeInsets: () => ({ left: 0, top: 0 }),
    componentFrameLabelSuppressedBySelection: () => false,
    isComponentChromeLabelEntry: () => false, isSectionChromeLabelEntry: () => false,
    entryHasDevModeReadyBadge: () => false,
    frameLabelTone: () => 'gray', fitCanvasText: (ctx, text) => text,
    sceneDocumentTextMeasureContext: { measureText: () => ({ width: 50.05 }) },
    CONST: { FIGMA_CANVAS_CHROME_FONT_FAMILY: 'Inter', FIGMA_FRAME_CHROME_FONT_SIZE: 11 },
    utils: { clamp: (n, min, max) => Math.min(max, Math.max(min, n)) },
    rectInViewportSpace: (r, b, s, px, py) => ({ x: r.x * s + px, y: r.y * s + py, width: r.w * s, height: r.h * s }),
  };
  vm.createContext(context);
  vm.runInContext([
    sourceBetween('function chromeLabelMaxTextWidth(', 'function frameLabelTone('),
    sourceBetween('function frameLabelLayoutEntries(', 'function devModeReadyBadgeScreenRectForFrame('),
    'result = frameLabelLayoutEntries({ width: 1381, height: 852 });',
  ].join('\n'), context);
  return JSON.parse(JSON.stringify(context.result));
}

test('frame titles follow their anchors through viewport edges instead of pinning to panels', () => {
  assert.equal(labelLayoutAt(-314, 190).length, 0, 'an offscreen Wallpaper title must not reappear at the sidebar');
  assert.equal(labelLayoutAt(300, -10).length, 0, 'a title above the canvas must not reappear inside its frame');
  for (const [x, y] of [[-10, 190], [1360, 190], [300, 12]]) {
    const [label] = labelLayoutAt(x, y);
    assert.equal(label.rect.x, x);
    assert.equal(label.rect.y, y - 23);
  }
});

test('title size and frame gap remain in screen pixels across zoom levels', () => {
  for (const scale of [.1, .25, .6841371371920473, 1, 2, 4.4]) {
    const [label] = labelLayoutAt(300, 180, scale);
    assert.deepEqual(label.rect, { x: 300, y: 157, width: 50.05, height: 16 });
    assert.equal(label.font, '500 11px Inter');
    assert.equal(label.screenRect.y - label.rect.y - label.rect.height, 7);
  }
});

test('component canvas chrome uses the live Figma selection and dark-canvas label tokens', () => {
  assert.match(constantsSource, /FIGMA_COMPONENT_CHROME_COLOR = '#9747ff'/);
  assert.match(constantsSource, /FIGMA_COMPONENT_CHROME_LABEL_DARK_CANVAS_COLOR = '#d9b8ff'/);
  assert.match(constantsSource, /FIGMA_COMPONENT_CHROME_LABEL_LIGHT_CANVAS_COLOR = '#8638e5'/);
  assert.match(constantsSource, /FIGMA_CANVAS_CHROME_FONT_FAMILY = '"Figmig Inter"/);
  assert.match(constantsSource, /FIGMA_COMPONENT_CHROME_ICON_WIDTH = 16/);
  assert.match(constantsSource, /FIGMA_COMPONENT_CHROME_ICON_MIN_LABEL_WIDTH = 32/);

  const tone = sourceBetween(
    'function componentChromeLabelTone()',
    'function selectionChromeStrokeColorForNode(node)',
  );
  assert.match(tone, /currentPage\(\)\?\.backgroundColor/);
  assert.match(tone, /CONST\.FIGMA_COMPONENT_CHROME_LABEL_DARK_CANVAS_COLOR/);
  assert.match(tone, /CONST\.FIGMA_COMPONENT_CHROME_LABEL_LIGHT_CANVAS_COLOR/);
  const frameTone = sourceBetween(
    'function frameLabelTone(entry)',
    'function frameLabelLayoutEntries(',
  );
  assert.match(frameTone, /isComponentChromeLabelEntry\(entry\)[\s\S]*componentChromeLabelTone\(\)/);
});

test('component labels use Figma filled four-diamond geometry in canvas and DOM owners', () => {
  assert.match(constantsSource, /FIGMA_COMPONENT_CHROME_ICON_PATH = 'M8 2l2 2-2 2-2-2z/);

  const canvasIcon = sourceBetween(
    'function drawComponentChromeIcon(ctx, x, centerY, color)',
    'function positiveModulo(value, modulus)',
  );
  assert.match(canvasIcon, /new Path2D\(CONST\.FIGMA_COMPONENT_CHROME_ICON_PATH\)/);
  assert.match(canvasIcon, /ctx\.fill\(path, 'evenodd'\)/);

  const domLabel = sourceBetween(
    'function localFrameLabelMarkup(label, options = {})',
    'function viewportDisplayMetric(value)',
  );
  assert.match(domLabel, /local-frame-label__component-icon/);
  assert.match(domLabel, /CONST\.FIGMA_COMPONENT_CHROME_ICON_PATH/);
  assert.match(viewerCss, /\.local-frame-label--component\s*\{[^}]*left:\s*calc\(-3px \* var\(--local-label-inverse-scale, 1\)\);[^}]*top:\s*calc\(-20px \* var\(--local-label-inverse-scale, 1\)\);[^}]*color:\s*var\(--figma-component-label-color, #d9b8ff\);[^}]*font-size:\s*11px;/s);
  assert.match(viewerCss, /\.local-frame-label__component-icon\s*\{[^}]*width:\s*16px;[^}]*height:\s*16px;/s);
});

test('narrow component labels keep their text while suppressing the diamond icon', () => {
  const layout = sourceBetween(
    'function frameLabelLayoutEntries(',
    'function devModeReadyBadgeScreenRectForFrame(',
  );
  const draw = sourceBetween(
    'function drawSceneChromeLayer()',
    'function updateSceneTransform(options = {})',
  );

  assert.match(layout, /maxLabelWidth >= CONST\.FIGMA_COMPONENT_CHROME_ICON_MIN_LABEL_WIDTH/);
  assert.match(layout, /const labelIconWidth = isComponentLabel \? CONST\.FIGMA_COMPONENT_CHROME_ICON_WIDTH : 0/);
  assert.match(layout, /showComponentIcon/);
  assert.match(draw, /isComponentLabel && showComponentIcon/);
  assert.match(draw, /drawComponentChromeIcon/);
});

test('persistent nested component labels remain eligible away from the active selection', () => {
  const persistentLabels = sourceBetween(
    'function persistentNestedComponentLabelEligible(node, page)',
    'function frameLabelEntries(page, viewportWorldBounds)',
  );
  const eligibility = sourceBetween(
    'function firstLevelLayerLabelEligible(node, page = currentPage())',
    'function hoverStructureChromeForNode(node, selected = selectedNode(), documentPreviewState = null)',
  );
  assert.match(persistentLabels, /isPersistentComponentLabelNode\(node\)/);
  assert.match(persistentLabels, /parent\.type === 'SECTION'/);
  assert.match(persistentLabels, /firstLevelLayerLabelEligible\(parent, page\)/);
  assert.match(viewerSource, /persistentNestedComponentLabelEligible\(node, page\)/);
  assert.match(eligibility, /function canvasFrameLabelEligible/);
  assert.match(eligibility, /isPersistentComponentLabelNode\(node\)/);
});

test('a selected component and a selected variant parent set suppress their component labels', () => {
  const eligibility = sourceBetween(
    'function componentFrameLabelSuppressedBySelection(node, selected = selectedNode())',
    'function hoverStructureChromeForNode(node, selected = selectedNode(), documentPreviewState = null)',
  );
  const layout = sourceBetween(
    'function frameLabelLayoutEntries(',
    'function devModeReadyBadgeScreenRectForFrame(',
  );

  assert.match(eligibility, /isPersistentComponentLabelNode\(node\)/);
  assert.match(eligibility, /node\.id === selected\.id/);
  assert.match(eligibility, /isComponentSetNode\(node\)/);
  assert.match(eligibility, /isSelectionAncestorNode\(node\.id, selected\.id\)/);
  assert.match(eligibility, /!componentFrameLabelSuppressedBySelection\(node\)/);
  assert.match(layout, /componentFrameLabelSuppressedBySelection\(labelNode\)[\s\S]*continue/);
});

test('unselected top-level frame labels stay behind a containing sibling paint', () => {
  const eligibility = sourceBetween(
    'function firstLevelLayerLabelEligible(node, page = currentPage())',
    'function hoverStructureChromeForNode(node, selected = selectedNode(), documentPreviewState = null)',
  );
  const snapshotLabels = sourceBetween(
    'const chromeFrameLabelById = new Map()',
    'const layerPeerChromeNodeIds = usesLayerPeerChrome',
  );

  assert.match(eligibility, /function topLevelFrameLabelCoveredBySiblingPaint/);
  assert.match(eligibility, /visibleRenderablePaints\(sibling\.fills \|\| \[\]\)\.length/);
  assert.match(eligibility, /utils\.rectContainsRect\(siblingRect, nodeRect, 0\.5\)/);
  assert.match(snapshotLabels, /const promotedBySelection =/);
  assert.match(snapshotLabels, /options\.selected[\s\S]*options\.ancestor[\s\S]*selected\?\.id === node\?\.id[\s\S]*hovered\?\.id === node\?\.id/);
  assert.match(snapshotLabels, /!promotedBySelection && topLevelFrameLabelCoveredBySiblingPaint\(node, page\)/);
});

test('frame labels and ready badges do not pin offscreen anchors to the canvas edge', () => {
  const layout = sourceBetween(
    'function frameLabelLayoutEntries(',
    'function devModeReadyBadgeScreenRectForFrame(',
  );
  const readyBadges = sourceBetween(
    'function devModeReadyBadgeLayoutEntries(',
    'function frameLabelAtClientPoint(',
  );

  assert.match(layout, /\|\| screenRect\.y < -offscreenSlack/);
  assert.match(readyBadges, /\|\| screenRect\.y < -offscreenSlack/);
});

test('section labels paint a dark chip and keep the code icon beside that chip', () => {
  assert.match(constantsSource, /FIGMA_SECTION_CHROME_FONT_SIZE = 11/);
  assert.match(constantsSource, /FIGMA_SECTION_CHROME_LABEL_BACKGROUND = '#292929'/);
  assert.match(constantsSource, /FIGMA_SECTION_CHROME_CODE_ICON_PATH = 'M13\.631 6\.018/);
  assert.match(viewerCss, /\.local-frame-label--chip\s*\{[^}]*background:\s*#292929;[^}]*font-size:\s*11px;/s);

  const layout = sourceBetween(
    'function frameLabelLayoutEntries(',
    'function devModeReadyBadgeScreenRectForFrame(',
  );
  assert.match(layout, /const isSectionLabel = isSectionChromeLabelEntry\(entry\)/);
  assert.match(layout, /CONST\.FIGMA_CANVAS_CHROME_FONT_FAMILY/);
  assert.match(layout, /isSectionLabel \? CONST\.FIGMA_SECTION_CHROME_FONT_SIZE : CONST\.FIGMA_FRAME_CHROME_FONT_SIZE/);
  assert.match(layout, /const labelHorizontalPadding = isSectionLabel \? 14 : 0/);
  assert.match(layout, /screenRect\.x \+ \(isComponentLabel \? -3 : 0\)/);
  assert.match(layout, /labelHeight \+ \(isComponentLabel \? 4 : 7\)/);
  assert.match(layout, /const labelHeight = isSectionLabel \? 24/);
  assert.match(layout, /isSectionLabel[\s\S]*\? 28[\s\S]*: labelHeight \+ \(isComponentLabel \? 4 : 7\)/);

  const draw = sourceBetween(
    'function drawSceneChromeLayer()',
    'function updateSceneTransform(options = {})',
  );
  assert.match(draw, /if \(isSectionLabel\)[\s\S]*CONST\.FIGMA_SECTION_CHROME_LABEL_BACKGROUND/);
  assert.match(draw, /textX \+= 7/);

  const devIconLayout = sourceBetween(
    'function selectedDevModeBadgeLayout(',
    'function selectedDevModeBadgeAtClientPoint(',
  );
  assert.match(devIconLayout, /node\.type === 'SECTION'/);
  assert.match(devIconLayout, /size: sectionLabelIcon \? 24 : 13/);
  assert.match(devIconLayout, /glyphSize: sectionLabelIcon \? 16 : 13/);
  assert.match(devIconLayout, /color: sectionLabelIcon \? CONST\.FIGMA_SECTION_CHROME_LABEL_BACKGROUND/);
  assert.match(devIconLayout, /screenRect\.x \+ sectionLabelWidth \+ 7/);
  assert.match(devIconLayout, /screenRect\.y - 28/);
  assert.match(devIconLayout, /iconColor: sectionLabelIcon \? 'rgba\(255,255,255,0\.7\)'/);

  const devIconDraw = sourceBetween(
    'function drawSceneSelectionDevIcon(',
    'function drawDevModeReadyBadge(',
  );
  assert.match(devIconDraw, /icon\.devModeReady \|\| layout\.sectionLabelIcon/);
  assert.match(devIconDraw, /new Path2D\(CONST\.FIGMA_SECTION_CHROME_CODE_ICON_PATH\)/);
  assert.match(devIconDraw, /const glyphSize = icon\.devModeReady \? size : \(metrics\.glyphSize \|\| size\)/);
});
