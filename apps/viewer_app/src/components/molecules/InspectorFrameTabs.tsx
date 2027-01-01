import {useLayoutEffect,useRef} from 'react';
import {useStore} from 'zustand';
import {inspectorFrameStore as store} from '../../features/inspector-frame/store';
import {inspectorTabs,inspectorTabVisible,isolateInspectorButtonKey} from '../../features/inspector-frame/policy';
import type {InspectorTab} from '../../features/inspector-frame/types';
export function InspectorFrameTabs() {
 const frame=useStore(store,value=>value.frame),focus=useStore(store,value=>value.focus),root=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{if(!focus)return;if(store.getState().canApplyFocus(focus.sequence))root.current?.querySelector<HTMLButtonElement>(`[data-inspector-tab="${focus.tab}"]`)?.focus({preventScroll:true});store.getState().consumeFocus(focus.sequence);},[focus]);
 const dev=frame?.route==='dev-inspect'||frame?.route==='dev-plugins';
 return <><div className="inspector-comments-title" id="inspector-comments-title" hidden={!frame||frame.route!=='comments'}>Comments</div>
  <div ref={root} className={`inspector-tabs${frame?.route==='motion'?' is-motion-mode':''}${dev?' is-dev-mode':''}`} role="tablist" aria-orientation="horizontal" hidden={!frame||frame.route==='comments'}
   onKeyDown={event=>{if(event.nativeEvent.isComposing||event.altKey||event.metaKey||event.ctrlKey)return;const id=(event.target as HTMLElement).closest<HTMLElement>('[data-inspector-tab]')?.dataset.inspectorTab;if(id&&store.getState().navigateTab(id,event.key)){event.preventDefault();event.stopPropagation();}else isolateInspectorButtonKey(event);}}
   onKeyUp={isolateInspectorButtonKey}>
   {inspectorTabs.map(tab=><button key={tab.id} className={`inspector-tab${tab.kind==='normal'?'':` inspector-tab--${tab.kind}`}${frame?.route===tab.id?' is-active':''}`} type="button" role="tab" aria-selected={frame?.route===tab.id} tabIndex={frame?.route===tab.id&&!tab.disabled?0:-1} data-inspector-tab={tab.id} disabled={tab.disabled} hidden={!frame||!inspectorTabVisible(frame,tab.id)} onClick={()=>{if(!tab.disabled)store.getState().activateTab(tab.id as InspectorTab);}}><span className="inspector-tab-strong" aria-hidden="true">{tab.label}</span><span>{tab.label}</span>{tab.id==='motion'&&<small>Beta</small>}</button>)}
  </div></>;
}
