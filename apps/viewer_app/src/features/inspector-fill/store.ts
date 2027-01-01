import { createStore } from 'zustand/vanilla';
import type { InspectorFillSnapshot, InspectorPaintField, InspectorPaintTarget, InspectorPaintRowUi } from './presentation-types';
import type { InspectorFillAutocomplete, InspectorFillCompletion, InspectorFillEngine, InspectorFillFinish, InspectorFillNativeCommand, InspectorFillOperation, InspectorFillPicker, InspectorFillUi } from './engine-types';
import { fillCommandAllowed, fillFieldAllowed, fillRow, sameFillTarget } from './policy';
export interface InspectorFillEdit {
  readonly id:number;readonly target:InspectorPaintTarget;readonly field:InspectorPaintField;
  readonly draft:string;readonly composing:boolean;readonly invalid:boolean;readonly pointerId:number|null;
}
export interface InspectorFillReorder {readonly target:InspectorPaintTarget;readonly over:number|null;readonly placement:'before'|'after'|null;readonly dragging:boolean;}
export interface InspectorFillState {
  readonly ready:boolean;readonly sectionToken:string|null;readonly snapshot:InspectorFillSnapshot|null;
  readonly ui:InspectorFillUi;readonly edit:InspectorFillEdit|null;
  readonly autocomplete:InspectorFillAutocomplete|null;readonly activeOption:number;readonly reorder:InspectorFillReorder|null;
  connect(engine:InspectorFillEngine):void;disconnect():void;publish():void;
  current(expected:string):boolean;
  begin(expected:string,target:InspectorPaintTarget,field:InspectorPaintField,pointerId?:number):number|null;
  input(expected:string,id:number,raw:string,composing?:boolean):boolean;
  composition(expected:string,id:number,value:boolean):void;
  previewScrub(expected:string,id:number,value:number):boolean;
  step(expected:string,id:number,direction:-1|1,shift:boolean):number|null;
  finish(expected:string,id:number,reason:InspectorFillFinish):InspectorFillCompletion|null;
  command(expected:string,command:InspectorFillNativeCommand,open?:(capturedToken:string,operation:InspectorFillOperation)=>boolean):boolean;
  picker(expected:string,picker:InspectorFillPicker,open:(capturedToken:string,operation:InspectorFillOperation)=>boolean):boolean;
  disclose(expected:string,open:boolean):boolean;
  moveOption(expected:string,delta:number):boolean;chooseOption(expected:string,index:number):boolean;
  closeAutocomplete(expected:string):void;
  showReorder(expected:string,reorder:InspectorFillReorder|null):boolean;
}
const UI:InspectorFillUi=Object.freeze({open:null,autocomplete:null});
function detached<T>(value:T):T{if(value===null||typeof value!=='object')return value;if(Array.isArray(value))return Object.freeze(value.map(detached)) as T;return Object.freeze(Object.fromEntries(Object.entries(value).map(([key,item])=>[key,detached(item)]))) as T;}
/** Canonical UI drafts only. Native section/session captures are private; all
 * callbacks carry the render's section token and exact UI edit id. */
