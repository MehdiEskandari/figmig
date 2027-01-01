import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readTypographyStyleCatalog } from './inspector-typography-styles.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const effectsSource = readFileSync(
  new URL('../inspector/effects-section.js', import.meta.url),
  'utf8',
);
const layoutGuideSource = readFileSync(
  new URL('./inspector-guides-presentation.js', import.meta.url),
  'utf8',
);

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

function clone(value) {
  return structuredClone(value);
}

function selectedFields(record, fields) {
  return Object.fromEntries(fields.map((field) => [field, clone(record[field])]));
}

const fixtureCases = [
  {
    family: 'TEXT',
    style: {
      id: '1:34',
      name: 'Text sm/Medium',
      type: 'TEXT',
      styleType: 'TEXT',
      key: '9714330675e0f1b00fd149d0f8bc0538fb053c5a',
      version: '7649:605',
      isPublishable: false,
      sourceLibraryKey: null,
      remote: null,
      fontFamily: 'Inter',
      fontStyle: 'Medium',
      fontWeight: 500,
      fontSize: 14,
      lineHeight: 20,
      lineHeightUnit: 'PIXELS',
      letterSpacing: 0,
      letterSpacingUnit: 'PERCENT',
    },
    consumer: {
      id: '1:70',
      name: 'Label',
      type: 'TEXT',
      text: 'Active users',
      fontFamily: 'Inter',
      fontStyle: 'Medium',
      fontWeight: 500,
      fontSize: 14,
      lineHeight: 20,
      lineHeightUnit: 'PIXELS',
      letterSpacing: 0,
      letterSpacingUnit: 'PERCENT',
      textAlignHorizontal: 'CENTER',
      textAlignVertical: 'CENTER',
      fills: [{
        type: 'SOLID',
        opacity: 1,
        color: 'rgba(83, 88, 98, 1)',
        colorVariableId: '2dd2ebd370ebda828f3a06ac082c16d6883d32fd',
        blendMode: 'NORMAL',
      }],
      textStyleRef: {
        assetId: '9714330675e0f1b00fd149d0f8bc0538fb053c5a@7649:605',
        key: '9714330675e0f1b00fd149d0f8bc0538fb053c5a',
        version: '7649:605',
      },
      textStyleName: 'Text sm/Medium',
      styleName: 'Text sm/Medium',
    },
    refField: 'textStyleRef',
    nameFields: ['textStyleName', 'styleName'],
    payloadFields: [
      'text',
      'fontFamily',
      'fontStyle',
      'fontWeight',
      'fontSize',
      'lineHeight',
      'lineHeightUnit',
      'letterSpacing',
      'letterSpacingUnit',
      'textAlignHorizontal',
      'textAlignVertical',
      'fills',
    ],
  },
  {
    family: 'FILL',
    style: {
      id: '1:1559',
      name: 'Labels/Primary',
      type: 'ROUNDED_RECTANGLE',
      styleType: 'FILL',
      key: '3ac7ed558cb9313750c554b85843789ecd0b8ea5',
      version: '3083:332',
      isPublishable: false,
      sourceLibraryKey: null,
      remote: null,
      fills: [{
        type: 'SOLID',
        opacity: 1,
        color: 'rgba(0, 0, 0, 1)',
        colorVariableId: '690043185feb027275f6d6e9d55eb75a2a3238d5',
        blendMode: 'NORMAL',
      }],
    },
    consumer: {
      id: '1:20286',
      name: 'Buttons/Button',
      type: 'INSTANCE',
      fills: [{
        type: 'SOLID',
        opacity: 1,
        color: 'rgba(127, 86, 217, 1)',
        colorVariableId: '0234552dc66b657d2a26deb3d2cc9d571475d115',
        blendMode: 'NORMAL',
      }],
      fillStyleRef: {
        assetId: '3ac7ed558cb9313750c554b85843789ecd0b8ea5@3083:332',
        key: '3ac7ed558cb9313750c554b85843789ecd0b8ea5',
        version: '3083:332',
      },
      fillStyleName: 'Labels/Primary',
    },
    refField: 'fillStyleRef',
    nameFields: ['fillStyleName'],
    payloadFields: ['fills'],
  },
  {
    family: 'EFFECT',
    style: {
      id: '1:120',
      name: 'Shadows/shadow-xs',
      type: 'ROUNDED_RECTANGLE',
      styleType: 'EFFECT',
      key: '2958836e364503fb3ac26eb882df71ca01d76e9b',
      version: '8790:936',
      isPublishable: false,
      sourceLibraryKey: null,
      remote: null,
      styleDescription: 'Shadows allow you to add depth and realism to designs by positioning elements on a z-axis.',
      effects: [{
        type: 'DROP_SHADOW',
        color: 'rgba(10, 13, 18, 0.05)',
        offset: { x: 0, y: 1 },
        radius: 2,
        spread: 0,
        showShadowBehindNode: true,
        blendMode: 'NORMAL',
      }],
    },
    consumer: {
      id: '1:954',
      name: 'Size=md, Hierarchy=Primary, State=Disabled, Icon only=False',
      type: 'SYMBOL',
      effects: [{
        type: 'DROP_SHADOW',
        color: 'rgba(10, 13, 18, 0.05)',
        offset: { x: 0, y: 1 },
        radius: 2,
        spread: 0,
        showShadowBehindNode: true,
        blendMode: 'NORMAL',
      }],
      effectStyleRef: {
        assetId: '2958836e364503fb3ac26eb882df71ca01d76e9b@8790:936',
        key: '2958836e364503fb3ac26eb882df71ca01d76e9b',
        version: '8790:936',
      },
      effectStyleName: 'Shadows/shadow-xs',
    },
    refField: 'effectStyleRef',
    nameFields: ['effectStyleName'],
    payloadFields: ['effects'],
  },
  {
    family: 'GRID',
    style: {
      id: '1:3',
      name: 'Grid',
      type: 'FRAME',
      styleType: 'GRID',
      key: '354e2f9a66a8233f84186c2909df89b7a4bfa90c',
      version: '9:1',
      isPublishable: false,
      sourceLibraryKey: null,
      remote: null,
      layoutGrids: [{
        pattern: 'COLUMNS',
        type: 'COLUMNS',
        alignment: 'STRETCH',
        visible: true,
        count: 4,
        sectionCount: 4,
        sectionSize: 10,
        gutterSize: 16,
        margin: 20,
        offset: 20,
        color: 'rgba(255, 0, 0, 0.1)',
      }],
    },
    consumer: {
      id: '1:20235',
      name: 'Patient View-Home, Daily Tracker',
      type: 'FRAME',
      layoutGrids: [{
        pattern: 'COLUMNS',
        type: 'COLUMNS',
        alignment: 'STRETCH',
        visible: true,
        count: 4,
        sectionCount: 4,
        sectionSize: 10,
        gutterSize: 16,
        margin: 20,
        offset: 20,
        color: 'rgba(255, 0, 0, 0.1)',
      }],
      gridStyleRef: {
        assetId: '354e2f9a66a8233f84186c2909df89b7a4bfa90c@9:1',
        key: '354e2f9a66a8233f84186c2909df89b7a4bfa90c',
        version: '9:1',
      },
      gridStyleName: 'Grid',
    },
    refField: 'gridStyleRef',
    nameFields: ['gridStyleName'],
    payloadFields: ['layoutGrids'],
  },
];

