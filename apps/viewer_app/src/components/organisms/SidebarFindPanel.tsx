import { useEffect, useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { sidebarFindStore as store } from '../../features/sidebar-find/store';
import { scheduleSidebarFindFocusReturn, sidebarFindKeyboardAction } from '../../features/sidebar-find/policy';
import { SidebarFindIcon } from '../atoms/SidebarFindIcon';
import { SidebarFindResults } from '../molecules/SidebarFindResults';
const visible=(node:HTMLElement|null):node is HTMLElement=>!!node?.isConnected&&node.getClientRects().length>0&&!node.closest('[hidden],[inert]');
export function SidebarFindPanel() {
  const state=useStore(store),root=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null);
  const closingFocus=useRef<{sequence:number;origin:Element|null}|null>(null);
  const close=()=>{
    closingFocus.current={sequence:store.getState().focus.sequence+1,origin:document.activeElement};
    store.getState().close({clearQuery:true,restoreFocus:true});
  };
  const shown=state.open&&state.context.available&&!state.context.suppressed;
  useLayoutEffect(()=>{
    const {sequence,target}=state.focus;if(!sequence||target==='none')return;
    if(target==='input'){if(visible(input.current)){input.current.focus({preventScroll:true});input.current.select();}return;}
    const origin=closingFocus.current?.sequence===sequence?closingFocus.current.origin:document.activeElement;
    return scheduleSidebarFindFocusReturn({origin,active:()=>document.activeElement,idle:()=>document.body,
      current:()=>!store.getState().open&&store.getState().focus.sequence===sequence,
      restore:()=>{const prior=store.getState().returnFocus;const next=visible(prior)?prior:document.getElementById('pages-find-button');if(visible(next))next.focus({preventScroll:true});},
      schedule:requestAnimationFrame,cancel:cancelAnimationFrame,
    });
  },[state.focus.sequence]);
  useEffect(()=>{
    if(!shown)return;
    // Escape must precede the canvas selection-clear listener when focus has
    // moved out of Find, while a visible peer menu/dialog keeps its own Escape.
    const escape=(event:KeyboardEvent)=>{if(event.key!=='Escape'||event.defaultPrevented||event.target instanceof Node&&root.current?.contains(event.target))return;const peer=[...document.querySelectorAll<HTMLElement>('[role="menu"],[role="dialog"],[role="listbox"]')].some(node=>!root.current?.contains(node)&&visible(node));if(peer)return;event.preventDefault();event.stopImmediatePropagation();close();};
    document.addEventListener('keydown',escape,true);return()=>document.removeEventListener('keydown',escape,true);
  },[shown]);
  return <div ref={root} className={`sidebar-search-panel${shown?' is-open':''}`} id="sidebar-search-panel" data-testid="search-sidebar" data-editor-sidebar-find="react" hidden={!shown} onKeyDown={event=>{
    // Find owns keyboard focus. Editing defaults remain native, but the same
    // key must never also nudge/delete a canvas selection or start Space pan.
    event.stopPropagation();if(event.key==='Escape'){event.preventDefault();close();}
  }}>
    <div className="sidebar-canvas-search-bar"><label className="sidebar-canvas-search-field"><span className="sidebar-canvas-search-label">Find</span><span className="sidebar-canvas-search-icon" aria-hidden="true"><SidebarFindIcon name="search"/></span><textarea ref={input} id="sidebar-canvas-search-input" className="sidebar-canvas-search-input" placeholder="Find…" rows={1} aria-description="Results will update as you type" spellCheck={false} autoComplete="off" role="combobox" aria-controls="sidebar-search-results" aria-expanded={state.open} aria-activedescendant={state.results.length?`sidebar-find-result-${state.activeIndex}`:undefined} value={state.query} onChange={event=>state.setQuery(event.currentTarget.value)} onKeyDown={event=>{if(event.nativeEvent.isComposing)return;const action=sidebarFindKeyboardAction(event.key,state.results.length);if(action==='native'||action==='close')return;event.preventDefault();event.stopPropagation();if(action==='activate')state.activateCurrent();else state.move(action);}}/></label><button className="sidebar-canvas-search-action" type="button" aria-label="Settings" title="Settings" data-action="open-search-settings" onClick={state.showSettings}><SidebarFindIcon name="settings"/></button><button className="sidebar-canvas-search-action" type="button" aria-label="Close" title="Close" data-action="close-sidebar-find" onClick={close}><SidebarFindIcon name="close"/></button></div>
    <div className="sidebar-search-results" id="sidebar-search-results" role="listbox">{state.open&&state.query.trim()&&<SidebarFindResults results={state.results} index={state.activeIndex} pageName={state.context.pageName} onActivate={result=>state.activate(result.kind,result.id)}/>}</div>
  </div>;
}
