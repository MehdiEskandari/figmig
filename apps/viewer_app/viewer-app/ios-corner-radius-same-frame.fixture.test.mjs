import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInstalledAppearanceHarness, installedNative, installedRegistration } from './inspector-appearance-native-test-support.mjs';
import { smoothedRectPathData, smoothedRectPathSegmentCount } from './corner-smoothing-geometry.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const pageById = new Map(manifest.pages.map((page) => [page.id, page]));
const sourceNode = nodeById.get('1:20245');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('real iOS Metric item is a positive aggregate corner-radius direct-edit target', () => {
  assert.ok(sourceNode);
  assert.equal(pageById.get(sourceNode.pageId)?.name, 'Page 1');
  assert.deepEqual(
    [sourceNode.id, sourceNode.parentId, sourceNode.type, sourceNode.visible, sourceNode.locked],
    ['1:20245', '1:20243', 'FRAME', true, false],
  );
  assert.deepEqual(
    [
      sourceNode.name,
      sourceNode.width,
      sourceNode.height,
      sourceNode.layoutMode,
      sourceNode.cornerRadius,
    ],
    ['Metric item', 346.67, 90, 'HORIZONTAL', 4],
  );
  assert.deepEqual(sourceNode.cornerRadii, {
    topLeft: 4,
    topRight: 4,
    bottomRight: 4,
    bottomLeft: 4,
  });
  assert.equal(
    sourceNode.variableBindings?.some((binding) => (
      String(binding?.field || '').includes('CORNER_RADIUS')
    )),
    false,
  );
});

test('canvas and installed Inspector radius edits publish the same appearance domain', () => {
  const canvasRadius = viewerFunctionSource(viewerSource, 'updateDocumentRadiusDrag');
  assert.match(canvasRadius, /source: 'canvas-corner-radius'/);
  assert.match(canvasRadius, /kind: 'appearance'/);

  const original = structuredClone(sourceNode);
  const h = createInstalledAppearanceHarness({ fixtureEntries: [{
    owner: 'document', sourceId: original.id, pageId: original.pageId, record: original,
  }] });
  const { env } = h;
  env.utils.clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  Object.assign(env, { smoothedRectPathData, smoothedRectPathSegmentCount,
    roundedRectPathNodeTypes: new Set(['FRAME', 'RECTANGLE', 'ROUNDED_RECTANGLE', 'SYMBOL', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE']),
    authoredVectorPathMatchesCurrentBox: () => true });
  for (const name of ['figmaCornerRadiiValues', 'nativeVectorPathRecord', 'clampCornerRadiusMetric',
    'normalizedCornerRadiiForSize', 'roundedRectPathData', 'roundedRectPathDataForNode', 'nodeWithGeneratedRoundedRectPath']) {
    env[name] = installedNative(name, env);
  }
  env.inspectorAppearanceCommands = installedRegistration('inspectorAppearanceCommands', env);
  const op = h.operation(), token = h.owner.begin('cornerRadius', 'input', op);
  assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 8 }, op), true);
  const changed = h.documents.get(original.id);
  assert.equal(changed.cornerRadius, 8);
  assert.deepEqual(changed.cornerRadii, { topLeft: 8, topRight: 8, bottomRight: 8, bottomLeft: 8 });
  assert.match(changed.vectorPaths[0].svgPath, /A 8 8/);
  const unaffected = node => {
    const result = structuredClone(node);
    for (const key of ['cornerRadius', 'cornerRadii', 'vectorPaths', 'vectorViewWidth', 'vectorViewHeight']) delete result[key];
    return result;
  };
  assert.equal(changed.vectorViewWidth, original.width);
  assert.equal(changed.vectorViewHeight, original.height);
  assert.deepEqual(unaffected(changed), unaffected(original));
  assert.ok(h.events.some(event => event[0] === 'publication' && event[1] === 'document' && event[3] === 'appearance'));
  assert.equal(h.owner.finish(token, 'commit', op), true);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, original);
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, changed);
  assert.ok(h.events.some(event => event[0] === 'mirror' && event[1].includes(original.id)));
  assert.ok(h.events.some(event => event[0] === 'persist'));
  assert.deepEqual(JSON.parse(JSON.stringify(changed)), changed, 'committed fixture is serializable for reload');
});