const iosNodeIdTextFixture = {
  family: 'TEXT',
  style: {
    id: '5:1835',
    name: 'Helper/Label/Small',
    type: 'TEXT',
    styleType: 'TEXT',
    key: null,
    version: '5:5',
    isPublishable: true,
    fontFamily: 'SF Mono',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 14,
    lineHeight: 24,
    lineHeightUnit: 'PIXELS',
    letterSpacing: 0.38,
    letterSpacingUnit: 'PIXELS',
  },
  consumer: {
    id: '5:23',
    name: 'Link',
    type: 'TEXT',
    text: 'Human Interface Guidelines: Color',
    fontFamily: 'SF Mono',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 14,
    lineHeight: 24,
    lineHeightUnit: 'PIXELS',
    letterSpacing: 0.38,
    letterSpacingUnit: 'PIXELS',
    textAlignHorizontal: null,
    textAlignVertical: 'CENTER',
    fills: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(0, 0, 0, 1)',
      blendMode: 'NORMAL',
    }],
    textStyleRef: { nodeId: '5:1835' },
    textStyleName: null,
    styleName: null,
  },
  refField: 'textStyleRef',
  nameFields: ['textStyleName', 'styleName'],
  payloadFields: [
    'text',
    'fontFamily',
    'fontStyle',
    'fontWeight',
    'fontSize',
    'lineHeight',
    'lineHeightUnit',
    'letterSpacing',
    'letterSpacingUnit',
    'textAlignHorizontal',
    'textAlignVertical',
    'fills',
  ],
};

