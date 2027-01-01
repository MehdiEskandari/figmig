import { createStore } from 'zustand/vanilla';
import { contextMenuRovingKey,copyEditorContextMenuItems,menuModifiers,menuScopeMatches,shouldRestoreContextActionFocus } from './policy';
import type { EditorContextMenuAction as Action,EditorContextMenuCommand as Command,EditorContextMenuEngine as Engine,EditorContextMenuLevel as Level,EditorContextMenuModifiers as Modifiers,EditorContextMenuRect as Rect,EditorContextMenuRequest as Request,EditorContextMenuSurface as Surface } from './types';
interface Focus {readonly sequence:number;readonly level:Level;readonly key:string;readonly origin:Element|null;readonly returnToTrigger?:boolean}
interface Restore {readonly sequence:number;readonly request:Request;readonly origin:Element|null}
export interface EditorContextMenuState {
  ready:boolean;request:Request|null;surfaces:readonly Surface[];focus:Focus|null;restore:Restore|null;
  connect(engine:Engine):void;disconnect():void;open(request:Request):boolean;publish():void;isOpen():boolean;close(restoreFocus?:boolean):void;
  enter(level:Level,key:string,anchor:Rect,focusChild?:boolean):boolean;highlight(level:Level,key:string,anchor:Rect):void;
  retireChildren(level:Level):void;focusItem(level:Level,key:string,anchor:Rect):void;move(level:Level,key:string):void;back(level:Level,container?:boolean):void;
  activate(level:Level,key:string,modifiers?:Modifiers):Promise<boolean>;
  isFocusCurrent(sequence:number):boolean;canApplyFocus(sequence:number):boolean;consumeFocus(sequence:number):void;
  applyRestore(sequence:number):boolean;
}
const noModifiers=Object.freeze(menuModifiers({}));
const sameDocument=(left:Request['scope'],right:Request['scope'])=>left.scopeKey===right.scopeKey&&left.pageId===right.pageId;
export function createEditorContextMenuStore({focusEnvironment=()=>({activeElement:typeof document==='undefined'?null:document.activeElement,body:typeof document==='undefined'?null:document.body})}:{focusEnvironment?:()=>{activeElement:Element|null;body:Element|null}}={}) {
  let engine:Engine|null=null,generation=0,sequence=0;
  return createStore<EditorContextMenuState>()((set,get)=>{
    const focus=(level:Level,key=''):Focus=>({sequence:++sequence,level,key,origin:focusEnvironment().activeElement});
    const valid=(request:Request|null=get().request)=>!!request&&!!engine&&engine.context().available&&menuScopeMatches(request.scope,engine.context());
    function current() {const request=get().request;if(request&&!valid(request)){get().close();return null;}return request;}
    function close(restoreFocus=false) {
      const request=get().request;if(!request){generation++;set({restore:null,focus:null});return;}
      generation++;set({request:null,surfaces:[],focus:null,restore:restoreFocus?{sequence:++sequence,request,origin:focusEnvironment().activeElement}:null});
      request.expandedTriggerElement?.setAttribute('aria-expanded','false');engine?.closed(request.id);
    }
    function find(level:Level,key:string) {const item=get().surfaces[level]?.items.find(item=>item.key===key);return item?.type==='action'&&!item.disabled?item:null;}
    function command(request:Request,item:Action,level:Level,modifiers:Modifiers=noModifiers):Command {
      const path:Action[]=[];
      for(let index=1;index<=level;index++){const parent=get().surfaces[index-1]?.items.find(item=>item.key===get().surfaces[index]?.parentKey);if(parent?.type==='action')path.push(parent);}
      return {requestId:request.id,item,level,path:Object.freeze(path),modifiers};
    }
    function trim(level:Level,key:string) {
      const surfaces=get().surfaces.slice(0,level+1).map((surface,index)=>index===level?{...surface,activeKey:key}:surface);
      set({surfaces});
    }
    return {
      ready:false,request:null,surfaces:[],focus:null,restore:null,
      connect(next){close();engine=next;generation++;set({ready:true,request:null,surfaces:[],focus:null,restore:null});},
      disconnect(){close();engine=null;generation++;set({ready:false,request:null,surfaces:[],focus:null,restore:null});},
      open(value){
        const owner=engine;if(!owner)return false;const context=owner.context();
        if(!context.available||!menuScopeMatches(value.scope,context)||!value.items.length||!Number.isFinite(value.x)||!Number.isFinite(value.y)){close();return false;}
        const old=get().request;generation++;const request=Object.freeze({...value,scope:Object.freeze({...value.scope}),items:copyEditorContextMenuItems(value.items)}),first=request.focusFirstItem?contextMenuRovingKey(request.items,'','Home'):'';
        set({request,surfaces:[{level:0,items:request.items,parentKey:'',anchor:null,activeKey:first,focusKey:first}],focus:focus(0,first),restore:null});
        if(old){if(old.expandedTriggerElement!==request.expandedTriggerElement)old.expandedTriggerElement?.setAttribute('aria-expanded','false');owner.closed(old.id);}
        request.expandedTriggerElement?.setAttribute('aria-expanded','true');return true;
      },
      publish(){current();},isOpen(){return !!current();},close,
      enter(level,key,anchor,focusChild=false){
        const request=current(),item=find(level,key),owner=engine,ticket=generation;if(!request||!owner||!item||!item.submenu||level===2)return false;
        const existing=get().surfaces[level+1];
        if(existing?.parentKey===key){if(focusChild){const next=contextMenuRovingKey(existing.items,'','Home');set({focus:focus((level+1) as Level,next),surfaces:get().surfaces.map((surface,index)=>index===level+1?{...surface,focusKey:next}:surface)});}return true;}
        const children=copyEditorContextMenuItems(owner.children(command(request,item,level),request.scope));
        if(engine!==owner||ticket!==generation||get().request!==request||!valid(request))return false;
        if(!children.length){trim(level,key);return false;}
        const nextLevel=(level+1) as Level,first=focusChild?contextMenuRovingKey(children,'','Home'):'';
        set({surfaces:[...get().surfaces.slice(0,level+1).map((surface,index)=>index===level?{...surface,activeKey:key}:surface),{level:nextLevel,items:children,parentKey:key,anchor:Object.freeze({...anchor}),activeKey:first,focusKey:first}],...(focusChild?{focus:focus(nextLevel,first)}:{})});return true;
      },
      retireChildren(level){if(!current()||get().surfaces.length<=level+1)return;set({surfaces:get().surfaces.slice(0,level+1).map((surface,index)=>index===level?{...surface,activeKey:''}:surface),...(get().focus&&get().focus!.level>level?{focus:null}:{})});},
      highlight(level,key,anchor){if(!current())return;const item=find(level,key);if(!item){trim(level,'');return;}if(item.submenu&&level<2)get().enter(level,key,anchor);else trim(level,key);},
      focusItem(level,key,anchor){if(!current()||!find(level,key))return;const ticket=get().focus;set({surfaces:get().surfaces.map((surface,index)=>index===level?{...surface,focusKey:key}:surface)});if(!(ticket?.returnToTrigger&&ticket.level===level&&ticket.key===key))get().highlight(level,key,anchor);},
      move(level,key){if(!current())return;const surface=get().surfaces[level];if(!surface)return;const next=contextMenuRovingKey(surface.items,surface.focusKey,key);set({surfaces:get().surfaces.map((item,index)=>index===level?{...item,focusKey:next}:item),focus:focus(level,next)});},
      back(level,container=false){if(!current()||level===0||!get().surfaces[level])return;const parent=(level-1) as Level,key=container?'':get().surfaces[level]!.parentKey;set({surfaces:get().surfaces.slice(0,level),focus:{...focus(parent,key),returnToTrigger:!container}});},
      async activate(level,key,modifiers=noModifiers){
        const request=current(),item=find(level,key),owner=engine;if(!request||!owner||!item||item.submenu)return false;
        const action=command(request,item,level,modifiers),ticket=++generation,origin=focusEnvironment().activeElement;
        // Terminal activation is consumed before native handlers can publish or
        // dispatch a second browser click. Capture native ephemeral data before await.
        set({request:null,surfaces:[],focus:null,restore:null});request.expandedTriggerElement?.setAttribute('aria-expanded','false');
        const context={...request.scope,requestId:request.id,returnFocusTarget:request.returnFocusTarget,isCurrent:()=>engine===owner&&ticket===generation&&valid(request)};
        let result:boolean|void|Promise<boolean|void>;
        try{result=owner.execute(action,context);}catch(error){owner.closed(request.id);if(context.isCurrent())owner.failed?.(error);return false;}
        owner.closed(request.id);
        try{const changed=await result;if(engine===owner&&ticket===generation&&sameDocument(request.scope,owner.context())&&shouldRestoreContextActionFocus(item.action,level,request.returnFocusTarget))set({restore:{sequence:++sequence,request,origin}});return changed!==false;}
        catch(error){if(context.isCurrent())owner.failed?.(error);return false;}
      },
      isFocusCurrent(ticket){return !!current()&&get().focus?.sequence===ticket;},
      canApplyFocus(ticket){if(!get().isFocusCurrent(ticket))return false;const {activeElement,body}=focusEnvironment();return !activeElement||activeElement===body||activeElement===get().focus?.origin;},
      consumeFocus(ticket){if(get().focus?.sequence===ticket)set({focus:null});},
      applyRestore(ticket){
        const restore=get().restore,owner=engine;if(!restore||restore.sequence!==ticket||!owner)return false;
        set({restore:null});const {activeElement,body}=focusEnvironment();
        if(get().request||!owner.context().available||!sameDocument(restore.request.scope,owner.context())||activeElement&&activeElement!==body&&activeElement!==restore.origin)return false;
        if(restore.request.returnFocusTarget==='canvas-application'){owner.focusCanvas();return true;}
        const target=restore.request.returnFocusElement;if(!target?.isConnected||target.closest('[hidden],[inert]'))return false;target.focus({preventScroll:true});return true;
      },
    };
  });
}
export const editorContextMenuStore=createEditorContextMenuStore();
