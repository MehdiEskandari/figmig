import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';

const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const variablesManifest = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/ae8b445675c94feb971dde348e62011c/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function functionSource(name, nextName) {
  const start = source.indexOf(`    function ${name}(`);
  const end = source.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return source.slice(start, end);
}

function executableStyleHydrator(styleNodes) {
  const hydrationSource = functionSource('applyNodeStyleRefs', 'rgbaParts');
  const bootstrapPosition = hydrationSource.indexOf('\n    for (const node of nodes)');
  const executableSource = bootstrapPosition === -1
    ? hydrationSource
    : hydrationSource.slice(0, bootstrapPosition);
  const styleNodeByRef = new Map();
  styleNodes.forEach((styleNode) => {
    styleNodeByRef.set(styleNode.id, styleNode);
    if (styleNode.key && styleNode.version) {
      styleNodeByRef.set(`${styleNode.key}@${styleNode.version}`, styleNode);
    }
  });
  return new Function(
    'resolveStyleNode',
    'resolvePaintStyleRef',
    'resolveEffectStyleRef',
    'normalizeLayoutGuide',
    `${executableSource}; return applyNodeStyleRefs;`,
  )(
    (ref) => styleNodeByRef.get(ref?.assetId || ref?.nodeId || '') || null,
    (ref) => {
      const styleNode = styleNodeByRef.get(ref?.assetId || ref?.nodeId || '') || null;
      if (!styleNode) return null;
      if (Array.isArray(styleNode.fills)) return structuredClone(styleNode.fills);
      if (Array.isArray(styleNode.strokes)) return structuredClone(styleNode.strokes);
      return [];
    },
    (ref) => {
      const styleNode = styleNodeByRef.get(ref?.assetId || ref?.nodeId || '') || null;
      return styleNode ? structuredClone(styleNode.effects || []) : null;
    },
    (guide) => ({
      ...guide,
      pattern: String(guide.pattern || guide.type || 'GRID').toUpperCase(),
      type: String(guide.type || guide.pattern || 'GRID').toUpperCase(),
      variableBindings: { ...(guide.variableBindings || {}) },
    }),
  );
}

test('collection rebuilds rehydrate nodes after rebuilding the style index', () => {
  const rebuildSource = functionSource('rebuildNodeCollections', 'cloneHistoryValue');
  const indexPosition = rebuildSource.lastIndexOf('styleNodeByRef.set');
  const hydrationPosition = rebuildSource.lastIndexOf('applyNodeStyleRefs(node)');

  assert.notEqual(indexPosition, -1);
  assert.notEqual(hydrationPosition, -1);
  assert.ok(hydrationPosition > indexPosition, 'linked styles must resolve against the rebuilt index');
  assert.match(rebuildSource, /for \(const node of nodes\) \{\s*applyNodeStyleRefs\(node\);\s*\}/);
});

test('realtime baselines and shared records hydrate attached style references before sync', () => {
  const realtimeSource = functionSource('applyRealtimeNodeEntry', 'handleRealtimeMutationsAcknowledged');

  assert.match(
    realtimeSource,
    /baseline \? applyNodeStyleRefs\(cloneNodeRecord\(baseline\)\) : null/,
  );
  assert.match(
    realtimeSource,
    /nextNode = applyNodeStyleRefs\(clone\);[\s\S]*syncActiveDocumentTextEditorFromRealtime\(nextNode\);[\s\S]*syncNodeRecord\(nextNode\.id, nextNode\);/,
  );
});

test('history and local persistence whole-record restores use the shared style hydrator', () => {
  const partialHistorySource = functionSource(
    'restoreDocumentNodeChangesHistorySnapshot',
    'restoreLocalHistorySnapshot',
  );
  assert.match(
    partialHistorySource,
    /node: applyNodeStyleRefs\(cloneNodeRecord\(change\[applyKey\]\)\)/,
  );

  const fullHistorySource = functionSource('restoreLocalHistorySnapshot', 'undoLocalHistory');
  const historyReplace = fullHistorySource.indexOf('nodes.splice(0, nodes.length');
  const historyRebuild = fullHistorySource.indexOf('rebuildNodeCollections()', historyReplace);
  assert.notEqual(historyReplace, -1);
  assert.ok(historyRebuild > historyReplace);

  const persistenceSource = functionSource('applyPersistedDocumentState', 'applyPersistedPageState');
  const persistenceReplace = persistenceSource.indexOf('nodes.splice(0, nodes.length');
  const persistenceRebuild = persistenceSource.indexOf('rebuildNodeCollections()', persistenceReplace);
  assert.notEqual(persistenceReplace, -1);
  assert.ok(persistenceRebuild > persistenceReplace);
});

