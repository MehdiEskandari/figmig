import {createStore} from 'zustand/vanilla';

export interface BindingCreationScope {readonly token:string;readonly revision:number;readonly available:boolean;readonly editable:boolean}
export interface BindingCreationOperation {isCurrent():boolean}
export interface BindingCreationDraft {readonly name:string;readonly value:string;readonly collectionId:string}
export interface BindingCreationView extends BindingCreationDraft {
  readonly type:string;readonly collections:readonly Readonly<{id:string;label:string}>[];readonly position:Readonly<{left:number;top:number}>;
}
export interface BindingCreationEngine {
  context():BindingCreationScope;read():BindingCreationView|null;validate(draft:BindingCreationDraft):string;
  create(draft:BindingCreationDraft,operation:BindingCreationOperation):boolean;close(restoreFocus:boolean,operation:BindingCreationOperation):boolean;
}
export interface BindingCreationState {
  scope:BindingCreationScope|null;view:BindingCreationView|null;name:string;value:string;collectionId:string;error:string;
  composing:'name'|'value'|null;menuOpen:boolean;activeIndex:number;
  connect(engine:BindingCreationEngine):void;disconnect(expected?:BindingCreationEngine):void;publish():void;
  isCurrent():boolean;
  draft(field:'name'|'value',value:string,composing?:boolean):void;toggleMenu(edge?:'first'|'last'):void;move(index:number):void;
  choose(id:string):void;closeMenu():void;create():boolean;close(restoreFocus?:boolean):void;
}

/** The displayed receipt authorizes the first intent. Observing a newer native
 * scope cannot turn a stale click or keystroke into an authorized write. */
export function createVariableBindingCreationStore(report:(error:unknown)=>void=error=>console.warn('Variable creation failed',error)) {
  let engine:BindingCreationEngine|null=null,generation=0,writing=false,reading=false;
  const empty={scope:null,view:null,name:'',value:'',collectionId:'',error:'',composing:null,menuOpen:false,activeIndex:0};
  return createStore<BindingCreationState>((set,get)=>{
    const current=(owner:BindingCreationEngine,scope:BindingCreationScope,epoch=generation)=>{
      const now=owner.context();return engine===owner&&generation===epoch&&now.available&&scope.available
        &&now.token===scope.token&&now.revision===scope.revision&&now.editable===scope.editable;
    };
    const receipt=()=>{
      const owner=engine,scope=get().scope,epoch=generation;
      if(writing||reading||!owner||!scope||!current(owner,scope,epoch)){if(!writing&&!reading)get().publish();return null;}
      return {owner,operation:{isCurrent:()=>current(owner,scope,epoch)}};
    };
    const draft=():BindingCreationDraft=>({name:get().name,value:get().value,collectionId:get().collectionId});
    return {...empty,
      connect(owner){get().disconnect();engine=owner;generation++;get().publish();},
      disconnect(expected){if(expected&&expected!==engine)return;engine=null;generation++;set({...empty});},
      isCurrent(){return !!receipt();},
      publish(){
        if(writing||reading||!engine)return;const owner=engine,epoch=generation;reading=true;
        try {
          const scope=owner.context(),view=scope.available?owner.read():null;
          if(owner!==engine||epoch!==generation)return;
          if(!view||!scope.available){set({...empty,scope});return;}
          if(!current(owner,scope,epoch))return;
          const reset=get().scope?.token!==scope.token,changed=get().scope?.revision!==scope.revision;
          set({scope,view,...(reset?{name:view.name,value:view.value,collectionId:view.collectionId,menuOpen:false,activeIndex:0,error:'',composing:null}:{}),
            ...(changed?{composing:null}:{}),...(!view.collections.some(item=>item.id===get().collectionId)&&!reset?{collectionId:'',menuOpen:false}:{} )});
          const error=owner.validate(draft());if(current(owner,scope,epoch))set({error});
        }catch(error){report(error);if(owner===engine&&epoch===generation)get().disconnect(owner);}
        finally{reading=false;}
      },
      draft(field,value,composing=false){const captured=receipt();if(!captured||!get().scope?.editable||value.length>4096)return;
        set({[field]:value,composing:composing?field:null});
        const error=captured.owner.validate(draft());if(captured.operation.isCurrent())set({error:composing?'':error});else get().publish();},
      toggleMenu(edge){if(!receipt())return;const view=get().view;if(!view?.collections.length)return;
        const open=edge?true:!get().menuOpen,index=edge==='first'?0:edge==='last'?view.collections.length-1:Math.max(0,view.collections.findIndex(item=>item.id===get().collectionId));
        set({menuOpen:open,activeIndex:index});},
      move(index){if(!receipt()||!get().menuOpen)return;const count=get().view?.collections.length||0;if(!count)return;
        set({activeIndex:Math.min(count-1,Math.max(0,index))});},
      choose(id){const captured=receipt();if(!captured||!get().scope?.editable||!get().view?.collections.some(item=>item.id===id))return;
        set({collectionId:id,menuOpen:false});const error=captured.owner.validate(draft());if(captured.operation.isCurrent())set({error});else get().publish();},
      closeMenu(){if(receipt())set({menuOpen:false});},
      create(){const captured=receipt();if(!captured||!get().scope?.editable||get().composing)return false;
        const value=draft(),error=captured.owner.validate(value);if(error){set({error});return false;}
        if(!captured.operation.isCurrent()){get().publish();return false;}writing=true;
        try{return captured.owner.create(value,captured.operation);}catch(error){report(error);return false;}
        finally{writing=false;get().publish();}},
      close(restoreFocus=true){const captured=receipt();if(!captured)return;captured.owner.close(restoreFocus,captured.operation);get().publish();},
    };
  });
}
export const variableBindingCreationStore=createVariableBindingCreationStore();
