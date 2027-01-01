import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

test('decoded GRID style payload replaces only guide-owned fields and attaches identity', () => {
  const source = functionSource('layoutGridStylePatch', 'nodeSupportsLayoutGridStyle');
  const buildPatch = new Function(
    'normalizeLayoutGuide',
    'styleRefForNode',
    `${source}; return layoutGridStylePatch;`,
  );
  const layoutGridStylePatch = buildPatch(
    (guide) => ({
      ...guide,
      type: String(guide.type || guide.pattern || 'GRID').toUpperCase(),
      variableBindings: { ...(guide.variableBindings || {}) },
    }),
    (styleNode) => ({ nodeId: styleNode.id, assetId: styleNode.id }),
  );
  const style = {
    id: '254:4340',
    name: 'Web Grid',
    styleType: 'GRID',
    layoutGrids: [{
      pattern: 'COLUMNS',
      type: 'COLUMNS',
      alignment: 'STRETCH',
      visible: true,
      count: 12,
      sectionCount: 12,
      sectionSize: 28,
      gutterSize: 30,
      margin: 120,
      offset: 120,
      color: 'rgba(255, 0, 0, 0.1)',
    }],
  };
  const target = {
    id: 'target-frame',
    type: 'FRAME',
    x: 40,
    y: 80,
    width: 1440,
    height: 1024,
    fills: [{ type: 'SOLID', color: '#ffffff' }],
    layoutGrids: [{ type: 'GRID', sectionSize: 8 }],
  };

  const next = { ...target, ...layoutGridStylePatch(style) };
  assert.deepEqual(next.layoutGrids, [{
    ...style.layoutGrids[0],
    variableBindings: {},
  }]);
  assert.notEqual(next.layoutGrids, style.layoutGrids);
  assert.notEqual(next.layoutGrids[0], style.layoutGrids[0]);
  assert.deepEqual(next.gridStyleRef, { nodeId: '254:4340', assetId: '254:4340' });
  assert.equal(next.gridStyleName, 'Web Grid');
  assert.deepEqual(next.fills, target.fills);
  assert.equal(next.width, target.width);
  assert.equal(next.height, target.height);
});

test('GRID application is frame-scoped and participates in history and persistence', () => {
  const supportsSource = functionSource('nodeSupportsLayoutGridStyle', 'applyDocumentStyleToSelection');
  const nodeSupportsLayoutGridStyle = new Function(
    `${supportsSource}; return nodeSupportsLayoutGridStyle;`,
  )();

  for (const type of ['FRAME', 'SYMBOL', 'COMPONENT', 'COMPONENT_SET']) {
    assert.equal(nodeSupportsLayoutGridStyle({ type }), true, `${type} accepts layout guide styles`);
  }
  for (const type of ['RECTANGLE', 'TEXT', 'GROUP', 'SECTION', 'INSTANCE']) {
    assert.equal(nodeSupportsLayoutGridStyle({ type }), false, `${type} rejects layout guide styles`);
  }

  const applySource = functionSource('applyDocumentStyleToSelection', 'updateLinkedNodesForStyle');
  assert.match(applySource, /styleKind === 'GRID'\s*\?\s*layoutGridStylePatch\(styleNode\)/);
  assert.match(applySource, /styleKind === 'GRID' && !nodeSupportsLayoutGridStyle\(node\)/);
  assert.match(applySource, /styleKind === 'GRID'[\s\S]*kind:[\s\S]*'layout'/);
  assert.match(applySource, /historyLabel:\s*'apply style'/);
  assert.match(applySource, /pushLocalHistorySnapshot\('apply style'\)/);
  assert.match(applySource, /persistLocalScene\(\)/);
  assert.match(applySource, /renderInspectorForDiscreteLiveMutation\(\)/);
});

