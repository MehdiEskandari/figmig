import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveCommentComposerPlacement} from './local-comment-controller.js';
import {resolveCommentsSurfacePlacement} from './comments-placement.js';

// Immutable comparator captured from the accepted native baseline; it is never imported by the product.
const baseline=JSON.parse(readFileSync(new URL('./fixtures/comments-native-placement-baseline.json',import.meta.url),'utf8'));
const box=(left,top,width,height)=>({left,top,right:left+width,bottom:top+height,width,height});
function native(name){assert.ok(baseline.functions[name]);return baseline.functions[name];}
const style=()=>({values:{},setProperty(key,value){this.values[key]=value;},removeProperty(key){delete this.values[key];}});
const classes=()=>({values:new Set(),toggle(key,on){if(on)this.values.add(key);else this.values.delete(key);},remove(key){this.values.delete(key);}});
function nativeComposer(anchor,surface,viewport,player){
 const pin={getBoundingClientRect:()=>anchor},bubble={getBoundingClientRect:()=>surface},shell={style:style(),dataset:{},classList:classes(),querySelector:selector=>selector==='.comment-pin'?pin:bubble};
 const el={sceneStageContent:{querySelector:()=>shell},viewport:{getBoundingClientRect:()=>viewport}};
 const ran=new Function('el','state','resolveCommentComposerPlacement',native('syncCommentComposerViewportPlacement')+';return syncCommentComposerViewportPlacement();')(el,{prototypePlaybackActive:player,prototypePlaybackCommentsOpen:player},resolveCommentComposerPlacement);
 return ran?{side:shell.dataset.commentComposeSide,offsetX:parseFloat(shell.style.values['--comment-compose-x']),offsetY:parseFloat(shell.style.values['--comment-compose-y'])}:null;
}
function nativeThread(anchor,surface,viewport){
 const shell={style:style(),querySelector:()=>({getBoundingClientRect:()=>anchor})},dialog={closest:()=>shell,getBoundingClientRect:()=>surface,classList:classes(),dataset:{}};
 const el={sceneStageContent:{querySelector:()=>dialog},viewport:{getBoundingClientRect:()=>viewport}};
 new Function('el','syncCommentReactionPickerViewportPlacement',native('syncCommentThreadViewportPlacement')+';return syncCommentThreadViewportPlacement();')(el,()=>{});
 return {side:dialog.dataset.commentThreadSide,offsetX:parseFloat(shell.style.values['--comment-thread-x']),offsetY:parseFloat(shell.style.values['--comment-thread-y'])};
}
test('measured composer preserves executed native placement at viewport edges, content growth and player layout',()=>{
 const viewport=box(240,48,800,600);
 for(const player of [false,true])for(const anchor of [box(250,70,32,32),box(690,400,32,32),box(1000,600,32,32)])for(const height of [40,280]){
  const surface=box(0,0,296,height),value={kind:'composer',anchor,surface};
  assert.deepEqual(resolveCommentsSurfacePlacement(value,{viewport,player}),nativeComposer(anchor,surface,viewport,player));
 }
});
test('thread collision reproduces actual native policy without changing document pin coordinates',()=>{
 for(const viewport of [box(240,48,800,600),box(0,0,280,280)])for(const anchor of [box(250,70,32,32),box(690,400,32,32),box(1000,600,32,32)]){
  const surface=box(0,0,360,260),saved={...anchor};
  assert.deepEqual(resolveCommentsSurfacePlacement({kind:'thread',anchor,surface},{viewport}),nativeThread(anchor,surface,viewport));assert.deepEqual(anchor,saved);
 }
});
test('reaction picker preserves native above/below and clamp calculations including empty zero-height rows and scaled CSS carriers',()=>{
 for(const rowHeight of [0,32])for(const scale of [1,2])for(const y of [80,450])for(const x of [100,650]){
  const viewport=box(240,48,800,600),container=box(x,y,260*scale,rowHeight*scale),anchor=box(x+120,y,24*scale,24*scale),surface=box(x-104*scale,0,334*scale,405*scale);
  const picker={classList:classes(),style:style(),dataset:{},offsetWidth:334,offsetHeight:405,closest:()=>({querySelector:()=>({getBoundingClientRect:()=>anchor})}),getBoundingClientRect:()=>box(surface.left,picker.classList.values.has('is-below')?container.top+40*scale:container.bottom-40*scale-surface.height,surface.width,surface.height)};
  const el={sceneStageContent:{querySelector:()=>picker},viewport:{getBoundingClientRect:()=>viewport}};
  new Function('el',native('syncCommentReactionPickerViewportPlacement')+';return syncCommentReactionPickerViewportPlacement();')(el);
  const offsets=String(picker.style.transform||'translate(0px, 0px)').match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
  assert.deepEqual(resolveCommentsSurfacePlacement({kind:'reaction',anchor,surface,container,scaleX:scale,scaleY:scale},{viewport}),{side:picker.dataset.commentReactionPickerSide,offsetX:Number(offsets[1]),offsetY:Number(offsets[2])});
 }
});
test('invalid or unmounted screen measurements fail closed without authoring synthetic positions',()=>{
 const viewport=box(0,0,800,600),valid={kind:'composer',anchor:box(50,50,32,32),surface:box(0,0,296,40)};
 assert.equal(resolveCommentsSurfacePlacement(valid,{viewport:box(0,0,0,0)}),null);
 assert.equal(resolveCommentsSurfacePlacement({...valid,surface:{...valid.surface,width:NaN}},{viewport}),null);
 assert.equal(resolveCommentsSurfacePlacement({...valid,kind:'reaction'},{viewport}),null);
});