test('Digital Health GRID consumers hydrate linked guides and preserve their raw references', () => {
  const key = '354e2f9a66a8233f84186c2909df89b7a4bfa90c';
  const version = '9:1';
  const assetId = `${key}@${version}`;
  const styleGuide = {
    pattern: 'COLUMNS',
    type: 'COLUMNS',
    alignment: 'STRETCH',
    count: 12,
    sectionCount: 12,
    sectionSize: 28,
    gutterSize: 30,
    margin: 120,
    offset: 120,
    color: 'rgba(255, 0, 0, 0.1)',
    variableBindings: { count: 'variable:grid-count' },
  };
  const gridStyle = {
    id: '1:3',
    key,
    version,
    name: 'Web Grid',
    styleType: 'GRID',
    layoutGrids: [styleGuide],
  };
  const applyNodeStyleRefs = executableStyleHydrator([gridStyle]);

  for (const id of ['1:20235', '1:20307', '1:20378']) {
    const rawRef = { assetId, key, version };
    const consumer = {
      id,
      type: 'FRAME',
      gridStyleRef: rawRef,
      gridStyleName: 'Stale name',
      layoutGrids: [{ type: 'GRID', sectionSize: 8 }],
    };

    assert.equal(applyNodeStyleRefs(consumer), consumer);
    assert.equal(consumer.gridStyleRef, rawRef, `${id} retains the decoded reference object`);
    assert.equal(consumer.gridStyleName, 'Web Grid');
    assert.deepEqual(consumer.layoutGrids, [{
      ...styleGuide,
      variableBindings: { count: 'variable:grid-count' },
    }]);
    assert.notEqual(consumer.layoutGrids, gridStyle.layoutGrids);
    assert.notEqual(consumer.layoutGrids[0], styleGuide);
    assert.notEqual(consumer.layoutGrids[0].variableBindings, styleGuide.variableBindings);
  }
});

test('Variables GRID definitions do not create references on unlinked nodes', () => {
  const gridStyles = ['254:4340', '254:4341', '4977:29997'].map((id) => ({
    id,
    name: `Grid ${id}`,
    styleType: 'GRID',
    layoutGrids: [{ type: 'COLUMNS', count: 12 }],
  }));
  const applyNodeStyleRefs = executableStyleHydrator(gridStyles);
  const authoredGuide = { type: 'GRID', sectionSize: 8 };
  const unlinkedFrame = {
    id: '4957:45892',
    type: 'FRAME',
    layoutGrids: [authoredGuide],
  };

  applyNodeStyleRefs(unlinkedFrame);
  assert.equal(Object.hasOwn(unlinkedFrame, 'gridStyleRef'), false);
  assert.equal(Object.hasOwn(unlinkedFrame, 'gridStyleName'), false);
  assert.equal(unlinkedFrame.layoutGrids[0], authoredGuide);
});

test('direct effect edits retain an explicit detach path before linked appearance becomes editable', () => {
  const detachSource = functionSource('detachSelectedEffectStyle', 'removeSelectedEffectStyle');
  assert.match(detachSource, /effectStyleRef: null/);
  assert.match(detachSource, /effectStyleName: ''/);
});

test('style hydration recovers omitted linked-style names without replacing text metrics', () => {
  const hydrationSource = functionSource('applyNodeStyleRefs', 'rgbaParts');

  assert.match(hydrationSource, /node\.fillStyleName = fillStyleNode\.name/);
  assert.match(hydrationSource, /node\.strokeStyleName = strokeStyleNode\.name/);
  assert.match(hydrationSource, /node\.effectStyleName = effectStyleNode\.name/);
  assert.match(hydrationSource, /node\.layoutGrids = gridStyleNode\.layoutGrids\.map\(\(guide\) => normalizeLayoutGuide\(guide\)\)/);
  assert.match(hydrationSource, /node\.gridStyleName = gridStyleNode\.name/);
  assert.doesNotMatch(hydrationSource, /node\.gridStyleRef\s*=/);
  assert.match(hydrationSource, /node\.textStyleName = textStyleNode\.name/);
  assert.match(hydrationSource, /node\.styleName = textStyleNode\.name/);
  assert.doesNotMatch(hydrationSource, /node\.font(?:Family|Size|Weight|Style)\s*=/);
});

