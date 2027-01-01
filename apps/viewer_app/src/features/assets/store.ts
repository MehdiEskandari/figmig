import { createStore } from 'zustand/vanilla';
import { componentNavigation,copyAssetDetails,copyAssetsContext,copyAssetsProjection,copyAssetsSelection,sameValue } from './policy';
import type { AssetDetails,AssetItem,AssetsCommand,AssetsContext,AssetsEngine,AssetsPoint,AssetsProjection,AssetsScope,AssetsSelection,AssetsSetting,ComponentDisclosureChange } from './types';
interface Focus {readonly sequence:number;readonly target:'none'|'search'|'details'|'result'|'component'|'settings';readonly id:string;readonly origin:Element|null}
interface DetailSession {readonly session:number;readonly scope:AssetsScope;readonly item:AssetDetails;readonly returnId:string}
interface DragSession {readonly session:number;readonly scope:AssetsScope;readonly sourceId:string;readonly sourceVersion:string;readonly resultId:string;readonly point:AssetsPoint|null}
export interface AssetsState {
  ready:boolean;context:AssetsContext;query:string;settingsOpen:boolean;projection:AssetsProjection;selection:AssetsSelection;
  reveal:{readonly sequence:number;readonly id:string}|null;expanded:ReadonlySet<string>;details:DetailSession|null;drag:DragSession|null;focus:Focus;
  connect(engine:AssetsEngine):void;disconnect():void;publish():void;publishSelection():void;isActive():boolean;
  setQuery(query:string):void;clearSearch():void;focusSearch():boolean;toggleSettings():void;closeSettings(restoreFocus?:boolean):void;openSettings():boolean;setting(action:AssetsSetting):boolean;
  openDetails(id:string):boolean;closeDetails(restoreFocus?:boolean):void;insert(sourceId:string,sourceVersion:string,swapSelected?:boolean):boolean;
  selectSource(id:string,focusRow?:boolean):boolean;contextMenu(id:string,x:number,y:number,selectBeforeOpen?:boolean):boolean;hover(id:string|null):boolean;isRevealCurrent(sequence:number):boolean;consumeReveal(sequence:number):void;library(key:string):boolean;
  hasExpanded(id:string):boolean;changeDisclosure(change:ComponentDisclosureChange,publish?:boolean):void;toggleDisclosure(id:string):void;navigate(id:string,action:string):boolean;
  startDrag(item:AssetItem):number|null;overDrag(session:number,point:AssetsPoint):boolean;leaveDrag(session:number):void;drop(session:number,point:AssetsPoint):boolean;endDrag(session:number,accepted:boolean):boolean;cancelDrag():void;
  isFocusCurrent(sequence:number):boolean;canApplyFocus(sequence:number):boolean;consumeFocus(sequence:number):void;
}
const emptyContext:AssetsContext=Object.freeze({scopeKey:'',pageId:'',mode:'none',componentQuery:'',catalogRevision:0,editable:false});
const emptyProjection:AssetsProjection=Object.freeze({validSetIds:[],libraries:[],results:[],sections:[],localCount:0,variableCount:0,familyCount:0,variantCount:0,totalComponents:0});
const emptySelection:AssetsSelection=Object.freeze({selectedId:'',parentSetId:'',ancestorIds:[]});
export function createAssetsStore({focusEnvironment=()=>({activeElement:typeof document==='undefined'?null:document.activeElement,body:typeof document==='undefined'?null:document.body})}:{focusEnvironment?:()=>{activeElement:Element|null;body:Element|null}}={}) {
  let engine:AssetsEngine|null=null,epoch=0,session=0,revealSequence=0,projectionKey='';
  return createStore<AssetsState>()((set,get)=>{
    const scope=():AssetsScope=>({scopeKey:get().context.scopeKey,pageId:get().context.pageId});
    const focus=(target:Focus['target'],id=''):Focus=>({sequence:get().focus.sequence+1,target,id,origin:target==='none'?null:focusEnvironment().activeElement});
    function readContext() {
      if(!engine)return false;
      const next=copyAssetsContext(engine.context()),old=get().context;
      const replacement=next.scopeKey!==old.scopeKey,pageChanged=next.pageId!==old.pageId,routeChanged=next.mode!==old.mode;
      if(replacement||pageChanged||routeChanged){epoch++;projectionKey='';set({context:next,projection:emptyProjection,selection:emptySelection,reveal:null,details:null,drag:null,settingsOpen:false,focus:focus('none'),...(replacement?{query:'',expanded:new Set<string>()}:{})});}
      else if(!sameValue(next,old))set({context:next,...(!next.editable?{drag:null}:{})});
      return next.mode!=='none';
    }
    function live() {const ticket=epoch;return readContext()&&ticket===epoch;}
    function stable(owner:AssetsEngine,ticket:number) {return owner===engine&&ticket===epoch&&readContext()&&ticket===epoch;}
    function retireInvalidSessions() {
      if(!engine)return;
      const owner=engine,ticket=epoch,details=get().details,drag=get().drag;
      if(details){const value=owner.details(details.item.id);if(!stable(owner,ticket)||get().details?.session!==details.session)return;if(!value||value.entryVersion!==details.item.entryVersion||value.sourceVersion!==details.item.sourceVersion)set({details:null,focus:focus('none')});else {const item=copyAssetDetails(value);if(!sameValue(item,details.item))set({details:{...details,item}});}}
      if(drag){const version=owner.sourceVersion(drag.sourceId);if(!stable(owner,ticket)||get().drag?.session!==drag.session)return;if(!version||version!==drag.sourceVersion)set({drag:null});}
    }
    function publishSelection() {
      if(!readContext()||!engine)return;
      const owner=engine,ticket=epoch,value=copyAssetsSelection(owner.selection());if(!stable(owner,ticket))return;
      if(!sameValue(value,get().selection))set({selection:value});
      if(value.parentSetId&&!get().expanded.has(value.parentSetId)){set({expanded:new Set([...get().expanded,value.parentSetId])});projectionKey='';}
    }
    function publish() {
      if(!readContext()||!engine)return;
      const owner=engine,ticket=epoch;publishSelection();if(!stable(owner,ticket))return;retireInvalidSessions();if(!stable(owner,ticket))return;
      const current=get(),key=JSON.stringify([current.context.scopeKey,current.context.pageId,current.context.mode,current.context.catalogRevision,current.context.componentQuery,current.query,[...current.expanded]]);
      if(key!==projectionKey){const value=copyAssetsProjection(owner.project(current.query,[...current.expanded]),current.projection);if(!stable(owner,ticket))return;const valid=new Set(value.validSetIds),expanded=new Set([...get().expanded].filter(id=>valid.has(id)));if(!sameValue([...expanded],[...get().expanded]))set({expanded});projectionKey=JSON.stringify([current.context.scopeKey,current.context.pageId,current.context.mode,current.context.catalogRevision,current.context.componentQuery,current.query,[...expanded]]);if(!sameValue(value,get().projection))set({projection:value});}
      const {context,projection,query,selection,reveal}=get();
      const revealId=context.mode==='components'&&selection.revealId&&projection.sections.some(section=>section.rows.some(row=>row.id===selection.revealId))?selection.revealId:'';
      if(revealId&&reveal?.id!==revealId)set({reveal:{sequence:++revealSequence,id:revealId}});
      else if(reveal&&!revealId)set({reveal:null});
      const ids=context.mode==='assets'?(query.trim()?projection.results.map(item=>item.id):projection.libraries.map(item=>item.nodeId).filter(Boolean)):projection.sections.flatMap(section=>section.rows.map(row=>row.id));
      owner.published(ids,context.mode==='assets'?'Assets':'Components',context.mode==='assets'?query.trim()?`${projection.results.length} results`:`${projection.libraries.length} libraries`:`${projection.totalComponents} total`);
    }
    function run(command:AssetsCommand) {
      if(!engine||!live())return false;const owner=engine,expected=scope();return owner.run(command,expected)===true;
    }
    function validDrag(id:number) {
      if(!engine||!live())return null;const drag=get().drag;if(!drag||drag.session!==id)return null;
      const owner=engine,ticket=epoch,version=owner.sourceVersion(drag.sourceId);
      if(!stable(owner,ticket)||get().drag?.session!==id)return null;
      if(!version||version!==drag.sourceVersion||!get().context.editable){set({drag:null});return null;}return drag;
    }
    function finishDrag(id:number,point:AssetsPoint) {
      const drag=validDrag(id);if(!drag||!Number.isFinite(point.x)||!Number.isFinite(point.y))return false;
      // Consume before a synchronous native render/drop/dragend can re-enter.
      set({drag:null,details:null,focus:focus('none')});
      return run({type:'insert',sourceId:drag.sourceId,sourceVersion:drag.sourceVersion,swapSelected:false,point:{x:point.x,y:point.y}});
    }
    return {
      ready:false,context:emptyContext,query:'',settingsOpen:false,projection:emptyProjection,selection:emptySelection,reveal:null,expanded:new Set(),details:null,drag:null,focus:{sequence:0,target:'none',id:'',origin:null},
      connect(next){epoch++;engine=next;projectionKey='';set({ready:true,context:emptyContext,query:'',settingsOpen:false,projection:emptyProjection,selection:emptySelection,reveal:null,expanded:new Set(),details:null,drag:null,focus:focus('none')});publish();},
      disconnect(){epoch++;engine=null;projectionKey='';set({ready:false,context:emptyContext,query:'',settingsOpen:false,projection:emptyProjection,selection:emptySelection,reveal:null,expanded:new Set(),details:null,drag:null,focus:focus('none')});},
      publish,publishSelection(){publishSelection();if(get().context.mode==='components'||get().context.mode==='assets'&&!projectionKey)publish();},isActive:readContext,
      setQuery(query){if(!live()||get().context.mode!=='assets')return;set({query,details:null,drag:null,focus:focus('none')});publish();},
      focusSearch(){if(!readContext()||get().context.mode!=='assets')return false;set({focus:focus('search')});return true;},
      clearSearch(){if(!live())return;set({query:'',details:null,drag:null,focus:focus('search')});publish();},
      toggleSettings(){if(!live()||get().context.mode!=='assets')return;set({settingsOpen:!get().settingsOpen,details:null,focus:focus('none')});},
      closeSettings(restore=false){if(!live()||!get().settingsOpen)return;set({settingsOpen:false,focus:focus(restore?'settings':'none')});},
      openSettings(){if(!readContext()||get().context.mode!=='assets')return false;set({settingsOpen:true,details:null,focus:focus('settings','team-library')});publish();return true;},
      setting(action){if(!live()||get().context.mode!=='assets')return false;set({settingsOpen:false,focus:focus('none')});return run({type:'setting',action});},
      openDetails(id){if(!engine||!live()||get().context.mode!=='assets')return false;const owner=engine,ticket=epoch,item=owner.details(id);if(!item||item.kind==='variant'||!stable(owner,ticket))return false;set({settingsOpen:false,details:{session:++session,scope:scope(),item:copyAssetDetails(item),returnId:id},focus:focus('details')});return true;},
      closeDetails(restore=true){if(!live()||!get().details)return;const id=get().details!.returnId;set({details:null,drag:null,focus:focus(restore?'result':'none',id)});},
      insert(sourceId,sourceVersion,swapSelected=false){if(!live()||!get().context.editable)return false;set({details:null,focus:focus('none')});return run({type:'insert',sourceId,sourceVersion,swapSelected});},
      selectSource(id,focusRow=false){if(!live())return false;const previousScope=get().context.scopeKey,changed=run({type:'select-source',id});publish();if(changed&&focusRow&&get().context.scopeKey===previousScope&&get().context.mode==='components'&&get().selection.selectedId===id)set({focus:focus('component',id)});return changed;},
      contextMenu(id,x,y,selectBeforeOpen=false){return run({type:'context-menu',id,x,y,selectBeforeOpen});},
      hover(id){if(!live()||get().context.mode!=='components'||id!==null&&!get().projection.sections.some(section=>section.rows.some(row=>row.id===id)))return false;return run({type:'hover',id});},
      isRevealCurrent(sequence){const ticket=epoch;return readContext()&&ticket===epoch&&get().context.mode==='components'&&get().reveal?.sequence===sequence;},
      consumeReveal(sequence){const ticket=epoch,reveal=get().reveal;if(!reveal||reveal.sequence!==sequence||!readContext()||ticket!==epoch||get().reveal!==reveal)return;const expected=scope();set({reveal:null,selection:{...get().selection,revealId:''}});engine?.revealConsumed?.(reveal.id,expected);},
      library(key){return run({type:'library',key});},
      hasExpanded(id){readContext();return get().expanded.has(id);},
      changeDisclosure(change,shouldPublish=true){if(!engine)return;readContext();const expanded=new Set(change.replace||get().expanded);for(const id of change.add||[])if(id)expanded.add(id);for(const id of change.remove||[])expanded.delete(id);if(!sameValue([...expanded],[...get().expanded])){set({expanded});projectionKey='';}if(shouldPublish)publish();},
      toggleDisclosure(id){if(!live()||get().context.mode!=='components')return;get().changeDisclosure(get().expanded.has(id)?{remove:[id]}:{add:[id]});},
      navigate(id,action){if(!live()||get().context.mode!=='components')return false;publish();const target=componentNavigation(get().projection.sections.flatMap(section=>section.rows),id,action);if(!target)return false;if(target.type==='select')return get().selectSource(target.id,true);get().changeDisclosure(target.type==='expand'?{add:[target.id]}:{remove:[target.id]});set({focus:focus('component',target.id)});return true;},
      startDrag(item){if(!engine||!live()||get().context.mode!=='assets'||!get().context.editable||!item.canInsert)return null;const owner=engine,ticket=epoch,version=owner.sourceVersion(item.sourceId);if(!version||version!==item.sourceVersion||!stable(owner,ticket))return null;const id=++session;set({drag:{session:id,scope:scope(),sourceId:item.sourceId,sourceVersion:version,resultId:item.id,point:null},focus:focus('none')});return id;},
      overDrag(id,point){const drag=validDrag(id);if(!drag||!Number.isFinite(point.x)||!Number.isFinite(point.y))return false;set({drag:{...drag,point:{x:point.x,y:point.y}}});return true;},
      leaveDrag(id){const drag=get().drag;if(drag?.session===id)set({drag:{...drag,point:null}});},
      drop:finishDrag,
      endDrag(id,accepted){const drag=validDrag(id);if(!drag)return false;if(accepted&&drag.point)return finishDrag(id,drag.point);set({drag:null});return false;},
      cancelDrag(){set({drag:null});},
      isFocusCurrent(sequence){readContext();return get().context.mode!=='none'&&get().focus.target!=='none'&&get().focus.sequence===sequence;},
      canApplyFocus(sequence){if(!get().isFocusCurrent(sequence))return false;const {activeElement,body}=focusEnvironment(),origin=get().focus.origin;return !activeElement||activeElement===body||activeElement===origin;},
      consumeFocus(sequence){if(get().focus.sequence===sequence)set({focus:{...get().focus,target:'none',origin:null}});},
    };
  });
}
export const assetsStore=createAssetsStore();
