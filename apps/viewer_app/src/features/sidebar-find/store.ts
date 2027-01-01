import { createStore } from 'zustand/vanilla';
import type { SidebarFindCloseOptions, SidebarFindContext, SidebarFindEngine, SidebarFindResult } from './types';
import { sidebarFindRovingIndex, type FindDirection } from './policy';
type Kind = SidebarFindResult['kind'];
export type FindFilter = Kind | 'all';
const expanded = Object.freeze({ page: false, layer: false });
const initialView = { filter: 'all' as const, collapsed: expanded };
interface State {
  filter: FindFilter; collapsed: Readonly<Record<Kind, boolean>>; matches: readonly SidebarFindResult[];
  setFilter(filter: FindFilter): void; toggleGroup(kind: Kind): void;
  ready:boolean;open:boolean;query:string;activeIndex:number;context:SidebarFindContext;results:readonly SidebarFindResult[];
  returnFocus:HTMLElement|null;focus:{sequence:number;target:'input'|'return'|'none'};
  connect(engine:SidebarFindEngine):void;disconnect():void;publish():void;isOpen():boolean;isVisible():boolean;
  openPanel(returnFocus?:HTMLElement|null, direction?: 'previous'|'next'):boolean;close(options?:SidebarFindCloseOptions):boolean;
  setQuery(query:string):void;move(direction:FindDirection):void;activate(kind:SidebarFindResult['kind'],id:string):boolean;activateCurrent():boolean;showSettings():void;
}
const empty:SidebarFindContext=Object.freeze({scopeKey:'',pageId:'',pageName:'',available:false,suppressed:false});
const noResults:readonly SidebarFindResult[]=Object.freeze([]);
export function createSidebarFindStore() {
  let engine:SidebarFindEngine|null=null,epoch=0;
  let previousHit: { kind: Kind; id: string } | null = null;
  return createStore<State>()((set,get)=>{
    const focus=(target:State['focus']['target'])=>({sequence:get().focus.sequence+1,target});
    function readContext() {
      if(!engine)return;
      const value=engine.context(),context=Object.freeze({scopeKey:String(value.scopeKey),pageId:String(value.pageId),pageName:String(value.pageName||'Layers'),available:value.available===true,suppressed:value.suppressed===true});
      if(context.scopeKey!==get().context.scopeKey){previousHit=null;epoch++;set({open:false,query:'',activeIndex:0,...initialView,matches:noResults,results:noResults,returnFocus:null,focus:focus('none')});}
      if(!context.available&&get().open){set({open:false,activeIndex:0,...initialView,matches:noResults,results:noResults,returnFocus:null,focus:focus('none')});}
      if(context.pageId!==get().context.pageId){previousHit=null;set({matches:noResults,results:noResults,activeIndex:0,collapsed:expanded});}
      if(JSON.stringify(context)!==JSON.stringify(get().context))set({context});
    }
    function publish() {
      readContext();if(!engine)return;
      const {open,context,filter,collapsed}=get();
      // A closed or suppressed Find surface never walks the document tree.
      if (open && context.suppressed) return;
      const rows = open && get().query.trim() ? engine.search(get().query) : noResults;
      const filtered = filter === 'all' ? rows : rows.filter(row => row.kind === filter);
      const previous = get().matches;
      // Do not stringify thousands of records on a chrome refresh. Only
      // detached metadata is retained and navigation never reruns a search.
      if (previous.length === filtered.length && filtered.every((row, i) => {
        const old = previous[i]!;
        return row.id === old.id && row.kind === old.kind && row.label === old.label
          && row.detail === old.detail && row.iconKey === old.iconKey;
      })) return;
      const matches = Object.freeze(filtered.map(row => Object.freeze({ ...row })));
      const results = collapsed.page || collapsed.layer ? Object.freeze(matches.filter(row => !collapsed[row.kind])) : matches;
      const activeIndex = results.length ? Math.min(get().activeIndex, results.length - 1) : 0;
      set({matches, results, activeIndex});
    }
    function live(refreshResults=true) {const ticket=epoch;if(refreshResults)publish();else readContext();return ticket===epoch&&get().open&&get().context.available&&!get().context.suppressed;}
    return {
      ready:false,open:false,query:'',activeIndex:0,context:empty,...initialView,matches:noResults,results:noResults,returnFocus:null,focus:{sequence:0,target:'none'},
      connect(next){previousHit=null;epoch++;engine=next;set({ready:true,open:false,query:'',activeIndex:0,context:empty,...initialView,matches:noResults,results:noResults,returnFocus:null,focus:focus('none')});publish();},
      disconnect(){previousHit=null;epoch++;engine=null;set({ready:false,open:false,query:'',activeIndex:0,context:empty,...initialView,matches:noResults,results:noResults,returnFocus:null,focus:focus('none')});},
      publish,
      isOpen(){readContext();return get().open;},
      isVisible(){readContext();return get().open&&get().context.available&&!get().context.suppressed;},
      openPanel(returnFocus = null, direction) {
        if (!engine) return false;
        readContext();
        const owner = engine, ticket = epoch;
        if (direction && get().open) {
          if (get().context.suppressed) return false;
          get().move(direction);
        } else {
          set({open:true, activeIndex:0, returnFocus});
          owner.enterContext();
          publish();
          if (owner !== engine || ticket !== epoch || !get().open) return false;
          // Enter closes the panel. Continue from the matching layer by ID,
          // even if another layer moved or disappeared in the meantime.
          if (direction && previousHit) {
            const rows = get().results;
            const old = rows.findIndex(row => row.kind === previousHit?.kind && row.id === previousHit.id);
            if (old >= 0) set({activeIndex:sidebarFindRovingIndex(rows.length, old, direction)});
            else if (direction === 'previous') get().move('previous');
          } else if (direction === 'previous') get().move('previous');
        }
        if (owner !== engine || ticket !== epoch || !get().open) return false;
        set({focus:focus('input')});
        return true;
      },
      close({clearQuery=false,restoreFocus=false}={}){if(!engine)return false;readContext();if(!get().open)return false;if(clearQuery)previousHit=null;set({open:false,activeIndex:0,...initialView,matches:noResults,results:noResults,...(clearQuery?{query:''}:{}),focus:focus(restoreFocus?'return':'none')});engine.syncChrome();return true;},
      setQuery(query){if(!live(false))return;previousHit=null;set({query,activeIndex:0,collapsed:expanded,results:get().matches});publish();},
      setFilter(filter) {
        if (!live(false) || get().filter === filter) return;
        set({filter, collapsed: expanded, activeIndex: 0, results: get().matches});
        publish();
      },
      toggleGroup(kind) {
        if (!live(false)) return;
        const {collapsed, matches, results, activeIndex} = get();
        const next = Object.freeze({ ...collapsed, [kind]: !collapsed[kind] });
        const visible = Object.freeze(matches.filter(row => !next[row.kind]));
        const current = results[activeIndex];
        set({collapsed: next, results: visible, activeIndex: current ? Math.max(0, visible.indexOf(current)) : 0});
      },
      move(direction) {
        // Arrow navigation uses the published rows. Activation revalidates
        // membership before navigating, even if a layer was deleted remotely.
        if (!live(false) || !get().results.length) return;
        set({activeIndex: sidebarFindRovingIndex(get().results.length, get().activeIndex, direction)});
      },
      activate(kind, id) {
        const {scopeKey, pageId} = get().context;
        if (!engine || !live() || pageId !== get().context.pageId) return false;
        const result = get().results.find(row => row.kind === kind && row.id === id);
        if (!result) return false;
        const owner = engine, ticket = epoch;
        previousHit = {kind, id};
        set({open:false,activeIndex:0,...initialView,matches:noResults,results:noResults,returnFocus:null,focus:focus('none')});
        if (owner !== engine || ticket !== epoch) return false;
        const activated = owner.activate(result, {scopeKey, pageId});
        if (owner === engine && ticket === epoch) owner.syncChrome();
        return activated;
      },
      activateCurrent(){const result=get().results[get().activeIndex];return result?get().activate(result.kind,result.id):false;},
      showSettings(){if(engine&&live(false))engine.showSettingsHint();},
    };
  });
}
export const sidebarFindStore=createSidebarFindStore();
