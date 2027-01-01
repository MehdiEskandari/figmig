import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useStore} from 'zustand';
import {editorContextMenuStore as store} from '../../features/context-menu/store';
import {handleEditorContextMenuKeydown,menuModifiers} from '../../features/context-menu/policy';
import {layoutEditorContextMenus,revealContextMenuItem} from '../../features/context-menu/layout';
import type {EditorContextMenuLevel as Level,EditorContextMenuRect as Rect} from '../../features/context-menu/types';
import {EditorContextMenuItem} from '../molecules/EditorContextMenuItem';
const ids=['context-menu','context-submenu','context-nested-submenu'] as const;
const labels=['Context menu','Context submenu','Nested context submenu'] as const;
const rect=(element:HTMLElement):Rect=>{const value=element.getBoundingClientRect();return {left:value.left,right:value.right,top:value.top,bottom:value.bottom,width:value.width,height:value.height};};
export function EditorContextMenu() {
  const request=useStore(store,state=>state.request),surfaces=useStore(store,state=>state.surfaces),focus=useStore(store,state=>state.focus),restore=useStore(store,state=>state.restore);
  const root=useRef<HTMLDivElement>(null),nodes=useRef<(HTMLDivElement|null)[]>([]),[viewportRevision,setViewportRevision]=useState(0);
  useLayoutEffect(()=>{
    if(!request)return;
    layoutEditorContextMenus({request,surfaces,elements:nodes.current,viewportWidth:window.innerWidth,viewportHeight:window.innerHeight,isCurrent:()=>store.getState().request?.id===request.id&&store.getState().isOpen(),retireChildren:level=>store.getState().retireChildren(level)});
  },[request,surfaces,viewportRevision]);
  useLayoutEffect(()=>{
    if(!focus)return;const frame=requestAnimationFrame(()=>{
      if(!store.getState().isFocusCurrent(focus.sequence))return;
      if(!store.getState().canApplyFocus(focus.sequence)){store.getState().consumeFocus(focus.sequence);return;}
      const surface=nodes.current[focus.level],target=focus.key?surface?.querySelector<HTMLElement>(`[data-editor-context-key="${CSS.escape(focus.key)}"]`):surface;
      if(target?.isConnected&&target.getClientRects().length&&!target.closest('[hidden],[inert]')){if(focus.key&&revealContextMenuItem(target))setViewportRevision(value=>value+1);target.focus({preventScroll:true});}
      store.getState().consumeFocus(focus.sequence);
    });return()=>cancelAnimationFrame(frame);
  },[focus?.sequence]);
  useLayoutEffect(()=>{if(!restore)return;const frame=requestAnimationFrame(()=>store.getState().applyRestore(restore.sequence));return()=>cancelAnimationFrame(frame);},[restore?.sequence]);
  useEffect(()=>{
    if(!request)return;
    const outside=(event:MouseEvent)=>{if(event.target instanceof Element&&!root.current?.contains(event.target)&&!event.target.closest('[data-page-menu],[data-node-menu]'))store.getState().close();};
    const resize=()=>setViewportRevision(value=>value+1);
    document.addEventListener('click',outside);window.addEventListener('resize',resize);
    return()=>{document.removeEventListener('click',outside);window.removeEventListener('resize',resize);};
  },[request?.id]);
  return <div ref={root} data-editor-context-menu="react" style={{display:'contents'}}>{ids.map((id,index)=>{
    const level=index as Level,surface=surfaces[index],child=surfaces[index+1];
    return <div key={id} ref={node=>{nodes.current[index]=node;}} id={id} className={`context-menu${index?' is-submenu':''}${index===2?' is-nested-submenu':''}${index===0&&request?.surfaceClass?` ${request.surfaceClass}`:''}`} hidden={!surface} tabIndex={-1} role="menu" aria-label={labels[index]}
      onClick={event=>event.stopPropagation()} onKeyUp={event=>event.stopPropagation()}
      onKeyDown={event=>{const button=event.target instanceof Element?event.target.closest<HTMLElement>('[data-editor-context-key]'):null,key=button?.dataset.editorContextKey||'',item=surface?.items.find(item=>item.type==='action'&&item.key===key);handleEditorContextMenuKeydown(event,level,item?.type==='action'&&item.submenu&&!item.disabled,{close:restoreFocus=>store.getState().close(restoreFocus),back:container=>store.getState().back(level,container),move:value=>store.getState().move(level,value),enter:()=>{if(button)store.getState().enter(level,key,rect(button),true);},activate:()=>{void store.getState().activate(level,key,menuModifiers(event));}});}}>
      {surface&&<div className="context-menu-scroll" onScroll={()=>setViewportRevision(value=>value+1)}>{surface.items.map(item=>item.type==='divider'?<div key={item.key} className="context-menu-divider" role="separator"/>:<EditorContextMenuItem key={item.key} item={item} level={level} focused={surface.focusKey===item.key} expanded={child?.parentKey===item.key}
        onHover={event=>{if(event.type==='focus')store.getState().focusItem(level,item.key,rect(event.currentTarget));else store.getState().highlight(level,item.key,rect(event.currentTarget));}}
        onActivate={event=>{event.stopPropagation();if(item.disabled)return;if(item.submenu){store.getState().enter(level,item.key,rect(event.currentTarget),true);}else void store.getState().activate(level,item.key,menuModifiers(event));}}/>)}</div>}
    </div>;
  })}</div>;
}
