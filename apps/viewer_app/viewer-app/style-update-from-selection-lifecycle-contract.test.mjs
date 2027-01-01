import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { documentRecordsEquivalent } from '../core/document-records.js';
import { preserveDocumentStyleDescription } from './document-style-metadata.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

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

const digitalHealthCases = [
  {
    family: 'TEXT',
    consumerCount: 1791,
    refField: 'textStyleRef',
    payloadField: 'fontSize',
    expectedPayload: 18,
    style: {
      id: '1:34',
      name: 'Text sm/Medium',
      type: 'TEXT',
      styleType: 'TEXT',
      key: '9714330675e0f1b00fd149d0f8bc0538fb053c5a',
      version: '7649:605',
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
      fills: [{ type: 'SOLID', color: 'rgba(83, 88, 98, 1)' }],
      textStyleRef: {
        assetId: '9714330675e0f1b00fd149d0f8bc0538fb053c5a@7649:605',
        key: '9714330675e0f1b00fd149d0f8bc0538fb053c5a',
        version: '7649:605',
      },
      textStyleName: 'Text sm/Medium',
      styleName: 'Text sm/Medium',
    },
    sourcePatch: {
      fontStyle: 'Semi Bold',
      fontWeight: 600,
      fontSize: 18,
      lineHeight: 24,
    },
    preservedFields: ['text', 'fills', 'textAlignHorizontal', 'textAlignVertical'],
  },
  {
    family: 'FILL',
    consumerCount: 3,
    refField: 'fillStyleRef',
    payloadField: 'fills',
    expectedPayload: [{ type: 'SOLID', color: 'rgba(255, 0, 128, 1)' }],
    style: {
      id: '1:1559',
      name: 'Labels/Primary',
      type: 'ROUNDED_RECTANGLE',
      styleType: 'FILL',
      key: '3ac7ed558cb9313750c554b85843789ecd0b8ea5',
      version: '3083:332',
      fills: [{ type: 'SOLID', color: 'rgba(0, 0, 0, 1)' }],
    },
    consumer: {
      id: '1:20286',
      name: 'Buttons/Button',
      type: 'INSTANCE',
      opacity: 0.72,
      fills: [{ type: 'SOLID', color: 'rgba(0, 0, 0, 1)' }],
      effects: [{ type: 'LAYER_BLUR', radius: 2 }],
      fillStyleRef: {
        assetId: '3ac7ed558cb9313750c554b85843789ecd0b8ea5@3083:332',
        key: '3ac7ed558cb9313750c554b85843789ecd0b8ea5',
        version: '3083:332',
      },
      fillStyleName: 'Labels/Primary',
    },
    sourcePatch: {
      fills: [{ type: 'SOLID', color: 'rgba(255, 0, 128, 1)' }],
    },
    preservedFields: ['opacity', 'effects'],
  },
  {
    family: 'EFFECT',
    consumerCount: 628,
    refField: 'effectStyleRef',
    payloadField: 'effects',
    expectedPayload: [{
      type: 'DROP_SHADOW',
      color: 'rgba(10, 13, 18, 0.12)',
      offset: { x: 0, y: 4 },
      radius: 12,
      spread: 0,
    }],
    style: {
      id: '1:120',
      name: 'Shadows/shadow-xs',
      type: 'ROUNDED_RECTANGLE',
      styleType: 'EFFECT',
      key: '2958836e364503fb3ac26eb882df71ca01d76e9b',
      version: '8790:936',
      styleDescription: 'Shadows allow you to add depth and realism to designs by positioning elements on a z-axis.',
      effects: [{
        type: 'DROP_SHADOW',
        color: 'rgba(10, 13, 18, 0.05)',
        offset: { x: 0, y: 1 },
        radius: 2,
        spread: 0,
      }],
    },
    consumer: {
      id: '1:954',
      name: 'Size=md, Hierarchy=Primary, State=Disabled, Icon only=False',
      type: 'SYMBOL',
      opacity: 0.64,
      fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)' }],
      effects: [{
        type: 'DROP_SHADOW',
        color: 'rgba(10, 13, 18, 0.05)',
        offset: { x: 0, y: 1 },
        radius: 2,
        spread: 0,
      }],
      effectStyleRef: {
        assetId: '2958836e364503fb3ac26eb882df71ca01d76e9b@8790:936',
        key: '2958836e364503fb3ac26eb882df71ca01d76e9b',
        version: '8790:936',
      },
      effectStyleName: 'Shadows/shadow-xs',
    },
    sourcePatch: {
      effects: [{
        type: 'DROP_SHADOW',
        color: 'rgba(10, 13, 18, 0.12)',
        offset: { x: 0, y: 4 },
        radius: 12,
        spread: 0,
      }],
    },
    preservedFields: ['opacity', 'fills'],
  },
  {
    family: 'GRID',
    consumerCount: 3,
    refField: 'gridStyleRef',
    payloadField: 'layoutGrids',
    expectedPayload: [{
      pattern: 'COLUMNS',
      type: 'COLUMNS',
      alignment: 'STRETCH',
      visible: true,
      count: 6,
      gutterSize: 12,
      margin: 32,
      color: 'rgba(255, 0, 0, 0.1)',
    }],
    style: {
      id: '1:3',
      name: 'Grid',
      type: 'FRAME',
      styleType: 'GRID',
      key: '354e2f9a66a8233f84186c2909df89b7a4bfa90c',
      version: '9:1',
      layoutGrids: [{
        pattern: 'COLUMNS',
        type: 'COLUMNS',
        alignment: 'STRETCH',
        visible: true,
        count: 4,
        gutterSize: 16,
        margin: 20,
        color: 'rgba(255, 0, 0, 0.1)',
      }],
    },
    consumer: {
      id: '1:20235',
      name: 'Patient View-Home, Daily Tracker',
      type: 'FRAME',
      opacity: 0.88,
      fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)' }],
      layoutGrids: [{
        pattern: 'COLUMNS',
        type: 'COLUMNS',
        alignment: 'STRETCH',
        visible: true,
        count: 4,
        gutterSize: 16,
        margin: 20,
        color: 'rgba(255, 0, 0, 0.1)',
      }],
      gridStyleRef: {
        assetId: '354e2f9a66a8233f84186c2909df89b7a4bfa90c@9:1',
        key: '354e2f9a66a8233f84186c2909df89b7a4bfa90c',
        version: '9:1',
      },
      gridStyleName: 'Grid',
    },
    sourcePatch: {
      layoutGrids: [{
        pattern: 'COLUMNS',
        type: 'COLUMNS',
        alignment: 'STRETCH',
        visible: true,
        count: 6,
        gutterSize: 12,
        margin: 32,
        color: 'rgba(255, 0, 0, 0.1)',
      }],
    },
    preservedFields: ['opacity', 'fills'],
  },
];