function buildStyleMutationHarness(fixtureCase, { editable = true } = {}) {
  const nodes = [clone(fixtureCase.style), clone(fixtureCase.consumer)];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const styleNodeByRef = new Map([
    [fixtureCase.style.id, nodes[0]],
    [`${fixtureCase.style.key}@${fixtureCase.style.version}`, nodes[0]],
  ]);
  const state = { renamingStyleId: fixtureCase.style.id };
  const events = [];

  const syncNodeRecord = (nodeId, nextNode) => {
    const index = nodes.findIndex((node) => node?.id === nodeId);
    if (!nextNode) {
      if (index !== -1) nodes.splice(index, 1);
      nodeById.delete(nodeId);
      return;
    }
    if (index === -1) nodes.push(nextNode);
    else nodes.splice(index, 1, nextNode);
    nodeById.set(nodeId, nextNode);
  };
  const syncStyleNodeRecord = (styleNode) => {
    syncNodeRecord(styleNode.id, styleNode);
    styleNodeByRef.set(styleNode.id, styleNode);
    if (styleNode.key && styleNode.version) {
      styleNodeByRef.set(`${styleNode.key}@${styleNode.version}`, styleNode);
    }
  };
  const styleRefMatchesNode = (styleRef, styleNode) => {
    const key = styleRef?.assetId || styleRef?.nodeId || '';
    return key === styleNode.id || key === `${styleNode.key || ''}@${styleNode.version || ''}`;
  };
  const renameSource = functionSource('renameDocumentStyle', 'deleteDocumentStyle');
  const deleteSource = functionSource('deleteDocumentStyle', 'activeColorStyleEditorNode');
  const actions = new Function(
    'nodeById',
    'state',
    'renderInspector',
    'pushLocalHistorySnapshot',
    'withLocalHistorySuppressed',
    'syncStyleNodeRecord',
    'nodes',
    'styleRefMatchesNode',
    'syncNodeRecord',
    'refreshAfterNodeMutation',
    'persistLocalScene',
    'styleNodeByRef',
    'flashToolHint',
    'viewerSessionAllowsMutation',
    `${renameSource}\n${deleteSource}; return { renameDocumentStyle, deleteDocumentStyle };`,
  )(
    nodeById,
    state,
    () => events.push(['render']),
    (label) => events.push(['history', label]),
    (callback) => callback(),
    syncStyleNodeRecord,
    nodes,
    styleRefMatchesNode,
    syncNodeRecord,
    (options) => events.push(['refresh', options]),
    () => events.push(['persist']),
    styleNodeByRef,
    (message) => events.push(['hint', message]),
    () => editable,
  );

  return { actions, events, nodeById, nodes, styleNodeByRef };
}

test('Digital Health style references identify the active catalog row for all four families', () => {
  const lookupSource = functionSource('styleRefLookupKey', 'resolveStyleNode');
  const matchSource = functionSource('styleRefMatchesNode', 'nextDocumentStyleName');
  const identity = new Function(
    `${lookupSource}\n${matchSource}; return { styleRefLookupKey, styleRefMatchesNode };`,
  )();

  for (const fixtureCase of fixtureCases) {
    assert.equal(
      identity.styleRefLookupKey(fixtureCase.consumer[fixtureCase.refField]),
      `${fixtureCase.style.key}@${fixtureCase.style.version}`,
      `${fixtureCase.family} retains canonical key@version identity`,
    );
    assert.equal(
      identity.styleRefMatchesNode(
        fixtureCase.consumer[fixtureCase.refField],
        fixtureCase.style,
      ),
      true,
      `${fixtureCase.family} picker resolves the linked style`,
    );
    assert.equal(
      identity.styleRefMatchesNode(
        { nodeId: fixtureCase.style.id },
        fixtureCase.style,
      ),
      true,
      `${fixtureCase.family} also supports local id identity`,
    );
  }

  const { style, consumer } = fixtureCases.find(entry => entry.family === 'TEXT');
  const sameName = { ...style, id: 'foreign', version: 'different' };
  for (const activeStyleKey of [style.id, identity.styleRefLookupKey(consumer.textStyleRef)]) {
    const { rows } = readTypographyStyleCatalog({ styles: [sameName, style], activeStyleKey });
    assert.deepEqual(rows.filter(row => row.active).map(row => row.id), [style.id]);
  }
  assert.match(
    effectsSource,
    /styleRefMatchesNode\(node\?\.effectStyleRef, style\)/,
  );
  assert.match(
    layoutGuideSource,
    /styleMatches\(target\.model\.gridStyleRef, style\)/,
  );
  assert.match(
    viewerSource,
    /styleRefMatchesNode\(\s*activeEditor\.collection === 'strokes' \? node\?\.strokeStyleRef : node\?\.fillStyleRef,\s*style,\s*\)/,
  );
});

