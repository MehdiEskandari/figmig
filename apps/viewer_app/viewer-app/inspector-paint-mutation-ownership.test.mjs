import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';

const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

const paintFunctions = [
  'parseInspectorNumericValue', 'colorPickerCollectionIsSupported', 'colorPickerRealtimeOptions',
  'inspectorPaintInputSelectionKey', 'bindInspectorPaintInputOwner', 'inspectorPaintInputCanCommit',
  'commitDesignFillRowHexInput', 'commitDesignFillRowOpacityInput', 'updatePaintCollection',
].map((name) => viewerFunctionSource(source, name)).join('\n');

function paintListener(event, marker) {
  const handlers = source.matchAll(/el\.inspectorBody\.addEventListener\('(focusin|focusout)',[\s\S]*?^    \}\);/gm);
  const matches = [...handlers].filter(([body, name]) => name === event && body.includes(marker));
  assert.equal(matches.length, 1, `Expected one installed paint ${event} handler`);
  return matches[0][0];
}
const paintFocusin = paintListener('focusin', 'bindInspectorPaintInputOwner');
const deferredFocusout = paintListener('focusout', 'inspectorPaintInputCanCommit');

function fixture(paints = [
  { type: 'SOLID', color: '#FF0000', opacity: 1 },
  { type: 'SOLID', color: '#0000FF', opacity: 1 },
]) {
  const records = new Map(paints.map((paint, index) => [String.fromCharCode(65 + index), {
    id: String.fromCharCode(65 + index),
    pageId: 'page-1',
    type: 'RECTANGLE',
    fills: paint ? [structuredClone(paint)] : [],
    fillStyleRef: `style-${index}`,
  }]));
  let selectedIds = Array.from(records.keys());
  const state = { pageId: 'page-1', selectedId: selectedIds[0] };
  const pending = [];
  const listeners = new Map();
  const noop = () => {};
  const selectedNode = () => records.get(state.selectedId);
  const documentRef = { activeElement: null, contains: (input) => input.isConnected };
  const context = vm.createContext({
    state,
    parseInspectorNumericExpression,
    inspectorPositionIslands: null,
    document: documentRef,
    window: { setTimeout: (callback) => pending.push(callback) },
    el: {
      inspectorBody: {
        addEventListener: (type, callback) => listeners.set(type, callback),
        contains: (input) => input.isConnected,
      },
    },
    currentPage: () => ({ id: state.pageId }),
    selectedInspectorEditorNodeId: () => state.selectedId,
    selectedNode,
    selectedLocalInspectorTarget: () => null,
    selectedInspectorSelectionModel: () => {
      const entries = selectedIds.map((id, index) => ({
        key: `document:${id}`,
        owner: 'document',
        sourceId: id,
        pageId: state.pageId,
        inspectorNode: records.get(id),
        record: records.get(id),
        primary: index === 0,
      }));
      return { isMulti: entries.length > 1, entries, rootEntries: entries, primary: entries[0] };
    },
    buildMixedInspectorSelectionAggregate,
    clonePaint: structuredClone,
    readPaintCollection: (node, collection) => structuredClone(node[collection]),
    nodeWithDetachedPaintStyle: (node, collection, paints) => ({
      ...node,
      [collection]: paints,
      fillStyleRef: null,
    }),
    paintInspectorPresentationUpdate: () => null,
    commitSelectedNodeMutation: (mutator) => {
      selectedIds.forEach((id) => records.set(id, mutator(records.get(id))));
      return selectedNode();
    },
    documentNodeSelectableForMove: () => true,
    documentRecordsEquivalent: (left, right) => JSON.stringify(left) === JSON.stringify(right),
    beginPaintMutationPreview: noop,
    withLocalHistorySuppressed: (callback) => callback(),
    syncNodeRecord: (id, next) => records.set(id, next),
    syncDesignPaintRowDom: noop,
    markPaintMutationDocumentDirty: noop,
    renderInteractivePaintPreviewLayer: noop,
    renderDesignFlyouts: noop,
    schedulePaintMutationRefresh: noop,
    clearPaintMutationRefresh: noop,
    finishPaintInspectorPresentationInteraction: noop,
    openFillHexAutocomplete: noop,
    normalizedDesignHexInputValue: (value) => String(value).replace('#', '').toUpperCase(),
    paintDisplayColor: (paint) => paint.color,
    paintWithPickerColor: (paint, color) => ({ ...paint, color }),
    updateActiveColorPickerPreviewControls: noop,
    nodeById: records,
    utils: {
      clamp: (value, min, max) => Math.min(max, Math.max(min, value)),
      parseColorString: (value) => value,
    },
    roundMetric: (value) => Math.round(value * 100) / 100,
  });
  vm.runInContext(paintFunctions + '\n' + paintFocusin + '\n' + deferredFocusout, context);
  const select = (...ids) => {
    selectedIds = ids;
    state.selectedId = ids[0];
  };
  const input = {
    value: '30',
    defaultValue: '100',
    isConnected: true,
    select: noop,
    dataset: { designCollection: 'fills', designIndex: '0', lastCommittedValue: '100' },
    closest(selector) {
      if (selector === '[data-design-fill-opacity-input]') return this;
      if (selector === '[data-design-action="paint-opacity"]') return this.carrier;
      return null;
    },
    carrier: { dataset: {} },
  };
  const hexInput = {
    ...input,
    value: '00FF00',
    defaultValue: 'FF0000',
    dataset: { designCollection: 'fills', designIndex: '0', lastCommittedValue: 'FF0000' },
    closest(selector) {
      return selector === '[data-design-fill-hex-input]' ? this : null;
    },
  };
  return {
    context,
    records,
    select,
    input,
    hexInput,
    focus: (target = input) => listeners.get('focusin')({ target }),
    queueBlur: (target = input) => listeners.get('focusout')({ target }),
    flush: () => { while (pending.length) pending.shift()(); },
  };
}

