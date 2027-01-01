import { useEffect,useLayoutEffect,useRef } from 'react';
import { useStore } from 'zustand';
import { assetsStore as store } from '../../features/assets/store';
import { ASSETS_DRAG_MIME,isolateAssetsButtonActivation } from '../../features/assets/policy';
import { AssetsToolbar } from '../molecules/AssetsToolbar';
import { AssetsLibraryCard } from '../molecules/AssetsLibraryCard';
import { AssetsResult } from '../molecules/AssetsResult';
import { AssetsDetails } from './AssetsDetails';
import { AssetsSettings } from './AssetsSettings';
import { ComponentBrowser } from './ComponentBrowser';
export function AssetsPanel() {
  const mode=useStore(store,state=>state.ready?state.context.mode:'none'),projection=useStore(store,state=>state.projection),query=useStore(store,state=>state.query);
  const details=useStore(store,state=>state.details),settingsOpen=useStore(store,state=>state.settingsOpen),focus=useStore(store,state=>state.focus),drag=useStore(store,state=>state.drag),root=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(mode==='none'||focus.target==='none')return;
    const frame=requestAnimationFrame(()=>{
      if(!store.getState().isFocusCurrent(focus.sequence))return;
      if(!store.getState().canApplyFocus(focus.sequence)){store.getState().consumeFocus(focus.sequence);return;}
      const selectors={search:'[data-assets-search]',details:'[data-assets-component-details-dialog]',result:`button[data-assets-component-result-id="${CSS.escape(focus.id)}"]`,component:`.components-browser .layer-row[data-node-id="${CSS.escape(focus.id)}"]`,settings:focus.id?`[data-assets-setting-action="${CSS.escape(focus.id)}"]`:'[data-assets-settings-toggle]',none:''};
      const target=root.current?.querySelector<HTMLElement>(selectors[focus.target])||(focus.target==='result'?root.current?.querySelector<HTMLElement>('[data-assets-search]'):null);
      if(target?.isConnected&&target.getClientRects().length&&!target.closest('[hidden],[inert]')){target.focus({preventScroll:true});if(focus.target==='component')target.scrollIntoView({block:'nearest'});}
      store.getState().consumeFocus(focus.sequence);
    });return()=>cancelAnimationFrame(frame);
  },[mode,focus.sequence]);
  useEffect(()=>{
    if(mode!=='assets')return;
    const stage=document.getElementById('scene-stage');if(!stage)return;
    const current=()=>{store.getState().isActive();return store.getState().drag;};
    const over=(event:DragEvent)=>{const active=current();if(!active)return;if(store.getState().overDrag(active.session,{x:event.clientX,y:event.clientY})){event.preventDefault();event.stopPropagation();if(event.dataTransfer)event.dataTransfer.dropEffect='copy';}};
    const leave=(event:DragEvent)=>{if(event.relatedTarget instanceof Node&&stage.contains(event.relatedTarget))return;const active=current();if(active)store.getState().leaveDrag(active.session);};
    const drop=(event:DragEvent)=>{const active=current();if(!active)return;event.preventDefault();event.stopPropagation();const id=event.dataTransfer?.getData(ASSETS_DRAG_MIME)||event.dataTransfer?.getData('text/plain').replace(/^figmig-component:/,'');if(id!==active.sourceId){store.getState().cancelDrag();return;}store.getState().drop(active.session,{x:event.clientX,y:event.clientY});};
    const cancel=(event:KeyboardEvent)=>{if(event.key==='Escape'&&current()){event.preventDefault();event.stopImmediatePropagation();store.getState().cancelDrag();}};
    stage.addEventListener('dragover',over);stage.addEventListener('dragleave',leave);stage.addEventListener('drop',drop);document.addEventListener('keydown',cancel,true);
    return()=>{stage.removeEventListener('dragover',over);stage.removeEventListener('dragleave',leave);stage.removeEventListener('drop',drop);document.removeEventListener('keydown',cancel,true);stage.classList.remove('is-assets-component-drop-target');};
  },[mode]);
  useLayoutEffect(()=>{const stage=document.getElementById('scene-stage');stage?.classList.toggle('is-assets-component-drop-target',mode==='assets'&&!!drag?.point);},[mode,drag?.point]);
  useEffect(()=>{
    if(!settingsOpen||mode!=='assets')return;
    const outside=(event:PointerEvent)=>{if(event.target instanceof Element&&!event.target.closest('[data-assets-settings-toggle],.assets-browser-popover'))store.getState().closeSettings();};
    document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
  },[settingsOpen,mode]);
  return <div ref={root} onKeyDown={event=>isolateAssetsButtonActivation(event,event.target instanceof Element&&!!event.target.closest('button'))} data-editor-assets="react" hidden={mode==='none'} style={{display:mode==='none'?undefined:'contents'}}>
    {mode==='components'&&<ComponentBrowser/>}
    {mode==='assets'&&<div className="assets-browser"><AssetsToolbar/>{settingsOpen&&<AssetsSettings/>}<div className="assets-browser-heading">{query.trim()?`${projection.results.length.toLocaleString('en-US')} results`:'All libraries'}</div>
      {query.trim()?<div className="assets-component-results" role="group" aria-label="Component search results">{projection.results.length?projection.results.map(item=><AssetsResult key={item.id} item={item}/>):<div className="empty assets-browser-empty">No components match your search.</div>}</div>:<div className="assets-browser-list">{projection.libraries.map(library=><AssetsLibraryCard key={library.key} library={library} onSelect={()=>store.getState().library(library.key)}/>)}</div>}
      {details&&<AssetsDetails key={details.session} item={details.item}/>}
    </div>}
  </div>;
}