test('read-only and superseded delete commands leave every style family and its history intact', () => {
  for (const fixture of fixtureCases) {
    for (const editable of [false, true]) {
      const harness = buildStyleMutationHarness(fixture, { editable });
      const before = clone(harness.nodes);
      assert.equal(harness.actions.deleteDocumentStyle(fixture.style.id, { isCurrent: () => !editable }), false);
      assert.deepEqual(harness.nodes, before);
      assert.deepEqual(harness.events, []);
    }
  }
});

test('rename preserves identity and appearance while delete detaches every family atomically', () => {
  for (const fixtureCase of fixtureCases) {
    const harness = buildStyleMutationHarness(fixtureCase);
    const originalRef = clone(fixtureCase.consumer[fixtureCase.refField]);
    const originalPayload = selectedFields(fixtureCase.consumer, fixtureCase.payloadFields);
    const renamed = `${fixtureCase.style.name} renamed`;

    assert.equal(
      harness.actions.renameDocumentStyle(fixtureCase.style.id, renamed),
      true,
      `${fixtureCase.family} rename succeeds`,
    );
    const renamedStyle = harness.nodeById.get(fixtureCase.style.id);
    const renamedConsumer = harness.nodeById.get(fixtureCase.consumer.id);
    assert.deepEqual(
      {
        id: renamedStyle.id,
        key: renamedStyle.key,
        version: renamedStyle.version,
        styleType: renamedStyle.styleType,
      },
      {
        id: fixtureCase.style.id,
        key: fixtureCase.style.key,
        version: fixtureCase.style.version,
        styleType: fixtureCase.style.styleType,
      },
      `${fixtureCase.family} rename keeps canonical identity`,
    );
    assert.deepEqual(
      renamedConsumer[fixtureCase.refField],
      originalRef,
      `${fixtureCase.family} rename does not rewrite the consumer reference`,
    );
    for (const field of fixtureCase.nameFields) {
      assert.equal(
        renamedConsumer[field],
        renamed,
        `${fixtureCase.family} rename refreshes ${field}`,
      );
    }
    assert.deepEqual(
      selectedFields(renamedConsumer, fixtureCase.payloadFields),
      originalPayload,
      `${fixtureCase.family} rename preserves computed consumer values`,
    );
    if (Object.prototype.hasOwnProperty.call(fixtureCase.style, 'styleDescription')) {
      assert.equal(
        renamedStyle.styleDescription,
        fixtureCase.style.styleDescription,
        `${fixtureCase.family} rename preserves imported style metadata`,
      );
    }

    assert.equal(
      harness.actions.deleteDocumentStyle(fixtureCase.style.id),
      true,
      `${fixtureCase.family} delete succeeds`,
    );
    const detachedConsumer = harness.nodeById.get(fixtureCase.consumer.id);
    assert.equal(
      harness.nodeById.has(fixtureCase.style.id),
      false,
      `${fixtureCase.family} definition is removed`,
    );
    assert.equal(
      detachedConsumer[fixtureCase.refField],
      null,
      `${fixtureCase.family} consumer is detached`,
    );
    for (const field of fixtureCase.nameFields) {
      assert.equal(
        detachedConsumer[field],
        '',
        `${fixtureCase.family} delete clears ${field}`,
      );
    }
    assert.deepEqual(
      selectedFields(detachedConsumer, fixtureCase.payloadFields),
      originalPayload,
      `${fixtureCase.family} delete preserves its current computed appearance`,
    );
    assert.deepEqual(
      harness.events.filter(([event]) => event === 'history'),
      [['history', 'rename style'], ['history', 'delete style']],
      `${fixtureCase.family} mutations are independently undoable`,
    );
    assert.equal(
      harness.events.filter(([event]) => event === 'persist').length,
      2,
      `${fixtureCase.family} rename and delete both persist`,
    );
  }
});