test('mixed Fill opacity preserves every target color and detaches each edited style', () => {
  const run = fixture();
  run.context.updatePaintCollection('fills', 0, (paint) => ({ ...paint, opacity: 0.3 }), { interactive: true });
  assert.equal(run.records.get('A').fills[0].opacity, 0.3);
  assert.equal(run.records.get('B').fills[0].opacity, 0.3);
  assert.equal(run.records.get('A').fills[0].color, '#FF0000');
  assert.equal(run.records.get('B').fills[0].color, '#0000FF');
  assert.equal(run.records.get('A').fillStyleRef, null);
  assert.equal(run.records.get('B').fillStyleRef, null);
});

test('mixed Fill color edits preserve each target opacity and unrelated paint metadata', () => {
  const run = fixture([
    { type: 'SOLID', color: '#FF0000', opacity: 0.25, blendMode: 'NORMAL' },
    { type: 'SOLID', color: '#0000FF', opacity: 0.75, blendMode: 'MULTIPLY' },
  ]);
  run.context.updatePaintCollection('fills', 0, (paint) => ({ ...paint, color: '#00FF00' }), { interactive: true });
  assert.equal(run.records.get('A').fills[0].color, '#00FF00');
  assert.equal(run.records.get('B').fills[0].color, '#00FF00');
  assert.equal(run.records.get('A').fills[0].opacity, 0.25);
  assert.equal(run.records.get('B').fills[0].opacity, 0.75);
  assert.equal(run.records.get('B').fills[0].blendMode, 'MULTIPLY');
});

test('mixed explicit paint replacement still fills missing slots and replaces complete records', () => {
  const run = fixture([{ type: 'SOLID', color: '#FF0000', opacity: 0.25 }, null]);
  const replacement = { type: 'IMAGE', imageRef: 'chosen-image', opacity: 1 };
  run.context.updatePaintCollection('fills', 0, () => structuredClone(replacement), { interactive: true });
  assert.equal(JSON.stringify(run.records.get('A').fills), JSON.stringify([replacement]));
  assert.equal(JSON.stringify(run.records.get('B').fills), JSON.stringify([replacement]));
});

test('deferred Fill blur cannot mutate the intervening selection owner', () => {
  const run = fixture();
  run.select('A');
  run.context.commitDesignFillRowOpacityInput(run.input, { interactive: true });
  run.context.commitDesignFillRowOpacityInput(run.input, { restoreInvalid: true });
  run.queueBlur();
  // Keep the old element connected to exercise owner identity independently
  // of inspector replacement or the browser's detached-element behavior.
  run.select('B');
  run.flush();
  assert.equal(run.records.get('A').fills[0].opacity, 0.3);
  assert.equal(run.records.get('B').fills[0].opacity, 1);
});

test('deferred Fill blur detects changed peers even when the primary selected node is unchanged', () => {
  const run = fixture();
  run.select('A');
  run.context.commitDesignFillRowOpacityInput(run.input, { restoreInvalid: true });
  run.queueBlur();
  run.select('A', 'B');
  run.flush();
  assert.equal(run.records.get('B').fills[0].opacity, 1);
  assert.equal(run.records.get('B').fills[0].color, '#0000FF');
});

test('a disconnected old Fill input cannot overwrite a newer record after returning to its owner', () => {
  const run = fixture();
  run.select('A');
  run.context.commitDesignFillRowOpacityInput(run.input, { restoreInvalid: true });
  run.queueBlur();
  run.select('B');
  run.input.isConnected = false;
  run.records.set('A', { ...run.records.get('A'), fills: [{ type: 'SOLID', color: '#FF0000', opacity: 0.8 }] });
  run.select('A');
  run.flush();
  assert.equal(run.records.get('A').fills[0].opacity, 0.8);
});

test('deferred Fill blur still commits an attached input for the unchanged owner', () => {
  const run = fixture();
  run.select('A');
  run.queueBlur();
  run.flush();
  assert.equal(run.records.get('A').fills[0].opacity, 0.3);
  assert.equal(run.input.defaultValue, '30');
});

test('a focused Fill input rejects synchronous commits after its selection owner changes', () => {
  const run = fixture();
  run.select('A');
  run.focus();
  run.select('B');
  assert.equal(run.context.commitDesignFillRowOpacityInput(run.input, { interactive: true }), false);
  assert.equal(run.records.get('A').fills[0].opacity, 1);
  assert.equal(run.records.get('B').fills[0].opacity, 1);
});

test('focused Fill hex input rejects synchronous and queued commits from its previous owner', () => {
  const run = fixture();
  run.select('A');
  run.focus(run.hexInput);
  run.queueBlur(run.hexInput);
  run.select('B');
  assert.equal(run.context.commitDesignFillRowHexInput(run.hexInput), false);
  run.flush();
  assert.equal(run.records.get('A').fills[0].color, '#FF0000');
  assert.equal(run.records.get('B').fills[0].color, '#0000FF');
});

test('a page change invalidates a pending Fill commit even with the same selected IDs', () => {
  const run = fixture();
  run.select('A');
  run.focus();
  run.queueBlur();
  run.context.state.pageId = 'page-2';
  run.flush();
  assert.equal(run.records.get('A').fills[0].opacity, 1);
});

test('focused Fill hex input still commits a valid color for its original owner', () => {
  const run = fixture();
  run.select('A');
  run.focus(run.hexInput);
  run.queueBlur(run.hexInput);
  run.flush();
  assert.equal(run.records.get('A').fills[0].color, '#00FF00');
  assert.equal(run.records.get('B').fills[0].color, '#0000FF');
});
