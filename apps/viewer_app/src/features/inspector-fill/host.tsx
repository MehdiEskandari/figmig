import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import { InspectorFillSection } from '../../components/organisms/InspectorFillSection';
import { InspectorFillAutocomplete } from './components/molecules/InspectorFillAutocomplete';
import { inspectorFillRowUi, type InspectorFillState } from './store';
import { createInspectorFillDomController, type InspectorFillDomController, type InspectorFillDomView, type InspectorFillHostPorts } from './dom-controller';
export type { InspectorFillHostPorts } from './dom-controller';
export function InspectorFillHost({store,ports,portal}:{store:StoreApi<InspectorFillState>;ports:InspectorFillHostPorts;portal?:HTMLElement|null}){
  const root=useRef<HTMLDivElement>(null),popup=useRef<HTMLDivElement>(null),controller=useRef<InspectorFillDomController|null>(null),[view,setView]=useState<InspectorFillDomView|null>(null),state=useStore(store,value=>value);
  useLayoutEffect(()=>{const element=root.current;if(!element)return;const owner=createInspectorFillDomController({store,root:element,popup:()=>popup.current,document:element.ownerDocument,window:element.ownerDocument.defaultView!,ports,onView:setView});controller.current=owner;return()=>{controller.current=null;owner.dispose();};},[store,ports]);
  const ready=!!controller.current&&!!state.sectionToken&&view?.token===state.sectionToken&&!!state.snapshot;
  useLayoutEffect(()=>{if(state.autocomplete)popup.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({block:'nearest'});},[state.autocomplete,state.activeOption]);
  return <><div ref={root} data-editor-inspector-fill-host="react" style={{display:'contents'}}>
    {ready&&<InspectorFillSection snapshot={state.snapshot!} callbacks={controller.current!.callbacks(state.sectionToken!)} open={state.ui.open??undefined} rowUi={inspectorFillRowUi(state)}/>}
  </div>{ready&&createPortal(<div ref={popup} data-inspector-fill-portals="true" style={{display:'contents'}}>
    {state.autocomplete&&view.autocomplete&&<InspectorFillAutocomplete catalog={state.autocomplete} active={state.activeOption} position={view.autocomplete} onChoose={index=>controller.current?.chooseOption(state.sectionToken!,index)}/>}
    {view.cursor&&<><div className="design-scrub-cursor" aria-hidden="true" style={{transform:`translate3d(${Math.round(view.cursor.x)}px,${Math.round(view.cursor.y-8)}px,0)`}}><svg width="46" height="15" viewBox="0 0 46 15" className="design-scrub-cursor-svg"><g transform="translate(2 3)"><path className="design-scrub-cursor-background" strokeWidth="2" fillRule="evenodd" d="M 15 4.5L 15 2L 11.5 5.5L 15 9L 15 6.5L 31 6.5L 31 9L 34.5 5.5L 31 2L 31 4.5Z"/><path className="design-scrub-cursor-foreground" fillRule="evenodd" d="M 15 4.5L 15 2L 11.5 5.5L 15 9L 15 6.5L 31 6.5L 31 9L 34.5 5.5L 31 2L 31 4.5Z"/></g></svg></div><div className="design-scrub-speed-toast" aria-hidden="true" data-scrub-speed-multiplier={view.cursor.speed}>Scrubbing at {view.cursor.speed}x</div></>}
  </div>,portal||document.body)}</>;
}
