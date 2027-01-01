import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createLayersPresentation } from './layers-presentation.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `missing source bounds: ${startMarker}`);
  return source.slice(start, end);
}

function functionFromSource(code, name, dependencies) {
  return Function(...Object.keys(dependencies), `${code}\nreturn ${name};`)(...Object.values(dependencies));
}

function matchHarness(query = '') {
  const nodes = new Map([
    ['root', { id: 'root', name: 'Frame', type: 'FRAME' }],
    ['matching', { id: 'matching', name: 'Needle', type: 'TEXT' }],
    ['other', { id: 'other', name: 'Other', type: 'TEXT' }],
  ]);
  let reads = 0;
  let childReads = 0;
  const tree = {
    roots: ['root'],
    byId: { get: id => { reads += 1; return nodes.get(id); }, has: id => nodes.has(id), size: nodes.size },
    childrenById: { get: id => { childReads += 1; return id === 'root' ? ['matching', 'other'] : []; } },
  };
  const build = functionFromSource(sourceBetween('function filterNode(', 'function applyLayerRowSelectionConnections('),
    'buildLayerMatchCache', { state: { query }, nodeKind: node => node.type, componentVariantLabel: () => '' });
  return { tree, build, reads: () => reads, childReads: () => childReads };
}

for (const query of ['', '   ']) {
  test(`an empty normalized query does not visit the document tree (${JSON.stringify(query)})`, () => {
    const h = matchHarness(query);
    const matches = h.build(h.tree);
    assert.equal(h.reads(), 0);
    assert.equal(h.childReads(), 0);
    assert.equal(matches.get('matching'), true);
    assert.equal(matches.get('other'), true);
    assert.equal(matches.get('missing'), false);
    assert.equal(h.reads(), 0);
  });
}

test('a real query still searches descendants and includes their ancestor trail', () => {
  const h = matchHarness(' NEEDLE ');
  const matches = h.build(h.tree);
  assert.equal(matches.get('root'), true);
  assert.equal(matches.get('matching'), true);
  assert.equal(matches.get('other'), false);
  assert.equal(h.reads(), 3);
});

function projectionHarness() {
  const page = { id: 'page' };
  const records = new Map([['root', {id:'root', name:'Root'}], ['layer-virtual:instance:path:child', {id:'layer-virtual:instance:path:child',name:'Child'}]]);
  let probes = 0;
  const tree = { roots: [], byId: { size:251881, has(id) { probes++; return records.has(id); }, get:id=>records.get(id), keys() {throw Error('full-page enumeration');} }, childrenById:new Map() };
  const projector = createLayersPresentation({currentLayerSelectionId:()=>'',currentDirectLayerSelectionIdSet:()=>[],currentLayerSelectionIdSet:()=>[],layerSelectionTrail:()=>[],displayLayerOrder:ids=>ids});
  return {tree, projector, probes:()=>probes, snapshot:ids=>projector.tree({layerTree:tree,pageId:page.id,expandedIds:ids})};
}

test('the empty-query Layers count reads index size without enumerating all records', () => {
  const h=projectionHarness();
  assert.equal(h.snapshot([]).totalCount,251881);
  const calls=[];
  const render=functionFromSource(viewerFunctionSource(source, 'renderLayers'),'renderLayers',{layersUi:{publishLayersTree:()=>calls.push('tree')}});
  render(); assert.deepEqual(calls,['tree']);
});

test('disclosure validation checks requested concrete and virtual IDs without scanning the complete index', () => {
  const h=projectionHarness();
  const result=h.snapshot([' root ','root','missing','layer-virtual:instance:path:child',null]);
  assert.deepEqual(result.validExpandedIds,['page','root','layer-virtual:instance:path:child']);
  assert.equal(h.probes(),3);
});

test('a page-only cold disclosure needs no layer tree construction', () => {
  const changes=[];
  const seed=functionFromSource(sourceBetween('function seedExpanded(', 'function selectionTrail('),'seedExpanded',{
    pageById:new Map([['page',{}]]),layersUi:{changeLayerDisclosure:change=>changes.push(change)},
    buildLayerTreeForPage:()=>{throw Error('cold disclosure must not build hierarchy');},
  });
  seed('page'); seed('missing');
  assert.deepEqual(changes,[{pageId:'page',add:['page']}]);
  const h=projectionHarness(); assert.deepEqual(h.snapshot(['page']).validExpandedIds,['page']); assert.equal(h.probes(),0);
});
