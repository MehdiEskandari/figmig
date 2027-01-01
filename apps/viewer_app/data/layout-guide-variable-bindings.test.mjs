import assert from 'node:assert/strict';
import test from 'node:test';
import { createVariableResolver } from './variable-resolver.js';
import { resolveActiveVariableModes } from './variable-mode-resolution.js';
import { layoutGuideNumberVariableId, layoutGuideWithNumberBinding, layoutGuideWithoutNumberBinding, resolveLayoutGuideNumbers } from './layout-guide-variable-bindings.js';
import { createInspectorGuidesCommands } from '../viewer-app/inspector-guides-native-commands.js';

const collections = [{ id: 'numbers', defaultModeId: 'wide', modes: [{ id: 'wide' }, { id: 'compact' }] }];
const number = (id, wide, compact) => ({ id, collectionId: 'numbers', resolvedType: 'FLOAT',
  values: [{ modeId: 'wide', value: { numberValue: wide } }, { modeId: 'compact', value: { numberValue: compact } }] });
const resolver = () => createVariableResolver({ variableCollections: collections, variables: [number('size', 24.25, 8.5),
  number('gap', 20, 0), number('offset', 16, -3), { id: 'alias', collectionId: 'numbers', resolvedType: 'FLOAT',
    values: [{ modeId: 'wide', value: { aliasId: 'size' } }, { modeId: 'compact', value: { aliasId: 'size' } }] }] });
const guide = () => ({ pattern: 'COLUMNS', size: 10, sectionSize: 10, gutter: 5, gutterSize: 5, margin: 3, offset: 3,
  color: '#abcdef', variableBindings: { size: 'alias', gutter: 'gap', margin: 'offset', color: 'paint' },
  privateGuide: { preserve: true } });

test('page, ancestor and own native modes project alias chains without writing the authored Guide', () => {
  const node = { id: 'child', pageId: 'page', parentId: 'parent' }, parent = { id: 'parent', pageId: 'page', variableModeBySet: [{ setId: 'numbers', modeId: 'wide' }] };
  const page = { id: 'page', variableModeBySet: [{ setId: 'numbers', modeId: 'compact' }] };
  const nodeById = new Map([[node.id, node], [parent.id, parent]]), pageById = new Map([[page.id, page]]), native = resolver();
  const authored = guide(), before = structuredClone(authored);
  const project = node => resolveLayoutGuideNumbers(authored, resolveActiveVariableModes(node, { nodeById, pageById }), native.resolveValue);
  assert.equal(project(node).size, 24.25);
  assert.equal(project({ ...node, variableModeBySet: [{ setId: 'numbers', modeId: 'compact' }] }).size, 8.5);
  assert.equal(project({ ...node, variableModeBySet: [{ setId: 'numbers', modeId: 'compact' }] }).gutterSize, 0);
  assert.equal(project({ ...node, variableModeBySet: [{ setId: 'numbers', modeId: 'compact' }] }).margin, 0);
  assert.deepEqual(authored, before);
  assert.equal(project(node).variableBindings, authored.variableBindings);
  assert.equal(project(node).privateGuide, authored.privateGuide);
});

test('array and plugin-bound field aliases share the same number projection and keep unknown bindings opaque', () => {
  const native = resolver(), authored = { ...guide(), variableBindings: [
    { field: 'SECTION_SIZE', value: { type: 'ALIAS', aliasId: 'size' }, privateBinding: 17 },
    { property: 'GUTTER_SIZE', value: { type: 'VARIABLE_ALIAS', id: 'gap' } },
    { field: 'UNKNOWN', value: { aliasId: 'size' } }, { field: 'COLOR', value: { aliasId: 'paint' } }],
  boundVariables: { offset: { type: 'VARIABLE_ALIAS', id: 'offset' } } };
  const before = structuredClone(authored), projected = resolveLayoutGuideNumbers(authored, new Map([['numbers', 'compact']]), native.resolveValue);
  assert.equal(projected.sectionSize, 8.5);assert.equal(projected.size, 8.5);
  assert.equal(projected.gutter, 0);assert.equal(projected.offset, 0);
  assert.equal(projected.variableBindings, authored.variableBindings);assert.deepEqual(authored, before);
});

test('missing aliases, cycles, non-numeric values and nonfinite results leave the actual authored values intact', () => {
  const native = createVariableResolver({ variableCollections: collections, variables: [
    { id: 'cycle-a', collectionId: 'numbers', values: [{ modeId: 'wide', value: { aliasId: 'cycle-b' } }] },
    { id: 'cycle-b', collectionId: 'numbers', values: [{ modeId: 'wide', value: { aliasId: 'cycle-a' } }] },
    { id: 'text', collectionId: 'numbers', values: [{ modeId: 'wide', value: { stringValue: '42' } }] },
  ] });
  for (const id of ['missing', 'cycle-a', 'text']) {
    const authored = { ...guide(), variableBindings: { size: id } };
    assert.equal(resolveLayoutGuideNumbers(authored, new Map(), native.resolveValue), authored);
  }
  const authored = { ...guide(), variableBindings: { size: 'size' } };
  assert.equal(resolveLayoutGuideNumbers(authored, null, () => ({ numberValue: Infinity })), authored);
});

