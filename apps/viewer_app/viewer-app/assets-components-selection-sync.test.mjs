import assert from 'node:assert/strict';
import test from 'node:test';
import { createAssetsContractHarness } from './assets-react-test-utils.mjs';

const IOS_SEGMENTED_PICKER_OPTION_SET = {
  id: '6:803',
  name: '_SegmentedPicker-option',
  kind: 'set',
  nodeId: '6:803',
  variantIds: [
    '6:804',
    '6:808',
    '6:812',
    '6:816',
    '1089:5966',
    '1089:5974',
    '1089:5978',
    '1089:5982',
  ],
};


const entries=[IOS_SEGMENTED_PICKER_OPTION_SET,...['8:879','8:888'].map(id=>({id,nodeId:id,name:id,kind:'set',variantIds:[]})),{id:'standalone:1',nodeId:'standalone:1',name:'Standalone',kind:'standalone',variantIds:[]}];
const harness=(selectedId='')=>createAssetsContractHarness({entries,selectedId,mode:'components'});

test('actual typed owner expands the selected iOS eight-variant family without opening unrelated sets',()=>{
 assert.ok(IOS_SEGMENTED_PICKER_OPTION_SET.variantIds.length>6);const h=harness();h.state().changeDisclosure({replace:['8:879']});const before=h.state().expanded;h.select('6:804');h.state().publishSelection();
 assert.notEqual(h.state().expanded,before);assert.deepEqual([...before],['8:879']);assert.deepEqual([...h.state().expanded],['8:879','6:803']);assert.equal(h.state().expanded.has('8:888'),false);
 assert.deepEqual(h.state().projection.sections.flatMap(section=>section.rows).filter(row=>row.parentSetId==='6:803').map(row=>row.id),IOS_SEGMENTED_PICKER_OPTION_SET.variantIds);
});
test('actual selection publication preserves disclosure and projected row identity across rerenders',()=>{
 const h=harness();h.state().changeDisclosure({replace:['8:879']});h.select('6:804');h.state().publishSelection();const first=h.state().expanded,rows=h.state().projection.sections;h.state().publishSelection();assert.equal(h.state().expanded,first);assert.equal(h.state().projection.sections,rows);assert.deepEqual([...first],['8:879','6:803']);
});
test('restored native selected ID expands only its real parent and keeps existing typed user disclosure',()=>{
 const restored=JSON.parse(JSON.stringify({selectedId:'1089:5982'}));const h=harness();h.state().changeDisclosure({replace:['8:879']});h.select(restored.selectedId);h.state().publishSelection();assert.deepEqual([...h.state().expanded],['8:879','6:803']);assert.equal(h.state().expanded.has('8:888'),false);
});
test('standalone and family selection preserve explicitly collapsed unrelated sets',()=>{
 const h=harness(),collapsed=h.state().expanded;h.select('standalone:1');h.state().publishSelection();assert.equal(h.state().expanded,collapsed);h.select('6:803');h.state().publishSelection();assert.equal(h.state().expanded,collapsed);assert.equal(h.state().projection.sections.flatMap(section=>section.rows).some(row=>row.kind==='variant'),false);
});
test('selection expands before the real projector derives rows and remains separate from metadata',()=>{
 const h=harness();const project=h.engine.project;let projected=false;h.engine.project=(query,expanded)=>{assert.ok(expanded.includes('6:803'));projected=true;return project(query,expanded);};h.select('6:804');h.state().publishSelection();assert.equal(projected,true);assert.equal(h.state().selection.selectedId,'6:804');assert.ok(h.state().selection.ancestorIds.includes('6:803'));assert.ok(h.state().projection.sections.flatMap(section=>section.rows).some(row=>row.id==='6:804'));h.engine.project=()=>{throw Error('Selecting a sibling must not project unchanged metadata');};h.select('6:808');h.state().publishSelection();assert.equal(h.state().selection.selectedId,'6:808');
});