test('iOS node-id Text style can create, rename, detach, and relink without appearance loss', () => {
  const fixtureCase = iosNodeIdTextFixture;
  const originalPayload = selectedFields(fixtureCase.consumer, fixtureCase.payloadFields);

  const createSource = functionSource('createLocalStyleNode', 'syncStyleNodeRecord');
  const createLocalStyleNode = new Function(
    'nextDocumentStyleName',
    'textStyleVariableBindings',
    'cloneStylePaintsForNode',
    'textFontWeight',
    'cloneEffectList',
    'normalizeLayoutGuide',
    `${createSource}; return createLocalStyleNode;`,
  )(
    () => 'Local text style',
    () => [],
    (node, collection) => clone(node[collection] || []),
    (node) => node.fontWeight || 400,
    (effects) => clone(effects || []),
    (guide) => clone(guide),
  );
  const created = createLocalStyleNode(
    'TEXT',
    'Helper/Label/Local',
    fixtureCase.consumer,
    'fills',
  );
  assert.equal(created.styleType, 'TEXT');
  assert.equal(created.fontFamily, 'SF Mono');
  assert.equal(created.fontSize, 14);
  assert.deepEqual(created.fills, fixtureCase.consumer.fills);
  assert.notEqual(created.fills, fixtureCase.consumer.fills);

  const harness = buildStyleMutationHarness(fixtureCase);
  assert.equal(
    harness.actions.renameDocumentStyle(fixtureCase.style.id, 'Helper/Label/Renamed'),
    true,
  );
  const renamedStyle = clone(harness.nodeById.get(fixtureCase.style.id));
  assert.deepEqual(
    harness.nodeById.get(fixtureCase.consumer.id).textStyleRef,
    { nodeId: fixtureCase.style.id },
  );

  assert.equal(harness.actions.deleteDocumentStyle(fixtureCase.style.id), true);
  const detached = harness.nodeById.get(fixtureCase.consumer.id);
  assert.equal(detached.textStyleRef, null);
  assert.deepEqual(selectedFields(detached, fixtureCase.payloadFields), originalPayload);

  const textPatchSource = functionSource('textStylePatch', 'paintStylePatch');
  const textStylePatch = new Function(
    'textFontWeight',
    'mergedTextStyleVariableBindings',
    'styleRefForNode',
    `${textPatchSource}; return textStylePatch;`,
  )(
    (node) => node.fontWeight || 400,
    () => [],
    (style) => ({ nodeId: style.id, assetId: style.id }),
  );
  const relinked = {
    ...detached,
    ...textStylePatch(renamedStyle, detached),
  };
  assert.equal(relinked.textStyleRef.nodeId, fixtureCase.style.id);
  assert.equal(relinked.textStyleName, 'Helper/Label/Renamed');
  assert.equal(relinked.textAlignVertical, 'CENTER');
  assert.deepEqual(relinked.fills, fixtureCase.consumer.fills);
  assert.deepEqual(selectedFields(relinked, fixtureCase.payloadFields), originalPayload);

  assert.deepEqual(
    harness.events.filter(([event]) => event === 'history'),
    [['history', 'rename style'], ['history', 'delete style']],
  );
  assert.equal(harness.events.filter(([event]) => event === 'persist').length, 2);
});

test('current-file unpublished styles remain visible and soft-deleted styles are excluded cross-family', () => {
  const source = functionSource('localStyleNodes', 'styleRefForNode');
  const nodes = fixtureCases.flatMap(({ style }) => ([
    clone(style),
    {
      ...clone(style),
      id: `${style.id}-soft-deleted`,
      name: `${style.name} deleted`,
      isSoftDeleted: true,
    },
    {
      ...clone(style),
      id: `${style.id}-remote-unpublished`,
      name: `${style.name} remote`,
      sourceLibraryKey: 'remote-library',
      remote: true,
    },
  ]));
  const localStyleNodes = new Function(
    'nodes',
    `${source}; return localStyleNodes;`,
  )(nodes);

  for (const fixtureCase of fixtureCases) {
    assert.deepEqual(
      localStyleNodes(fixtureCase.family).map((style) => style.id),
      [fixtureCase.style.id],
      `${fixtureCase.family} admits the local definition and excludes deleted/remote negatives`,
    );
  }
});

