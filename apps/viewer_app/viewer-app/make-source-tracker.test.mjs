import assert from 'node:assert/strict';
import test from 'node:test';
import {createMakeSourceTracker} from './make-source-tracker.js';

function harness() {
  const records = new Map([
    ['page', {id:'page',type:'PAGE'}],
    ['frame', {id:'frame',type:'FRAME',name:'Attached',parentId:'page'}],
    ['child', {id:'child',type:'RECTANGLE',parentId:'frame',fill:'#fff'}],
    ['other', {id:'other',type:'FRAME',parentId:'page'}],
    ['unrelated', {id:'unrelated',type:'RECTANGLE',parentId:'other'}],
  ]);
  const children = new Map([['page',['frame','other']],['frame',['child']],['other',['unrelated']]]);
  const reads = {node:[],children:[],dependencies:[]};
  let revision = 0, scope = 'file:branch:page';
  const tracker = createMakeSourceTracker({
    getNode(id) {reads.node.push(id);return records.get(id);},
    getChildIds(id) {reads.children.push(id);return children.get(id) || [];},
    getRevision:()=>revision,getScopeKey:()=>scope,
    getDependencies(record) {reads.dependencies.push(record.id);return record.dependencies || [];},
  });
  return {tracker,records,children,reads,advance(){revision++;},scope(value){scope=value;},
    replace(id,patch={}) {records.set(id,{...records.get(id),...patch});revision++;},
    resetReads(){for(const values of Object.values(reads))values.length=0;}};
}

test('unrelated edits retain the same source/version and ordinary reads never walk children or dependencies',()=>{
  const h=harness(),first=h.tracker.getSource('frame');
  h.resetReads();for(let i=0;i<50;i++)assert.equal(h.tracker.getSource('frame'),first);
  assert.equal(h.reads.node.length,50);assert.deepEqual(h.reads.children,[]);assert.deepEqual(h.reads.dependencies,[]);
  h.replace('unrelated',{fill:'#000'});h.tracker.invalidate(['unrelated']);h.resetReads();
  assert.equal(h.tracker.getSource('frame'),first);assert.ok(!h.reads.node.includes('unrelated'));
  assert.ok(!h.reads.children.includes('page'));assert.ok(!h.reads.children.includes('other'));
  assert.deepEqual(Object.keys(first).sort(),['name','nodeId','nodeType','version']);assert.ok(Object.isFrozen(first));
});

test('root replacement is observed without a global revision, and descendant replacement/restore retire the resource',()=>{
  const h=harness();let previous=h.tracker.getSource('frame');
  h.records.set('frame',{...h.records.get('frame'),name:'Renamed'});
  let next=h.tracker.getSource('frame');assert.notEqual(next.version,previous.version);assert.equal(next.name,'Renamed');previous=next;
  h.replace('child',{fill:'#0ff'});next=h.tracker.getSource('frame');assert.notEqual(next.version,previous.version);previous=next;
  // Cold history restore may replace only descendants and rebuild hierarchy
  // maps without passing through the incremental mutation/event helper.
  h.records.set('child',{...h.records.get('child')});h.advance();
  next=h.tracker.getSource('frame');assert.notEqual(next.version,previous.version);
});

test('deletion, reparenting in/out and sibling order changes invalidate only the watched hierarchy',()=>{
  for(const mutation of ['delete','move-out','move-in','reorder']){
    const h=harness();h.records.set('second',{id:'second',type:'RECTANGLE',parentId:'frame'});h.children.set('frame',['child','second']);
    const first=h.tracker.getSource('frame');
    if(mutation==='delete'){h.records.delete('child');h.children.set('frame',['second']);}
    if(mutation==='move-out'){h.records.set('child',{...h.records.get('child'),parentId:'other'});h.children.set('frame',['second']);h.children.set('other',['unrelated','child']);}
    if(mutation==='move-in'){h.records.set('unrelated',{...h.records.get('unrelated'),parentId:'frame'});h.children.set('frame',['child','unrelated','second']);h.children.set('other',[]);}
    if(mutation==='reorder')h.children.set('frame',['second','child']);
    h.advance();assert.notEqual(h.tracker.getSource('frame').version,first.version,mutation);
  }
});

test('explicit mutation IDs catch in-place metadata without a document revision and do not force unrelated invalidation',()=>{
  const h=harness(),first=h.tracker.getSource('frame');
  h.records.get('child').fill='#f00';h.tracker.invalidate(['child']);
  const next=h.tracker.getSource('frame');assert.notEqual(next.version,first.version);
  assert.equal(h.tracker.getSource('frame'),next);
  h.tracker.invalidate(['unrelated']);assert.equal(h.tracker.getSource('frame'),next);
  h.tracker.invalidate();assert.equal(h.tracker.getSource('frame'),next,'cold dirty comparison with unchanged records preserves the draft');
});

