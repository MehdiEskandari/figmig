import assert from 'node:assert/strict';
import test from 'node:test';
import {layerRow,renderLayerControls} from './layers-test-support.mjs';
test('concrete, local and virtual visibility checkboxes announce direct hidden state, independently of inheritance',()=>{
 for(const owner of ['document','local','virtual']) for(const directlyHidden of [false,true]) {
  const html=renderLayerControls(layerRow('row',{owner,directlyHidden,visibility:directlyHidden?'hidden-direct':'hidden-inherited',canLock:owner!=='virtual'}));
  assert.match(html,new RegExp('aria-label="Toggle layer visibility" role="checkbox" aria-checked="'+directlyHidden+'"'));
  assert.match(html,owner==='document'?/data-node-visibility="row"/:owner==='local'?/data-local-object-visibility="row"/:/data-virtual-node-visibility="row"/);
 }
});
