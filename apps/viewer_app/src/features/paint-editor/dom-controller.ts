import type { StoreApi } from 'zustand';
import type { PaintEditorState } from './store';
import type { PaintEditorControl, PaintDefinitionFocus } from './engine-types';
import type { PaintNestedCallbacks, PaintNestedCommand } from './components/nested/types';
import { nestedControlKey } from './components/nested/atoms/PaintNestedField';
import type { PaintEditorSnapshot, PaintEditorUi } from './presentation-types';
import type { PaintEditorCallbacks, PaintEditorMenu, PaintEditorPosition } from './components/types';
import { clamp, clampPaintPosition, paintOpacityArrow, paintPointerValue, samePaintControl, type PaintRect } from './dom-policy';

export interface PaintEditorHostPorts {
  placement(editorToken: string, snapshot: PaintEditorSnapshot, viewport: Readonly<{width:number;height:number}>): Readonly<{left:number;top:number}>;
  returnFocus(editorToken: string): HTMLElement | null;
  surface?(action: 'create-definition', scope: Readonly<{editorToken:string;gradientStopIndex?:number}>): void;
}
export interface PaintEditorHostView {
  readonly token: string | null;
  readonly definitionToken: string | null;
  readonly definition: PaintEditorPosition & { readonly extraHeight: number };
  readonly alias: PaintEditorPosition;
  readonly main: PaintEditorPosition;
  readonly stop: PaintEditorPosition;
  readonly shader: PaintEditorPosition;
  readonly provider: PaintEditorPosition;
  readonly tooltip: Readonly<{styleId:string;left:number;top:number}> | null;
}
const emptyPosition = Object.freeze({left:12,top:12,availableHeight:0});
const initialView: PaintEditorHostView = Object.freeze({token:null,definitionToken:null,definition:{...emptyPosition,extraHeight:0},alias:emptyPosition,main:emptyPosition,stop:emptyPosition,shader:emptyPosition,provider:emptyPosition,tooltip:null});
const menuPorts: Record<PaintEditorMenu, Readonly<{key:keyof PaintEditorUi; selector:string; trigger:string}>> = {
  blend:{key:'blendMenuOpen',selector:'.design-color-picker-mode-popover',trigger:'[aria-label="Blend mode"]'},
  model:{key:'modelMenuOpen',selector:'.design-color-model-menu',trigger:'[aria-label="Color format"]'},
  'gradient-type':{key:'gradientTypeMenuOpen',selector:'.design-color-picker-gradient-type-menu',trigger:'.design-color-picker-gradient-type'},
  'media-scale':{key:'mediaScaleMenuOpen',selector:'.design-color-picker-media-scale-menu',trigger:'.design-color-picker-media-scale-select'},
  'library-source':{key:'libraryMenuOpen',selector:'.design-color-picker-library-menu',trigger:'[data-paint-editor-library-source]'},
  'swatch-source':{key:'swatchMenuOpen',selector:'.design-color-picker-swatch-menu',trigger:'[aria-label="Color swatch set selector"]'},
  'contrast-settings':{key:'contrastSettingsOpen',selector:'.design-color-picker-contrast-settings-menu',trigger:'.design-color-picker-contrast-settings'},
};
const focusSelector='button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])';
const captureOwners=new WeakMap<HTMLElement,object>();
/** One mounted host owns all DOM resources for its current store lease. No
 * native records, source selection lookup or document write exists here. */
