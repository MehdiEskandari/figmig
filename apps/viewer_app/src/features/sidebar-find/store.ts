import { createStore } from 'zustand/vanilla';
import type { SidebarFindCloseOptions, SidebarFindContext, SidebarFindEngine, SidebarFindResult } from './types';
import { sidebarFindRovingIndex } from './policy';
interface State {
  ready:boolean;open:boolean;query:string;activeIndex:number;context:SidebarFindContext;results:readonly SidebarFindResult[];
  returnFocus:HTMLElement|null;focus:{sequence:number;target:'input'|'return'|'none'};
  connect(engine:SidebarFindEngine):void;disconnect():void;publish():void;isOpen():boolean;isVisible():boolean;
  openPanel(returnFocus?:HTMLElement|null):boolean;close(options?:SidebarFindCloseOptions):boolean;
  setQuery(query:string):void;move(direction:'previous'|'next'):void;activate(kind:SidebarFindResult['kind'],id:string):boolean;activateCurrent():boolean;showSettings():void;
}
const empty:SidebarFindContext=Object.freeze({scopeKey:'',pageId:'',pageName:'',available:false,suppressed:false});
const noResults:readonly SidebarFindResult[]=Object.freeze([]);
export function createSidebarFindStore() {
  let engine:SidebarFindEngine|null=null,epoch=0,serialized='';
  return createStore<State>()((set,get)=>{
    const focus=(target:State['focus']['target'])=>({sequence:get().focus.sequence+1,target});
    function readContext() {
      if(!engine)return;
      const value=engine.context(),context=Object.freeze({scopeKey:String(value.scopeKey),pageId:String(value.pageId),pageName:String(value.pageName||'Layers'),available:value.available===true,suppressed:value.suppressed===true});
      if(context.scopeKey!==get().context.scopeKey){epoch++;serialized='';set({open:false,query:'',activeIndex:0,results:noResults,returnFocus:null,focus:focus('none')});}
      if(!context.available&&get().open){serialized='';set({open:false,activeIndex:0,results:noResults,returnFocus:null,focus:focus('none')});}
      if(context.pageId!==get().context.pageId){serialized='';set({results:noResults,activeIndex:0});}
      if(JSON.stringify(context)!==JSON.stringify(get().context))set({context});
    }
    function publish() {
      readContext();if(!engine)return;
      const {open,context}=get();
      // A closed or suppressed Find surface never walks the document tree.
      const results=open&&context.suppressed?get().results:open&&get().query.trim()?Object.freeze(engine.search(get().query).map(row=>Object.freeze({...row}))):noResults;
      const activeIndex=results.length?Math.min(get().activeIndex,results.length-1):0;
      const next=JSON.stringify({context,results,open,activeIndex});
      if(next===serialized)return;serialized=next;
      set({results,activeIndex});
    }
    function live(refreshResults=true) {const ticket=epoch;if(refreshResults)publish();else readContext();return ticket===epoch&&get().open&&get().context.available&&!get().context.suppressed;}
    return {
      ready:false,open:false,query:'',activeIndex:0,context:empty,results:noResults,returnFocus:null,focus:{sequence:0,target:'none'},
      connect(next){epoch++;engine=next;serialized='';set({ready:true,open:false,query:'',activeIndex:0,context:empty,results:noResults,returnFocus:null,focus:focus('none')});publish();},
      disconnect(){epoch++;engine=null;serialized='';set({ready:false,open:false,query:'',activeIndex:0,context:empty,results:noResults,returnFocus:null,focus:focus('none')});},
      publish,
      isOpen(){readContext();return get().open;},
      isVisible(){readContext();return get().open&&get().context.available&&!get().context.suppressed;},
      openPanel(returnFocus=null){if(!engine)return false;publish();const owner=engine,ticket=epoch;serialized='';set({open:true,activeIndex:0,returnFocus});owner.enterContext();publish();if(owner!==engine||ticket!==epoch||!get().open)return false;set({focus:focus('input')});return true;},
      close({clearQuery=false,restoreFocus=false}={}){if(!engine)return false;readContext();if(!get().open)return false;serialized='';set({open:false,activeIndex:0,results:noResults,...(clearQuery?{query:''}:{}),focus:focus(restoreFocus?'return':'none')});engine.syncChrome();return true;},
      setQuery(query){if(!live(false))return;serialized='';set({query,activeIndex:0});publish();},
      move(direction){if(!live()||!get().results.length)return;serialized='';set({activeIndex:sidebarFindRovingIndex(get().results.length,get().activeIndex,direction)});},
      activate(kind,id){if(!engine||!live())return false;const result=get().results.find(row=>row.kind===kind&&row.id===id);if(!result)return false;const owner=engine,ticket=epoch,expected={scopeKey:get().context.scopeKey,pageId:get().context.pageId};serialized='';set({open:false,activeIndex:0,results:noResults,returnFocus:null,focus:focus('none')});const activated=owner.activate(result,expected);if(owner===engine&&ticket===epoch)owner.syncChrome();return activated;},
      activateCurrent(){const result=get().results[get().activeIndex];return result?get().activate(result.kind,result.id):false;},
      showSettings(){if(engine&&live(false))engine.showSettingsHint();},
    };
  });
}
export const sidebarFindStore=createSidebarFindStore();
