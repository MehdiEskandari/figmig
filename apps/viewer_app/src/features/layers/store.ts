import { createStore } from 'zustand/vanilla';
import { copyLayerMetadata, EMPTY_ROW_PAINT, layerBranches, layerFocusMayApply, layerSelectionPaint, visibleLayerFocus, sameIds, sameLayerMetadata, sameLayerPaint } from './policy';
import type { LayerBranch, LayerDisclosureChange, LayerDisclosureOptions, LayerDropTarget, LayerFieldPatch, LayerModifiers, LayerPointer, LayerRow, LayerRowRect, LayerSelectionSnapshot, LayersCommand, LayersContext, LayersEngine, LayersScope, LayerTreeSnapshot } from './types';
interface Rename {readonly id:string;readonly value:string;readonly session:number;readonly epoch:number;readonly scope:LayersScope}
interface Drag {readonly id:string;readonly ids:readonly string[];readonly session:number;readonly epoch:number;readonly scope:LayersScope;readonly target:LayerDropTarget|null}
interface Focus {readonly sequence:number;readonly target:'none'|'row'|'rename'|'canvas';readonly id:string;readonly origin:Element|null}
type RowListener = (state: LayersState, previous: LayersState) => void;
export interface LayersState {
  subscribeRow(id: string, listener: RowListener): () => void;
  ready:boolean;context:LayersContext;rows:ReadonlyMap<string,LayerRow>;order:readonly string[];branches:readonly LayerBranch[];totalCount:number;empty:LayerTreeSnapshot['empty'];
  disclosure:ReadonlyMap<string,ReadonlySet<string>>;drawDisclosure:ReadonlyMap<string,ReadonlySet<string>>;rename:Rename|null;drag:Drag|null;focus:Focus;reveal:{sequence:number;id:string}|null;
  connect(engine:LayersEngine):void;disconnect():void;isActive():boolean;publishTree():void;publishSelection():void;publishFields(patches:readonly LayerFieldPatch[],options?:{queryAffected?:boolean}):void;
  hasExpanded(pageId:string,id:string):boolean;changeDisclosure(change:LayerDisclosureChange,options?:LayerDisclosureOptions):void;
  restoreDisclosure(entries:readonly (readonly [string,readonly string[]])[]):void;serializeDisclosure():readonly (readonly [string,readonly string[]])[];prunePages(ids:readonly string[]):void;
  toggleDisclosure(id:string):void;select(id:string,modifiers?:LayerModifiers):boolean;visibility(id:string):boolean;lock(id:string):boolean;hover(id:string|null):boolean;contextMenu(id:string,x:number,y:number):boolean;run(command:LayersCommand):boolean;
  beginRename(id:string):boolean;editRename(value:string,session:number):void;commitRename(session?:number,options?:{focusCanvas?:boolean}):boolean;cancelRename(session?:number,options?:{focusCanvas?:boolean}):void;
  startDrag(id:string):boolean;overDrag(pointer:LayerPointer,rows:readonly LayerRowRect[]):boolean;drop(pointer:LayerPointer,rows:readonly LayerRowRect[]):boolean;endDrag(pointer?:LayerPointer,rows?:readonly LayerRowRect[]):boolean;leaveDrag():void;cancelDrag():void;
  isFocusCurrent(sequence:number):boolean;canApplyFocus(sequence:number):boolean;consumeFocus(sequence:number):void;applyCanvasFocus(sequence:number):void;consumeReveal(sequence:number):void;
}
const emptyContext:LayersContext=Object.freeze({scopeKey:'',pageId:'',active:false,query:''});
const noIds:readonly string[]=Object.freeze([]);
export function createLayersStore({focusEnvironment=()=>({activeElement:typeof document==='undefined'?null:document.activeElement,body:typeof document==='undefined'?null:document.body})}:{focusEnvironment?:()=>{activeElement:Element|null;body:Element|null}}={}) {
  let engine:LayersEngine|null=null,epoch=0,session=0,revealSequence=0;
  let paintedIds: readonly string[] = noIds;
  const rowListeners = new Map<string, Set<RowListener>>();
  const sparseUpdates = new WeakMap<LayersState['rows'], Iterable<string>>();
  return createStore<LayersState>()((set,get,api)=>{
    // A row observes its own metadata, inline draft, and drag indicators only.
    // Keep React's subscription work proportional to the affected rows, even
    // while typing in a large, fully expanded tree.
    api.subscribe((next, previous) => {
      if (!rowListeners.size) return;
      const dirty = new Set<string>();
      if (next.rows !== previous.rows) {
        const ids = sparseUpdates.get(next.rows) ?? rowListeners.keys();
        for (const id of ids) {
          if (previous.rows.get(id) !== next.rows.get(id)) dirty.add(id);
        }
      }
      if (next.rename !== previous.rename) {
        if (previous.rename) dirty.add(previous.rename.id);
        if (next.rename) dirty.add(next.rename.id);
      }
      if (next.drag?.id !== previous.drag?.id) {
        if (previous.drag) dirty.add(previous.drag.id);
        if (next.drag) dirty.add(next.drag.id);
      }
      if (next.drag?.target !== previous.drag?.target) {
        if (previous.drag?.target) dirty.add(previous.drag.target.rowId);
        if (next.drag?.target) dirty.add(next.drag.target.rowId);
      }
      for (const id of dirty) {
        const listeners = rowListeners.get(id);
        if (listeners) for (const listener of [...listeners]) listener(next, previous);
      }
    });
    const focus=(target:Focus['target'],id=''):Focus=>({sequence:get().focus.sequence+1,target,id,origin:target==='none'?null:focusEnvironment().activeElement});
    const scope=():LayersScope=>({scopeKey:get().context.scopeKey,pageId:get().context.pageId,...(get().context.mode?{mode:get().context.mode}:{})});
    const disclosureKey=()=>get().context.mode==='draw'?'drawDisclosure':'disclosure';
    const expanded=(pageId:string)=>get()[disclosureKey()].get(pageId)||new Set<string>();
    function readContext() {
      if(!engine)return false;
      const next=Object.freeze({...engine.context()}),previous=get().context;
      const changedScope=next.scopeKey!==previous.scopeKey,changedPage=next.pageId!==previous.pageId,changedMode=(next.mode||'layers')!==(previous.mode||'layers'),hidden=previous.active&&!next.active;
      if(changedScope||changedPage||changedMode||hidden){epoch++;paintedIds=noIds;set({context:next,rows:new Map(),order:noIds,branches:[],totalCount:0,empty:null,rename:null,drag:null,reveal:null,focus:focus('none'),...(changedScope?{disclosure:new Map(),drawDisclosure:new Map()}: {})});}
      else if(next.active!==previous.active||next.query!==previous.query)set({context:next});
      return next.active;
    }
    function live() {const ticket=epoch;return readContext()&&ticket===epoch;}
    function selectionRequests(selection: LayerSelectionSnapshot, rows: ReadonlyMap<string, LayerRow>,
      order: readonly string[], rename: Rename | null) {
      const previous = get().focus;
      const rowId = visibleLayerFocus(order, selection);
      // focusOwned also includes the inline input. A native publication during
      // editing must not blur it or override the explicit Enter/Escape handoff.
      let nextFocus = previous;
      if (!rename && previous.target !== 'canvas') {
        const origin = focusEnvironment().activeElement;
        const alreadyFocused = origin?.matches?.('.layer-row,.draw-layer-row') && origin.getAttribute('data-node-id') === rowId;
        if (selection.focusOwned && rowId && !alreadyFocused) {
          if (previous.target !== 'row' || previous.id !== rowId || previous.origin !== origin) {
            nextFocus = focus('row', rowId);
          }
        } else if (previous.target !== 'none') {
          nextFocus = focus('none');
        }
      }
      const pending = get().reveal;
      const id = selection.revealId;
      const reveal = !id || !rows.has(id) ? null : pending?.id === id ? pending : { sequence: ++revealSequence, id };
      return { focus: nextFocus, reveal };
    }
    function patchSelection(selection: LayerSelectionSnapshot) {
      const previous = get();
      const paint = layerSelectionPaint(previous.order, selection);
      let changed: Map<string, LayerRow> | undefined;
      // Include old highlights so deselection clears ancestors and separators.
      const affected = new Set([...paintedIds, ...paint.keys()]);
      paintedIds = [...paint.keys()];
      for (const id of affected) {
        const row = previous.rows.get(id);
        if (!row) continue;
        const next = paint.get(id) || EMPTY_ROW_PAINT;
        if (sameLayerPaint(row, next)) continue;
        changed ??= new Map(previous.rows);
        changed.set(id, Object.freeze({ ...row, ...next }));
      }
      const rows = changed || previous.rows;
      if (changed) sparseUpdates.set(changed, affected);
      const requests = selectionRequests(selection, rows, previous.order, previous.rename);
      if (changed || requests.focus !== previous.focus || requests.reveal !== previous.reveal) {
        set({ rows, ...requests });
      }
    }
    function publishTree() {
      if(!readContext()||!engine)return;
      const ticket=epoch,owner=engine,current=scope(),snapshot=owner.tree([...expanded(current.pageId)]);
      if(owner!==engine||ticket!==epoch||!readContext()||ticket!==epoch)return;
      const previous = get();
      const ids = snapshot.rows.map(row => row.id);
      const orderChanged = !sameIds(previous.order, ids);
      const order = orderChanged ? Object.freeze(ids) : previous.order;
      const paint = layerSelectionPaint(order, snapshot.selection);
      paintedIds = [...paint.keys()];
      const rows = new Map<string, LayerRow>();
      let changed = previous.rows.size !== order.length;
      for(const metadata of snapshot.rows){const before=previous.rows.get(metadata.id),nextPaint=paint.get(metadata.id)||EMPTY_ROW_PAINT;
        if(before&&sameLayerMetadata(before,metadata)&&sameLayerPaint(before,nextPaint))rows.set(metadata.id,before);
        else {changed=true;rows.set(metadata.id,Object.freeze({...copyLayerMetadata(metadata),...nextPaint}));}}
      const valid=new Set(snapshot.validExpandedIds),priorExpanded=expanded(current.pageId),disclosureChanged=valid.size!==priorExpanded.size||[...valid].some(id=>!priorExpanded.has(id));
      const key=disclosureKey(),disclosure=disclosureChanged?new Map(previous[key]).set(current.pageId,valid):previous[key];
      const rename=previous.rename&&rows.get(previous.rename.id)?.canRename?previous.rename:null;
      const topologyChanged = orderChanged || order.some(id => previous.rows.get(id)?.depth !== rows.get(id)?.depth);
      const drag = previous.drag && rows.get(previous.drag.id)?.canDrag ? previous.drag : null;
      // The tree already includes selection paint. Publish focus and scroll in
      // the same update, before treePublished can deliver a newer selection.
      const requests = selectionRequests(snapshot.selection, rows, order, rename);
      if (changed || orderChanged || previous.totalCount !== snapshot.totalCount || previous.empty !== snapshot.empty
        || disclosureChanged || rename !== previous.rename || drag !== previous.drag
        || requests.focus !== previous.focus || requests.reveal !== previous.reveal) {
        set({
          rows: changed ? rows : previous.rows,
          order,
          branches: topologyChanged ? layerBranches(snapshot.rows, previous.branches) : previous.branches,
          totalCount: snapshot.totalCount, empty: snapshot.empty, [key]: disclosure, rename, drag, ...requests,
        });
      }
      owner.treePublished(get().order,snapshot.totalCount,snapshot.empty);
      if(disclosureChanged)owner.persistDisclosure();
    }
    function run(command:LayersCommand) {if(!engine||!live())return false;return engine.run(command,scope());}
    function finishDrag(target:LayerDropTarget|null,expected:Drag) {
      const drag=get().drag;if(!drag||drag!==expected||!live()||drag.epoch!==epoch)return false;
      // Retire before synchronous engine render/drop/dragend can re-enter.
      set({drag:null});if(!target||!engine)return false;
      return engine.run({type:'reparent',ids:drag.ids,primaryId:drag.id,target},drag.scope);
    }
    return {
      subscribeRow(id, listener) {
        let listeners = rowListeners.get(id);
        if (!listeners) rowListeners.set(id, listeners = new Set());
        listeners.add(listener);
        return () => {
          if (listeners.delete(listener) && !listeners.size) rowListeners.delete(id);
        };
      },
      ready:false,context:emptyContext,rows:new Map(),order:noIds,branches:[],totalCount:0,empty:null,disclosure:new Map(),drawDisclosure:new Map(),rename:null,drag:null,focus:{sequence:0,target:'none',id:'',origin:null},reveal:null,
      connect(next){engine=next;epoch++;paintedIds=noIds;set({ready:true,context:emptyContext,rows:new Map(),order:noIds,branches:[],totalCount:0,empty:null,rename:null,drag:null,disclosure:new Map(),drawDisclosure:new Map(),reveal:null,focus:focus('none')});readContext();},
      disconnect(){engine=null;epoch++;paintedIds=noIds;set({ready:false,context:emptyContext,rows:new Map(),order:noIds,branches:[],totalCount:0,empty:null,rename:null,drag:null,disclosure:new Map(),drawDisclosure:new Map(),reveal:null,focus:focus('none')});},
      isActive:()=>readContext(),publishTree,
      publishSelection(){if(!readContext()||!engine)return;const ticket=epoch,selection=engine.selection();if(ticket===epoch&&readContext()&&ticket===epoch)patchSelection(selection);},
      publishFields(patches, { queryAffected = false } = {}) {
        if (!readContext()) return;
        if (queryAffected && get().context.query.trim()) { publishTree(); return; }
        const previous = get();
        let rows: Map<string, LayerRow> | undefined;
        for (const patch of patches) {
          const before = (rows ?? previous.rows).get(patch.id);
          if (!before) continue;
          const next = { ...before, ...patch };
          if (sameLayerMetadata(before, next)) continue;
          rows ??= new Map(previous.rows);
          rows.set(patch.id, Object.freeze({ ...before, ...copyLayerMetadata(next) }));
        }
        if (!rows) return;
        sparseUpdates.set(rows, patches.map(patch => patch.id));
        const rename = previous.rename && rows.get(previous.rename.id)?.canRename ? previous.rename : null;
        const drag = previous.drag && rows.get(previous.drag.id)?.canDrag ? previous.drag : null;
        set({ rows, rename, drag, ...(previous.rename && !rename ? { focus: focus('none') } : {}) });
      },
      hasExpanded(pageId,id){readContext();return expanded(pageId).has(id);},
      changeDisclosure(change, { publish = false, persist = false } = {}) {
        readContext();
        const prior = expanded(change.pageId);
        // Selecting a range can request the same already-open paths once per
        // selected child. Avoid cloning and scanning the entire page each time.
        if (!change.replace
          && !change.add?.some(id => id && !prior.has(id))
          && !change.remove?.some(id => prior.has(id))) return;
        const next = new Set(change.replace ?? prior);
        for (const id of change.add || []) if (id) next.add(id);
        for (const id of change.remove || []) next.delete(id);
        if (next.size === prior.size && [...next].every(id => prior.has(id))) return;
        const key = disclosureKey();
        set({ [key]: new Map(get()[key]).set(change.pageId, next) });
        if (publish) publishTree();
        if (persist) engine?.persistDisclosure();
      },
      restoreDisclosure(entries){readContext();set({disclosure:new Map(entries.map(([pageId,ids])=>[pageId,new Set(ids.filter(Boolean))]))});},
      serializeDisclosure(){readContext();return [...get().disclosure].map(([pageId,ids])=>[pageId,[...ids]] as const);},
      prunePages(ids){readContext();const valid=new Set(ids);set({disclosure:new Map([...get().disclosure].filter(([id])=>valid.has(id))),drawDisclosure:new Map([...get().drawDisclosure].filter(([id])=>valid.has(id)))});},
      toggleDisclosure(id){if(!live()||!get().rows.get(id)?.hasChildren)return;const pageId=get().context.pageId;get().changeDisclosure({pageId,...(expanded(pageId).has(id)?{remove:[id]}:{add:[id]})},{publish:true,persist:true});set({focus:focus('canvas')});},
      select(id,modifiers={}){if(!get().rows.has(id))return false;return run({type:'select',id,...modifiers});},
      visibility(id){return !!get().rows.get(id)?.canChangeVisibility&&run({type:'visibility',id});},
      lock(id){return !!get().rows.get(id)?.canLock&&run({type:'lock',id});},
      hover(id){return (!id||(!get().drag&&get().rows.has(id)))&&run({type:'hover',id});},
      contextMenu(id,x,y){return get().rows.has(id)&&run({type:'context-menu',id,x,y});},run,
      beginRename(id) {
        if (!live()) return false;
        const row = get().rows.get(id);
        if (!row?.canRename) return false;
        if (get().rename?.id === id) return true;
        set({ rename: { id, value: row.name, session: ++session, epoch, scope: scope() }, drag: null, focus: focus('rename', id) });
        return true;
      },
      editRename(value,id){const rename=get().rename;if(rename?.session===id&&live()&&rename.epoch===epoch&&rename.value!==value)set({rename:{...rename,value}});},
      commitRename(id,{focusCanvas=false}={}){const rename=get().rename;if(!rename||(id!==undefined&&rename.session!==id)||!live()||rename.epoch!==epoch||!engine)return false;
        set({rename:null,focus:focus(focusCanvas?'canvas':'none')});return engine.run({type:'rename',id:rename.id,name:rename.value},rename.scope);},
      cancelRename(id,{focusCanvas=false}={}){const rename=get().rename;if(rename&&(id===undefined||rename.session===id)){set({rename:null,focus:focus(focusCanvas?'canvas':'none')});}},
      startDrag(id){if(!live()||!engine||get().rename||!get().rows.get(id)?.canDrag)return false;const current=scope(),ticket=epoch,owner=engine,ids=Object.freeze([...owner.dragIds(id,current)]);
        if(!ids.length||!ids.includes(id)||owner!==engine||ticket!==epoch||!live()||ticket!==epoch)return false;set({drag:{id,ids,session:++session,epoch,scope:current,target:null}});return true;},
      overDrag(pointer, rows) {
        const drag = get().drag;
        if (!drag || !live() || drag.epoch !== epoch || !engine) return false;
        const owner = engine;
        const target = owner.resolveDrop(drag.ids, pointer, rows, drag.scope);
        if (owner !== engine || get().drag !== drag || !live() || drag.epoch !== epoch) return false;
        const prior = drag.target;
        if (prior === target || (prior && target && prior.rowId === target.rowId && prior.parentKey === target.parentKey
          && prior.index === target.index && prior.depth === target.depth && prior.placement === target.placement)) return !!target;
        set({ drag: { ...drag, target: target ? Object.freeze({ ...target }) : null } });
        return !!target;
      },
      drop(pointer,rows){const drag=get().drag;if(!drag||!live()||drag.epoch!==epoch||!engine)return false;return finishDrag(engine.resolveDrop(drag.ids,pointer,rows,drag.scope),drag);},
      leaveDrag() {
        const drag = get().drag;
        if (drag?.target) set({ drag: { ...drag, target: null } });
      },
      endDrag(pointer, rows) {
        const drag = get().drag;
        if (!drag || !live() || drag.epoch !== epoch || !engine) return false;
        // A wheel scroll or one final pointer move can occur after dragover.
        // A fresh miss also supersedes the old target.
        const target = pointer && rows ? engine.resolveDrop(drag.ids, pointer, rows, drag.scope) : drag.target;
        return finishDrag(target, drag);
      },
      cancelDrag(){if(get().drag)set({drag:null});},
      isFocusCurrent(sequence){return readContext()&&get().focus.sequence===sequence&&get().focus.target!=='none';},
      canApplyFocus(sequence){if(!get().isFocusCurrent(sequence))return false;const current=focusEnvironment();return layerFocusMayApply(get().focus.origin,current.activeElement,current.body);},
      consumeFocus(sequence){if(get().isFocusCurrent(sequence))set({focus:{...get().focus,target:'none',id:'',origin:null}});},
      applyCanvasFocus(sequence){if(get().isFocusCurrent(sequence)&&get().focus.target==='canvas'){if(get().canApplyFocus(sequence))engine?.focusCanvas();get().consumeFocus(sequence);}},
      consumeReveal(sequence){const ticket=epoch,reveal=get().reveal;if(!reveal||reveal.sequence!==sequence||!readContext()||ticket!==epoch||get().reveal!==reveal)return;set({reveal:null});engine?.revealConsumed?.(reveal.id);},
    };
  });
}
export const layersStore=createLayersStore();
