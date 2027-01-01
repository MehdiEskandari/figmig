import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import {effectStyleCreateSelectionKey, effectStyleDefaultName, effectStyleCreateGeometry, effectStyleCreateDialogMarkup} from './effect-style-create-dialog.js';

const esc = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const context={escapeHtml:esc,figmaIconMarkup:()=>'<svg></svg>',effectIconMarkup:()=>'<svg></svg>',effectKindLabel:()=> 'Drop shadow', effectMenuId:(_,i)=>`effect-settings-${i}`,effectOptions:[{value:'DROP_SHADOW',label:'Drop shadow'}],previewMarkup:'<circle/>',viewportWidth:1440,viewportHeight:900};
const entry=(id,movable=true)=>({inspectorNode:{id},movable});

test('creation is bound to a page and the complete movable owner set',()=>{
 const key=effectStyleCreateSelectionKey('p',[entry('a'),entry('b')]);
 assert.equal(key,effectStyleCreateSelectionKey('p',[entry('b'),entry('a')]));
 assert.notEqual(key,effectStyleCreateSelectionKey('q',[entry('a'),entry('b')]));
 assert.notEqual(key,effectStyleCreateSelectionKey('p',[entry('a'),entry('c')]));
 assert.equal(effectStyleCreateSelectionKey('p',[entry('a'),entry('b',false)]),'');
});

test('empty and expanded forms keep metadata escaped and effect indices attached to their owners',()=>{
 const draft={left:900,name:'"><img src=x onerror=alert(1)>',description:'</textarea><script>x</script>',expanded:true};
 const effects=[{type:'DROP_SHADOW'},{type:'DROP_SHADOW',visible:false}];
 const html=effectStyleCreateDialogMarkup(draft,{effects},context);
 assert.doesNotMatch(html, /<img|<script|value=""><|<textarea[^>]*><\/textarea>/);
 assert.match(html,/&lt;script&gt;/);
 assert.ok(html.indexOf('data-design-menu-trigger="effect-settings-1"')<html.indexOf('data-design-menu-trigger="effect-settings-0"'));
 assert.match(html,/aria-checked="false"[^>]*data-effect-style-create-index="1"/);
 assert.match(effectStyleCreateDialogMarkup(draft,null,context),/data-effect-style-create-action="create" disabled/);
 assert.equal(effectStyleDefaultName([{type:'DROP_SHADOW'}]),'Drop Shadow');
 const short=effectStyleCreateGeometry({...draft,left:5000},0,320,250);
 assert.equal(short.left,8);assert.equal(short.top,8);
});

const source=fs.readFileSync(new URL('../viewer-app.js',import.meta.url),'utf8');
function fn(name,next){return source.slice(source.indexOf(`    function ${name}(`),source.indexOf(`    function ${next}(`));}
test('Create validates original selection, reads the latest common stack, and commits once',()=>{
 const calls=[]; const state={effectStyleCreateDraft:{selectionKey:'same',name:'  QA shadow  ',description:'Purpose'},activeDesignMenu:{menuId:'effects-apply-styles'}};
 let key='same'; let current={effects:[{type:'DROP_SHADOW',radius:24}]};
 const ctx=vm.createContext({state,effectStyleCreateTargetKey:()=>key,effectStyleCreationSourceNode:()=>current,effectStyleDefaultName,createDocumentStyleFromSelection:(...args)=>{calls.push(args);return 's';},renderInspector:()=>{},focusCanvasApplicationTarget:()=>{}});
 vm.runInContext(`${fn('commitEffectStyleCreateDialog','effectStyleCreationMarkup')} this.commit=commitEffectStyleCreateDialog;`,ctx);
 key='changed';assert.equal(ctx.commit(),false);assert.equal(calls.length,0);
 key='same';current=null;assert.equal(ctx.commit(),false);assert.equal(calls.length,0);
 current={effects:[{type:'DROP_SHADOW',radius:24}]};assert.equal(ctx.commit(),true);
 assert.equal(calls.length,1);assert.equal(calls[0][2].name,'QA shadow');assert.equal(calls[0][2].description,'Purpose');
 assert.equal(state.effectStyleCreateDraft,null);assert.equal(state.activeDesignMenu,null);
});

test('closing metadata draft neither writes document records nor rolls back live effect edits',()=>{
 const state={effectStyleCreateDraft:{name:'Unsaved'},activeColorEditor:{collection:'effects'}};let renders=0;
 const ctx=vm.createContext({state,selectedLocalInspectorTarget:()=>null,selectedNode:()=>({id:'a',effects:[{radius:24}]}),renderInspector:()=>renders++,window:{requestAnimationFrame:()=>{}},el:{}});
 vm.runInContext(`${fn('closeEffectStyleCreateDialog','commitEffectStyleCreateDialog')} this.close=closeEffectStyleCreateDialog;`,ctx);
 ctx.close();assert.equal(state.effectStyleCreateDraft,null);assert.equal(state.activeDesignMenu.nodeId,'a');assert.equal(renders,1);
});

test('closing child settings returns focus to the owning create form before the Inspector',()=>{
 const focused=[];const state={effectStyleCreateDraft:{name:''}};
 let formPresent=true;
 const ctx=vm.createContext({state,CSS:{escape:String},window:{requestAnimationFrame:fn=>fn()},el:{
  designFlyoutRoot:{querySelector:()=>formPresent?{focus:()=>focused.push('form')}:null},
  inspectorBody:{querySelector:()=>({focus:()=>focused.push('inspector')})},
 }});
 vm.runInContext(`${fn('focusDesignMenuTrigger','positionConstraintMenuAxis')} this.restore=focusDesignMenuTrigger;`,ctx);
 ctx.restore('effect-settings-0');assert.deepEqual(focused,['form']);
 formPresent=false;ctx.restore('effect-settings-0');assert.deepEqual(focused,['form','inspector']);
 state.effectStyleCreateDraft=null;formPresent=true;ctx.restore('effect-settings-0');
 assert.deepEqual(focused,['form','inspector','inspector']);
});
