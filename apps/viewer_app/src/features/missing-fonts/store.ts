import { createStore } from 'zustand/vanilla';
import type { FontPickerPosition, FontReplacement, MissingFontsEngine, MissingFontsSnapshot } from './types';
import { filteredReplacementFonts } from './policy';
interface Picker { groupId: string; styleId: string; query: string; focusedId: string; position: FontPickerPosition | null }
interface State {
  ready: boolean; open: boolean; snapshot: MissingFontsSnapshot; expanded: ReadonlySet<string>; pending: ReadonlyMap<string, FontReplacement>;
  bannerDismissed: boolean; picker: Picker | null; applying: boolean;
  focus: {sequence:number; target:'dialog'|'family'|'trigger'|'search'|'option'|'return'; id:string}; returnFocus: HTMLElement | null;
  connect(engine:MissingFontsEngine):void; publish():void; isOpen():boolean; disconnect():void; openModal(returnFocus?:HTMLElement|null):void; close(options?:{restoreFocus?:boolean}):void;
  toggleGroup(id:string):void; dismissBanner():void; openPicker(groupId:string,styleId:string,position:FontPickerPosition|null):void; closePicker():void;
  setQuery(query:string):void; clearQuery():void; navigateOptions(key:string):void; focusOption(id:string):void; chooseFont(id:string):void;
  sample(groupId:string,styleId?:string):void; sidebarSample(id:string):void; apply():void;
}
const empty: MissingFontsSnapshot = Object.freeze({scopeKey:'',sidebarActive:false,query:'',catalog:Object.freeze([]),missing:Object.freeze([]),replacements:Object.freeze([])});
function copySnapshot(value:MissingFontsSnapshot):MissingFontsSnapshot { return Object.freeze({scopeKey:String(value.scopeKey),sidebarActive:value.sidebarActive===true,query:String(value.query||''),catalog:Object.freeze(value.catalog.map(row=>Object.freeze({...row,preview:Object.freeze({...row.preview})}))),missing:Object.freeze(value.missing.map(group=>Object.freeze({...group,styles:Object.freeze(group.styles.map(style=>Object.freeze({...style})))}))),replacements:Object.freeze(value.replacements.map(font=>Object.freeze({...font})))}); }
export function createMissingFontsStore() {
  let engine:MissingFontsEngine|null=null, epoch=0, serialized='';
  return createStore<State>()((set,get)=>{
    const focus=(target:State['focus']['target'],id='')=>({sequence:get().focus.sequence+1,target,id});
    const group=(id:string)=>get().snapshot.missing.find(row=>row.id===id);
    function readContext() {
      if(!engine)return null;
      const value=engine.context(), context={scopeKey:String(value.scopeKey),sidebarActive:value.sidebarActive===true,query:String(value.query||'')};
      const changed=get().snapshot.scopeKey!==context.scopeKey;
      if(changed){epoch++;serialized='';set({snapshot:Object.freeze({...empty,...context}),open:false,expanded:new Set<string>(),pending:new Map<string,FontReplacement>(),picker:null,bannerDismissed:false,applying:false,returnFocus:null});}
      return context;
    }
    function publish(forceMetadata=false) {
      const context=readContext();if(!engine||!context)return;
      // Ordinary editor renders only report context. Document-wide font/style
      // scans belong to a visible Fonts surface or an explicit modal opening.
      if(!forceMetadata&&!get().open&&!context.sidebarActive){
        const previous=get().snapshot;
        if(previous.sidebarActive!==context.sidebarActive||previous.query!==context.query){serialized='';set({snapshot:Object.freeze({...previous,...context})});}
        return;
      }
      const snapshot=copySnapshot(engine.snapshot()), next=JSON.stringify(snapshot); if(next===serialized)return; serialized=next;
      const valid=new Set(snapshot.missing.flatMap(row=>row.styles.map(style=>style.id)));
      const picker=get().picker, retired=picker && !valid.has(picker.styleId);
      set({snapshot,pending:new Map([...get().pending].filter(([id])=>valid.has(id))),expanded:new Set([...get().expanded].filter(id=>snapshot.missing.some(row=>row.id===id))),...(retired?{picker:null,focus:focus('dialog')}: {})});
    }
    function currentScope() { const before=epoch; publish(); return before===epoch; }
    const choices=()=>{const picker=get().picker;return picker?filteredReplacementFonts(get().snapshot.replacements,picker.groupId,picker.query):[];};
    return {
      ready:false,open:false,snapshot:empty,expanded:new Set(),pending:new Map(),bannerDismissed:false,picker:null,applying:false,focus:{sequence:0,target:'dialog',id:''},returnFocus:null,
      connect(next){engine=next;epoch++;serialized='';set({ready:true,open:false,snapshot:empty,expanded:new Set(),pending:new Map(),bannerDismissed:false,picker:null,applying:false,returnFocus:null});publish();},
      publish:()=>publish(),
      isOpen(){readContext();return get().open;},
      disconnect(){epoch++;engine=null;serialized='';set({ready:false,open:false,snapshot:empty,expanded:new Set(),pending:new Map(),picker:null,applying:false,returnFocus:null});},
      openModal(returnFocus=null){if(!engine)return;publish(true);if(get().open)return; const expanded=new Set(get().expanded);if(get().snapshot.missing.length===1&&!expanded.size)expanded.add(get().snapshot.missing[0]!.id);set({open:true,expanded,bannerDismissed:false,picker:null,returnFocus,focus:focus('dialog')});engine.enterSidebarContext();publish();},
      close({restoreFocus=true}={}){if(!engine||!get().open)return;set({open:false,picker:null,applying:false,...(restoreFocus?{focus:focus('return')}:{})});engine.leaveSidebarContext();publish();},
      toggleGroup(id){if(!currentScope()||!get().open||!group(id))return;const expanded=new Set(get().expanded);if(expanded.has(id))expanded.delete(id);else expanded.add(id);set({expanded,picker:null,focus:focus('family',id)});},
      dismissBanner(){if(get().open)set({bannerDismissed:true,focus:focus('dialog')});},
      openPicker(groupId,styleId,position){if(!currentScope()||!get().open||!group(groupId)?.styles.some(row=>row.id===styleId))return;set({picker:{groupId,styleId,position,query:'',focusedId:''},focus:focus('search')});},
      closePicker(){const picker=get().picker;if(picker)set({picker:null,focus:focus('trigger',picker.styleId)});},
      setQuery(query){const picker=get().picker;if(picker)set({picker:{...picker,query,focusedId:''}});},
      clearQuery(){const picker=get().picker;if(picker)set({picker:{...picker,query:'',focusedId:''},focus:focus('search')});},
      navigateOptions(key){const picker=get().picker,list=choices();if(!picker||!list.length)return;const index=list.findIndex(font=>font.id===picker.focusedId);const next=key==='Home'?0:key==='End'?list.length-1:key==='ArrowUp'?(index<0?list.length-1:(index+list.length-1)%list.length):(index+1)%list.length;const id=list[next]!.id;set({picker:{...picker,focusedId:id},focus:focus('option',id)});},
      focusOption(id){const picker=get().picker;if(picker&&choices().some(font=>font.id===id)&&picker.focusedId!==id)set({picker:{...picker,focusedId:id}});},
      chooseFont(id){if(!currentScope()||!get().open)return;const picker=get().picker;if(!picker)return;const family=group(picker.groupId),style=family?.styles.find(row=>row.id===picker.styleId),font=choices().find(row=>row.id===id);if(!family||!style||!font)return;const pending=new Map(get().pending);pending.set(style.id,Object.freeze({missingFamily:family.family,missingStyle:style.name,replacementFamily:font.family,replacementStyle:font.defaultStyle}));set({pending,picker:null,focus:focus('trigger',style.id)});},
      sample(groupId,styleId){if(!engine||!currentScope()||!get().open)return;const family=group(groupId),style=styleId?family?.styles.find(row=>row.id===styleId):undefined;const nodeId=style?.sampleNodeId||family?.sampleNodeId;if(!family||!nodeId)return;engine.navigateSample(nodeId);get().close({restoreFocus:false});engine.showHint(`Showing a sample layer that uses ${[family.family,style?.name].filter(Boolean).join(' ')}.`,1800);},
      sidebarSample(id){if(!engine||!currentScope()||!get().snapshot.sidebarActive)return;const row=get().snapshot.catalog.find(row=>row.id===id);if(!row?.sampleNodeId)return;const owner=engine,ticket=epoch;owner.navigateSample(row.sampleNodeId);if(owner===engine&&ticket===epoch&&get().open)get().close({restoreFocus:false});},
      apply(){if(!engine||!currentScope()||!get().open||get().applying||!get().pending.size)return;const owner=engine,ticket=epoch,replacements=Object.freeze([...get().pending.values()]);const touchedGroups=new Set(get().snapshot.missing.filter(group=>group.styles.some(style=>get().pending.has(style.id))).map(group=>group.id));set({pending:new Map(),picker:null,applying:true});try{const count=owner.applyReplacements(replacements);if(owner!==engine||ticket!==epoch)return;publish();if(ticket!==epoch)return;set({applying:false,...(count>0?{expanded:new Set([...get().expanded].filter(id=>!touchedGroups.has(id)))}:{}),focus:focus('dialog')});if(count>0)owner.showHint(replacements.length===1?`${count.toLocaleString()} text layers now use ${replacements[0]!.replacementFamily}.`:`${count.toLocaleString()} text layers updated across ${new Set(replacements.map(row=>row.missingFamily)).size.toLocaleString()} missing font families.`,1800);}catch{if(owner===engine&&ticket===epoch){set({applying:false});owner.showHint('Could not replace the missing fonts.',1800);}}},
    };
  });
}
export const missingFontsStore=createMissingFontsStore();