function buildPatchFunctions() {
  const styleRefLookupKeySource = functionSource('styleRefLookupKey', 'resolveStyleNode');
  const styleRefForNodeSource = functionSource('styleRefForNode', 'styleRefMatchesNode');
  const styleRefMatchesNodeSource = functionSource('styleRefMatchesNode', 'nextDocumentStyleName');
  const textStylePatchSource = functionSource('textStylePatch', 'paintStylePatch');
  const paintStylePatchSource = functionSource('paintStylePatch', 'effectStylePatch');
  const effectStylePatchSource = functionSource('effectStylePatch', 'layoutGridStylePatch');
  const layoutGridStylePatchSource = functionSource('layoutGridStylePatch', 'nodeSupportsLayoutGridStyle');
  return new Function(
    'textFontWeight',
    'mergedTextStyleVariableBindings',
    'clonePaintList',
    'cloneEffectList',
    'normalizeLayoutGuide',
    `${styleRefLookupKeySource}
     ${styleRefForNodeSource}
     ${styleRefMatchesNodeSource}
     ${textStylePatchSource}
     ${paintStylePatchSource}
     ${effectStylePatchSource}
     ${layoutGridStylePatchSource}
     return {
       styleRefForNode,
       styleRefMatchesNode,
       textStylePatch,
       paintStylePatch,
       effectStylePatch,
       layoutGridStylePatch,
     };`,
  )(
    (styleNode) => styleNode?.fontWeight || 400,
    (targetNode, styleNode) => clone(targetNode?.variableBindings || styleNode?.variableBindings || []),
    (paints) => Array.isArray(paints) ? clone(paints) : null,
    (effects) => Array.isArray(effects) ? clone(effects) : null,
    (guide) => clone(guide),
  );
}

