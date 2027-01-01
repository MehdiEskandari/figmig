import {createStore} from 'zustand/vanilla';
import type {HeaderButton,HeaderControl,HeaderMenu,HeaderMenuLayout,SelectionHeaderCommand,SelectionHeaderContext,SelectionHeaderEngine,SelectionHeaderSnapshot} from './types';
export type {SelectionHeaderEngine} from './types';
const emptyContext:SelectionHeaderContext=Object.freeze({scopeKey:'',pageId:'',selectionKey:'',available:false,editable:false,headerActive:false,maskActive:false});
const copyContext=(value:SelectionHeaderContext):SelectionHeaderContext=>Object.freeze({scopeKey:value.scopeKey,pageId:value.pageId,selectionKey:value.selectionKey,available:value.available,editable:value.editable,headerActive:value.headerActive,maskActive:value.maskActive});
export const sameHeaderContext=(a:SelectionHeaderContext,b:SelectionHeaderContext)=>a.scopeKey===b.scopeKey&&a.pageId===b.pageId&&a.selectionKey===b.selectionKey&&a.available===b.available&&a.editable===b.editable&&a.headerActive===b.headerActive&&a.maskActive===b.maskActive;
function copyCommand(command:SelectionHeaderCommand):SelectionHeaderCommand {
  switch(command.kind){
    case 'action':return Object.freeze({kind:command.kind,action:command.action});
    case 'menu':return Object.freeze({kind:command.kind,menu:command.menu});
    case 'boolean':return Object.freeze({kind:command.kind,operation:command.operation,...(command.set===undefined?{}:{set:command.set})});
    case 'mask-type':return Object.freeze({kind:command.kind,value:command.value});
    case 'flatten':case 'boolean-release':return Object.freeze({kind:command.kind});
  }
}
function copyControl(value:HeaderButton):HeaderButton;
function copyControl(value:HeaderControl):HeaderControl;
function copyControl(value:HeaderControl):HeaderControl {
  if(value.kind==='group')return Object.freeze({kind:'group',key:value.key,className:value.className,label:value.label,children:Object.freeze(value.children.map(copyControl))});
  return Object.freeze({kind:'button',key:value.key,icon:value.icon,label:value.label,title:value.title,className:value.className,enabled:value.enabled,
    ...(value.command?{command:copyCommand(value.command)}:{}),...(value.menu?{menu:value.menu}:{}),
    ...(value.checked===undefined?{}:{checked:value.checked}),...(value.pressed===undefined?{}:{pressed:value.pressed}),
    ...(value.expanded===undefined?{}:{expanded:value.expanded}),...(value.popup?{popup:value.popup}:{}),
    ...(value.showLabel===undefined?{}:{showLabel:value.showLabel}),...(value.testId?{testId:value.testId}:{}),...(value.id?{id:value.id}:{}),...(value.role?{role:value.role}:{}),...(value.mixed===undefined?{}:{mixed:value.mixed}),...(value.value===undefined?{}:{value:value.value})});
}
function copySnapshot(value:SelectionHeaderSnapshot):SelectionHeaderSnapshot {
  const h=value.header;
  return Object.freeze({header:h?Object.freeze({section:h.section,className:h.className,rowClass:h.rowClass,title:h.title,titleClass:h.titleClass,headingClass:h.headingClass,
    controls:Object.freeze(h.controls.map(copyControl)),...(h.titleMenu?{titleMenu:copyControl(h.titleMenu)}:{}),
    ...(h.subtitle?{subtitle:h.subtitle}:{}),...(h.hint?{hint:h.hint}:{}),...(h.primitiveType?{primitiveType:h.primitiveType}:{}),...(h.mixed?{mixed:h.mixed}:{}),...(h.titleHeading===undefined?{}:{titleHeading:h.titleHeading}),
    ...(h.maskRow?{maskRow:copyControl(h.maskRow)}:{}),
    ...(h.variable?{variable:Object.freeze({name:h.variable.name,open:copyControl(h.variable.open),detach:copyControl(h.variable.detach)})}:{}),
    ...(h.generic?{generic:Object.freeze({icon:h.generic.icon,label:h.generic.label,caption:h.generic.caption,readySupported:h.generic.readySupported})}:{})}):null,
    mask:value.mask?Object.freeze({value:value.mask.value,label:value.mask.label,options:Object.freeze(value.mask.options.map(option=>Object.freeze({value:option.value,label:option.label})))}):null,
    boolean:value.boolean?Object.freeze({value:value.boolean.value,label:value.boolean.label,children:value.boolean.children,initialOpen:value.boolean.initialOpen,bodyId:value.boolean.bodyId,options:Object.freeze(value.boolean.options.map(option=>Object.freeze({value:option.value,label:option.label})))}):null});
}
interface MenuState {readonly kind:HeaderMenu;readonly layout:HeaderMenuLayout;readonly index:number;readonly sequence:number;readonly origin:HTMLElement}
export interface SelectionHeaderState {
  ready:boolean;context:SelectionHeaderContext;snapshot:SelectionHeaderSnapshot|null;version:number;pending:boolean;menu:MenuState|null;booleanOpen:boolean;
  connect(engine:SelectionHeaderEngine):void;disconnect():void;publish():void;cancel():void;
  openMenu(kind:HeaderMenu,anchor:HTMLElement,version:number):boolean;closeMenu(focusCanvas?:boolean):void;roving(index:number):void;
  toggleBoolean():void;
  menuCurrent(sequence:number):boolean;
  run(command:SelectionHeaderCommand,version:number,anchor?:HTMLElement):Promise<boolean>;
}
export function createSelectionHeaderStore() {
  let engine:SelectionHeaderEngine|null=null,epoch=0,version=0,sequence=0,active:AbortController|null=null,reading=false,booleanSeeded=false;
  return createStore<SelectionHeaderState>()((set,get)=>{
    const current=(owner:SelectionHeaderEngine,scope:SelectionHeaderContext,stamp:number)=>{try{return owner===engine&&stamp===epoch&&sameHeaderContext(scope,owner.context())&&owner===engine&&stamp===epoch;}catch{return false;}};
    function retire(){epoch++;active?.abort();active=null;set({pending:false,menu:null,version:++version});}
    function publish(){
      if(!engine||reading)return;const owner=engine,stamp=epoch;reading=true;
      try{
        const scope=copyContext(owner.context());if(!current(owner,scope,stamp))return;
        if(!sameHeaderContext(scope,get().context))retire();const acceptedEpoch=epoch;
        const snapshot=scope.available?owner.read():null;
        if(!current(owner,scope,acceptedEpoch))return;
        const copied=snapshot?copySnapshot(snapshot):null;
        const seedBoolean=!!copied?.boolean&&!booleanSeeded;if(seedBoolean)booleanSeeded=true;
        set({context:scope,snapshot:copied,version:++version,...(seedBoolean?{booleanOpen:copied!.boolean!.initialOpen}:{}),...(!scope.available?{menu:null}: {})});
      }catch(error){retire();set({context:emptyContext,snapshot:null});console.warn('Selection header could not refresh',error);}finally{reading=false;}
    }
    return {ready:false,context:emptyContext,snapshot:null,version:0,pending:false,menu:null,booleanOpen:true,
      connect(owner){retire();engine=owner;booleanSeeded=false;set({ready:true,context:emptyContext,snapshot:null,booleanOpen:true});publish();},
      disconnect(){retire();engine=null;set({ready:false,context:emptyContext,snapshot:null});},publish,
      cancel:retire,
      openMenu(kind,anchor,requestedVersion){
        const state=get(),owner=engine,scope=state.context,stamp=epoch;
        if(!owner||requestedVersion!==state.version||!scope.available||state.pending||!current(owner,scope,stamp)||!anchor.isConnected)return false;
        if(kind==='mask-type'?!scope.maskActive||!state.snapshot?.mask:!scope.headerActive||!state.snapshot?.header)return false;
        if(state.menu?.kind===kind){set({menu:null});return true;}
        const rect=anchor.getBoundingClientRect(),layout=owner.openMenu(kind,{left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom},scope);
        if(!layout||![layout.left,layout.top,layout.width].every(Number.isFinite)||!current(owner,scope,stamp)||!anchor.isConnected)return false;
        const index=kind==='mask-type'?Math.max(0,state.snapshot?.mask?.options.findIndex(option=>option.value===state.snapshot?.mask?.value)??0):-1;
        set({menu:Object.freeze({kind,layout:Object.freeze({left:layout.left,top:layout.top,width:layout.width}),index,sequence:++sequence,origin:anchor})});return true;
      },
      closeMenu(focusCanvas=false){const state=get(),owner=engine,scope=state.context,stamp=epoch;set({menu:null});if(focusCanvas&&owner&&current(owner,scope,stamp))owner.focusCanvas();},
      menuCurrent(sequence){const state=get();return !!engine&&state.menu?.sequence===sequence&&state.menu.origin.isConnected
        &&!state.menu.origin.closest('[hidden],[inert]')&&current(engine,state.context,epoch);},
      roving(index){const state=get();if(!state.menu||!Number.isInteger(index))return;const count=state.menu.kind==='mask-type'?state.snapshot?.mask?.options.length||0:5;
        if(index>=0&&index<count)set({menu:Object.freeze({...state.menu,index})});},
      toggleBoolean(){const state=get(),owner=engine,scope=state.context,stamp=epoch;if(!owner||!scope.headerActive||!state.snapshot?.boolean||!current(owner,scope,stamp))return;
        const open=!state.booleanOpen;set({booleanOpen:open});owner.persistBooleanDisclosure?.(open,scope);},
      async run(command,requestedVersion,anchor){
        const state=get(),owner=engine,scope=state.context,stamp=epoch;
        if(!owner||requestedVersion!==state.version||!scope.available||state.pending||!current(owner,scope,stamp))return false;
        const abort=new AbortController();active=abort;set({pending:true,menu:null});
        const operation=Object.freeze({signal:abort.signal,isCurrent:()=>active===abort&&!abort.signal.aborted&&current(owner,scope,stamp)});
        try{return await owner.run(copyCommand(command),scope,operation,anchor)===true;}
        catch(error){console.warn('Selection header action failed',error);return false;}
        finally{if(active===abort){active=null;set({pending:false});if(owner===engine)publish();}}
      },
    };
  });
}
export const selectionHeaderStore=createSelectionHeaderStore();