test('rebinding an array preserves carrier shape, placement, sibling aliases and decoded entry metadata', () => {
  const authored = { ...guide(), variableBindings: [
    { field: 'COLOR', value: { aliasId: 'paint' }, opaque: true },
    { field: 'SECTION_SIZE', value: { aliasId: 'old' }, privateBinding: { preserve: 1 } },
    { field: 'GUTTER_SIZE', value: { aliasId: 'gap' } }, { field: 'UNKNOWN', value: 7 }],
  boundVariables: { offset: { type: 'VARIABLE_ALIAS', id: 'offset' } } };
  const before = structuredClone(authored), next = layoutGuideWithNumberBinding(authored, 'size', 'size');
  assert.equal(Array.isArray(next.variableBindings), true);assert.equal(next.variableBindings.length, 4);
  assert.deepEqual(next.variableBindings[1], { ...before.variableBindings[1], value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'size' } });
  assert.equal(next.variableBindings[0], authored.variableBindings[0]);assert.equal(next.variableBindings[2], authored.variableBindings[2]);
  assert.equal(next.boundVariables, authored.boundVariables);assert.deepEqual(authored, before);
  assert.equal(layoutGuideWithNumberBinding(next, 'size', 'size'), next);
  const detached = layoutGuideWithoutNumberBinding(next, 'size');
  assert.deepEqual(detached.variableBindings, [before.variableBindings[0], before.variableBindings[2], before.variableBindings[3]]);
});

test('native Detach materializes the consumer mode and direct edits remove only the addressed alias', () => {
  const native = resolver(), modes = new Map([['numbers', 'compact']]);
  const commands = createInspectorGuidesCommands({ normalize: row => row,
    resolveGuide: (_node, row) => resolveLayoutGuideNumbers(row, modes, native.resolveValue),
    variableAllowed: variable => !!variable, variableValue: (_node, id) => native.resolveValue(id, modes)?.numberValue ?? NaN });
  const node = { id: 'frame', width: 100.125, layoutGrids: [guide(), { pattern: 'GRID', privateSibling: 5 }],
    gridStyleRef: { nodeId: 'grid-style' }, gridStyleName: 'Grid', privateNode: 9 };
  const before = structuredClone(node), detached = commands.record({ kind: 'detach-variable', index: 0, field: 'size' })(node);
  assert.equal(detached.layoutGrids[0].size, 8.5);assert.equal(detached.layoutGrids[0].sectionSize, 8.5);
  assert.deepEqual(detached.layoutGrids[0].variableBindings, { gutter: 'gap', margin: 'offset', color: 'paint' });
  assert.equal(detached.layoutGrids[1], node.layoutGrids[1]);assert.equal(detached.width, 100.125);
  assert.equal(detached.gridStyleRef, null);assert.deepEqual(node, before);
  assert.equal(commands.record({ kind: 'bind', index: 0, field: 'size', id: 'missing' }, { variables: new Map([['missing', {}]]) })(node), null);
  const array = { ...node, layoutGrids: [{ ...guide(), variableBindings: [{ field: 'SIZE', value: { aliasId: 'size' } }, { field: 'COLOR', value: { aliasId: 'paint' } }] }] };
  const edited = commands.record({ kind: 'field', index: 0, field: 'size', value: 17.75 })(array);
  assert.equal(edited.layoutGrids[0].size, 17.75);assert.equal(layoutGuideNumberVariableId(edited.layoutGrids[0], 'size'), '');
  assert.deepEqual(edited.layoutGrids[0].variableBindings, [array.layoutGrids[0].variableBindings[1]]);
});

test('rebinding root and nested array identities cannot retain the previous effective alias', () => {
  for (const identity of [{ aliasId: 'old' }, { type: 'VARIABLE_ALIAS', id: 'old' }, { aliasId: 'old', value: { aliasId: 'old' } }]) {
    const authored = { ...guide(), variableBindings: [{ field: 'SIZE', ...identity, privateBinding: { keep: true } }] };
    const before = structuredClone(authored), next = layoutGuideWithNumberBinding(authored, 'size', 'size');
    assert.equal(layoutGuideNumberVariableId(next, 'size'), 'size');
    assert.equal(resolveLayoutGuideNumbers(next, new Map([['numbers', 'compact']]), resolver().resolveValue).size, 8.5);
    assert.equal(next.variableBindings[0].privateBinding, authored.variableBindings[0].privateBinding);
    assert.deepEqual(authored, before);
  }
});