const patchFunctions = buildPatchFunctions();

function createReplacementStyle(styleKind, name, sourceNode) {
  const base = {
    id: 'temporary-style',
    name,
    type: styleKind === 'TEXT' ? 'TEXT' : styleKind === 'GRID' ? 'FRAME' : 'ROUNDED_RECTANGLE',
    styleType: styleKind,
    key: 'temporary-style',
    version: 'local:1',
    fills: [],
    effects: [],
  };
  if (styleKind === 'TEXT') {
    return {
      ...base,
      fontFamily: sourceNode.fontFamily,
      fontStyle: sourceNode.fontStyle,
      fontWeight: sourceNode.fontWeight,
      fontSize: sourceNode.fontSize,
      lineHeight: sourceNode.lineHeight,
      lineHeightUnit: sourceNode.lineHeightUnit,
      letterSpacing: sourceNode.letterSpacing,
      letterSpacingUnit: sourceNode.letterSpacingUnit,
    };
  }
  if (styleKind === 'FILL') {
    return { ...base, fills: clone(sourceNode.fills || []) };
  }
  if (styleKind === 'EFFECT') {
    return { ...base, effects: clone(sourceNode.effects || []) };
  }
  return { ...base, layoutGrids: clone(sourceNode.layoutGrids || []) };
}

