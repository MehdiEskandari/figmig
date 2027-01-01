import {createStore} from 'zustand/vanilla';
import {inspectorResizeKeyValue,inspectorTabAllowed,inspectorUiPatchValid,inspectorUiValue,inspectorWidth,nextInspectorTab,sameInspectorFrameScope} from './policy';
import type {InspectorFrameCommandContext,InspectorFrameContext,InspectorFrameEngine,InspectorFrameFocus,InspectorFrameLayout,InspectorFrameResize,InspectorFrameSnapshot,InspectorTab,InspectorUi,InspectorUiPatch} from './types';
export interface InspectorFrameState {
 ready:boolean;scope:InspectorFrameContext|null;ui:InspectorUi;frame:InspectorFrameSnapshot|null;layout:InspectorFrameLayout|null;resize:InspectorFrameResize|null;focus:InspectorFrameFocus|null;
 connect(engine:InspectorFrameEngine):void;disconnect():void;publish():void;publishLayout():void;
 readUi():InspectorUi;changeUi(patch:InspectorUiPatch,options?:{notify?:boolean}):boolean;
 activateTab(tab:InspectorTab,focus?:boolean):boolean;navigateTab(current:string,key:string):boolean;
 beginResize(pointerId:number,clientX:number):boolean;moveResize(pointerId:number,clientX:number):boolean;finishResize(pointerId?:number,cancel?:boolean):boolean;resizeByKey(key:string,step?:number):boolean;
 cancelInteractions():void;scrolled():void;canApplyFocus(sequence:number):boolean;consumeFocus(sequence:number):void;
}
export function createInspectorFrameStore({focusEnvironment=()=>({activeElement:typeof document==='undefined'?null:document.activeElement,body:typeof document==='undefined'?null:document.body})}:{focusEnvironment?:()=>{activeElement:Element|null;body:Element|null}}={}) {
 let engine:InspectorFrameEngine|null=null,epoch=0,sequence=0,revision=0,frameReadTicket=0,layoutReadTicket=0,frameKey='',layoutKey='',uiScopeKey='',initialized=false,routePreparing=false,routeSequence=0;
 return createStore<InspectorFrameState>()((set,get)=>{
  function retire(scope:InspectorFrameContext|null){epoch++;frameReadTicket++;layoutReadTicket++;frameKey='';layoutKey='';set({scope,frame:null,layout:null,resize:null,focus:null});}
  function resetUi(){set({ui:inspectorUiValue({},++revision)});}
  function current():InspectorFrameContext|null {
   const owner=engine;if(!owner)return null;
   const value=owner.context();if(engine!==owner)return null;
   if(!value.available){if(get().scope){retire(null);resetUi();uiScopeKey='';}return null;}
   const scope=Object.freeze({scopeKey:value.scopeKey,pageId:value.pageId,available:true,prototype:value.prototype===true,frameAvailable:value.frameAvailable===true&&value.prototype!==true});
   if(!get().scope||!sameInspectorFrameScope(get().scope!,scope)||get().scope!.frameAvailable!==scope.frameAvailable)retire(scope);
   if(initialized&&uiScopeKey!==scope.scopeKey){resetUi();uiScopeKey=scope.scopeKey;}
   if(!initialized){
    initialized=true;uiScopeKey=scope.scopeKey;const ticket=epoch,previous=get().ui,initial=owner.initialUi();
    if(engine!==owner||epoch!==ticket)return null;
    const after=owner.context();if(engine!==owner||!after.available||!sameInspectorFrameScope(scope,after)){current();return null;}
    if(get().ui===previous)set({ui:inspectorUiValue(initial,++revision)});
   }
   return get().scope;
  }
  function context(owner:InspectorFrameEngine,scope:InspectorFrameContext,frameOnly=false):InspectorFrameCommandContext {
   const generation=epoch,uiRevision=get().ui.revision;
   return {...scope,uiRevision,isCurrent(){
    if(engine!==owner||generation!==epoch||get().ui.revision!==uiRevision)return false;
    const next=owner.context();
    return engine===owner&&generation===epoch&&get().ui.revision===uiRevision&&next.available&&sameInspectorFrameScope(scope,next)&&(!frameOnly||next.frameAvailable&&!next.prototype);
   }};
  }
  function still(owner:InspectorFrameEngine,scope:InspectorFrameContext){
   if(engine!==owner)return false;const next=owner.context();if(engine!==owner)return false;
   if(!next.available||!sameInspectorFrameScope(scope,next)||(next.frameAvailable===true&&next.prototype!==true)!==scope.frameAvailable){current();return false;}return true;
  }
  function publishLayout(){
   const owner=engine,scope=current();if(!owner||!scope?.frameAvailable)return;
   const ticket=++layoutReadTicket,ui=get().ui,value=owner.readLayout();if(!still(owner,scope)||layoutReadTicket!==ticket||get().ui!==ui)return;
   const key=JSON.stringify(value);if(key!==layoutKey){layoutKey=key;set({layout:Object.freeze({...value})});}
   if(get().resize&&!value.canResize)get().finishResize(undefined,true);
  }
  function publish(){
   const owner=engine,scope=current();if(!owner||!scope?.frameAvailable)return;
   const ui=get().ui,ticket=++frameReadTicket,value=owner.readFrame(ui);
   if(!still(owner,scope)||frameReadTicket!==ticket)return;
   if(get().ui!==ui){if(frameReadTicket===ticket){frameKey='';set({frame:null});}return;}
   const key=JSON.stringify(value);if(key!==frameKey){frameKey=key;set({frame:Object.freeze({...value})});}
   publishLayout();if(get().resize&&value.minimized)get().finishResize(undefined,true);
  }
  return {ready:false,scope:null,ui:inspectorUiValue({},0),frame:null,layout:null,resize:null,focus:null,
   connect(owner){get().finishResize(undefined,true);engine=owner;initialized=false;uiScopeKey='';retire(null);resetUi();set({ready:true});publish();},
   disconnect(){get().finishResize(undefined,true);engine=null;initialized=false;uiScopeKey='';retire(null);resetUi();set({ready:false});},publish,publishLayout,
   readUi(){current();return get().ui;},
   changeUi(patch,{notify=true}={}){
    if(!inspectorUiPatchValid(patch))return false;
    const routeTicket=++routeSequence;if(routePreparing)return false;
    const owner=engine,scope=current();if(!owner||!scope)return false;
    const previous=get().ui,tab=patch.tab??previous.tab,devTab=patch.devTab??previous.devTab;
    if(tab===previous.tab&&devTab===previous.devTab)return false;
    get().finishResize(undefined,true);
    if(!still(owner,scope)||get().ui!==previous)return false;
    const next=inspectorUiValue({tab,devTab},revision+1);
    // The outgoing section must still observe its old route while rolling back.
    // Both public UI intents and silent native ingresses cross this boundary.
    const beforeContext=context(owner,scope);
    let accepted=true;
    if(owner.beforeRouteChanged){
     routePreparing=true;
     try{accepted=owner.beforeRouteChanged(previous,next,beforeContext)!==false;}
     finally{routePreparing=false;}
    }
    if(!accepted||routeTicket!==routeSequence||!beforeContext.isCurrent()||!still(owner,scope)||get().ui!==previous)return false;
    revision++;set({ui:next,focus:null});
    if(notify){const command=context(owner,scope);try{if(command.isCurrent())owner.routeChanged(previous,next,command);}finally{if(command.isCurrent()&&scope.frameAvailable)publish();}}
    return true;
   },
   activateTab(tab,requestFocus=false){
    publish();const owner=engine,scope=get().scope,frame=get().frame;
    if(!owner||!scope?.frameAvailable||!frame||!inspectorTabAllowed(frame,tab))return false;
    const origin=focusEnvironment().activeElement;
    get().changeUi(tab==='dev-inspect'||tab==='dev-plugins'?{devTab:tab==='dev-plugins'?'plugins':'inspect'}:{tab});
    if(!still(owner,scope)||get().frame?.route!==tab)return false;
    if(requestFocus)set({focus:Object.freeze({sequence:++sequence,tab,scope,origin})});return true;
   },
   navigateTab(tab,key){publish();const frame=get().frame;if(!frame)return false;const next=nextInspectorTab(frame,tab,key);return next?get().activateTab(next,true):false;},
   beginResize(pointerId,clientX){publish();const scope=get().scope,layout=get().layout;if(!scope?.frameAvailable||!layout?.canResize||get().frame?.minimized||!Number.isFinite(clientX)||!Number.isFinite(pointerId))return false;if(get().resize)return false;set({resize:Object.freeze({pointerId,startX:clientX,startValue:layout.value,scope}),focus:null});return true;},
   moveResize(pointerId,clientX){
    const owner=engine,scope=current(),gesture=get().resize;if(!owner||!scope?.frameAvailable||!gesture||gesture.pointerId!==pointerId||!Number.isFinite(clientX))return false;
    publishLayout();const layout=get().layout;if(!get().resize||!layout?.canResize||!sameInspectorFrameScope(gesture.scope,scope))return false;
    const command=context(owner,scope,true);if(!command.isCurrent())return false;
    const accepted=owner.resize(inspectorWidth(gesture.startValue+gesture.startX-clientX,layout),'preview',command)!==false;if(command.isCurrent())publishLayout();return accepted;
   },
   finishResize(pointerId,cancel=false){
    const owner=engine,scope=current(),gesture=get().resize,layout=get().layout;if(!owner||!scope?.frameAvailable||!gesture||!layout||(pointerId!==undefined&&gesture.pointerId!==pointerId))return false;
    set({resize:null});if(!sameInspectorFrameScope(scope,gesture.scope))return false;
    const command=context(owner,scope,true);if(!command.isCurrent())return false;
    const result=owner.resize(inspectorWidth(cancel?gesture.startValue:layout.value,layout),cancel?'cancel':'commit',command);if(command.isCurrent())publishLayout();return result!==false;
   },
   resizeByKey(key,step=10){
    publishLayout();const owner=engine,scope=get().scope,layout=get().layout;if(!owner||!scope?.frameAvailable||!layout?.canResize||get().frame?.minimized||get().resize)return false;
    const value=inspectorResizeKeyValue(key,layout,step);if(value===null)return false;
    const command=context(owner,scope,true);if(!command.isCurrent())return false;const result=owner.resize(value,'commit',command);if(command.isCurrent())publishLayout();return result!==false;
   },
   cancelInteractions(){get().finishResize(undefined,true);set({focus:null});},
   scrolled(){const owner=engine,scope=current();if(!owner||!scope?.frameAvailable||!get().frame||get().frame!.historyOpen)return;const command=context(owner,scope,true);if(command.isCurrent())owner.scrolled(command);},
   canApplyFocus(ticket){const value=get().focus,scope=current(),frame=get().frame;if(!value||get().focus?.sequence!==ticket||!scope?.frameAvailable||!frame||!sameInspectorFrameScope(value.scope,scope)||!inspectorTabAllowed(frame,value.tab))return false;const env=focusEnvironment();return !env.activeElement||env.activeElement===env.body||env.activeElement===value.origin;},
   consumeFocus(ticket){if(get().focus?.sequence===ticket)set({focus:null});},
  };
 });
}
export const inspectorFrameStore=createInspectorFrameStore();