test('whole-record history, reload, and undo/redo rebuild linked style state', () => {
  const snapshotSource = functionSource(
    'createLocalHistorySnapshot',
    'createDocumentVectorPointHistorySnapshot',
  );
  const restoreSource = functionSource('restoreLocalHistorySnapshot', 'undoLocalHistory');
  const undoSource = functionSource('undoLocalHistory', 'redoLocalHistory');
  const redoSource = functionSource('redoLocalHistory', 'restoreDocumentVectorEditContextBeforeUndo');
  const persistenceSource = functionSource('applyPersistedDocumentState', 'applyPersistedPageState');
  const rebuildSource = functionSource('rebuildNodeCollections', 'cloneHistoryValue');

  assert.match(snapshotSource, /nodes:\s*cloneHistoryValue\(nodes\)/);
  assert.match(snapshotSource, /persistedDocumentChangedNodeIds:\s*Array\.from\(persistedDocumentChangedNodeIds\)/);
  assert.match(restoreSource, /nodes\.splice\(0, nodes\.length, \.\.\.cloneHistoryValue\(snapshot\.nodes \|\| \[\]\)\)/);
  assert.match(restoreSource, /rebuildNodeCollections\(\)/);
  assert.match(restoreSource, /restorePersistedDocumentChangeTracker\(snapshot\)/);
  assert.match(restoreSource, /mirrorNodeMutationBatchToRealtime\(realtimeEntries, realtimeRestorePreviousNodesById\)/);
  assert.match(restoreSource, /persistLocalScene\(\)/);
  assert.match(undoSource, /localHistory\.redo\.push\(/);
  assert.match(undoSource, /return restoreLocalHistorySnapshot\(previous\)/);
  assert.match(redoSource, /localHistory\.undo\.push\(/);
  assert.match(redoSource, /return restoreLocalHistorySnapshot\(next\)/);
  assert.match(persistenceSource, /nodes\.splice\(0, nodes\.length, \.\.\.nextNodes\);\s*rebuildNodeCollections\(\)/);

  const lastIndexWrite = rebuildSource.lastIndexOf('styleNodeByRef.set');
  const hydration = rebuildSource.lastIndexOf('applyNodeStyleRefs(node)');
  assert.notEqual(lastIndexWrite, -1);
  assert.ok(
    hydration > lastIndexWrite,
    'history/reload must rebuild canonical style identity before hydrating consumers',
  );
});

test('same-identity realtime style edits rebuild indexes without penalizing ordinary node edits', () => {
  const predicateSource = functionSource(
    'realtimeNodeCollectionsNeedRebuild',
    'rebuildRealtimeNodeCollections',
  );
  const rebuildPredicate = new Function(
    `${predicateSource}; return realtimeNodeCollectionsNeedRebuild;`,
  )();

  for (const fixtureCase of fixtureCases) {
    const previous = clone(fixtureCase.style);
    assert.equal(
      rebuildPredicate(previous, { ...previous, name: `${previous.name} renamed` }),
      true,
      `${fixtureCase.family} rename replaces the indexed style object`,
    );
    assert.equal(
      rebuildPredicate(previous, { ...previous, description: 'Realtime edit' }),
      true,
      `${fixtureCase.family} same-identity payload edit rebuilds linked consumers`,
    );
    assert.equal(
      rebuildPredicate(previous, { ...previous, styleDescription: 'Realtime schema edit' }),
      true,
      `${fixtureCase.family} imported metadata edit rebuilds style collections`,
    );
    assert.equal(
      rebuildPredicate(previous, null),
      true,
      `${fixtureCase.family} realtime deletion rebuilds collections`,
    );
  }

  const ordinaryNode = {
    id: 'ordinary-node',
    pageId: '0:1',
    parentId: '0:1',
    type: 'TEXT',
    name: 'Before',
  };
  assert.equal(
    rebuildPredicate(ordinaryNode, { ...ordinaryNode, name: 'After' }),
    false,
    'ordinary non-indexed edits stay on the incremental realtime path',
  );

  const snapshotSource = functionSource('applyRealtimeNodeSnapshot', 'applyRealtimeNodeEntry');
  const rebuildSource = functionSource(
    'rebuildRealtimeNodeCollections',
    'reconcileSelectionAfterRealtimeNodeStructure',
  );
  const entrySource = functionSource('applyRealtimeNodeEntry', 'handleRealtimeMutationsAcknowledged');
  assert.match(snapshotSource, /if \(collectionsNeedRebuild\) \{\s*rebuildRealtimeNodeCollections\(\)/);
  assert.match(rebuildSource, /rebuildNodeCollections\(\)/);
  assert.match(
    entrySource,
    /nextNode = applyNodeStyleRefs\(clone\);[\s\S]*syncNodeRecord\(nextNode\.id, nextNode\)/,
  );
});
