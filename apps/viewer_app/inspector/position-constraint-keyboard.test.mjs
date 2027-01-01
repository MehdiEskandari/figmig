import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource } from '../viewer-app/viewer-function-test-support.mjs';
import {createPositionTestPresentation,createPositionTestHarness,renderPositionSnapshot,handlePositionMenuKey} from './inspector-position-react-test-support.mjs';
const viewerSource=await readFile(new URL('../viewer-app.js',import.meta.url),'utf8');
const viewerCss=await readFile(new URL('../viewer.css',import.meta.url),'utf8');
function snapshot(constraints={horizontal:'SCALE',vertical:'SCALE'}){
 return createPositionTestPresentation({parentForInspector:()=>({id:'126:6588',type:'FRAME'}),childContext:()=>({isAutoLayoutChild:false,isAbsolute:false})}).read({node:{id:'140:12212',name:'SF Symbol / xmark',type:'VECTOR',parentId:'126:6588',width:10.37,height:10.37,constraints}});
}
const rows=html=>[...html.matchAll(/<button([^>]*role="menuitemradio"[^>]*)>([\s\S]*?)<\/button>/g)].map(([,attrs,body])=>({attrs,body}));
test('iOS xmark child preserves authored Scale constraints in the compact Position controls',()=>{
 const value=snapshot(),html=renderPositionSnapshot(value,{previewOpen:true});
 assert.match(html,/aria-label="Constraints"[^>]*aria-haspopup="dialog" aria-expanded="true"/);
 for(const axis of ['Horizontal','Vertical'])assert.match(html,new RegExp(`role="combobox" aria-label="${axis} constraints"[^>]*aria-haspopup="menu"`));
 assert.equal((html.match(/design-position-constraint-label">Scale</g)||[]).length,2);assert.match(html,/data-horizontal="SCALE" data-vertical="SCALE"/);
 assert.deepEqual(value.constraints,{horizontal:'SCALE',vertical:'SCALE',forcedOpen:false});
});
test('constraint popovers retain the complete ordered choices and compact menu semantics',()=>{
 for(const [axis,labels,selected]of [['horizontal',['Left','Right','Left + Right','Center','Scale'],4],['vertical',['Top','Bottom','Top + Bottom','Center','Scale'],3]]){
  const h=createPositionTestHarness(snapshot({horizontal:'SCALE',vertical:'CENTER'}),{menu:axis,anchor:{left:700,right:836,top:320,bottom:344},keyboard:true});const html=h.render(),options=rows(html);
  assert.equal(options.length,5);assert.deepEqual(options.map(row=>row.body.match(/design-select-menu-option-label">([^<]+)/)[1]),labels);
  assert.match(html,new RegExp(`role="menu" aria-label="${axis==='horizontal'?'Horizontal':'Vertical'} constraints"`));assert.match(html,/design-layout-guide-type-menu design-position-constraint-menu/);assert.match(html,/left:700px;top:320px;width:184px/);
  options.forEach((row,index)=>{assert.equal(row.attrs.includes('aria-checked="true"'),index===selected);assert.equal(row.attrs.includes('tabindex="0"'),index===selected);});
  assert.equal(h.state().focus.index,selected);h.dispose();
 }
 assert.match(viewerCss,/\.design-layout-guide-type-menu \.design-select-menu-option[^}]*height:\s*24px;/s);
});
test('constraint menu owns selected focus, roving keys, Escape, and choice focus restoration',()=>{
 const h=createPositionTestHarness(snapshot(),{menu:'horizontal',keyboard:true});const key=value=>{let stopped=0,prevented=0;handlePositionMenuKey({key:value,stopPropagation(){stopped++;},preventDefault(){prevented++;}},next=>h.state().menuKey(next));assert.equal(stopped,1);assert.equal(prevented,1);};
 assert.equal(h.state().menu.index,4);key('ArrowDown');assert.equal(h.state().menu.index,0);key('ArrowUp');assert.equal(h.state().menu.index,4);key('Home');assert.equal(h.state().menu.index,0);key('End');assert.equal(h.state().menu.index,4);
 key('Escape');assert.equal(h.state().menu,null);assert.equal(h.state().focus.target,'trigger');assert.equal(h.state().focus.menu,'horizontal');
 h.state().openMenu('vertical',{left:700,right:836,top:320,bottom:344},true);key('Home');key('ArrowDown');key('Enter');assert.equal(h.state().menu,null);assert.deepEqual(h.calls.find(([type])=>type==='execute')[1],{kind:'constraint',axis:'vertical',value:'BOTTOM'});assert.equal(h.state().focus.target,'trigger');assert.equal(h.state().focus.menu,'vertical');
 assert.ok(h.calls.some(([type,ui])=>type==='uiChanged'&&ui.menu===null),'Closing invalidates native canvas guide presentation');h.dispose();
});
test('constraint choice retains history, persistence, realtime, preview, and parent resize ownership', () => {
  const commit = viewerFunctionSource(viewerSource, 'setSelectedNodeConstraint');
  assert.match(commit, /pushDocumentNodeChangesHistorySnapshot\('set constraint'/);
  assert.match(commit, /syncNodeBranchRecordsFast\(\[\{/);
  assert.match(commit, /source: 'inspector-constraint'/);
  assert.match(commit, /phase: 'commit'/);
  assert.match(commit, /persistLocalScene\(\)/);

  const sync = viewerFunctionSource(viewerSource, 'syncNodeRecord');
  assert.match(sync, /mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/);

  const branchSync = viewerFunctionSource(viewerSource, 'syncNodeBranchRecordsFast');
  const write = viewerFunctionSource(viewerSource, 'writeBranchRecords');
  assert.match(branchSync, /writeBranchRecords\(changedNodes\)[\s\S]*publishImmediateDocumentPresentation\(\{/);
  assert.match(write, /mirror = true/);
  assert.match(write, /withRealtimeNodeMirrorSuppressed\([\s\S]*syncNodeRecord\(entry\.nodeId, entry\.node,[\s\S]*written\.push\(entry\)/);
  assert.match(write, /if \(mirror && written\.length\)[\s\S]*mirrorNodeMutationBatchToRealtime\(written, new Map\(written\.map\(entry => \[entry\.nodeId, entry\.previousNode\]\)\)\)/);

  const resize = viewerFunctionSource(viewerSource, 'constrainedChildNodeForParentResize');
  assert.match(resize, /constrainedChildRecordForParentResize\(/);
  assert.match(resize, /isAspectRatioLocked\(child\)/);
});