function buildUpdateHarness(fixtureCase) {
  const style = clone(fixtureCase.style);
  const sourceNode = {
    ...clone(fixtureCase.consumer),
    ...clone(fixtureCase.sourcePatch),
    id: `selection-${fixtureCase.family.toLowerCase()}`,
  };
  delete sourceNode[fixtureCase.refField];
  const consumers = Array.from({ length: fixtureCase.consumerCount }, (_, index) => ({
    ...clone(fixtureCase.consumer),
    id: index === 0 ? fixtureCase.consumer.id : `${fixtureCase.consumer.id}-linked-${index}`,
  }));
  const nodes = [style, sourceNode, ...consumers];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const styleNodeByRef = new Map();
  const events = [];
  let historySnapshot = null;

  function rebuildStyleIndex() {
    styleNodeByRef.clear();
    for (const node of nodes) {
      if (!node?.styleType) {
        continue;
      }
      styleNodeByRef.set(node.id, node);
      if (node.key && node.version) {
        styleNodeByRef.set(`${node.key}@${node.version}`, node);
      }
    }
  }

  function syncNodeRecord(nodeId, nextNode) {
    const index = nodes.findIndex((node) => node?.id === nodeId);
    if (!nextNode) {
      if (index !== -1) {
        nodes.splice(index, 1);
      }
      nodeById.delete(nodeId);
      return;
    }
    if (index === -1) {
      nodes.push(nextNode);
    } else {
      nodes.splice(index, 1, nextNode);
    }
    nodeById.set(nodeId, nextNode);
  }

  const syncStyleNodeRecordSource = functionSource('syncStyleNodeRecord', 'selectedStyleSourceNode');
  const syncStyleNodeRecord = new Function(
    'syncNodeRecord',
    'styleNodeByRef',
    `${syncStyleNodeRecordSource}; return syncStyleNodeRecord;`,
  )(syncNodeRecord, styleNodeByRef);

  const updateLinkedNodesForStyleSource = functionSource(
    'updateLinkedNodesForStyle',
    'updateLinkedNodesForTextStyleChanges',
  );
  const updateLinkedNodesForStyle = new Function(
    'state',
    'nodes',
    'styleRefMatchesNode',
    'textStylePatch',
    'paintStylePatch',
    'effectStylePatch',
    'layoutGridStylePatch',
    'documentRecordsEquivalent',
    'syncNodeRecord',
    `${updateLinkedNodesForStyleSource}; return updateLinkedNodesForStyle;`,
  )(
    { localObjects: [], activeColorEditor: null },
    nodes,
    patchFunctions.styleRefMatchesNode,
    patchFunctions.textStylePatch,
    patchFunctions.paintStylePatch,
    patchFunctions.effectStylePatch,
    patchFunctions.layoutGridStylePatch,
    documentRecordsEquivalent,
    syncNodeRecord,
  );

  const updateDocumentStyleFromSelectionSource = functionSource(
    'updateDocumentStyleFromSelection',
    'renameDocumentStyle',
  );
  const updateDocumentStyleFromSelection = new Function(
    'nodeById',
    'selectedStyleSourceNode',
    'isTextDesignSelection',
    'flashToolHint',
    'createLocalStyleNode',
    'preserveDocumentStyleDescription',
    'pushLocalHistorySnapshot',
    'withLocalHistorySuppressed',
    'syncStyleNodeRecord',
    'updateLinkedNodesForStyle',
    'refreshAfterNodeMutation',
    'persistLocalScene',
    'renderInspector',
    `${updateDocumentStyleFromSelectionSource}; return updateDocumentStyleFromSelection;`,
  )(
    nodeById,
    () => sourceNode,
    (node) => node?.type === 'TEXT',
    (message) => events.push(['hint', message]),
    createReplacementStyle,
    preserveDocumentStyleDescription,
    (label) => {
      historySnapshot = clone(nodes);
      events.push(['history', label]);
    },
    (callback) => callback(),
    syncStyleNodeRecord,
    updateLinkedNodesForStyle,
    (options) => {
      rebuildStyleIndex();
      events.push(['refresh', options]);
    },
    () => events.push(['persist']),
    () => events.push(['render']),
  );

  function restoreSnapshot(snapshot) {
    nodes.splice(0, nodes.length, ...clone(snapshot));
    nodeById.clear();
    nodes.forEach((node) => nodeById.set(node.id, node));
    rebuildStyleIndex();
  }

  function linkedConsumers() {
    return consumers.map((consumer) => nodeById.get(consumer.id));
  }

  rebuildStyleIndex();
  return {
    events,
    historySnapshot: () => historySnapshot,
    linkedConsumers,
    nodeById,
    nodes,
    restoreSnapshot,
    styleNodeByRef,
    updateDocumentStyleFromSelection,
  };
}

test('Digital Health supplies canonical key@version update targets in every style family', () => {
  assert.equal(
    digitalHealthCases.reduce((total, fixtureCase) => total + fixtureCase.consumerCount, 0),
    2425,
  );
  for (const fixtureCase of digitalHealthCases) {
    const reference = fixtureCase.consumer[fixtureCase.refField];
    assert.equal(
      reference.assetId,
      `${fixtureCase.style.key}@${fixtureCase.style.version}`,
      `${fixtureCase.family} consumer uses the imported canonical identity`,
    );
    assert.equal(
      patchFunctions.styleRefMatchesNode(reference, fixtureCase.style),
      true,
      `${fixtureCase.family} definition resolves its fixture consumer`,
    );
  }
});

