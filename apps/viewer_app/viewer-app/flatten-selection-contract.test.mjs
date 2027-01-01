import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { shouldRestoreContextActionFocus } from './context-menu-test-support.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const outlineSource = fs.readFileSync(path.resolve(here, 'text-outline-utils.js'), 'utf8');
const shortcutSource = fs.readFileSync(path.resolve(here, 'selection-shortcut-utils.js'), 'utf8');
const iosManifest = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const videosManifest = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const iosNodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));
const videosNodeById = new Map(videosManifest.nodes.map((node) => [node.id, node]));

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

function compileFunction(name, context) {
  const keys = Object.keys(context);
  return Function(...keys, `${functionSource(name)}; return ${name};`)(
    ...keys.map((key) => context[key]),
  );
}

test('compound text Flatten converts only a fully represented visible branch', () => {
  const candidates = functionSource('compoundFlattenTextNodes');
  const entries = functionSource('compoundTextOutlineEntriesForNode');
  const decodedGeometry = functionSource('compoundDecodedTextOutlineGeometryForNode');
  const textGeometry = functionSource('compoundTextOutlineGeometryForNode');
  const geometry = functionSource('compoundFlattenGeometryForNode');

  assert.match(candidates, /isVariantNode\(node\)/);
  assert.match(candidates, /const branchNodes = isVariantNode\(node\)/);
  assert.match(candidates, /const representedNodeIds = new Set\(textNodes\.map/);
  assert.match(candidates, /sceneDocumentNodeHasRenderableVisual\(candidate\)/);
  assert.match(candidates, /!representedNodeIds\.has\(candidate\.id\)/);
  assert.match(candidates, /sceneDocumentFontFaceDescriptors\(\)/);
  assert.match(candidates, /fontFaceUrlFromSource\(descriptor\.src\)/);
  assert.match(candidates, /compoundDecodedTextGlyphs\(textNode\)/);
  assert.match(entries, /loadOpenTypeFont\(fontUrl\)/);
  assert.match(entries, /textLineBaselineY/);
  assert.match(decodedGeometry, /materializeDecodedTextPaths\(window\.paper/);
  assert.match(textGeometry, /buildTextOutlineGeometry\(entries\)/);
  assert.match(geometry, /compoundTextOutlineGeometryForNode\(node\)/);
  assert.match(geometry, /uniqueOutlinePaints\(geometry\.vectorPaths\)/);
  assert.match(outlineSource, /const source = '\/vendor\/opentype\.js\/dist\/opentype\.module\.js'/);
  assert.match(outlineSource, /import\(globalThis\.FigmigAssets\?\.resolve\(source\) \|\| source\)/);
});

test('container Flatten owns complete render-branch materialization for the live Header + Icon Frame', () => {
  const frame = iosNodeById.get('1006:6924');
  const headerInstance = iosNodeById.get('1006:6925');
  const iconFrame = iosNodeById.get('1116:6996');
  const icon = iosNodeById.get('1015:6566');
  const branchCandidates = functionSource('compoundFlattenBranchNodes');
  const branchGeometry = functionSource('compoundBranchFlattenGeometryForNode');
  const capability = functionSource('canFlattenNode');

  assert.deepEqual(
    [frame?.type, frame?.childCount, frame?.clipsContent, frame?.width, frame?.height],
    ['FRAME', 2, false, 2776, 144],
  );
  assert.deepEqual(
    [headerInstance?.type, headerInstance?.symbolId, headerInstance?.vectorPaths?.length, headerInstance?.instanceDerived?.length],
    ['INSTANCE', '5:18', 1, 8],
  );
  assert.deepEqual(
    [iconFrame?.type, iconFrame?.clipsContent, icon?.type, icon?.vectorPaths?.length],
    ['FRAME', true, 'VECTOR', 1],
  );
  assert.match(branchCandidates, /collectBranchNodeIds\(node\.id/);
  assert.match(branchCandidates, /collectRenderableDocumentNodes\(page, branchRecords\)/);
  assert.match(branchCandidates, /candidate\.originInstanceId === instance\.id/);
  assert.match(branchCandidates, /fillVectorGeometryForNode\(candidate, \{ includeContainerPaint: true \}\)/);
  assert.match(branchCandidates, /outlineVectorGeometryForNode\(candidate, \{ includeContainerPaint: true \}\)/);
  assert.match(branchCandidates, /flattenClipDoesNotTrimVisuals/);
  assert.match(branchGeometry, /materializeFlattenedPaths\(window\.paper/);
  assert.match(branchGeometry, /flattenCandidateOuterOpacity/);
  assert.match(branchGeometry, /opacity: 1/);
  assert.match(capability, /compoundFlattenBranchNodes\(node\)\.length > 0/);
});

test('real iOS and Videos records lock Flatten eligibility and partial-branch boundaries', () => {
  assert.equal(iosManifest.meta?.file_name, 'iOS 16 UI Kit for Figma (Community)');
  assert.equal(videosManifest.meta?.file_name, 'Videos in prototypes playground (Community)');

  const vector = iosNodeById.get('10:2584');
  const boolean = iosNodeById.get('70:786');
  const lockedText = videosNodeById.get('1838:2637');
  const instance = videosNodeById.get('62:3076');
  const autoLayout = videosNodeById.get('62:1490');
  const mixedVariant = videosNodeById.get('1583:2671');
  const mixedText = videosNodeById.get('1583:2665');
  const mixedVector = videosNodeById.get('1583:2670');

  assert.deepEqual(
    [vector?.type, vector?.vectorPaths?.length, vector?.childCount],
    ['VECTOR', 1, 0],
  );
  assert.deepEqual(
    [boolean?.type, boolean?.booleanOperation, boolean?.vectorPaths?.length],
    ['BOOLEAN_OPERATION', 'UNION', 1],
  );
  assert.deepEqual(
    [lockedText?.type, lockedText?.locked, lockedText?.fontFamily],
    ['TEXT', true, 'Inter'],
  );
  assert.deepEqual(
    [instance?.type, instance?.symbolId ? true : false],
    ['INSTANCE', true],
  );
  assert.deepEqual(
    [autoLayout?.type, autoLayout?.layoutMode, autoLayout?.childCount],
    ['FRAME', 'VERTICAL', 3],
  );
  assert.deepEqual(
    [mixedVariant?.type, mixedVariant?.kind, mixedVariant?.childCount],
    ['SYMBOL', 'VARIANT', 2],
  );
  assert.deepEqual(
    [mixedText?.parentId, mixedText?.type, mixedVector?.parentId, mixedVector?.type, mixedVector?.vectorPaths?.length],
    ['1583:2671', 'TEXT', '1583:2671', 'VECTOR', 1],
  );

  const childrenByParentId = new Map();
  videosManifest.nodes.forEach((node) => {
    const siblings = childrenByParentId.get(node.parentId) || [];
    siblings.push(node.id);
    childrenByParentId.set(node.parentId, siblings);
  });
  const collectBranchNodeIds = (nodeId, collected = []) => {
    const node = videosNodeById.get(nodeId);
    if (!node) return collected;
    collected.push(nodeId);
    (childrenByParentId.get(nodeId) || []).forEach((childId) => (
      collectBranchNodeIds(childId, collected)
    ));
    return collected;
  };
  const hasVisiblePaint = (paints) => (paints || []).some((paint) => (
    paint?.visible !== false && Number(paint?.opacity ?? 1) > 0
  ));
  const compoundCandidates = compileFunction('compoundFlattenTextNodes', {
    isVariantNode: (node) => node?.kind === 'VARIANT',
    collectBranchNodeIds,
    nodeById: videosNodeById,
    isTextOnPathNode: () => false,
    nodeEffectivelyVisible: (node) => node?.visible !== false,
    renderedTextContent: (node) => String(node?.text || node?.characters || ''),
    sceneDocumentNodeHasRenderableVisual: (node) => !!(
      node?.visible !== false
      && (
        (node.type === 'TEXT' && String(node.text || node.characters || '').trim())
        || hasVisiblePaint(node.fills)
        || hasVisiblePaint(node.strokes)
        || (node.effects || []).some((effect) => effect?.visible !== false)
      )
    ),
  });
  assert.deepEqual(
    compoundCandidates(mixedVariant),
    [],
    'Flatten must not delete a mixed real variant after outlining only its text',
  );

  const canFlatten = compileFunction('canFlattenNode', {
    nodeEffectivelyLocked: (node) => node?.locked === true,
    nodeEffectivelyVisible: (node) => node?.visible !== false,
  });
  assert.equal(canFlatten(lockedText), false, 'locked decoded text must fail before geometry work');

  const multiCapability = compileFunction('canFlattenNodeSelection', {
    canFlattenNode: () => true,
    selectedDocumentNodeIds: () => [vector.id, boolean.id],
  });
  assert.equal(multiCapability(vector), false, 'unsupported multi-selection must not flatten only its primary node');
});

test('ordinary text Flatten uses bundled outline sources and clears typography ownership', () => {
  const candidates = functionSource('compoundFlattenTextNodes');
  const bundledFonts = functionSource('bundledTextOutlineFontDescriptors');
  const descriptors = functionSource('sceneDocumentFontFaceDescriptors');
  const flatten = functionSource('flattenNodeSelection');

  assert.match(candidates, /node\?\.type === 'TEXT'/);
  assert.match(candidates, /!isTextOnPathNode\(node\)/);
  assert.match(bundledFonts, /\/fonts\/Inter-Regular\.ttf/);
  assert.match(bundledFonts, /\/fonts\/Montserrat-Regular\.ttf/);
  assert.match(descriptors, /bundledTextOutlineFontDescriptors\(\)/);
  assert.match(flatten, /fontFamily: undefined/);
  assert.match(flatten, /textStyleName: undefined/);
  assert.match(flatten, /opacity: node\.type === 'TEXT' \? 1/);
});

test('compound Flatten owns one undoable branch replacement and no-center selection finalization', () => {
  const flatten = functionSource('flattenNodeSelection');
  const capability = functionSource('canFlattenNode');
  const selectionCapability = functionSource('canFlattenNodeSelection');
  const finalize = functionSource('structuralMutationFinalize');
  const historyRestore = functionSource('restoreLocalHistorySnapshot');
  const locationRestore = functionSource('syncViewerLocationFromCurrentSelection');
  const inspectorActions = functionSource('inspectorSelectionActionMenuItems');
  const contextClick = viewerSource.slice(
    viewerSource.indexOf("} else if (contextAction === 'flatten-selection')"),
    viewerSource.indexOf("} else if (contextAction === 'outline-stroke')"),
  );
  const shortcutDispatch = viewerSource.slice(
    viewerSource.indexOf("case 'selection.flatten':"),
    viewerSource.indexOf("case 'selection.copy-properties':"),
  );

  assert.match(viewerSource, /async function flattenNodeSelection/);
  assert.match(capability, /nodeEffectivelyLocked\(node\)/);
  assert.match(capability, /!nodeEffectivelyVisible\(node\)/);
  assert.match(selectionCapability, /selectedDocumentNodeIds\(\)/);
  assert.match(selectionCapability, /selectedIds\.includes\(node\.id\) \? selectedIds : \[node\.id\]/);
  assert.match(selectionCapability, /commandIds\.length === 1/);
  assert.ok(
    flatten.indexOf('if (!canFlattenNodeSelection(node))') < flatten.indexOf('const geometry'),
    'eligibility must fail before async geometry work or history',
  );
  assert.match(flatten, /await compoundFlattenGeometryForNode\(node\)/);
  assert.match(flatten, /createLocalNodeId\(\)/);
  assert.match(flatten, /const flattenedName = isBooleanGroupNode\(node\)/);
  assert.match(flatten, /: 'Vector'/);
  assert.match(flatten, /name: flattenedName/);
  assert.match(flatten, /isComponentSetNode\(sourceParent\)/);
  assert.match(flatten, /const parentId = promoteFromComponentSet \? sourceParent\.parentId : node\.parentId/);
  assert.match(flatten, /const insertionIndex = siblingIndex \+ \(promoteFromComponentSet \? 1 : 0\)/);
  assert.match(flatten, /pushLocalHistorySnapshot\('flatten selection'/);
  assert.match(flatten, /withLocalHistorySuppressed/);
  assert.match(flatten, /deleteNodeBranch\(node\.id\)/);
  assert.match(flatten, /resizeNodeToFitChildren\(nodeById\.get\(sourceParent\.id\) \|\| sourceParent\)/);
  assert.match(flatten, /siblings\.splice\(Math\.min\(insertionIndex, siblings\.length\), 0, nextId\)/);
  assert.match(flatten, /structuralMutationFinalize\(nextId/);
  assert.match(flatten, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(finalize, /center: false/);
  assert.match(finalize, /persistLocalScene\(\)/);
  assert.match(finalize, /renderSidebarPanel\(\)/);
  assert.match(finalize, /renderInspector\(\)/);
  assert.match(finalize, /renderCanvas\(false/);
  assert.match(finalize, /preserveSceneDocumentRaster: true/);
  assert.match(finalize, /preservePendingSceneDocumentRaster: true/);
  assert.match(functionSource('syncNodeRecord'), /mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/);
  assert.match(contextClick, /await flattenNodeSelection\(id, \{ isCurrent: context\.isCurrent \}\)/);
  assert.match(inspectorActions, /ariaKeyshortcuts: 'Option\+Shift\+F'/);
  assert.match(inspectorActions, /disabled: !canFlattenNodeSelection\(node\)/);
  assert.match(viewerSource, /'selection\.flatten': hasDocumentSelection && canFlattenNodeSelection\(selected\)/);
  assert.match(shortcutDispatch, /Selection flattened into a vector\./);
  assert.match(shortcutDispatch, /Flatten needs a supported visual layer\./);
  assert.equal(shouldRestoreContextActionFocus('flatten-selection', 0, ''), true);
  assert.equal(shouldRestoreContextActionFocus('edit-inspector-object', 0, 'canvas-application'), false);
  assert.equal(shouldRestoreContextActionFocus('send-to-figma-make', 0, 'canvas-application'), false);
  assert.match(shortcutSource, /target\.getAttribute\?\.\('role'\) === 'application'/);
  assert.match(historyRestore, /syncViewerLocationFromCurrentSelection\(\)/);
  assert.match(locationRestore, /syncViewerLocationFromSelection\(\{/);
  assert.match(locationRestore, /selectedId && selectedId !== pageId && nodeById\.has\(selectedId\) \? 'doc' : 'page'/);
});

test('mixed-color outline paths retain their own paint in SVG and GPU render owners', () => {
  const svg = functionSource('renderPaintedPaths');
  const gpu = functionSource('vectorTrianglePrimitives');

  assert.match(svg, /hasPathPaints/);
  assert.match(svg, /const pathPaintLayers = vectorPathPaintLayers\(path, paintLayers\)/);
  assert.match(svg, /pathPaintLayers\.forEach\(\(paint, paintIndex\) =>/);
  assert.match(gpu, /const pathFillLayers = fillPaths\.map\(\(path\) => vectorPathPaintLayers\(path, fillLayers\)\)/);
  assert.match(gpu, /visibleGpuVectorPaintLayers\(pathFillLayers\[pathIndex\]\)/);
  assert.match(gpu, /const pathPaint = sourcePath\.paint \|\| fill \|\| stroke \|\| null/);
});
