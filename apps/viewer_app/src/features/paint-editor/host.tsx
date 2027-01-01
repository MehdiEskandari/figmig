import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand';
import type { PaintEditorState } from './store';
import { PaintEditor, PaintEditorProviderViewer, PaintEditorShader, PaintEditorShaderUpgrade } from './components';
import { createPaintEditorDomController, type PaintEditorDomController, type PaintEditorHostPorts, type PaintEditorHostView } from './dom-controller';
import { PaintDefinitionForm, PaintDefinitionAlias } from './components/nested';
import { paintDraftForSurface } from './dom-policy';
export type { PaintEditorHostPorts } from './dom-controller';

export interface PaintEditorHostProps {
  readonly store: StoreApi<PaintEditorState>;
  readonly ports: PaintEditorHostPorts;
  readonly portal?: HTMLElement | null;
  readonly nested?: ReactNode;
}
/** Stable portal and one controller per mount. Only the existing Zustand owner
 * carries UI/edits; browser capture, files, focus and placement stay private. */
export function PaintEditorHost({store,ports,portal,nested}:PaintEditorHostProps) {
  const root=useRef<HTMLDivElement>(null),controller=useRef<PaintEditorDomController|null>(null);
  const [view,setView]=useState<PaintEditorHostView|null>(null);
  const current=useStore(store,state=>state);
  useLayoutEffect(()=>{
    const element=root.current;if(!element)return;
    const owner=createPaintEditorDomController({store,root:element,document:element.ownerDocument,window:element.ownerDocument.defaultView!,ports,onView:setView});
    controller.current=owner;
    return()=>{controller.current=null;owner.dispose();};
  },[store,ports]);
  const snapshot=current.snapshot,token=current.editorToken,owner=controller.current;
  const ready=!!snapshot&&!!token&&!!owner&&view?.token===token;
  const main=ready?owner.callbacks(token):null;
  const stop=current.nestedSnapshot,index=stop?.target.gradientStopIndex;
  const stopCallbacks=ready&&stop&&index!==null&&index!==undefined?owner.callbacks(token,index):null;
  const children=<div ref={root} data-editor-paint-host="react" data-paint-host-collection={snapshot?.target.collection} data-paint-host-index={snapshot?.target.sourceIndex} style={{display:'contents'}}>
    {ready&&main&&<>
      <div data-paint-host-surface="main" style={{display:'contents'}}><PaintEditor snapshot={snapshot} callbacks={main} position={view.main} edit={paintDraftForSurface(current.edit)} descriptionTooltip={view.tooltip} idPrefix="editor-paint-main"/></div>
      {stop&&stopCallbacks&&<div data-paint-host-surface="stop" style={{display:'contents'}}><PaintEditor snapshot={stop} callbacks={stopCallbacks} position={view.stop} edit={paintDraftForSurface(current.edit,index!)} idPrefix="editor-paint-stop"/></div>}
      <PaintEditorShader snapshot={snapshot} callbacks={main} position={view.shader}/>
      <PaintEditorProviderViewer snapshot={snapshot} callbacks={main} position={view.provider}/>
      <PaintEditorShaderUpgrade snapshot={snapshot} callbacks={main}/>
      {nested}
    </>}
    {owner&&current.definitionToken&&current.definition&&view?.definitionToken===current.definitionToken&&
      <div data-paint-host-surface="definition" data-paint-definition-collection={current.definition.snapshot.collection} style={{display:'contents'}}><PaintDefinitionForm snapshot={current.definition.snapshot}
        edit={current.definition.edit} edits={current.definition.edits} callbacks={owner.definitionCallbacks(current.definitionToken)} position={view.definition}/>
        {current.definition.alias?.kind==='libraries'&&<PaintDefinitionAlias snapshot={current.definition.alias} callbacks={owner.definitionCallbacks(current.definitionToken)}
          edit={current.definition.edit} edits={current.definition.edits} position={view.alias}/>}
        {current.definition.alias?.kind==='custom'&&current.definitionCustom?.snapshot&&<PaintDefinitionCustom key={current.definitionToken} store={store}
          definitionToken={current.definitionToken} position={view.alias} fallback={current.definitionCustom}/>}</div>}
  </div>;
  return createPortal(children,portal||document.body);
}