export function createPaintEditorDomController({store,root,window:win,document:doc,ports,onView}: {
  store:StoreApi<PaintEditorState>;root:HTMLElement;window:Window;document:Document;ports:PaintEditorHostPorts;
  onView(view:PaintEditorHostView):void;
}) {
  let disposed=false,view=initialView,token:string|null=null,focusSerial=0,frame:number|null=null;
  let definitionToken:string|null=null,definitionParentToken:string|null=null,definitionOrigin:Readonly<{left:number;top:number}>|null=null;
  let definitionFrame:number|null=null,definitionFocusSerial=0,seenDefinitionFocus=0;
  let initialFocus=false,tooltipFrame:number|null=null,tooltipSerial=0;
  let measuredOrigin:Readonly<{left:number;top:number}>|null=null,measuredKey='';
  let tooltip:PaintEditorHostView['tooltip']=null;
  let mainOrigin:Readonly<{left:number;top:number}>|null=null,stopOrigin:Readonly<{left:number;top:number}>|null=null;
  let fileInput:HTMLInputElement|null=null,removeFile=()=>{};
  type FieldOwner={token:string;control:PaintEditorControl};
  let fieldOwner:FieldOwner|null=null,fieldWrite:FieldOwner|null=null;
  let fieldBegin:{token:string;control:PaintEditorControl;before:PaintEditorControl|undefined;claimed:boolean}|null=null;
  let gesture: {
    token:string;stopIndex?:number;pointerId:number;target:HTMLElement;owner:object;
    control:PaintEditorControl|null;rect:PaintRect;startX:number;startY:number;initial:number;started:boolean;
    drag:boolean;origin:PaintEditorPosition;removeLost:()=>void;
  }|null=null;
  const state=()=>store.getState();
  const live=(expected:string)=>!disposed&&state().editorToken===expected&&!!state().snapshot;
  const scope=(expected:string,index?:number)=>live(expected)&&(index===undefined||state().nestedSnapshot?.target.gradientStopIndex===index);
  const rootFor=(index?:number)=>root.querySelector<HTMLElement>(`[data-paint-host-surface="${index===undefined?'main':'stop'}"]`);
  const dialogFor=(index?:number)=>rootFor(index)?.querySelector<HTMLElement>('[data-paint-editor-root]')||null;
  const visible=(element:HTMLElement)=>element.isConnected&&!element.closest('[hidden],[aria-hidden="true"]')&&element.getClientRects().length>0;
  const viewport=()=>({width:win.innerWidth,height:win.innerHeight});
  const finishAccepted=(expected:string,reason:'blur'|'enter'|'escape'='blur')=>{
    if(!live(expected))return false;if(!state().edit)return true;
    const completion=state().finish(reason);return live(expected)&&!!completion?.accepted&&['committed','unchanged'].includes(completion.status);
  };
  function cancelFrame(){if(frame!==null){win.cancelAnimationFrame(frame);frame=null;}}
  function focusLater(expected:string,target:()=>HTMLElement|null,{select=false,closed=false}={}) {
    const serial=++focusSerial,before=doc.activeElement;cancelFrame();
    frame=win.requestAnimationFrame(()=>{
      frame=null;if(!closed)state().publish();
      if(disposed||serial!==focusSerial||(closed?state().editorToken!==null:!live(expected)))return;
      // A new dialog or outside focus owner wins over this deferred restoration.
      if(doc.activeElement!==before&&doc.activeElement!==doc.body&&!root.contains(doc.activeElement))return;
      const element=target();if(!element?.isConnected)return;element.focus({preventScroll:true});
      if(select&&element.tagName==='INPUT')(element as HTMLInputElement).select();
    });
  }
  const definitionLive=(expected:string)=>!disposed&&state().definitionToken===expected&&!!state().definition;
  const definitionDialog=()=>root.querySelector<HTMLElement>('[data-paint-nested-definition]');
  const aliasDialog=()=>root.querySelector<HTMLElement>('[data-paint-nested-alias]');
  function cancelDefinitionFrame(){definitionFocusSerial++;if(definitionFrame!==null){win.cancelAnimationFrame(definitionFrame);definitionFrame=null;}}
  function focusDefinitionLater(expected:string,target:()=>HTMLElement|null,{select=false,closed=false}={}) {
    cancelDefinitionFrame();const serial=definitionFocusSerial,before=doc.activeElement,paintToken=state().editorToken;
    definitionFrame=win.requestAnimationFrame(()=>{
      definitionFrame=null;if(!closed)state().publish();
      if(disposed||serial!==definitionFocusSerial||(closed?state().definitionToken!==null||state().editorToken!==paintToken:!definitionLive(expected)))return;
      if(doc.activeElement!==before&&doc.activeElement!==doc.body&&!root.contains(doc.activeElement))return;
      const element=target();if(!element?.isConnected)return;element.focus({preventScroll:true});
      if(select&&element.tagName==='INPUT')(element as HTMLInputElement).select();
    });
  }
  function definitionFocusTarget(target:PaintDefinitionFocus){
    if(target.kind==='dialog')return definitionDialog();
    const key=nestedControlKey(target.control);
    return [...root.querySelectorAll<HTMLElement>('[data-paint-nested-field]')].find(element=>element.getAttribute('data-paint-nested-field')===key)||null;
  }
  function definitionView(next:PaintEditorState) {
    if(next.definitionToken!==definitionToken){
      cancelDefinitionFrame();definitionToken=next.definitionToken;seenDefinitionFocus=0;
      definitionParentToken=definitionToken?next.editorToken:null;
      const bounds=definitionToken?dialogFor()?.getBoundingClientRect():null;
      definitionOrigin=definitionToken?{left:bounds?bounds.left-304:win.innerWidth-545,top:bounds?.top??223}:null;
    }
    if(!definitionToken||!next.definition)return {definitionToken:null,definition:initialView.definition,alias:emptyPosition};
    const snapshot=next.definition.snapshot,vp=viewport();
    const extraHeight=snapshot.tab==='style'?Math.min(Math.max(0,snapshot.rows.length-1)*32,Math.max(0,vp.height-414)):0;
    const baseTop=clamp(definitionOrigin!.top,12,Math.max(12,vp.height-214));
    const definition={left:clamp(definitionOrigin!.left,12,Math.max(12,vp.width-316)),top:snapshot.tab==='style'?clamp(baseTop,12,Math.max(12,vp.height-402-extraHeight)):baseTop,availableHeight:vp.height-24,extraHeight};
    const alias=clampPaintPosition({left:definition.left-240,top:definition.top},{width:240,height:next.definition.alias?.kind==='custom'?496:427},vp);
    const focus=next.definitionFocus;
    if(focus?.token===definitionToken&&focus.sequence!==seenDefinitionFocus){seenDefinitionFocus=focus.sequence;focusDefinitionLater(definitionToken,()=>definitionFocusTarget(focus.target),{select:focus.target.kind==='field'});}
    return {definitionToken,definition,alias};
  }
  function releaseGesture(cancel=false) {
    const current=gesture;if(!current)return;gesture=null;current.removeLost();
    if(captureOwners.get(current.target)===current.owner){captureOwners.delete(current.target);try{if(current.target.hasPointerCapture(current.pointerId))current.target.releasePointerCapture(current.pointerId);}catch{/* Detached capture owner. */}}
    if(cancel&&current.started&&live(current.token)&&state().edit?.pointerId===current.pointerId)state().finish('pointer-cancel',current.pointerId);
  }
  function refresh(remeasure=false) {
    if(disposed)return;const next=state();
    // Draft/IME updates preserve control identity. Only this controller's
    // accepted preview may replace it (for example, a reordered gradient stop).
    // A terminal null or another begin permanently retires the old lease.
    if(fieldOwner){
      if(next.editorToken!==fieldOwner.token||!next.edit||next.edit.pointerId!==null)fieldOwner=null;
      else if(next.edit.control!==fieldOwner.control){
        if(fieldWrite===fieldOwner)fieldOwner.control=next.edit.control;
        else fieldOwner=null;
      }
    }
    if(fieldBegin&&!fieldBegin.claimed&&next.editorToken===fieldBegin.token&&next.edit?.pointerId===null&&next.edit.control!==fieldBegin.before&&samePaintControl(next.edit.control,fieldBegin.control)){
      fieldBegin.claimed=true;fieldOwner={token:fieldBegin.token,control:next.edit.control};
    }
    const changed=next.editorToken!==token;
    if(changed){releaseGesture(true);removeFile();focusSerial++;cancelFrame();token=next.editorToken;initialFocus=!!token;mainOrigin=null;stopOrigin=null;measuredOrigin=null;measuredKey='';tooltip=null;tooltipSerial++;if(tooltipFrame!==null){win.cancelAnimationFrame(tooltipFrame);tooltipFrame=null;}}
    if(gesture&&(!live(gesture.token)||gesture.started&&state().edit?.pointerId!==gesture.pointerId))releaseGesture();
    const definitionLayout=definitionView(next);
    if(!token||!next.snapshot){view=Object.freeze({...initialView,...definitionLayout});onView(view);return;}
    const vp=viewport(),snapshot=next.snapshot;
    const geometryKey=`${snapshot.metrics.width}:${snapshot.metrics.height}:${vp.width}:${vp.height}`;
    if(remeasure||!measuredOrigin||measuredKey!==geometryKey){measuredOrigin=ports.placement(token,snapshot,vp);measuredKey=geometryKey;}
    const main=clampPaintPosition(mainOrigin||measuredOrigin,snapshot.metrics,vp);
    const stop=clampPaintPosition(stopOrigin||{left:main.left-240,top:main.top+129},{...(next.nestedSnapshot?.metrics||{width:240,height:496}),topInset:16},vp);
    const shader=clampPaintPosition({left:main.left-240,top:main.top},{width:240,height:510},vp);
    const provider=clampPaintPosition({left:main.left-304,top:main.top+Math.min(snapshot.metrics.height,main.availableHeight)-(snapshot.nested.providerViewer?.height||448)},{width:304,height:snapshot.nested.providerViewer?.height||448},vp);
    view=Object.freeze({token,main,stop,shader,provider,tooltip,...definitionLayout});onView(view);
    if(initialFocus){initialFocus=false;if(!definitionToken)focusLater(token,()=>dialogFor());}
  }
  function close(expected:string,restore:boolean,index?:number) {
    if(!scope(expected,index))return;releaseGesture(true);
    if(index!==undefined){if(!finishAccepted(expected))return;state().updateUi({gradientStopColorOpen:null});focusLater(expected,()=>rootFor()?.querySelector<HTMLElement>(`[data-paint-editor-stop="${index}"] .design-color-picker-stop-swatch`)||dialogFor());return;}
    const target=restore?ports.returnFocus(expected):null;state().close();
    if(restore&&state().editorToken===null)focusLater(expected,()=>target,{closed:true});
  }
  function patch(expected:string,patchValue:Partial<PaintEditorUi>,index?:number) {
    if(!scope(expected,index)||!finishAccepted(expected))return false;
    const opening=Object.values(menuPorts).find(port=>patchValue[port.key]===true);
    const closing=Object.values(menuPorts).find(port=>patchValue[port.key]===false&&state().ui[port.key]===true);
    if(Number.isInteger(patchValue.gradientStopColorOpen)&&!state().execute({kind:'gradient-select',stopIndex:patchValue.gradientStopColorOpen!}))return false;
    if(!scope(expected,index))return false;
    const openingStop=Number.isInteger(patchValue.gradientStopColorOpen);
    const patch=opening||openingStop?{...Object.fromEntries(Object.values(menuPorts).map(port=>[port.key,false])),...(openingStop?{contrastOpen:false}:{}),...patchValue}:patchValue;
    const accepted=state().updateUi(patch);
    // Choosing a menu row removes the currently focused button. Keep keyboard
    // ownership in this picker, with the existing lease/outside-focus fences.
    if(accepted&&closing&&!opening&&!openingStop)focusLater(expected,()=>rootFor(index)?.querySelector<HTMLElement>(closing.trigger)||dialogFor(index));
    return accepted;
  }
  function surfaceKey(expected:string,index:number|undefined,event:Pick<KeyboardEvent,'key'|'shiftKey'|'target'>):boolean {
    if(!scope(expected,index))return false;
    if(event.key==='Escape'){
      if(gesture){releaseGesture(true);return true;}
      if(state().edit){if(finishAccepted(expected,'escape'))focusLater(expected,()=>dialogFor(index));return true;}
      const ui=state().ui;
      const closePatch:Partial<PaintEditorUi>|null=ui.shaderUpgradeOpen?{shaderUpgradeOpen:false}:ui.providerStyleViewerId?{providerStyleViewerId:''}:ui.shaderOpen?{shaderOpen:false}:null;
      if(closePatch){patch(expected,closePatch,index);return true;}
      const menu=Object.values(menuPorts).find(port=>ui[port.key]);
      if(menu){patch(expected,{[menu.key]:false},index);focusLater(expected,()=>rootFor(index)?.querySelector<HTMLElement>(menu.trigger)||dialogFor(index));return true;}
      if(ui.contrastDetailsOpen){patch(expected,{contrastDetailsOpen:false},index);return true;}
      if(ui.patternSourcePicking){patch(expected,{patternSourcePicking:false},index);return true;}
      close(expected,true,index);return true;
    }
    if(event.key==='Tab'){
      if(!finishAccepted(expected))return true;
      const target=event.target as HTMLElement|null;
      const dialog=target?.closest<HTMLElement>('[role="dialog"]')||dialogFor(index);if(!dialog)return false;
      const elements=[...dialog.querySelectorAll<HTMLElement>(focusSelector)].filter(visible);if(!elements.length){dialog.focus({preventScroll:true});return true;}
      const current=elements.indexOf(doc.activeElement as HTMLElement),next=(current+(event.shiftKey?-1:1)+elements.length)%elements.length;
      elements[current<0?(event.shiftKey?elements.length-1:0):next]?.focus({preventScroll:true});return true;
    }
    return event.key==='Enter'&&(event.target as HTMLElement)?.matches?.('[data-paint-editor-root]')===true;
  }
  function pointerMove(event:PointerEvent) {
    const g=gesture;if(!g||event.pointerId!==g.pointerId)return;
    if(!scope(g.token,g.stopIndex)){releaseGesture(true);return;}
    if(g.drag){const position=clampPaintPosition({left:g.origin.left+event.clientX-g.startX,top:g.origin.top+event.clientY-g.startY},{width:g.rect.width,height:g.rect.height},viewport());if(g.stopIndex===undefined)mainOrigin=position;else stopOrigin=position;refresh();event.preventDefault();return;}
    if(!g.control)return;
    if(!g.started){if(Math.abs(event.clientX-g.startX)<2)return;if(!state().begin(g.control,g.pointerId)||!scope(g.token,g.stopIndex)){releaseGesture(true);return;}g.started=true;}
    const snapshot=g.stopIndex===undefined?state().snapshot:state().nestedSnapshot;if(!snapshot)return;
    const value=paintPointerValue(g.control,g.rect,event,snapshot,{x:g.startX,value:g.initial});
    if(value!==null)state().previewPointer(g.pointerId,value);event.preventDefault();
  }
  function pointerEnd(event:PointerEvent) {
    const g=gesture;if(!g||event.pointerId!==g.pointerId)return;
    if(event.type!=='pointercancel'&&g.started&&g.control?.kind==='media-adjustment')pointerMove(event);
    const reason=event.type==='pointercancel'?'pointer-cancel':'pointer-up';
    releaseGesture();if(g.started&&live(g.token)&&state().edit?.pointerId===g.pointerId)state().finish(reason,g.pointerId);
  }
  function acquire(expected:string,index:number|undefined,event:Parameters<PaintEditorCallbacks['pointer']>[1],control:PaintEditorControl|null,drag=false):boolean {
    if(event.button!==0||!scope(expected,index))return false;releaseGesture(true);
    const target=event.currentTarget;let rect=target.getBoundingClientRect();
    if(control?.kind==='gradient-stop')rect=target.closest('.design-color-picker-gradient-preview')?.getBoundingClientRect()||rect;
    if(drag)rect=dialogFor(index)?.getBoundingClientRect()||rect;
    if(rect.width<=0)return false;
    const pending=control?.kind==='gradient-stop'||control?.kind==='gradient-field';
    if(control?.kind==='gradient-stop'&&!state().execute({kind:'gradient-select',stopIndex:control.stopIndex,...(index===undefined?{}:{gradientStopIndex:index})}))return false;
    if(!drag&&!pending&&control&&!state().begin(control,event.pointerId))return false;
    if(!scope(expected,index))return false;
    const snapshot=index===undefined?state().snapshot:state().nestedSnapshot;
    const stop=control&&'stopIndex'in control?snapshot?.gradient?.stops.find(s=>s.index===control.stopIndex):null;
    const initial=control?.kind==='gradient-field'?(control.field==='position'?Number.parseFloat(stop?.positionLabel||String(Math.round((stop?.position||0)*100))):Number.parseFloat(stop?.opacityLabel||String(Math.round((stop?.opacity||0)*100)))):0;
    const owner={},lost=()=>{if(gesture?.owner===owner)releaseGesture(true);};
    gesture={token:expected,stopIndex:index,pointerId:event.pointerId,target,owner,control,rect,startX:event.clientX,startY:event.clientY,initial,started:!drag&&!pending,drag,origin:index===undefined?view.main:view.stop,removeLost:()=>target.removeEventListener('lostpointercapture',lost)};
    captureOwners.set(target,owner);target.addEventListener('lostpointercapture',lost);try{target.setPointerCapture(event.pointerId);}catch{/* Window listeners still own the gesture. */}
    if(!drag&&!pending&&control&&snapshot){const value=paintPointerValue(control,rect,event,snapshot);if(value!==null)state().previewPointer(event.pointerId,value);}
    return true;
  }
  function beginField(expected:string,control:PaintEditorControl){
    const attempt={token:expected,control,before:state().edit?.control,claimed:false};fieldBegin=attempt;
    try{state().begin(control);}finally{if(fieldBegin===attempt)fieldBegin=null;}
  }
  function writeField(run:()=>unknown){
    const owner=fieldOwner;if(!owner)return;fieldWrite=owner;
    try{run();}finally{if(fieldWrite===owner)fieldWrite=null;}
  }
  function openFile(expected:string,index:number|undefined,media:'image'|'video') {
    if(!scope(expected,index)||!finishAccepted(expected))return;removeFile();
    const input=doc.createElement('input');fileInput=input;input.type='file';input.accept=media==='image'?'image/*':'video/*';input.hidden=true;
    const cleanup=()=>{input.removeEventListener('change',change);input.removeEventListener('cancel',cleanup);input.remove();if(fileInput===input)fileInput=null;};
    const change=()=>{const file=input.files?.[0];cleanup();if(file&&scope(expected,index))void state().request({kind:'media-file',file,media,...(index===undefined?{}:{gradientStopIndex:index})});};
    removeFile=cleanup;input.addEventListener('change',change);input.addEventListener('cancel',cleanup);root.append(input);input.click();
  }
  function callbacks(expected:string,index?:number):PaintEditorCallbacks {
    const attach=<T extends object>(value:T)=>index===undefined?value:{...value,gradientStopIndex:index};
    const scoped=()=>scope(expected,index);
    return {
      command(command,anchor){
        if(!scoped())return;
        const terminalLibrary=index===undefined&&command.kind==='library-selection'&&state().snapshot?.target.collection==='designPencilStrokes';
        if(!state().execute(attach(command),anchor))return;
        if(terminalLibrary&&state().editorToken===null){
          focusLater(expected,()=>ports.returnFocus(expected),{closed:true});return;
        }
        if(!scoped())return;
        const closeMenu=command.kind==='blend'?{blendMenuOpen:false}:command.kind==='paint-type'?{gradientTypeMenuOpen:false}:command.kind==='media-mode'?{mediaScaleMenuOpen:false}:null;
        if(closeMenu)state().updateUi(closeMenu);
      },
      request(request){if(scoped())void state().request(attach(request));},
      updateUi(value){patch(expected,value,index);},
      selectTab(tab){if(!scoped())return;if(index===undefined)state().selectTab(tab);else state().execute({kind:'select-tab',tab,gradientStopIndex:index});},
      close(){close(expected,true,index);},
      key(event){return surfaceKey(expected,index,event as unknown as KeyboardEvent);},
      gradientStrip(event){if(event.button!==0||!scoped())return false;const rect=event.currentTarget.getBoundingClientRect();return rect.width>0&&state().execute(attach({kind:'gradient-add',position:clamp((event.clientX-rect.left)/rect.width,0,1)} as const));},
      field(relative,event){
        const control=attach(relative);if(!scoped())return false;
        const matches=()=>!!fieldOwner&&fieldOwner.token===expected&&state().edit?.control===fieldOwner.control&&samePaintControl(fieldOwner.control,control);
        if(event.kind==='focus'){if(state().edit?.pointerId!==null&&state().edit)return false;if(!matches())beginField(expected,control);return;}
        if(event.kind==='blur'){if(matches()&&state().edit?.pointerId===null)state().finish('blur');return;}
        if(event.kind==='input'){if(matches()&&state().edit?.pointerId===null)writeField(()=>state().setDraft(event.value,event.composing));return;}
        if(event.kind==='composition-start'){if(matches())writeField(()=>state().setComposing(true));return;}
        if(event.kind==='composition-end'){if(matches())writeField(()=>{state().setComposing(false);state().setDraft(event.value);});return;}
        if(event.kind!=='key')return;
        const key=event.event;if(!matches())return false;
        if(control.kind==='field'&&control.field==='opacity'){
          const next=paintOpacityArrow(state().edit!.draft,key.key,key);if(next!==null){writeField(()=>state().setDraft(next));key.currentTarget.select();return true;}
        }
        if(key.key==='Enter'||key.key==='Escape'){
          const ok=finishAccepted(expected,key.key==='Enter'?'enter':'escape');if(ok)focusLater(expected,()=>dialogFor(index));return true;
        }
        return key.key==='Tab'?surfaceKey(expected,index,key as unknown as KeyboardEvent):false;
      },
      pointer(control,event){return acquire(expected,index,event,attach(control));},
      sliderKey(relative,event){
        if(!scoped()||event.ctrlKey||event.metaKey)return false;
        if(['Escape','Tab'].includes(event.key))return surfaceKey(expected,index,event as unknown as KeyboardEvent);
        if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return false;
        const control=attach(relative),snapshot=index===undefined?state().snapshot:state().nestedSnapshot;if(!snapshot)return false;
        let min=0,max=100,current=0,step=event.shiftKey?10:1;
        if(control.kind==='hue'){max=359;current=snapshot.color.hue.value;}
        else if(control.kind==='alpha')current=snapshot.color.alpha.value;
        else if(control.kind==='media-adjustment'){const field=snapshot.media?.adjustments.find(f=>f.key===control.field);if(!field)return false;({min,max}=field);current=field.value;step=field.step*(event.shiftKey?10:1);}
        else return false;
        const value=event.key==='Home'?min:event.key==='End'?max:clamp(current+(event.key==='ArrowLeft'||event.key==='ArrowDown'?-step:step),min,max);
        // One ordinary native interaction owns a keyboard step and its history.
        if(!state().begin(control,-1)||!scoped())return true;
        state().previewPointer(-1,control.kind==='hue'?value/359:control.kind==='alpha'?value/100:value);
        if(scoped()&&state().edit?.pointerId===-1)state().finish('pointer-up',-1);return true;
      },
      menuKey(menu,event){
        if(!scoped())return false;const port=menuPorts[menu],surface=rootFor(index);if(!surface)return false;
        if(event.key==='Escape'){
          if(!state().ui[port.key])return surfaceKey(expected,index,event as unknown as KeyboardEvent);
          patch(expected,{[port.key]:false},index);focusLater(expected,()=>surface.querySelector<HTMLElement>(port.trigger)||dialogFor(index));return true;
        }
        if(event.key==='Tab')return surfaceKey(expected,index,event as unknown as KeyboardEvent);
        if(!['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(event.key))return false;
        const panel=surface.querySelector<HTMLElement>(port.selector),target=event.target as HTMLElement;
        if(!panel||panel.hidden||!panel.contains(target)){
          if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return false;
          if(!patch(expected,{[port.key]:true},index))return true;
          focusLater(expected,()=>{const options=[...surface.querySelectorAll<HTMLElement>(`${port.selector} button:not([disabled])`)];return event.key==='ArrowUp'||event.key==='End'?options.at(-1)||null:options.find(o=>o.getAttribute('aria-selected')==='true'||o.getAttribute('aria-checked')==='true')||options[0]||null;});return true;
        }
        const options=[...panel.querySelectorAll<HTMLElement>('button:not([disabled])')].filter(visible);if(!options.length)return false;
        const active=options.indexOf(doc.activeElement as HTMLElement);
        if(event.key==='Enter'||event.key===' '){if(active>=0)options[active]?.click();return active>=0;}
        const next=event.key==='Home'?0:event.key==='End'?options.length-1:clamp(active+(event.key==='ArrowUp'?-1:1),0,options.length-1);
        options.forEach((option,i)=>{option.tabIndex=i===next?0:-1;});options[next]?.focus({preventScroll:true});options[next]?.scrollIntoView({block:'nearest'});return true;
      },
      drag(event){return acquire(expected,index,event,null,true);},
      description(id,phase,event){
        if(!scoped())return;if(phase==='leave'){if(tooltip?.styleId!==id)return;tooltip=null;tooltipSerial++;if(tooltipFrame!==null){win.cancelAnimationFrame(tooltipFrame);tooltipFrame=null;}refresh();return;}
        const row=event.currentTarget,serial=++tooltipSerial;tooltip={styleId:id,left:8,top:8};refresh();
        if(tooltipFrame!==null)win.cancelAnimationFrame(tooltipFrame);
        tooltipFrame=win.requestAnimationFrame(()=>{tooltipFrame=null;if(!scoped()||serial!==tooltipSerial||!row.isConnected)return;
          const tip=[...row.querySelectorAll<HTMLElement>('[data-paint-editor-description-tooltip]')].find(node=>node.getAttribute('data-paint-editor-description-tooltip')===id);if(!tip)return;
          const rect=row.getBoundingClientRect(),size=tip.getBoundingClientRect(),left=rect.left-size.width-8;
          tooltip={styleId:id,left:clamp(left<8?rect.right+8:left,8,Math.max(8,win.innerWidth-size.width-8)),top:clamp(rect.top+(rect.height-size.height)/2,8,Math.max(8,win.innerHeight-size.height-8))};refresh();
        });
      },
      surface(action){if(!scoped())return;if(action==='create-definition'){if(finishAccepted(expected))ports.surface?.(action,Object.freeze({editorToken:expected,...(index===undefined?{}:{gradientStopIndex:index})}));}else openFile(expected,index,action==='upload-image'?'image':'video');},
    };
  }
  function cycleFocus(dialog:HTMLElement|null,event:Pick<KeyboardEvent,'shiftKey'>){
    if(!dialog)return false;const elements=[...dialog.querySelectorAll<HTMLElement>(focusSelector)].filter(visible);
    if(!elements.length){dialog.focus({preventScroll:true});return true;}
    const index=elements.indexOf(doc.activeElement as HTMLElement),next=index<0?(event.shiftKey?elements.length-1:0):(index+(event.shiftKey?-1:1)+elements.length)%elements.length;
    elements[next]?.focus({preventScroll:true});return true;
  }
  function definitionCommand(expected:string,command:PaintNestedCommand){
    if(!definitionLive(expected))return false;
    const parent=definitionParentToken,restore=parent?ports.returnFocus(parent):null;
    const result=state().definitionCommand(expected,command);
    if(result.accepted&&result.closed&&state().definitionToken===null)focusDefinitionLater(expected,()=>state().editorToken===parent?dialogFor()||restore:restore,{closed:true});
    else if(result.accepted&&definitionLive(expected)&&command.kind==='alias-close')focusDefinitionLater(expected,definitionDialog);
    return result.accepted;
  }
  function definitionCallbacks(expected:string):PaintNestedCallbacks {
    const current=()=>definitionLive(expected);
    const key:PaintNestedCallbacks['key']=(surface,event)=>{
      if(!current())return false;
      if(event.key==='Escape'){
        if(surface==='alias')definitionCommand(expected,{kind:'alias-close'});
        else if(state().definition?.snapshot.collectionMenuOpen)definitionCommand(expected,{kind:'definition-collection-toggle'});
        else definitionCommand(expected,{kind:'definition-close'});
        return true;
      }
      if(event.key==='Tab')return cycleFocus(surface==='alias'?aliasDialog():definitionDialog(),event);
      return event.key==='Enter';
    };
    return {command(command){definitionCommand(expected,command);},key,
      field(control,event){
        if(!current())return false;
        if(event.kind==='input'||event.kind==='composition-start'||event.kind==='composition-end')return state().definitionInput(expected,control,event.value,event.kind==='composition-start'||event.kind==='input'&&event.composing).accepted;
        if(event.kind==='key'){
          if(event.event.key==='Tab'||control.kind==='alias-search'&&event.event.key==='Escape')return key(control.kind==='alias-search'?'alias':'definition',event.event);
          const parent=definitionParentToken;const result=state().definitionFieldKey(expected,control,{key:event.event.key,shiftKey:event.event.shiftKey,isComposing:event.event.nativeEvent.isComposing});
          if(result.accepted&&result.closed&&state().definitionToken===null){focusDefinitionLater(expected,()=>parent&&state().editorToken===parent?dialogFor():parent?ports.returnFocus(parent):null,{closed:true});}
          return result.handled===true;
        }
      },
      menuKey(menu,event){
        if(!current())return false;const alias=menu==='alias-source',surface=alias?'alias':'definition';
        if(event.key==='Tab')return key(surface,event);
        if(event.key==='Escape'){
          const dto=state().definition?.alias,opened=alias?dto?.kind==='libraries'&&dto.sourceMenuOpen:state().definition?.snapshot.collectionMenuOpen;
          if(!opened)return key(surface,event);
          definitionCommand(expected,{kind:alias?'alias-source-toggle':'definition-collection-toggle'});focusDefinitionLater(expected,()=>alias?aliasDialog()?.querySelector('[role="combobox"]')||null:definitionDialog()?.querySelector('[role="combobox"]')||null);return true;
        }
        if(!['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(event.key))return false;
        const dialog=alias?aliasDialog():definitionDialog();if(!dialog)return false;
        const selector=alias?'.design-color-picker-library-menu':'.design-style-variable-create-collection-menu',panel=dialog.querySelector<HTMLElement>(selector);
        if(!panel||!panel.contains(event.target as Node)){
          if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return false;
          const aliasSnapshot=state().definition?.alias;const opened=alias?aliasSnapshot?.kind==='libraries'&&aliasSnapshot.sourceMenuOpen:state().definition?.snapshot.collectionMenuOpen;
          if(!opened&&!definitionCommand(expected,{kind:alias?'alias-source-toggle':'definition-collection-toggle'}))return true;
          focusDefinitionLater(expected,()=>{const options=[...dialog.querySelectorAll<HTMLElement>(`${selector} button:not([disabled])`)];return event.key==='ArrowUp'||event.key==='End'?options.at(-1)||null:options.find(option=>option.getAttribute('aria-selected')==='true')||options[0]||null;});return true;
        }
        const options=[...panel.querySelectorAll<HTMLElement>('button:not([disabled])')].filter(visible),active=options.indexOf(doc.activeElement as HTMLElement);if(!options.length)return false;
        if(event.key==='Enter'||event.key===' '){if(active>=0)options[active]?.click();return active>=0;}
        const next=event.key==='Home'?0:event.key==='End'?options.length-1:clamp(active+(event.key==='ArrowUp'?-1:1),0,options.length-1);
        options[next]?.focus({preventScroll:true});return true;
      },
    };
  }
  function outside(event:PointerEvent){focusSerial++;cancelFrame();cancelDefinitionFrame();if(definitionToken){if(!event.composedPath().includes(root))state().closeDefinition();return;}if(!token||!state().snapshot||gesture)return;const trigger=ports.returnFocus(token);if(trigger&&event.composedPath().includes(trigger))return;if(!event.composedPath().includes(root))close(token,false);}
  function captureKey(event:KeyboardEvent){if(!token||event.isComposing||!root.contains(event.target as Node)||(event.target as Element).closest('[data-paint-host-surface="definition"]'))return;
    // Read-only fields intentionally have no edit callback, but their dialog
    // still owns dismissal. An active pointer lease also owns global Escape.
    if(event.key==='Escape'&&(gesture||(event.target as HTMLInputElement).readOnly===true)){if(surfaceKey(token,(event.target as Element).closest('[data-paint-host-surface="stop"]')?state().nestedSnapshot?.target.gradientStopIndex??undefined:undefined,event)){event.preventDefault();event.stopImmediatePropagation();}}
  }
  function blur(){releaseGesture(true);tooltip=null;refresh();}
  function resize(){releaseGesture(true);refresh(true);}
  function scroll(event:Event){if(!event.composedPath().includes(root)){tooltip=null;tooltipSerial++;refresh(true);}}
  win.addEventListener('pointermove',pointerMove,{passive:false});win.addEventListener('pointerup',pointerEnd);win.addEventListener('pointercancel',pointerEnd);win.addEventListener('blur',blur);win.addEventListener('resize',resize);
  doc.addEventListener('pointerdown',outside,true);doc.addEventListener('keydown',captureKey,true);doc.addEventListener('scroll',scroll,true);
  const unsubscribe=store.subscribe(()=>refresh());refresh();
  return {callbacks,definitionCallbacks,refresh,getView:()=>view,dispose(){if(disposed)return;releaseGesture(true);
    const owned=fieldOwner;fieldOwner=null;
    if(owned&&live(owned.token)&&state().edit?.pointerId===null&&state().edit?.control===owned.control)state().finish('cancel');
    removeFile();disposed=true;unsubscribe();cancelFrame();cancelDefinitionFrame();if(tooltipFrame!==null)win.cancelAnimationFrame(tooltipFrame);tooltipSerial++;focusSerial++;
    win.removeEventListener('pointermove',pointerMove);win.removeEventListener('pointerup',pointerEnd);win.removeEventListener('pointercancel',pointerEnd);win.removeEventListener('blur',blur);win.removeEventListener('resize',resize);
    doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('keydown',captureKey,true);doc.removeEventListener('scroll',scroll,true);
  }};
}
export type PaintEditorDomController=ReturnType<typeof createPaintEditorDomController>;
