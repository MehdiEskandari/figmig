import assert from 'node:assert/strict';
import test from 'node:test';
import {createMakeVariableDependencies} from './make-variable-dependencies.js';
import {createMakeSourceTracker} from './make-source-tracker.js';

const copy=value=>JSON.parse(JSON.stringify(value));
function harness() {
  const nodes=new Map([['frame',{id:'frame',type:'FRAME',pageId:'page'}],['child',{id:'child',type:'RECTANGLE',parentId:'frame',pageId:'page',fills:[{colorVariableId:'color'}]}]]);
  const variables=new Map([
    ['color',{id:'color',collectionId:'theme',resolvedType:'COLOR',values:[{modeId:'light',value:{type:'ALIAS',aliasId:'base'}}]}],
    ['base',{id:'base',collectionId:'theme',resolvedType:'COLOR',valuesByMode:{light:{color:'#fff'},dark:{color:'#000'}}}],
    ['unrelated',{id:'unrelated',collectionId:'theme',resolvedType:'STRING',values:[{modeId:'light',value:'unrelated'}]}],
  ]);
  const collections=new Map([['theme',{id:'theme',defaultModeId:'light',modes:[{id:'light',name:'Light'},{id:'dark',name:'Dark'}]}]]);
  const pages=new Map([['page',{id:'page',type:'PAGE',name:'Canvas',variableModeBySet:[{setId:'theme',modeId:'light'}]}]]);
  const reads=[];let revision=0;
  const helper=createMakeVariableDependencies({getVariable:id=>{reads.push(['variable',id]);return variables.get(id);},getCollection:id=>{reads.push(['collection',id]);return collections.get(id);},getPage:id=>pages.get(id),getCurrentPageId:()=> 'page'});
  const tracker=createMakeSourceTracker({getNode:id=>helper.resolve(id)??nodes.get(id),getChildIds:id=>id==='frame'?['child']:[],getRevision:()=>revision,getDependencies:helper.dependencies,onCollect:helper.retain});
  return {helper,tracker,nodes,variables,collections,pages,reads,advance(){revision++;},cloneCatalog(){for(const map of [variables,collections])for(const [id,value]of map)map.set(id,copy(value));revision++;}};
}

test('only bound variables and alias chains are watched; normalization of an unrelated variable preserves Make',()=>{
  const h=harness(),first=h.tracker.getSource('frame');
  assert.deepEqual(h.reads.filter(([kind])=>kind==='variable').map(([,id])=>id).sort(),['base','color']);
  h.reads.length=0;for(let i=0;i<100;i++)assert.equal(h.tracker.getSource('frame'),first);assert.deepEqual(h.reads,[]);
  h.cloneCatalog();h.variables.get('unrelated').values[0].value='Updated elsewhere';
  assert.equal(h.tracker.getSource('frame'),first,'all catalog objects changed identity but related semantic values did not');
  h.variables.get('base').valuesByMode.light.color='#f00';h.advance();
  assert.notEqual(h.tracker.getSource('frame').version,first.version,'bound alias target changes generated output');
});

test('collection defaults and inherited page modes retire the source; names and tree metadata do not',()=>{
  const h=harness();let previous=h.tracker.getSource('frame');
  h.pages.set('page',{...h.pages.get('page'),name:'Renamed page',childCount:42});h.tracker.invalidate(['page']);h.advance();
  h.collections.set('theme',{...h.collections.get('theme'),name:'Renamed collection',modes:[{id:'light',name:'Renamed mode'},{id:'dark',name:'Dark'}]});
  assert.equal(h.tracker.getSource('frame'),previous);
  h.pages.get('page').variableModeBySet=[{setId:'theme',modeId:'dark'}];h.tracker.invalidate(['page']);
  let next=h.tracker.getSource('frame');assert.notEqual(next.version,previous.version);previous=next;
  h.collections.get('theme').defaultModeId='dark';h.advance();next=h.tracker.getSource('frame');assert.notEqual(next.version,previous.version);
});

