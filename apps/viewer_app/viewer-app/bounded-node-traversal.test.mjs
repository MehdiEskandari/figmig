import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { collectNodeBranchPrefix, existingNodeIdPrefix } from './bounded-node-traversal.js';

function graph(records) {
  const nodes = new Map(records.map((node) => [node.id, node]));
  const children = new Map();
  for (const node of records) {
    if (!children.has(node.parentId)) children.set(node.parentId, []);
    children.get(node.parentId).push(node.id);
  }
  return { nodes, children };
}

test('branch prefix preserves preorder across roots, missing records and cycles', () => {
  const { nodes, children } = graph([
    { id: 'a' }, { id: 'a1', parentId: 'a' }, { id: 'a2', parentId: 'a' },
    { id: 'a11', parentId: 'a1' }, { id: 'b' }, { id: 'b1', parentId: 'b' },
  ]);
  children.get('a1').push('missing', 'a');
  children.get('a').push('a1');
  const expected = ['a', 'a1', 'a11', 'a2', 'b', 'b1'];
  for (let limit = 0; limit <= 8; limit++) {
    assert.deepEqual(collectNodeBranchPrefix(['missing', 'a', 'b'], nodes, children, limit), expected.slice(0, limit));
  }
});

test('a wide branch reads only its requested prefix, without iterating the sibling tail', () => {
  const { nodes, children } = graph([
    { id: 'root' },
    ...Array.from({ length: 72_479 }, (_, index) => ({ id: `n${index}`, parentId: 'root' })),
  ]);
  let reads = 0;
  const measuredNodes = { get(id) { reads++; return nodes.get(id); } };
  assert.equal(collectNodeBranchPrefix(['root'], measuredNodes, children, 180).length, 180);
  assert.equal(reads, 180);
  assert.equal(collectNodeBranchPrefix(['root'], measuredNodes, children, 8).length, 8);
  assert.equal(reads, 188);
});

test('deep documents use iterator frames instead of the JavaScript call stack', () => {
  const { nodes, children } = graph(Array.from({ length: 30_000 }, (_, index) => ({
    id: String(index), parentId: index ? String(index - 1) : 'page',
  })));
  const result = collectNodeBranchPrefix(['0'], nodes, children, 30_001);
  assert.equal(result.length, 30_000);
  assert.equal(result.at(-1), '29999');
});

test('an existing-id prefix preserves order and stops checking unused entries', () => {
  let reads = 0;
  const nodes = { has(id) { reads++; return id !== 'missing'; } };
  assert.deepEqual(existingNodeIdPrefix(new Set(['missing', 'a', 'b', 'c']), nodes, 2), ['a', 'b']);
  assert.equal(reads, 3);
  assert.deepEqual(existingNodeIdPrefix(undefined, nodes, 10), []);
  assert.deepEqual(existingNodeIdPrefix(['a'], nodes, 0), []);
  assert.equal(reads, 3);
});

test('invalid limits cannot turn a bounded consumer into an unbounded traversal', () => {
  for (const limit of [-1, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => collectNodeBranchPrefix([], new Map(), new Map(), limit), RangeError);
    assert.throws(() => existingNodeIdPrefix([], new Map(), limit), RangeError);
  }
});

const source = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const start = source.indexOf('    function agentsSelectionContext(');
const end = source.indexOf('    function agentsContextLabel(', start);
assert.ok(start >= 0 && end > start);

function contextHarness(records, selectedId) {
  const { nodes, children } = graph(records);
  let reads = 0;
  const page = { id: 'page', name: 'Desktop' };
  const context = vm.createContext({
    currentPage: () => page,
    selectedNode: () => nodes.get(selectedId),
    nodeById: { get(id) { reads++; return nodes.get(id); }, has: (id) => nodes.has(id) },
    childrenById: children,
    collectNodeBranchPrefix,
    existingNodeIdPrefix,
    collectBranchNodeIds: () => { throw new Error('Unbounded traversal is forbidden in a bounded context'); },
    utils: { clamp: (value, min, max) => Math.min(Math.max(value, min), max) },
    branchingDisplayFileName: () => 'Fixture',
    isTextDesignSelection: (node) => node.type === 'TEXT',
    textContentForNode: (node) => node.text || '',
    agentsFileDesignEvidence: () => ({ evidence: true }),
  });
  vm.runInContext(source.slice(start, end), context);
  return { context, nodes, get reads() { return reads; } };
}

test('actual agent context bounds a large selected branch before mapping its 180 nodes', () => {
  const h = contextHarness([
    { id: 'root', parentId: 'page', type: 'FRAME' },
    { id: 'map', parentId: 'root', type: 'FRAME' },
    ...Array.from({ length: 72_479 }, (_, index) => ({ id: `n${index}`, parentId: 'map', type: 'VECTOR' })),
  ], 'map');
  const result = h.context.agentsSelectionContext();
  assert.equal(result.selection.id, 'map');
  assert.equal(result.scene.length, 180);
  assert.equal(result.scene[0].id, 'map');
  assert.equal(result.scene.at(-1).id, 'n178');
  assert.equal(result.scene[0].children.length, 80);
  assert.equal(h.reads, 368);
});

test('actual agent context bounds page sampling across roots when nothing is selected', () => {
  const h = contextHarness(Array.from({ length: 251_881 }, (_, index) => ({
    id: `n${index}`, parentId: 'page', type: 'VECTOR',
  })));
  const result = h.context.agentsSelectionContext();
  assert.equal(result.selection, null);
  assert.equal(result.scene.length, 180);
  assert.equal(result.scene.at(-1).id, 'n179');
  assert.equal(h.reads, 360);
});

test('small selections still include their parent and preserve requested file evidence', () => {
  const h = contextHarness([
    { id: 'frame', parentId: 'page', type: 'FRAME' },
    { id: 'label', parentId: 'frame', type: 'TEXT', text: 'Hello' },
    { id: 'sibling', parentId: 'frame', type: 'VECTOR' },
  ], 'label');
  const result = h.context.agentsSelectionContext('', { includeFileEvidence: true });
  assert.equal(result.selection.id, 'label');
  assert.deepEqual(Array.from(result.scene, (node) => node.id), ['frame', 'label', 'sibling']);
  assert.equal(result.scene[1].text, 'Hello');
  assert.equal(result.fileEvidence.evidence, true);
});