test('referenced component trees, variants and style records are watched without traversing unrelated ancestor siblings',()=>{
  const h=harness();
  h.records.set('child',{...h.records.get('child'),type:'INSTANCE',dependencies:['master',{id:'style@v1',descendants:false},{id:'ancestor',descendants:false}]});
  h.records.set('master',{id:'master',type:'COMPONENT',dependencies:['variant']});h.children.set('master',['master-child']);
  h.records.set('master-child',{id:'master-child',type:'RECTANGLE',parentId:'master'});
  h.records.set('variant',{id:'variant',type:'COMPONENT'});h.children.set('variant',[]);
  h.records.set('style@v1',{id:'style',type:'STYLE',fills:[{color:'#fff'}]});
  h.records.set('ancestor',{id:'ancestor',type:'FRAME'});h.children.set('ancestor',['frame','unrelated']);
  let previous=h.tracker.getSource('frame');
  assert.ok(h.reads.node.includes('master-child'));assert.ok(h.reads.node.includes('variant'));assert.ok(h.reads.node.includes('style@v1'));
  assert.ok(!h.reads.children.includes('ancestor'));assert.ok(!h.reads.node.includes('unrelated'));
  for(const id of ['master-child','variant','style@v1','ancestor']){
    h.replace(id,{updated:true});const next=h.tracker.getSource('frame');assert.notEqual(next.version,previous.version,id);previous=next;
  }
  h.records.get('style@v1').fills[0].color='#f00';h.tracker.invalidate(['style']);
  assert.notEqual(h.tracker.getSource('frame').version,previous.version,'canonical style mutation ID invalidates its asset-key dependency');
});

test('missing dependencies becoming available and cyclic shallow-to-deep dependencies are handled deterministically',()=>{
  const h=harness();h.records.set('frame',{...h.records.get('frame'),dependencies:[{id:'cycle',descendants:false},'missing']});
  h.records.set('child',{...h.records.get('child'),dependencies:['cycle']});
  h.records.set('cycle',{id:'cycle',type:'COMPONENT',dependencies:['frame']});h.children.set('cycle',['deep']);
  h.records.set('deep',{id:'deep',type:'RECTANGLE'});
  const first=h.tracker.getSource('frame');assert.ok(h.reads.node.includes('deep'));assert.ok(h.reads.node.length<15);
  h.records.set('missing',{id:'missing',type:'COMPONENT'});h.advance();
  assert.notEqual(h.tracker.getSource('frame').version,first.version);
});

test('scope ABA, source switches, removal and explicit clear never reuse an old source token',()=>{
  const h=harness(),versions=[];
  versions.push(h.tracker.getSource('frame').version);
  h.scope('other-file');versions.push(h.tracker.getSource('frame').version);
  h.scope('file:branch:page');versions.push(h.tracker.getSource('frame').version);
  versions.push(h.tracker.getSource('other').version);versions.push(h.tracker.getSource('frame').version);
  const record=h.records.get('frame');h.records.delete('frame');assert.equal(h.tracker.getSource('frame'),null);
  h.records.set('frame',record);versions.push(h.tracker.getSource('frame').version);
  h.tracker.clear();versions.push(h.tracker.getSource('frame').version);
  assert.equal(new Set(versions).size,versions.length);
  assert.equal(h.tracker.getSource('page'),null);assert.equal(h.tracker.getSource('missing'),null);
});

test('a large dependency closure is built once, and switching the watch releases the old branch',()=>{
  const h=harness(),many=Array.from({length:5000},(_,i)=>`row-${i}`);
  h.children.set('frame',many);for(const id of many)h.records.set(id,{id,type:'RECTANGLE',parentId:'frame'});
  const first=h.tracker.getSource('frame');assert.equal(h.reads.children.length,5001);
  h.resetReads();for(let i=0;i<200;i++)assert.equal(h.tracker.getSource('frame'),first);
  assert.equal(h.reads.node.length,200);assert.equal(h.reads.children.length,0);
  const other=h.tracker.getSource('other');h.tracker.invalidate(many);h.resetReads();
  assert.equal(h.tracker.getSource('other'),other);assert.ok(h.reads.node.length<5);assert.ok(h.reads.children.length<5);
});
