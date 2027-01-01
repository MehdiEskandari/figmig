import assert from 'node:assert/strict';
import test from 'node:test';
import { createAssetsSourceRevisions } from './assets-source-revisions.js';

function fixture() {
  const records = new Map([
    {id:'page',type:'PAGE'}, {id:'family',type:'COMPONENT_SET',parentId:'page'},
    {id:'source',type:'SYMBOL',parentId:'family'}, {id:'child',type:'RECTANGLE',parentId:'source'},
    {id:'other',type:'SYMBOL',parentId:'page'}, {id:'instance',type:'INSTANCE',parentId:'page',symbolId:'source'},
  ].map(node=>[node.id,node]));
  let reads = 0;
  const tracker = createAssetsSourceRevisions({getNode(id){reads++;return records.get(id);},isSource:node=>['SYMBOL','COMPONENT_SET'].includes(node.type)});
  return {records,tracker,get reads(){return reads;}};
}
test('descendant replacement/deletion advances only its source and owning family',()=>{
  const f=fixture(),before=f.records.get('child');
  assert.equal(f.tracker.changed(before,{...before,name:'Changed'}),true);
  assert.equal(f.tracker.version('source'),1);assert.equal(f.tracker.version('family'),1);assert.equal(f.tracker.version('other'),0);
  f.tracker.changed(before,null);assert.equal(f.tracker.version('source'),2);assert.ok(f.reads<=9,'only ancestor chains are read');
});
test('unrelated instance insertion and registry retention do not invalidate an open source session',()=>{
  const f=fixture();f.tracker.changed(f.records.get('child'),null);const version=f.tracker.version('source');
  assert.equal(f.tracker.changed(null,{id:'new-instance',type:'INSTANCE',parentId:'page',symbolId:'source'}),false);
  f.tracker.retain(['family','source','other']);assert.equal(f.tracker.version('source'),version);assert.equal(f.tracker.revision(),1);
});
test('reparenting fences both previous and next component sources without scanning descendants',()=>{
  const f=fixture(),before=f.records.get('child');f.tracker.changed(before,{...before,parentId:'other'});
  assert.equal(f.tracker.version('source'),1);assert.equal(f.tracker.version('other'),1);assert.equal(f.tracker.version('family'),1);
  f.records.set('page',{id:'page',parentId:'child'});assert.doesNotThrow(()=>f.tracker.changed(before,before));
  f.tracker.retain(['other']);assert.equal(f.tracker.version('source'),0);assert.equal(f.tracker.version('other'),1);
});