export function createInspectorFillStore({report=(error:unknown)=>console.warn('Paint interaction failed',error),collection='fills'}:{report?:(error:unknown)=>void;collection?:'fills'|'strokes'}={}){
  type Owner={engine:InspectorFillEngine;token:string;abort:AbortController};
  let engine:InspectorFillEngine|null=null,owner:Owner|null=null;
  let session:{owner:Owner;token:string;id:number}|null=null,busy=false,publishing=false,pending=false,sequence=0,connectionRevision=0;
  return createStore<InspectorFillState>()((set,get)=>{
    const live=(candidate:Owner)=>owner===candidate&&!candidate.abort.signal.aborted&&candidate.engine.isCurrent(candidate.token);
    const operation=(candidate:Owner):InspectorFillOperation=>Object.freeze({sectionToken:candidate.token,signal:candidate.abort.signal,isCurrent:()=>live(candidate)});
    function action<T>(run:()=>T,fallback:T):T{if(busy)return fallback;const original=owner;busy=true;try{return run();}catch(error){if(owner===original)retire();report(error);return fallback;}finally{busy=false;if(pending){pending=false;publish();}}}
    function retire(){
      const previous=owner,edit=session;session=null;
      // A current preview must roll back under its still-valid captured lease.
      // A foreign source makes operation.isCurrent false and is release-only.
      // Clear the private edit first so a reentrant connection cannot cancel it
      // twice, then fence every cleanup against the exact previous UI owner.
      if(previous&&edit){try{previous.engine.finish(previous.token,edit.token,'cancel',operation(previous));}catch(error){report(error);}}
      if(owner===previous){owner=null;set({sectionToken:null,snapshot:null,edit:null,autocomplete:null,activeOption:0,reorder:null,ui:{...get().ui,autocomplete:null}});}
      previous?.abort.abort();
      if(previous){try{previous.engine.release(previous.token);}catch(error){report(error);}}
    }
    function current(expected:string){if(!owner||owner.token!==expected)return false;try{if(live(owner))return true;}catch(error){report(error);}retire();return false;}
    function catalog(){const edit=get().edit,candidate=owner;if(!candidate||!edit||edit.field!=='hex'||!get().ui.autocomplete){set({autocomplete:null,activeOption:0});return;}
      const result=candidate.engine.autocomplete(candidate.token,edit.target,edit.draft,operation(candidate));if(!live(candidate))return;
      set({autocomplete:result?detached(result):null,activeOption:Math.min(get().activeOption,result?.variables.length||0)});
    }
    function publish(){if(busy){pending=true;return;}if(publishing)return;publishing=true;try{
      if(owner&&!current(owner.token)){}if(!owner&&engine){const captured=engine.capture();if(captured)owner={engine,token:captured,abort:new AbortController()};}
      const candidate=owner;if(!candidate)return;if(!live(candidate)){retire();return;}
      const snapshot=candidate.engine.read(candidate.token,get().ui);if(owner!==candidate)return;if(!snapshot||!live(candidate)){retire();return;}
      set({sectionToken:candidate.token,snapshot:detached(snapshot)});catalog();
    }catch(error){retire();report(error);}finally{publishing=false;}}
    function terminal(expected:string,id:number,reason:InspectorFillFinish){const edit=get().edit,held=session;if(!held||held.id!==id||held.owner.token!==expected||!edit)return null;
      session=null;set({edit:null,autocomplete:null,activeOption:0,ui:{...get().ui,autocomplete:null}});
      let result:InspectorFillCompletion|null=null;try{result=held.owner.engine.finish(expected,held.token,edit.composing?'cancel':reason,operation(held.owner));}catch(error){report(error);}publish();return owner===held.owner&&current(expected)?result:null;
    }
    const accepted=(result:InspectorFillCompletion|null)=>!!result?.accepted&&(result.status==='committed'||result.status==='unchanged');
    function settle(expected:string){const edit=get().edit;return !edit||accepted(terminal(expected,edit.id,'blur'));}
    function begin(expected:string,target:InspectorPaintTarget,field:InspectorPaintField,pointerId?:number){if(!current(expected)||!fillFieldAllowed(get().snapshot,target,field,pointerId!==undefined)||!settle(expected)||!current(expected))return null;
      const candidate=owner!,started=candidate.engine.begin(expected,Object.freeze({...target}),field,pointerId===undefined?'field':'scrub',operation(candidate));if(!started)return null;
      if(!live(candidate)){candidate.engine.finish(expected,started.sessionToken,'cancel',operation(candidate));return null;}
      const id=++sequence;session={owner:candidate,token:started.sessionToken,id};set({edit:Object.freeze({id,target:Object.freeze({...target}),field,draft:String(started.value),composing:false,invalid:false,pointerId:pointerId??null}),ui:{...get().ui,autocomplete:field==='hex'?Object.freeze({...target}):null},activeOption:0});catalog();publish();return id;
    }
    function preview(expected:string,id:number,value:string|number){const held=session;if(!held||held.id!==id||!current(expected))return false;let result;try{result=held.owner.engine.preview(expected,held.token,value,operation(held.owner));}catch(error){if(session===held)terminal(expected,id,'cancel');throw error;}if(session!==held||!current(expected))return false;
      set({edit:Object.freeze({...get().edit!,invalid:!result.valid,...(result.draft===undefined?{}:{draft:result.draft})})});publish();return result.accepted&&result.valid;
    }
    return {
      ready:false,sectionToken:null,snapshot:null,ui:UI,edit:null,autocomplete:null,activeOption:0,reorder:null,
      connect(next){if(engine===next){publish();return;}const revision=++connectionRevision;retire();if(revision!==connectionRevision)return;engine=next;set({ready:true});publish();},
      disconnect(){const revision=++connectionRevision;engine=null;retire();if(revision===connectionRevision)set({ready:false});},publish,current,
      begin(expected,target,field,pointerId){return action(()=>begin(expected,target,field,pointerId),null);},
      input(expected,id,raw,composing=false){return action(()=>{if(!current(expected)||session?.id!==id||get().edit?.pointerId!==null)return false;set({edit:Object.freeze({...get().edit!,draft:raw,composing}),activeOption:0});if(composing){catalog();return true;}return preview(expected,id,raw);},false);},
      composition(expected,id,value){if(current(expected)&&session?.id===id&&get().edit?.pointerId===null)set({edit:Object.freeze({...get().edit!,composing:value})});},
      previewScrub(expected,id,value){return action(()=>get().edit?.pointerId!==null&&Number.isFinite(value)&&preview(expected,id,value),false);},
      finish(expected,id,reason){return action(()=>terminal(expected,id,reason),null);},
      step(expected,id,direction,shift){return action(()=>{if(!current(expected)||session?.id!==id||get().edit?.field!=='opacity'||get().edit?.composing)return null;const held=session,target=get().edit!.target,result=held.owner.engine.step(expected,held.token,direction,shift,operation(held.owner));if(!result.accepted||!result.valid||session!==held||!current(expected))return null;if(!accepted(terminal(expected,id,'step')))return null;return begin(expected,target,'opacity');},null);},
      command(expected,command,open){return action(()=>{if(!current(expected)||!fillCommandAllowed(get().snapshot,command,collection)||!settle(expected)||!current(expected))return false;const candidate=owner!;
        if(command.kind==='bind-variable'){const options=candidate.engine.autocomplete(expected,command.target,'',operation(candidate));if(!options?.variables.some(v=>v.id===command.variableId&&v.enabled))return false;}
        const result=candidate.engine.execute(expected,command,operation(candidate));publish();const accepted=result===true||typeof result==='object'&&result.accepted;
        if(typeof result==='object'&&result.pickerToken){try{if(accepted&&current(expected))open?.(result.pickerToken,operation(candidate));}finally{candidate.engine.releasePicker(result.pickerToken);}}
        return accepted&&current(expected);
      },false);},
      picker(expected,picker,open){return action(()=>{const command:InspectorFillNativeCommand=picker.kind==='editor'?{kind:'open-editor',target:picker.target}:{kind:'open-library',collection:picker.collection};if(!current(expected)||!fillCommandAllowed(get().snapshot,command,collection)||!settle(expected)||!current(expected))return false;const candidate=owner!,captured=candidate.engine.capturePicker(expected,picker,operation(candidate));if(!captured)return false;try{return current(expected)&&open(captured,operation(candidate));}finally{candidate.engine.releasePicker(captured);}},false);},
      disclose(expected,open){if(!current(expected)||!get().snapshot?.disclosure||get().snapshot!.disclosure!.fixedOpen||get().snapshot!.disclosure!.forceClosed)return false;set({ui:Object.freeze({...get().ui,open})});return true;},
      moveOption(expected,delta){if(!current(expected)||!get().autocomplete)return false;const count=get().autocomplete!.variables.length+1;set({activeOption:(get().activeOption+delta%count+count)%count});return true;},
      chooseOption(expected,index){const edit=get().edit,catalog=get().autocomplete;if(!current(expected)||!edit||edit.field!=='hex'||!catalog)return false;if(index===0)return accepted(get().finish(expected,edit.id,'enter'));const variable=catalog.variables[index-1];return !!variable?.enabled&&get().command(expected,{kind:'bind-variable',target:edit.target,variableId:variable.id});},
      closeAutocomplete(expected){if(current(expected)){set({ui:{...get().ui,autocomplete:null},autocomplete:null,activeOption:0});publish();}},
      showReorder(expected,reorder){if(!current(expected)||reorder&&!fillRow(get().snapshot,reorder.target)?.controls.reorder)return false;set({reorder:reorder?detached(reorder):null});return true;},
    };
  });
}
export function inspectorFillRowUi(state:InspectorFillState,prefix='inspector-fill'):Readonly<Record<number,InspectorPaintRowUi>>{
  const result:Record<number,InspectorPaintRowUi>={};for(const row of state.snapshot?.rows||[]){const edit=state.edit&&sameFillTarget(state.edit.target,row)?state.edit:null;
    result[row.sourceIndex]={...(edit&&edit.pointerId===null?{[edit.field==='hex'?'hexDraft':'opacityDraft']:edit.draft,composing:edit.composing?edit.field:null}:{}),...(state.autocomplete&&edit?.field==='hex'?{autocompleteId:`${prefix}-autocomplete-listbox`,activeOptionId:`${prefix}-option-${state.activeOption}`}:{}) ,dragging:state.reorder?.dragging&&sameFillTarget(state.reorder.target,row),dropPlacement:state.reorder?.over===row.sourceIndex?state.reorder.placement:null};}
  return result;
}