test('one immediate snapshot fans radius records to Canvas, selection, Layers, Inspector, and accessibility', () => {
  const setup = sourceBetween(
    'const immediateLocalPresentation = createImmediateLocalPresentation({',
    'const {\n      buildSdfImageData,',
  );
  for (const surface of ['canvas', 'selection', 'layers', 'inspector', 'accessibility']) {
    assert.match(setup, new RegExp(`immediateLocalPresentation\\.subscribe\\('${surface}'`));
  }
  assert.match(setup, /syncDocumentSelectionFrameDomForNode\(snapshot\.record,\s*\{/);
  assert.match(setup, /row\.dataset\.immediatePresentationRevision = String\(snapshot\.revision\)/);
  assert.match(setup, /publishInspectorSections\(\)/);
  assert.match(viewerFunctionSource(viewerSource, 'publishInspectorSections'), /publishInspectorAppearance\(\)/);
  assert.doesNotMatch(setup, /requestAnimationFrame|setTimeout/);

  const fastMutation = sourceBetween(
    'function syncSelectedNodeFast(mutator, options = {})',
    'function clearDerivedNodeCaches(options = {})',
  );
  const invalidationIndex = fastMutation.search(/clearDerivedNodeCaches\(\{\s*preserveRasterAssets: true,\s*preserveNodeMarkupCacheForIds: softDeriveIds,\s*\}\)/);
  const publicationIndex = fastMutation.indexOf('publishImmediateDocumentPresentation({');
  assert.ok(invalidationIndex >= 0);
  assert.ok(publicationIndex > invalidationIndex);
  assert.match(fastMutation, /record: updated/);
  assert.match(fastMutation, /kind: options\.kind \|\| 'geometry'/);
});

test('radius edit history, realtime, persistence, undo, redo, and reload keep the shared record owner', () => {
  const interactive = viewerFunctionSource(viewerSource, 'applyInspectorAppearanceValue');
  const terminal = viewerFunctionSource(viewerSource, 'finishInspectorAppearance');
  assert.match(interactive, /inspectorAppearanceHistory\.willWrite\(captured, changes, metadata\)/);
  assert.match(interactive, /syncInspectorSelectionRecordsFast\(plan\.documentRecords, plan\.localRecords, metadata\)/);
  assert.match(interactive, /source: 'inspector-appearance-continuous'/);
  assert.match(interactive, /kind: mutation\.options\.kind/);
  assert.match(terminal, /metadata\.isCurrent\(\)\) persistLocalScene\(\)/);
  assert.match(terminal, /inspectorAppearanceHistory\.rollback\(captured\)/);

  assert.match(
    viewerSource,
    /function syncNodeRecord\([\s\S]*?mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/,
  );

  const commit = sourceBetween(
    'function commitSelectedNodeMutation',
    'function layoutGuideEntriesForNodeWithWorldRect',
  );
  assert.match(commit, /persistLocalScene\(\)/);

  const restore = sourceBetween(
    'function restoreLocalHistorySnapshot',
    'function undoLocalHistory',
  );
  assert.match(restore, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(restore, /persistLocalScene\(\)/);
  assert.match(restore, /renderSidebarPanel\(\)/);
  assert.match(restore, /renderInspector\(\)/);
  assert.match(restore, /renderCanvas\(false,/);

  const undoRedo = sourceBetween(
    'function undoLocalHistory',
    'function restoreDocumentVectorEditContextBeforeUndo',
  );
  assert.match(undoRedo, /function undoLocalHistory\([\s\S]*?restoreLocalHistorySnapshot\(previous\)/);
  assert.match(undoRedo, /function redoLocalHistory\([\s\S]*?restoreLocalHistorySnapshot\(next\)/);
});
