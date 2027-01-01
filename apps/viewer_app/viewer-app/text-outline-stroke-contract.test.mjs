import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const videosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const iosNodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));
const videosNodeById = new Map(videosManifest.nodes.map((node) => [node.id, node]));

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing ${name}`);
  const next = viewerSource.indexOf('\n    function ', start + 1);
  return viewerSource.slice(start, next === -1 ? viewerSource.length : next);
}

function compileFunction(name, context) {
  const keys = Object.keys(context);
  return Function(...keys, `${functionSource(name)}; return ${name};`)(
    ...keys.map((key) => context[key]),
  );
}

test('real iOS and Videos records lock the Outline Stroke eligibility matrix', () => {
  assert.equal(iosManifest.meta?.file_name, 'iOS 16 UI Kit for Figma (Community)');
  assert.equal(videosManifest.meta?.file_name, 'Videos in prototypes playground (Community)');

  const strokeOnly = videosNodeById.get('62:1960');
  const fillAndStroke = videosNodeById.get('19:350');
  const text = videosNodeById.get('62:1491');
  const boolean = videosNodeById.get('559:2143');
  const instance = videosNodeById.get('524:1748');
  const lockedText = videosNodeById.get('1307:1992');
  const hiddenVector = videosNodeById.get('19:351');
  const autoLayout = videosNodeById.get('372:1827');
  const iosStroke = iosNodeById.get('5:1251');
  const freeformFrame = iosNodeById.get('1006:6924');

  assert.deepEqual(
    [strokeOnly?.type, strokeOnly?.vectorPaths?.length || 0, strokeOnly?.strokeVectorPaths?.length],
    ['VECTOR', 0, 1],
  );
  assert.deepEqual(
    [fillAndStroke?.type, fillAndStroke?.vectorPaths?.length, fillAndStroke?.strokeVectorPaths?.length],
    ['VECTOR', 1, 1],
  );
  assert.deepEqual(
    [text?.type, text?.fontFamily, text?.strokes?.length || 0],
    ['TEXT', 'ABC Whyte', 0],
  );
  assert.deepEqual(
    [boolean?.type, boolean?.childCount, boolean?.strokeVectorPaths?.length],
    ['BOOLEAN_OPERATION', 2, 1],
  );
  assert.deepEqual(
    [instance?.type, instance?.symbolId, instance?.instanceDerived?.length],
    ['INSTANCE', '451:2372', 3],
  );
  assert.deepEqual(
    [lockedText?.type, lockedText?.locked, hiddenVector?.type, hiddenVector?.visible],
    ['TEXT', true, 'VECTOR', false],
  );
  assert.deepEqual(
    [autoLayout?.type, autoLayout?.layoutMode, autoLayout?.childCount],
    ['FRAME', 'HORIZONTAL', 4],
  );
  assert.deepEqual(
    [iosStroke?.type, iosStroke?.strokeVectorPaths?.length],
    ['ELLIPSE', 1],
  );
  assert.deepEqual(
    [freeformFrame?.type, freeformFrame?.layoutMode || null, freeformFrame?.childCount, freeformFrame?.strokes || null],
    ['FRAME', null, 2, null],
  );

  const canOutline = compileFunction('canOutlineStrokeNode', {
    nodeEffectivelyLocked: (node) => node?.locked === true,
    nodeEffectivelyVisible: (node) => node?.visible !== false,
    autoLayoutInfo: (node) => node?.layoutMode ? { mode: node.layoutMode } : null,
    outlineVectorGeometryForNode: (node) => (
      node?.childCount > 0 || !node?.strokeVectorPaths?.length ? null : { vectorPaths: node.strokeVectorPaths }
    ),
    isTextOutlineStrokeNode: (node) => node?.type === 'TEXT',
  });
  assert.equal(canOutline(strokeOnly), true);
  assert.equal(canOutline(fillAndStroke), true);
  assert.equal(canOutline(text), true, 'text does not need an authored source stroke');
  assert.equal(canOutline(boolean), false, 'live Boolean operands are not a complete single-layer representation');
  assert.equal(canOutline(instance), false, 'derived instance content must not be discarded');
  assert.equal(canOutline(lockedText), false);
  assert.equal(canOutline(hiddenVector), false);
  assert.equal(canOutline(autoLayout), false);
  assert.equal(canOutline(freeformFrame), true, 'live Figma enables Outline stroke for a freeform Frame');

  const canOutlineSelection = compileFunction('canOutlineStrokeNodeSelection', {
    canOutlineStrokeNode: () => true,
    selectedDocumentNodeIds: () => [strokeOnly.id, fillAndStroke.id],
  });
  assert.equal(
    canOutlineSelection(strokeOnly),
    false,
    'unsupported multi-selection must not outline only its primary layer',
  );
});

test('text Outline stroke is eligible without a source stroke and resolves one geometry per glyph', () => {
  const eligibility = functionSource('canOutlineStrokeNode');
  const textEligibility = functionSource('isTextOutlineStrokeNode');
  const geometry = functionSource('textOutlineStrokeGeometriesForNode');

  assert.match(eligibility, /isTextOutlineStrokeNode\(node\)/);
  assert.match(textEligibility, /node\?\.type === 'TEXT'/);
  assert.match(textEligibility, /textNodes\[0\]\?\.id === node\.id/);
  assert.match(geometry, /materializeDecodedTextGlyphPaths\(window\.paper/);
  assert.ok(
    geometry.indexOf('materializeDecodedTextGlyphPaths(window.paper')
      < geometry.indexOf('compoundTextOutlineEntriesForNode(node)'),
    'decoded document glyphs must run before the OpenType fallback',
  );
  assert.match(geometry, /buildTextGlyphOutlineGeometries\(entries\)/);
});

test('text Outline stroke replaces editable text with an original-name group of glyph vectors', () => {
  const outline = functionSource('outlineStrokeNodeSelection');
  const finalize = functionSource('structuralMutationFinalize');
  const syncNode = functionSource('syncNodeRecord');

  assert.match(viewerSource, /async function outlineStrokeNodeSelection/);
  assert.ok(
    outline.indexOf('if (!canOutlineStrokeNodeSelection(node))') < outline.indexOf('if (isTextOutlineStrokeNode(node))'),
    'selection eligibility must fail before async outline work and history',
  );
  assert.match(outline, /const glyphRecords = glyphGeometries\.map/);
  assert.match(outline, /name: glyphName/);
  assert.match(outline, /type: 'GROUP'/);
  assert.match(outline, /name: node\.name \|\| renderedTextContent\(node\)/);
  assert.match(outline, /pushLocalHistorySnapshot\('outline text'/);
  assert.match(outline, /deleteNodeBranch\(node\.id\)/);
  assert.match(outline, /childrenById\.set\(wrapperId, glyphRecords\.map/);
  assert.match(outline, /structuralMutationFinalize\(wrapperId, \{ expandId: wrapperId \}\)/);
  assert.match(outline, /historyLabel: 'outline stroke'/);
  assert.match(finalize, /focusDocumentSelection\(selectedId/);
  assert.match(finalize, /center: false/);
  assert.match(finalize, /persistLocalScene\(\)/);
  assert.match(finalize, /renderSidebarPanel\(\)/);
  assert.match(finalize, /renderInspector\(\)/);
  assert.match(finalize, /renderCanvas\(false/);
  assert.match(syncNode, /mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/);
});

test('context-menu and keyboard Outline stroke support the asynchronous text conversion', () => {
  const contextStart = viewerSource.indexOf("} else if (contextAction === 'outline-stroke')");
  const contextEnd = viewerSource.indexOf("} else if (contextAction === 'boolean-union'", contextStart);
  const context = viewerSource.slice(contextStart, contextEnd);
  const shortcut = functionSource('outlineSelectionStrokeCommand');
  const layerMenu = functionSource('layerContextMenuItems');
  const capability = functionSource('canOutlineStrokeNode');
  const silentNoop = functionSource('outlineStrokeCommandIsSilentNoop');
  const selectionCapability = functionSource('canOutlineStrokeNodeSelection');

  assert.match(context, /await outlineStrokeNodeSelection\(id, \{ isCurrent: context\.isCurrent \}\)/);
  assert.match(capability, /nodeEffectivelyLocked\(node\)/);
  assert.match(capability, /!nodeEffectivelyVisible\(node\)/);
  assert.match(capability, /node\.type === 'INSTANCE'/);
  assert.match(capability, /!!autoLayoutInfo\(node\)/);
  assert.match(capability, /node\.type === 'FRAME'/);
  assert.match(silentNoop, /node\?\.type === 'FRAME'/);
  assert.match(silentNoop, /!outlineVectorGeometryForNode\(node\)/);
  assert.match(selectionCapability, /selectedDocumentNodeIds\(\)/);
  assert.match(selectionCapability, /commandIds\.length === 1/);
  assert.match(shortcut, /canOutlineStrokeNodeSelection\(node\)/);
  assert.match(context, /else if \(!silentNoop\)/);
  assert.match(shortcut, /else if \(!silentNoop\)/);
  assert.match(shortcut, /void outlineStrokeNodeSelection\(id\)\.then/);
  assert.match(layerMenu, /ariaKeyshortcuts: 'Alt\+Meta\+O'/);
  assert.match(layerMenu, /disabled: disableStructural \|\| !canOutlineStroke/);
});