/** A controller view over a nested slice of the one shared Zustand store. This
 * facade stores no state; native Custom edits use the same picker protocol. */
export function createDefinitionCustomStoreView(store:StoreApi<PaintEditorState>,definitionToken:string,fallback:PaintEditorState):StoreApi<PaintEditorState> {
  const current=()=>store.getState().definitionToken===definitionToken?store.getState().definitionCustom:null;
  const close=()=>{if(current())store.getState().definitionCommand(definitionToken,{kind:'alias-close'});};
  const selectTab=(tab:'custom'|'libraries')=>{
    const slice=current();if(!slice)return false;
    if(slice.edit){const done=slice.finish('blur');if(!done?.accepted||!['committed','unchanged'].includes(done.status)||!current())return false;}
    return store.getState().definitionCommand(definitionToken,{kind:'alias-tab',tab}).accepted;
  };
  const project=(state:PaintEditorState)=>{
    const slice=state.definitionToken===definitionToken?state.definitionCustom:null;
    return slice?{...slice,close,selectTab}:{...fallback,editorToken:null,snapshot:null,nestedSnapshot:null,edit:null,pending:null,close,selectTab};
  };
  return {getState:()=>project(store.getState()),getInitialState:()=>project(store.getInitialState()),
    setState(){throw new Error('Definition Custom state is owned by the shared Paint store');},
    subscribe(listener){return store.subscribe((state,previous)=>{if(state.definitionCustom!==previous.definitionCustom||state.definitionToken!==previous.definitionToken)listener(project(state),project(previous));});}};
}
function PaintDefinitionCustom({store,definitionToken,position,fallback}:{store:StoreApi<PaintEditorState>;definitionToken:string;position:PaintEditorHostView['alias'];fallback:PaintEditorState}) {
  const element=useRef<HTMLDivElement>(null),controller=useRef<PaintEditorDomController|null>(null),origin=useRef(position);origin.current=position;
  const facade=useMemo(()=>createDefinitionCustomStoreView(store,definitionToken,fallback),[store,definitionToken]);
  const current=useStore(store,state=>state.definitionToken===definitionToken?state.definitionCustom:null);
  const [view,setView]=useState<PaintEditorHostView|null>(null);
  useLayoutEffect(()=>{const root=element.current;if(!root)return;
    const owner=createPaintEditorDomController({store:facade,root,document:root.ownerDocument,window:root.ownerDocument.defaultView!,
      ports:{placement:()=>origin.current,returnFocus:()=>root.parentElement?.querySelector<HTMLElement>('[data-paint-nested-definition]')||null},onView:setView});
    controller.current=owner;return()=>{controller.current=null;owner.dispose();};
  },[facade]);
  useLayoutEffect(()=>controller.current?.refresh(true),[position.left,position.top,position.availableHeight]);
  const token=current?.editorToken,owner=controller.current,snapshot=current?.snapshot;
  const stop=current?.nestedSnapshot,index=stop?.target.gradientStopIndex;
  return <div ref={element} data-paint-definition-custom-host="true" style={{display:'contents'}}>
    {token&&snapshot&&owner&&view?.token===token&&<><div data-paint-host-surface="main" style={{display:'contents'}}><PaintEditor snapshot={snapshot}
      callbacks={owner.callbacks(token)} position={view.main} edit={paintDraftForSurface(current.edit)} idPrefix="editor-paint-definition-custom"/></div>
      {stop&&index!==null&&index!==undefined&&<div data-paint-host-surface="stop" style={{display:'contents'}}><PaintEditor snapshot={stop}
        callbacks={owner.callbacks(token,index)} position={view.stop} edit={paintDraftForSurface(current.edit,index)} idPrefix="editor-paint-definition-stop"/></div>}</>}
  </div>;
}
