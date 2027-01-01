import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as utils from '../core/utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorGuidesCommands, restoreInspectorGuides } from './inspector-guides-native-commands.js';

const viewer = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const declarations = ['normalizeLayoutGuide', 'createDefaultLayoutGuide', 'rgbaParts', 'rgbaFromParts']
  .map(name => viewerFunctionSource(viewer, name)).join('\n');
const { commands, normalize } = new Function('utils', 'factory', `${declarations}
  return { normalize: normalizeLayoutGuide, commands: factory({
    normalize: normalizeLayoutGuide, defaultGuide: createDefaultLayoutGuide, rgbaParts, rgbaFromParts,
    parseColor: utils.parseColorString,
    stylePatch: style => ({layoutGrids: style.layoutGrids.map(normalizeLayoutGuide), gridStyleRef: {nodeId:style.id}, gridStyleName:style.name}),
    variableAllowed: variable => !!variable && ['FLOAT','NUMBER'].includes(variable.resolvedType) && variable.available !== false,
  }) };`)(utils, createInspectorGuidesCommands);
const guide = overrides => ({ pattern: 'COLUMNS', sectionSize: 18.25, count: 5, gutterSize: 20,
  margin: 16.5, visible: true, alignment: 'STRETCH', color: 'rgba(16, 32, 64, 0.10)',
  variableBindings: { size: 'number-size', gutter: 'number-gap' }, privateDecodedGuide: { keep: ['authored', 1] }, ...overrides });
const owner = () => ({ id: 'frame', type: 'FRAME', x: -11.5, width: 120.375,
  layoutGrids: [guide(), guide({ pattern: 'GRID', sectionSize: 10, privateDecodedGuide: { keep: ['sibling'] } })],
  gridStyleRef: { nodeId: 'attached-grid' }, gridStyleName: 'Grids/Columns',
  fillStyleRef: { nodeId: 'attached-fill' }, privateNode: { keep: true } });

test('a captured fractional edit preserves decoded metadata, other records and all alias pairs', () => {
  const node = owner(), before = structuredClone(node);
  const next = commands.record({ kind: 'field', index: 0, field: 'margin', value: 27.5 })(node);
  assert.deepEqual(node, before);
  assert.deepEqual(next.layoutGrids[0], { ...normalize(before.layoutGrids[0]), margin: 27.5, offset: 27.5 });
  assert.deepEqual(next.layoutGrids[1], normalize(before.layoutGrids[1]));
  assert.equal(next.privateNode, node.privateNode);
  assert.equal(next.fillStyleRef, node.fillStyleRef);
  assert.equal(next.gridStyleRef, null);
  assert.equal(next.gridStyleName, '');
  assert.equal(next.width, 120.375);
});

test('editing a bound numeric value detaches only that binding and guide Style identity', () => {
  const node = owner();
  const next = commands.record({ kind: 'field', index: 0, field: 'size', value: 22.125 })(node);
  assert.equal(next.layoutGrids[0].sectionSize, 22.125);
  assert.equal(next.layoutGrids[0].size, 22.125);
  assert.deepEqual(next.layoutGrids[0].variableBindings, { gutter: 'number-gap' });
  assert.deepEqual(next.layoutGrids[1].variableBindings, node.layoutGrids[1].variableBindings);
  assert.equal(next.fillStyleRef, node.fillStyleRef);
});

test('semantic no-ops preserve the raw complete record and its authored alpha representation', () => {
  const node = owner();
  for (const command of [
    { kind: 'hex', index: 0, value: '102040' },
    { kind: 'field', index: 0, field: 'opacity', value: 10 },
    { kind: 'field', index: 0, field: 'margin', value: 16.5 },
    { kind: 'alignment', index: 0, value: 'STRETCH' },
  ]) assert.equal(commands.record(command)(node), node);
  const color = commands.record({ kind: 'hex', index: 0, value: '2456AA' })(node);
  assert.equal(color.layoutGrids[0].color, 'rgba(36, 86, 170, 0.1)');
  assert.equal(commands.record({ kind: 'field', index: 0, field: 'opacity', value: 35 })(color).layoutGrids[0].color, 'rgba(36, 86, 170, 0.35)');
});

test('invalid requests, unsupported resources and stale forward indices cannot mutate a record', () => {
  const resources = { variables: new Map([
    ['number', { resolvedType: 'FLOAT' }], ['color', { resolvedType: 'COLOR' }], ['unavailable', { resolvedType: 'FLOAT', available: false }],
  ]), styles: new Map([['paint', { styleType: 'FILL' }]]) };
  for (const command of [
    { kind: 'field', index: 0, field: 'size', value: NaN },
    { kind: 'field', index: 0, field: 'size', value: Infinity },
    { kind: 'field', index: 0, field: 'size', value: '22' },
    { kind: 'field', index: 0, field: 'width', value: 22 },
    { kind: 'hex', index: 0, value: 'https://ff0000' },
    { kind: 'type', index: 0, value: 'FRAME' },
    { kind: 'bind', index: 0, field: 'count', id: 'number' },
    { kind: 'bind', index: 0, field: 'size', id: 'color' },
    { kind: 'bind', index: 0, field: 'size', id: 'unavailable' },
    { kind: 'bind', index: 0, field: 'size', id: 'missing' },
    { kind: 'apply-style', id: 'paint' },
  ]) assert.equal(commands.record(command, resources), null);
  for (const index of [-1, 0.5, 2]) assert.equal(commands.record({ kind: 'remove', index })(owner()), null);
});

test('prepend, remove and actual GRID resources preserve command order without altering the Style definition', () => {
  const node = owner(), style = { id: 'grid', styleType: 'GRID', name: 'Grids/Authored',
    layoutGrids: [guide({ count: 8, margin: 24, privateStyleGuide: { keep: true } })], privateStyle: { keep: true } };
  const definition = structuredClone(style), resources = { styles: new Map([[style.id, style]]) };
  const applied = commands.record({ kind: 'apply-style', id: style.id }, resources)(node);
  assert.deepEqual(applied.gridStyleRef, { nodeId: style.id });
  assert.equal(applied.gridStyleName, style.name);
  assert.deepEqual(style, definition);
  const added = commands.record({ kind: 'add' })(applied);
  assert.equal(added.layoutGrids[0].color, 'rgba(255, 0, 0, 0.10)');
  assert.deepEqual(added.layoutGrids[1], normalize(style.layoutGrids[0]));
  assert.deepEqual(commands.record({ kind: 'remove', index: 0 })(added).layoutGrids, applied.layoutGrids);
});

test('owned cancellation restores absence and leaves unrelated successor fields intact', () => {
  const original = { targets: [{ owner: 'document', id: 'frame', record: { id: 'frame', width: 20 } }] };
  const source = { targets: [{ owner: 'document', id: 'frame', record: { id: 'frame', width: 35,
    layoutGrids: [guide()], gridStyleRef: { nodeId: 'new' }, gridStyleName: 'New', foreignPrivate: { keep: true } } }] };
  assert.deepEqual(restoreInspectorGuides(source, original)[0].record, { id: 'frame', width: 35, foreignPrivate: { keep: true } });
  assert.deepEqual(restoreInspectorGuides(source, { targets: [{ ...original.targets[0], owner: 'local' }] }), [null]);
});
