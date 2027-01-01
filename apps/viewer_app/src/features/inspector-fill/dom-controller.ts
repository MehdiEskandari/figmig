import type { StoreApi } from 'zustand';
import type { InspectorFillState } from './store';
import type { InspectorPaintCallbacks, InspectorPaintTarget } from './presentation-types';
import type { InspectorFillOperation } from './engine-types';
import { advanceFillScrub, fillDropIndex, fillKeyboardDestination, fillRow, sameFillTarget, type FillScrubMotion } from './policy';
export interface InspectorFillHostPorts {
  /** Consumes one exact native capture; must reject stale/reused captures. */
  openPaintEditor(capturedToken:string,anchor:HTMLElement,operation:InspectorFillOperation):boolean;
  /** Native Inspector body bounds, used by the existing 225px autocomplete. */
  inspectorBounds():Readonly<{right:number}>;
}
export interface InspectorFillDomView {
  readonly token:string|null;
  readonly autocomplete:Readonly<{left:number;top:number;width:number;height:number}>|null;
  readonly cursor:Readonly<{x:number;y:number;speed:number}>|null;
}
const captures=new WeakMap<HTMLElement,object>();
const pointerLocks=new WeakMap<HTMLElement,object>();
const reorderCursors=new WeakMap<Document,{owners:Set<object>;preexisting:boolean}>();
function reorderCursor(doc:Document,owner:object,add:boolean){
  let lease=reorderCursors.get(doc);
  if(add){if(!lease){lease={owners:new Set(),preexisting:doc.body.classList.contains('is-design-fill-reordering')};reorderCursors.set(doc,lease);}lease.owners.add(owner);doc.body.classList.add('is-design-fill-reordering');}
  else if(lease){lease.owners.delete(owner);if(!lease.owners.size){if(!lease.preexisting)doc.body.classList.remove('is-design-fill-reordering');reorderCursors.delete(doc);}}
}
const freeze=Object.freeze;
export function createInspectorFillDomController({store,root,popup,window:win,document:doc,ports,onView}:{
  store:StoreApi<InspectorFillState>;root:HTMLElement;popup:()=>HTMLElement|null;window:Window;document:Document;ports:InspectorFillHostPorts;onView(view:InspectorFillDomView):void;
}){
  let disposed=false,token:string|null=null,frame:number|null=null,focusSerial=0,view:InspectorFillDomView={token:null,autocomplete:null,cursor:null};
  let field:{token:string;id:number;input:HTMLInputElement}|null=null;
  let gesture:{owner:object;token:string;target:InspectorPaintTarget;pointerId:number;handle:HTMLElement;kind:'scrub'|'reorder';id:number|null;startX:number;startY:number;lastX:number;cursorX:number;initial:number;step:number;motion:FillScrubMotion;lockRequested:boolean;lockActive:boolean;removeLost:()=>void}|null=null;
  const state=()=>store.getState();
  const live=(expected:string)=>!disposed&&state().sectionToken===expected&&state().current(expected);
  const cancelFrame=()=>{if(frame!==null){win.cancelAnimationFrame(frame);frame=null;}};
  const rowElement=(target:InspectorPaintTarget)=>root.querySelector<HTMLElement>(`[data-inspector-fill-row="${target.collection}"][data-inspector-fill-index="${target.sourceIndex}"]`);
  const matchField=(expected:string,input:HTMLInputElement)=>!!field&&field.token===expected&&field.input===input&&state().edit?.id===field.id;
  function focusLater(expected:string,target:()=>HTMLElement|null){const serial=++focusSerial,before=doc.activeElement;cancelFrame();frame=win.requestAnimationFrame(()=>{frame=null;if(!live(expected)||serial!==focusSerial)return;if(doc.activeElement!==before&&doc.activeElement!==doc.body&&!root.contains(doc.activeElement)&&!popup()?.contains(doc.activeElement))return;target()?.focus({preventScroll:true});});}
  function publishView(){if(disposed)return;const next=state();if(next.sectionToken!==token){token=next.sectionToken;focusSerial++;cancelFrame();field=null;release(true);}
    if(field&&next.edit?.id!==field.id){field.input.removeAttribute('data-inspector-invalid');field.input.removeAttribute('aria-invalid');field=null;}
    if(field){field.input.setAttribute('data-inspector-invalid',String(next.edit?.invalid===true));field.input.setAttribute('aria-invalid',String(next.edit?.invalid===true));}
    if(gesture&&(!token||gesture.token!==token||gesture.kind==='scrub'&&next.edit?.id!==gesture.id))release(false);
    let position:InspectorFillDomView['autocomplete']=null;
    if(token&&next.autocomplete&&field?.input.isConnected){const count=next.autocomplete.variables.length,height=Math.min(223,8+32+(count?9:0)+count*32),width=225,rect=field.input.getBoundingClientRect(),right=ports.inspectorBounds().right;
      const left=Math.max(8,Math.min(right-width-7,Math.max(8,win.innerWidth-width-7))),above=rect.top-height-8;
      position={left,top:above>=8?above:Math.max(8,Math.min(rect.bottom+8,Math.max(8,win.innerHeight-height-8))),width,height};
    }
    view=freeze({token,autocomplete:position,cursor:gesture?.kind==='scrub'&&gesture.motion.active?freeze({x:gesture.cursorX,y:Math.max(8,Math.min(win.innerHeight-8,gesture.startY)),speed:gesture.motion.speed}):null});onView(view);
  }
  function release(cancel:boolean){const g=gesture;if(!g)return;gesture=null;g.removeLost();
    if(captures.get(g.handle)===g.owner){g.handle.classList.remove('is-active');captures.delete(g.handle);try{if(g.handle.hasPointerCapture(g.pointerId))g.handle.releasePointerCapture(g.pointerId);}catch{/* detached */}}
    if(pointerLocks.get(g.handle)===g.owner&&doc.pointerLockElement===g.handle){pointerLocks.delete(g.handle);try{doc.exitPointerLock();}catch{/* already released */}}
    if(g.kind==='reorder')reorderCursor(doc,g.owner,false);
    if(cancel&&g.id!==null&&state().edit?.id===g.id)state().finish(g.token,g.id,'pointer-cancel');
    if(state().sectionToken===g.token)state().showReorder(g.token,null);
  }
  function requestLock(g:NonNullable<typeof gesture>){if(g.lockRequested||typeof g.handle.requestPointerLock!=='function')return;g.lockRequested=true;pointerLocks.set(g.handle,g.owner);try{const promise=g.handle.requestPointerLock();promise?.then?.(()=>{if(gesture!==g&&pointerLocks.get(g.handle)===g.owner&&doc.pointerLockElement===g.handle){pointerLocks.delete(g.handle);doc.exitPointerLock();}},()=>{});}catch{/* capture fallback */}}
  function acquire(expected:string,target:InspectorPaintTarget,event:Parameters<InspectorPaintCallbacks['scrub']>[1],kind:'scrub'|'reorder'){
    if(event.button!==0||!live(expected))return false;const row=fillRow(state().snapshot,target);if(!row||(kind==='scrub'?!row.opacity.scrubbable:!row.controls.reorder))return false;release(true);
    const id=kind==='scrub'?state().begin(expected,target,'opacity',event.pointerId):null;if(kind==='scrub'&&id===null)return false;
    if(kind==='reorder'&&state().edit){const edit=state().edit!,result=state().finish(expected,edit.id,'blur');if(!result?.accepted||!['committed','unchanged'].includes(result.status))return false;}
    if(!live(expected))return false;
    const handle=event.currentTarget,owner={},lost=()=>{if(gesture?.owner===owner&&!gesture.lockRequested){release(true);publishView();}};
    gesture={owner,token:expected,target:freeze({...target}),pointerId:event.pointerId,handle,kind,id,startX:event.clientX,lastX:event.clientX,startY:event.clientY,cursorX:event.clientX,initial:kind==='scrub'?Number(state().edit?.draft):0,step:row.opacity.scrubStep,motion:{delta:0,weighted:0,speed:1,active:false,value:0},lockRequested:false,lockActive:false,removeLost:()=>handle.removeEventListener('lostpointercapture',lost)};
    // Keep the listener disposer distinct from the callback passed to the DOM.
    captures.set(handle,owner);handle.addEventListener('lostpointercapture',lost);try{handle.setPointerCapture(event.pointerId);}catch{/* window owns gesture */}
    if(kind==='reorder')reorderCursor(doc,owner,true);
    if(kind==='reorder')state().showReorder(expected,{target,over:null,placement:null,dragging:false});return true;
  }
  function move(event:PointerEvent){const g=gesture;if(!g||event.pointerId!==g.pointerId)return;if(!live(g.token)){release(true);publishView();return;}
    if(g.kind==='scrub'){
      const locked=doc.pointerLockElement===g.handle,dx=locked?(event.movementX||0):event.clientX-g.lastX;g.lastX=event.clientX;g.cursorX=locked?g.cursorX+dx:event.clientX;g.startY=event.clientY;const max=Math.max(8,win.innerWidth-8),span=Math.max(1,max-8);if(g.cursorX>max)g.cursorX=8+(g.cursorX-max)%span;else if(g.cursorX<8)g.cursorX=max-(8-g.cursorX)%span;
      g.motion=advanceFillScrub(g.motion,dx,g.initial,g.step,event);if(g.motion.active){g.handle.classList.add('is-active');if(event.type!=='pointerup')requestLock(g);if(g.id!==null)state().previewScrub(g.token,g.id,g.motion.value);}publishView();
    }else{
      const dragging=state().reorder?.dragging||Math.abs(event.clientY-g.startY)>=2;if(!dragging)return;
      const rows=[...root.querySelectorAll<HTMLElement>(`[data-inspector-fill-row="${g.target.collection}"]`)];let over:HTMLElement|null=null,placement:'before'|'after'='after';
      for(const row of rows){const rect=row.getBoundingClientRect();if(event.clientY<=rect.bottom){over=row;placement=event.clientY<rect.top+rect.height/2?'before':'after';break;}}
      over??=rows.at(-1)||null;const index=over?Number(over.getAttribute('data-inspector-fill-index')):null;
      state().showReorder(g.token,{target:g.target,over:index,placement:over?placement:null,dragging:true});
    }event.preventDefault();
  }
  function end(event: PointerEvent) {
    const g = gesture;
    if (!g || event.pointerId !== g.pointerId) return;
    const cancel = event.type === 'pointercancel';
    const sample = g.kind === 'reorder' ? Number.isFinite(event.clientY)
      : doc.pointerLockElement !== g.handle && Number.isFinite(event.clientX) && event.clientX !== g.lastX;
    if (!cancel && sample) move(event);
    if (gesture !== g) return;
    const reorder = state().reorder;
    release(false);
    if(live(g.token)){if(g.id!==null)state().finish(g.token,g.id,cancel?'pointer-cancel':'pointer-up');else if(!cancel&&reorder?.dragging&&reorder.over!==null&&reorder.placement){const display=state().snapshot!.rows.filter(row=>row.collection===g.target.collection).map(row=>row.sourceIndex),to=fillDropIndex(display,g.target.sourceIndex,reorder.over,reorder.placement);if(to!==null&&state().command(g.token,{kind:'reorder',target:g.target,toSourceIndex:to}))focusLater(g.token,()=>rowElement({...g.target,sourceIndex:to})?.querySelector('[data-inspector-fill-reorder]')||null);}}
    publishView();
  }
  function lockChange(){const g=gesture;if(g){const locked=doc.pointerLockElement===g.handle;if(g.lockActive&&!locked){release(true);publishView();return;}g.lockActive=locked;}
    const target=doc.pointerLockElement as HTMLElement|null;if(target&&pointerLocks.has(target)&&(!g||g.handle!==target)){pointerLocks.delete(target);doc.exitPointerLock();}}
  function blur(){release(true);if(field&&state().edit?.id===field.id)state().finish(field.token,field.id,'blur');publishView();}
  function outside(event:PointerEvent){focusSerial++;cancelFrame();if(!token||event.composedPath().includes(root)||event.composedPath().some(item=>item===popup()))return;if(field&&state().edit?.id===field.id)state().finish(field.token,field.id,'blur');state().closeAutocomplete(token);}
  function key(event:KeyboardEvent){if(event.key==='Escape'&&gesture){event.preventDefault();event.stopImmediatePropagation();release(true);publishView();}}
  function callbacks(expected:string):InspectorPaintCallbacks{return {
    command(command,event){if(!live(expected))return;if(command.kind==='disclosure'){state().disclose(expected,command.open);return;}
      if(command.kind==='open-editor'||command.kind==='open-library'){const anchor=event?.currentTarget;if(!anchor?.isConnected)return;state().picker(expected,command.kind==='open-editor'?{kind:'editor',target:command.target}:{kind:'library',collection:('collection'in command?command.collection:'fills')},(captured,operation)=>ports.openPaintEditor(captured,anchor,operation));return;}
      const anchor=event?.currentTarget;state().command(expected,command,anchor?.isConnected?(captured,operation)=>ports.openPaintEditor(captured,anchor,operation):undefined);
    },
    field(target,name,input){if(!live(expected))return false;const element='event'in input?input.event.currentTarget:field?.input;if(!element)return false;
      if(input.kind==='focus'){if(matchField(expected,element))return;const id=state().begin(expected,target,name);if(id!==null){field={token:expected,id,input:element};element.select();publishView();}return;}
      if(!matchField(expected,element)||!state().edit||state().edit!.field!==name||!sameFillTarget(state().edit!.target,target))return false;const owned=field!;
      if(input.kind==='blur'){const serial=++focusSerial;cancelFrame();frame=win.requestAnimationFrame(()=>{frame=null;if(serial===focusSerial&&live(expected)&&field===owned&&doc.activeElement!==element&&!popup()?.contains(doc.activeElement))state().finish(expected,owned.id,'blur');});return;}
      if(input.kind==='input'){state().input(expected,owned.id,input.value,input.composing);return;}
      if(input.kind==='composition-start'){state().composition(expected,owned.id,true);return;}
      if(input.kind==='composition-end'){state().composition(expected,owned.id,false);state().input(expected,owned.id,input.value);return;}
      if(input.kind!=='key')return;
      const event=input.event;if(event.nativeEvent.isComposing||state().edit?.composing)return false;
      if(name==='hex'&&(event.key==='ArrowUp'||event.key==='ArrowDown')){state().moveOption(expected,event.key==='ArrowUp'?-1:1);return true;}
      if(name==='opacity'&&!event.metaKey&&!event.ctrlKey&&(event.key==='ArrowUp'||event.key==='ArrowDown')){const id=state().step(expected,owned.id,event.key==='ArrowUp'?1:-1,event.shiftKey);if(id!==null){field={token:expected,id,input:element};element.select();}return true;}
      if(event.key==='Enter'||event.key==='Escape'){const result=name==='hex'&&event.key==='Enter'&&state().activeOption>0?state().chooseOption(expected,state().activeOption):state().finish(expected,owned.id,event.key==='Enter'?'enter':'escape');if((result===true||typeof result==='object'&&result?.accepted&&['committed','unchanged','cancelled'].includes(result.status))&&live(expected))element.blur();return true;}
      if(event.key==='Tab')state().finish(expected,owned.id,'blur');return false;
    },
    scrub(target,event){return acquire(expected,target,event,'scrub');},
    reorder(target,event){if('key'in event){if(event.metaKey||event.ctrlKey||event.altKey||!live(expected))return false;const display=state().snapshot!.rows.filter(row=>row.collection===target.collection).map(row=>row.sourceIndex),to=fillKeyboardDestination(display,target.sourceIndex,event.key);if(to===null)return true;if(state().command(expected,{kind:'reorder',target,toSourceIndex:to}))focusLater(expected,()=>rowElement({...target,sourceIndex:to})?.querySelector('[data-inspector-fill-reorder]')||null);return true;}return acquire(expected,target,event,'reorder');},
  };}
  function chooseOption(expected:string,index:number){if(!live(expected))return;const input=field?.input;if(state().chooseOption(expected,index)&&live(expected))input?.blur();}
  const unsubscribe=store.subscribe(publishView);win.addEventListener('pointermove',move,{passive:false});win.addEventListener('pointerup',end);win.addEventListener('pointercancel',end);win.addEventListener('blur',blur);win.addEventListener('resize',publishView);doc.addEventListener('scroll',publishView,true);doc.addEventListener('pointerdown',outside,true);doc.addEventListener('keydown',key,true);doc.addEventListener('pointerlockchange',lockChange);publishView();
  return {callbacks,chooseOption,getView:()=>view,dispose(){if(disposed)return;release(true);const owned=field;field=null;if(owned&&state().edit?.id===owned.id)state().finish(owned.token,owned.id,'cancel');disposed=true;unsubscribe();focusSerial++;cancelFrame();win.removeEventListener('pointermove',move);win.removeEventListener('pointerup',end);win.removeEventListener('pointercancel',end);win.removeEventListener('blur',blur);win.removeEventListener('resize',publishView);doc.removeEventListener('scroll',publishView,true);doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('keydown',key,true);doc.removeEventListener('pointerlockchange',lockChange);}};
}
export type InspectorFillDomController=ReturnType<typeof createInspectorFillDomController>;
