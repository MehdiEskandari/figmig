import assert from 'node:assert/strict';
import test from 'node:test';
import { createVariableResolver } from '../data/variable-resolver.js';
import { selectionColorStyleAllowed, selectionColorVariableAllowed } from './selection-color-definition-plan.js';

function captured() {
  const collection={id:'theme',defaultModeId:'day',modes:[{id:'day'},{id:'night'}]};
  const variable={id:'tint',collectionId:'theme',resolvedType:'COLOR',scopes:['ALL_FILLS','STROKE'],
    values:[{modeId:'day',value:{color:'#112233'}},{modeId:'night',value:{color:'#AABBCC'}}]};
  const broken={id:'broken',collectionId:'theme',resolvedType:'COLOR',scopes:['ALL_SCOPES'],
    values:[{modeId:'day',value:{color:'#112233'}},{modeId:'night',value:{alias:{id:'missing-color'}}}]};
  const resources={selectionColorConsumers:[
    {owner:'document',id:'same',type:'TEXT',collections:['fills','strokes'],modes:new Map([['theme','day']])},
    {owner:'local',id:'same',type:'RECTANGLE',collections:['fills'],modes:new Map([['theme','night']])}],
    variableResolver:createVariableResolver({variables:[variable,broken],variableCollections:[collection]}),
    // No capability projection may recursively revalidate the whole catalog for
    // each Library row. Canonical lease checks surround the projection itself.
    modesForSource(){throw Error('Live mode/lease lookup in Library capability projection');}};
  return {resources,variable,broken,native:{variableResolvedType:value=>value.resolvedType}};
}

test('palette Variable capability covers owner-qualified Fill/Stroke consumers and every captured mode',()=>{
  const h=captured();assert.equal(selectionColorVariableAllowed(h.resources,h.variable,h.native),true);
  assert.equal(selectionColorVariableAllowed(h.resources,{...h.variable,scopes:['ALL_FILLS']},h.native),false);
  assert.equal(selectionColorVariableAllowed(h.resources,{...h.variable,scopes:['TEXT_FILL','STROKE']},h.native),false);
  assert.equal(selectionColorVariableAllowed(h.resources,h.broken,h.native),false,'A valid primary color cannot hide a missing alias in the local consumer mode');
  assert.equal(selectionColorVariableAllowed(h.resources,{...h.variable,isSoftDeleted:true},h.native),false);
});

test('palette Style capability validates every paint alias in every consumer mode and ready provider permission',()=>{
  const h=captured(),style={id:'stack',styleType:'FILL',fills:[{type:'SOLID',color:'#ABCDEF'},{type:'SOLID',colorVariableId:'tint'}]};
  assert.equal(selectionColorStyleAllowed(h.resources,style),true);
  assert.equal(selectionColorStyleAllowed(h.resources,{...style,fills:[style.fills[0],{type:'SOLID',colorVariableId:'broken'}]}),false);
  assert.equal(selectionColorStyleAllowed(h.resources,{...style,catalogOnly:true,applicationStatus:'preview'}),false);
  assert.equal(selectionColorStyleAllowed(h.resources,{...style,catalogOnly:true,applicationStatus:'ready'}),true);
  assert.equal(selectionColorStyleAllowed(h.resources,{...style,fills:[]}),false);
});

test('palette capabilities reject missing consumer ownership without widening ordinary paint entrances',()=>{
  const h=captured();
  for(const consumers of [null,[],[{...h.resources.selectionColorConsumers[0],owner:'tool'}],
    [{...h.resources.selectionColorConsumers[0],collections:['effects']}],[{...h.resources.selectionColorConsumers[0],modes:null}]]) {
    const resources={...h.resources,selectionColorConsumers:consumers};
    assert.equal(selectionColorVariableAllowed(resources,h.variable,h.native),false);
    assert.equal(selectionColorStyleAllowed(resources,{styleType:'FILL',fills:[{type:'SOLID',color:'#ABCDEF'}]}),false);
  }
});


test('captured local Vector and Frame Fill/Stroke capabilities retain exact consumer-specific field scopes', () => {
  const h = captured();
  const vector = { owner: 'local', id: 'same', type: 'VECTOR', collections: ['fills'], modes: new Map([['theme', 'day']]) };
  const frame = { owner: 'document', id: 'same', type: 'FRAME', collections: ['fills'], modes: new Map([['theme', 'night']]) };
  const accepts = (consumers, scopes) => selectionColorVariableAllowed({ ...h.resources, selectionColorConsumers: consumers }, { ...h.variable, scopes }, h.native);
  assert.equal(accepts([vector], ['SHAPE_FILL']), true);
  assert.equal(accepts([vector], ['FRAME_FILL']), false);
  assert.equal(accepts([frame], ['FRAME_FILL']), true);
  assert.equal(accepts([frame], ['SHAPE_FILL']), false);
  assert.equal(accepts([vector, frame], ['SHAPE_FILL']), false);
  assert.equal(accepts([vector, frame], ['FRAME_FILL']), false);
  assert.equal(accepts([vector, frame], ['SHAPE_FILL', 'FRAME_FILL']), true);
  assert.equal(accepts([vector, frame], ['ALL_FILLS']), true);
  const strokedFrame = { ...frame, collections: ['fills', 'strokes'] };
  assert.equal(accepts([vector, strokedFrame], ['ALL_FILLS']), false);
  assert.equal(accepts([vector, strokedFrame], ['SHAPE_FILL', 'FRAME_FILL', 'STROKE']), true);
  assert.equal(accepts([{ ...vector, collections: ['strokes'] }], ['STROKE']), true);
  assert.equal(accepts([vector, frame], ['TEXT_FILL']), false);
  assert.deepEqual(vector.collections, ['fills']);assert.deepEqual(frame.collections, ['fills']);
});