test('node dependency inventory includes real paint, scalar/expression, text, font and component carriers',()=>{
  const h=harness();const record={id:'bound',pageId:'source-page',
    fills:[{boundVariables:{color:{type:'VARIABLE_ALIAS',id:'paint'}}}],strokes:[{variableBindings:[{field:'COLOR',value:{aliasId:'stroke'}}]}],
    variableBindings:[{field:'WIDTH',value:{aliasId:'width'}},{field:'VISIBLE',value:{type:'EXPRESSION',expression:{function:'IS_TRUTHY',arguments:[{type:'VARIABLE_ALIAS',id:'visible'}]}}}],
    textVariableId:'copy',boundFontStyleVariableId:'font',
    componentPropAssignments:[{value:{componentPropertyVariableId:'assignment'}}],componentPropDefs:[{defaultValue:{aliasId:'default'}}],
    instanceOverrides:[{componentPropAssignments:[{value:{variableId:'override'}}]}],instanceDerived:[{fontStyleVariableId:'derived'}]};
  const refs=h.helper.dependencies(record);assert.ok(refs.every(ref=>ref.descendants===false));
  assert.deepEqual(refs.map(ref=>decodeURIComponent(ref.id)).sort(),[
    'make:export:page-modes:page','make:export:page-modes:source-page',
    ...['paint','stroke','width','visible','copy','font','assignment','default','override','derived'].map(id=>`make:export:variable:${id}`),
  ].sort());
  assert.deepEqual(h.helper.dependencies({id:'plain',pageId:'page',name:'Plain frame'}),[]);
});

test('missing variables, aliases and collections becoming available or disappearing retire the resource',()=>{
  for(const changed of ['alias','collection']){
    const h=harness();const map=changed==='alias'?h.variables:h.collections,id=changed==='alias'?'base':'theme';
    const saved=map.get(id);map.delete(id);let previous=h.tracker.getSource('frame');
    map.set(id,saved);h.advance();let next=h.tracker.getSource('frame');assert.notEqual(next.version,previous.version,changed);previous=next;
    map.delete(id);h.advance();next=h.tracker.getSource('frame');assert.notEqual(next.version,previous.version,changed);
  }
});

test('alias cycles are bounded and normalized projected records never retain the full variable catalog',()=>{
  const h=harness();h.variables.get('base').valuesByMode={light:{type:'VARIABLE_ALIAS',id:'color'}};
  const first=h.tracker.getSource('frame');assert.ok(h.reads.length<10);
  const key=h.helper.dependencies(h.nodes.get('child'))[0].id,projection=h.helper.resolve(key);
  assert.ok(Object.isFrozen(projection));assert.equal('values' in projection,false);assert.equal('variables' in projection,false);
  h.cloneCatalog();assert.equal(h.tracker.getSource('frame'),first);
  h.tracker.clear();assert.notEqual(h.helper.resolve(key),projection,'tracker clear releases the old semantic intern cache');
});

test('valuesByMode fallback order and nested scalar changes are semantic even if record objects are reused',()=>{
  const h=harness();h.variables.get('base').valuesByMode={missing:{stringValue:'first'},alsoMissing:{stringValue:'second'}};
  let previous=h.tracker.getSource('frame');
  h.variables.get('base').valuesByMode={alsoMissing:{stringValue:'second'},missing:{stringValue:'first'}};h.advance();
  let next=h.tracker.getSource('frame');assert.notEqual(next.version,previous.version);previous=next;
  h.variables.get('base').valuesByMode.alsoMissing.stringValue='changed';h.tracker.invalidate();
  next=h.tracker.getSource('frame');assert.notEqual(next.version,previous.version);
});

test('an unrelated page mode metadata key does not collide with a document node or expose raw page data',()=>{
  const h=harness();const key=h.helper.dependencies(h.nodes.get('child')).find(ref=>ref.id.includes('page-modes')).id;
  const first=h.helper.resolve(key);assert.ok(!first.signature.includes('Canvas'));
  h.pages.get('page').variableModeBySet.push({setId:'unused',modeId:'INHERIT'});assert.equal(h.helper.resolve(key),first);
  assert.equal(h.helper.resolve('frame'),undefined);assert.equal(h.helper.resolve('make:export:variable:%malformed'),null);
});