test('real soft-deleted style bindings hydrate existing consumers but stay unavailable for new application', () => {
  const styleNode = variablesManifest.nodes.find((node) => node.id === '7:9118');
  const importedConsumer = variablesManifest.nodes.find((node) => node.id === '902:4451');
  const softDeletedStyles = variablesManifest.nodes.filter((node) => (
    node?.styleType && node.isSoftDeleted === true
  ));
  const softDeletedStyleIds = new Set(softDeletedStyles.map((node) => String(node.id)));
  const boundConsumers = variablesManifest.nodes.filter((node) => (
    !node?.styleType
    && ['fillStyleRef', 'strokeStyleRef', 'effectStyleRef', 'gridStyleRef', 'textStyleRef']
      .some((field) => softDeletedStyleIds.has(String(
        node?.[field]?.assetId || node?.[field]?.nodeId || '',
      )))
  ));

  assert.equal(variablesManifest.sourceFile, "Figma's Variables Design System_Preview (Community).fig");
  assert.equal(softDeletedStyles.length, 86);
  assert.equal(boundConsumers.length, 67);
  assert.equal(styleNode?.isSoftDeleted, true);
  assert.deepEqual(importedConsumer?.fillStyleRef, { nodeId: styleNode.id });

  const recoveredConsumer = {
    ...structuredClone(importedConsumer),
    fills: [{ type: 'SOLID', color: 'rgba(255, 0, 0, 1)' }],
    fillStyleName: 'Stale recovery name',
  };
  const applyNodeStyleRefs = executableStyleHydrator([styleNode]);
  applyNodeStyleRefs(recoveredConsumer);

  assert.deepEqual(recoveredConsumer.fills, styleNode.fills);
  assert.notEqual(recoveredConsumer.fills, styleNode.fills);
  assert.equal(recoveredConsumer.fillStyleName, styleNode.name);
  assert.deepEqual(recoveredConsumer.fillStyleRef, importedConsumer.fillStyleRef);

  const catalogSource = functionSource('localStyleNodes', 'styleRefForNode');
  assert.match(catalogSource, /return node\.isSoftDeleted !== true/);
});

test('direct edits detach real soft-deleted Fill and Stroke consumers across reload, undo, and redo', () => {
  const fillStyle = variablesManifest.nodes.find((node) => node.id === '7:9118');
  const fillConsumer = variablesManifest.nodes.find((node) => node.id === '902:4451');
  const strokeStyle = variablesManifest.nodes.find((node) => node.id === '7:9119');
  const strokeConsumer = variablesManifest.nodes.find((node) => node.id === '902:4449');
  const applyNodeStyleRefs = executableStyleHydrator([fillStyle, strokeStyle]);

  const fillBaseline = applyNodeStyleRefs(structuredClone(fillConsumer));
  const editedFills = [{ type: 'SOLID', color: 'rgba(12, 34, 56, 1)', opacity: 0.75 }];
  const fillDetached = nodeWithDetachedPaintStyle(fillBaseline, 'fills', editedFills);
  const fillReloaded = JSON.parse(JSON.stringify(fillDetached));
  applyNodeStyleRefs(fillReloaded);
  assert.equal(fillReloaded.fillStyleRef, null);
  assert.equal(fillReloaded.fillStyleName, '');
  assert.deepEqual(fillReloaded.fills, editedFills);

  const fillUndo = JSON.parse(JSON.stringify(fillBaseline));
  applyNodeStyleRefs(fillUndo);
  assert.deepEqual(fillUndo.fillStyleRef, fillConsumer.fillStyleRef);
  assert.deepEqual(fillUndo.fills, fillStyle.fills);

  const fillRedo = JSON.parse(JSON.stringify(fillDetached));
  applyNodeStyleRefs(fillRedo);
  assert.deepEqual(fillRedo.fills, editedFills);

  const strokeBaseline = applyNodeStyleRefs(structuredClone(strokeConsumer));
  const editedStrokes = [{ type: 'SOLID', color: 'rgba(65, 43, 21, 1)', opacity: 0.5 }];
  const strokeDetached = nodeWithDetachedPaintStyle(strokeBaseline, 'strokes', editedStrokes);
  const strokeReloaded = JSON.parse(JSON.stringify(strokeDetached));
  applyNodeStyleRefs(strokeReloaded);
  assert.equal(strokeReloaded.strokeStyleRef, null);
  assert.equal(strokeReloaded.strokeStyleName, '');
  assert.deepEqual(strokeReloaded.strokes, editedStrokes);

  const mutationSource = functionSource('updatePaintCollection', 'updateImageAdjustmentPreviewPaint');
  assert.match(mutationSource, /nodeWithDetachedPaintStyle\(node, paintCollection, paints\)/);
  assert.match(
    source,
    /nodeWithDetachedPaintStyle\(node, collection, reorderArray\(list, fromIndex, toIndex\)\)/,
  );
});
