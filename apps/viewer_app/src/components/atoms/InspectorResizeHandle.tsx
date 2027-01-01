import {useEffect,useRef} from 'react';
import {useStore} from 'zustand';
import {inspectorFrameStore as store} from '../../features/inspector-frame/store';
let resizeChromeOwner:symbol|null=null;
export function InspectorResizeHandle() {
 const layout=useStore(store,value=>value.layout),gesture=useStore(store,value=>value.resize),handle=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!gesture)return;
  const element=handle.current,owner=Symbol('Inspector resize'),body=document.body,oldCursor=body.style.getPropertyValue('--aside-resize-cursor'),oldClass=body.classList.contains('is-aside-resizing');
  resizeChromeOwner=owner;body.classList.add('is-aside-resizing');body.style.setProperty('--aside-resize-cursor','w-resize');
  const move=(event:PointerEvent)=>{if(store.getState().moveResize(event.pointerId,event.clientX)){event.preventDefault();event.stopPropagation();}};
  const finish=(event:PointerEvent)=>{if(store.getState().finishResize(event.pointerId,event.type==='pointercancel')){event.preventDefault();event.stopPropagation();}};
  const cancel=()=>store.getState().finishResize(gesture.pointerId,true);
  const keyboard=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.isComposing&&cancel()){event.preventDefault();event.stopPropagation();}};
  window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',finish,true);window.addEventListener('pointercancel',finish,true);window.addEventListener('keydown',keyboard,true);window.addEventListener('blur',cancel);
  return ()=>{
   window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',finish,true);window.removeEventListener('pointercancel',finish,true);window.removeEventListener('keydown',keyboard,true);window.removeEventListener('blur',cancel);
   if(element?.hasPointerCapture?.(gesture.pointerId))element.releasePointerCapture(gesture.pointerId);
   if(resizeChromeOwner===owner){resizeChromeOwner=null;if(body.style.getPropertyValue('--aside-resize-cursor')==='w-resize'){if(oldCursor)body.style.setProperty('--aside-resize-cursor',oldCursor);else body.style.removeProperty('--aside-resize-cursor');if(!oldClass)body.classList.remove('is-aside-resizing');}}
  };
 },[gesture]);
 const value=layout?.value||0,text=layout?`${value} pixels${value<=layout.min?' (min)':value>=layout.max?' (max)':''}`:'';
 return <div ref={handle} className="aside-width-resizer aside-width-resizer--inspector" id="inspector-width-resizer" tabIndex={layout?.canResize?0:-1} role="slider" aria-label="Resize handle" aria-orientation="horizontal" aria-disabled={!layout?.canResize} aria-valuemin={layout?.min} aria-valuemax={layout?.max} aria-valuenow={layout?.value} aria-valuetext={text||undefined}
  onPointerDown={event=>{if(event.button!==0||!store.getState().beginResize(event.pointerId,event.clientX))return;event.preventDefault();event.stopPropagation();event.currentTarget.setPointerCapture(event.pointerId);}}
  onLostPointerCapture={event=>store.getState().finishResize(event.pointerId,true)}
  onKeyDown={event=>{if(event.nativeEvent.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;if(store.getState().resizeByKey(event.key,event.shiftKey?1:10)){event.preventDefault();event.stopPropagation();}}}/>;
}