test('single-frame GRID application takes the same-turn mutation path', () => {
  const source = functionSource('applyDocumentStyleToSelection', 'updateLinkedNodesForStyle');
  const style = {
    id: '254:4341',
    name: 'Mobile Grid',
    styleType: 'GRID',
    layoutGrids: [{ type: 'COLUMNS', count: 6, gutterSize: 12, margin: 20 }],
  };
  const frame = {
    id: 'target-frame',
    type: 'FRAME',
    layoutGrids: [{ type: 'GRID', sectionSize: 8 }],
  };
  const nodeById = new Map([[style.id, style], [frame.id, frame]]);
  const events = [];
  let committedNode = null;
  const buildApply = new Function(
    'nodeById',
    'providerFillStyleById',
    'flashToolHint',
    'selectedLocalInspectorTarget',
    'isTextDesignSelection',
    'commitSelectedNodeMutation',
    'textStylePatch',
    'effectStylePatch',
    'persistLocalScene',
    'renderInspectorForDiscreteLiveMutation',
    'selectedDocumentCommandIds',
    'documentNodeMovableForCommand',
    'nodeSupportsLayoutGridStyle',
    'layoutGridStylePatch',
    'paintStylePatch',
    'documentRecordsEquivalent',
    'state',
    'pushLocalHistorySnapshot',
    'withLocalHistorySuppressed',
    'syncNodeRecord',
    'refreshAfterNodeMutation',
    'renderInspector',
    `${source}; return applyDocumentStyleToSelection;`,
  );
  const applyStyle = buildApply(
    nodeById,
    new Map(),
    (message) => events.push(['hint', message]),
    () => null,
    () => false,
    (mutation, _target, options) => {
      committedNode = mutation(frame);
      events.push(['commit', options.kind, options.historyLabel]);
      return committedNode;
    },
    () => ({}),
    () => ({}),
    () => events.push(['persist']),
    () => events.push(['render-discrete']),
    () => [frame.id],
    () => true,
    (node) => node.type === 'FRAME',
    (styleNode) => ({
      layoutGrids: styleNode.layoutGrids.map((guide) => ({ ...guide })),
      gridStyleRef: { nodeId: styleNode.id, assetId: styleNode.id },
      gridStyleName: styleNode.name,
    }),
    () => {
      throw new Error('GRID application must not use a paint style patch');
    },
    (left, right) => JSON.stringify(left) === JSON.stringify(right),
    { selectedId: frame.id },
    () => events.push(['history']),
    (callback) => callback(),
    () => events.push(['sync']),
    () => events.push(['refresh']),
    () => events.push(['render']),
  );

  assert.equal(applyStyle(style.id), true);
  assert.deepEqual(committedNode.layoutGrids, style.layoutGrids);
  assert.deepEqual(committedNode.gridStyleRef, {
    nodeId: style.id,
    assetId: style.id,
  });
  assert.equal(committedNode.gridStyleName, 'Mobile Grid');
  assert.deepEqual(events.slice(0, 3), [
    ['commit', 'layout', 'apply style'],
    ['persist'],
    ['render-discrete'],
  ]);
  assert.equal(events.some(([type]) => type === 'history'), false);
  assert.equal(events.some(([type]) => type === 'sync'), false);
});

test('GRID style edits propagate by reference while rename and delete preserve guide values', () => {
  const updateSource = functionSource('updateLinkedNodesForStyle', 'updateLinkedNodesForTextStyleChanges');
  const renameSource = functionSource('renameDocumentStyle', 'deleteDocumentStyle');
  const deleteSource = functionSource('deleteDocumentStyle', 'activeTextStyleEditorNode');

  assert.match(
    updateSource,
    /styleKind === 'GRID' && styleRefMatchesNode\(node\.gridStyleRef, styleNode\)[\s\S]*layoutGridStylePatch\(styleNode\)/,
  );
  assert.match(
    renameSource,
    /styleRefMatchesNode\(node\.gridStyleRef, nextStyle\)[\s\S]*gridStyleName: cleanName/,
  );
  assert.match(
    deleteSource,
    /styleRefMatchesNode\(node\.gridStyleRef, styleNode\)[\s\S]*gridStyleRef: null, gridStyleName: ''/,
  );
  assert.doesNotMatch(
    deleteSource,
    /styleRefMatchesNode\(node\.gridStyleRef, styleNode\)[\s\S]{0,120}layoutGrids:\s*\[\]/,
    'deleting a GRID style must detach identity without deleting the applied guides',
  );
});

test('direct committed and interactive guide edits detach style identity without losing guides', () => {
  const committedSource = functionSource('updateLayoutGuides', 'clearPaintMutationRefresh');
  const interactiveSource = functionSource('updateLayoutGuidesFast', 'updateLayoutGuide');

  assert.match(
    committedSource,
    /updateLayoutGuidesFast\(mutator, \{[\s\S]*historyLabel: 'layout guides'[\s\S]*source: 'inspector-layout-guide-discrete'[\s\S]*phase: 'commit'/,
  );
  assert.match(committedSource, /persistLocalScene\(\)/);
  assert.doesNotMatch(committedSource, /layoutGrids: nextGuides/);
  assert.match(interactiveSource, /layoutGrids: nextGuides\.map\(\(guide\) => normalizeLayoutGuide\(guide\)\)/);
  assert.match(interactiveSource, /gridStyleRef: null/);
  assert.match(interactiveSource, /gridStyleName: ''/);
  assert.match(interactiveSource, /pushDocumentNodeChangesHistorySnapshot/);
});