test('update from selection preserves identity, updates every linked consumer, and survives restore/reload', () => {
  for (const fixtureCase of digitalHealthCases) {
    const harness = buildUpdateHarness(fixtureCase);
    const originalConsumer = clone(fixtureCase.consumer);
    const originalIdentity = {
      id: fixtureCase.style.id,
      key: fixtureCase.style.key,
      version: fixtureCase.style.version,
    };

    assert.equal(
      harness.updateDocumentStyleFromSelection(fixtureCase.style.id),
      true,
      `${fixtureCase.family} update succeeds`,
    );

    const updatedStyle = harness.nodeById.get(fixtureCase.style.id);
    assert.deepEqual(
      { id: updatedStyle.id, key: updatedStyle.key, version: updatedStyle.version },
      originalIdentity,
      `${fixtureCase.family} keeps the identity used by decoded consumers`,
    );
    if (fixtureCase.style.styleDescription) {
      assert.equal(
        updatedStyle.styleDescription,
        fixtureCase.style.styleDescription,
        `${fixtureCase.family} preserves definition metadata`,
      );
    }

    const updatedConsumers = harness.linkedConsumers();
    assert.equal(updatedConsumers.length, fixtureCase.consumerCount);
    for (const consumer of updatedConsumers) {
      assert.deepEqual(
        consumer[fixtureCase.payloadField],
        fixtureCase.expectedPayload,
        `${fixtureCase.family} propagates its owned payload`,
      );
      assert.deepEqual(
        consumer[fixtureCase.refField],
        { nodeId: fixtureCase.style.id, assetId: fixtureCase.style.id },
        `${fixtureCase.family} converts the linked reference to stable local identity`,
      );
      for (const field of fixtureCase.preservedFields) {
        assert.deepEqual(
          consumer[field],
          originalConsumer[field],
          `${fixtureCase.family} preserves layer-owned ${field}`,
        );
      }
      assert.equal(
        harness.styleNodeByRef.get(consumer[fixtureCase.refField].assetId)?.id,
        fixtureCase.style.id,
        `${fixtureCase.family} reference resolves after the mutation rebuild`,
      );
    }

    assert.deepEqual(harness.events.slice(0, 4), [
      ['history', 'update style'],
      ['refresh', { rebuildComponents: true }],
      ['persist'],
      ['render'],
    ]);
    assert.match(
      harness.events.find((event) => event[0] === 'hint')?.[1] || '',
      new RegExp(`${fixtureCase.consumerCount} linked layers?`),
      `${fixtureCase.family} reports the real propagation count`,
    );

    const updatedSnapshot = clone(harness.nodes);
    harness.restoreSnapshot(harness.historySnapshot());
    const restoredOriginalStyle = harness.nodeById.get(fixtureCase.style.id);
    const restoredOriginalConsumer = harness.nodeById.get(fixtureCase.consumer.id);
    assert.equal(restoredOriginalStyle.version, fixtureCase.style.version);
    assert.deepEqual(
      restoredOriginalConsumer[fixtureCase.refField],
      fixtureCase.consumer[fixtureCase.refField],
      `${fixtureCase.family} undo restores the decoded reference`,
    );
    assert.equal(
      harness.styleNodeByRef.get(restoredOriginalConsumer[fixtureCase.refField].assetId)?.id,
      fixtureCase.style.id,
      `${fixtureCase.family} undo reference resolves`,
    );

    harness.restoreSnapshot(updatedSnapshot);
    const restoredUpdatedConsumer = harness.nodeById.get(fixtureCase.consumer.id);
    assert.deepEqual(
      restoredUpdatedConsumer[fixtureCase.payloadField],
      fixtureCase.expectedPayload,
      `${fixtureCase.family} redo/reload restores the updated payload`,
    );
    assert.equal(
      harness.styleNodeByRef.get(restoredUpdatedConsumer[fixtureCase.refField].assetId)?.id,
      fixtureCase.style.id,
      `${fixtureCase.family} redo/reload/realtime-style whole-record ingress resolves`,
    );
  }
});

test('the update owner cannot replace imported identity before linked propagation', () => {
  const updateSource = functionSource(
    'updateDocumentStyleFromSelection',
    'renameDocumentStyle',
  );
  assert.match(updateSource, /nextStyle\.version = styleNode\.version \|\| 'local:1';/);
  assert.doesNotMatch(updateSource, /nextStyle\.version = `local:\$\{/);
  assert.match(updateSource, /pushLocalHistorySnapshot\('update style'\)/);
  assert.match(updateSource, /updatedCount = updateLinkedNodesForStyle\(nextStyle\)/);
  assert.match(updateSource, /persistLocalScene\(\)/);
});
