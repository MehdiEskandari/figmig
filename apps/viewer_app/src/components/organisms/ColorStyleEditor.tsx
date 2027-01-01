import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { colorStyleEditorStore } from '../../features/color-style-editor/store';
import { PaintLocalStyleEditor } from '../../features/paint-editor/components/nested/organisms/PaintLocalStyleEditor';
import type { PaintNestedCallbacks } from '../../features/paint-editor/components/nested/types';

/** Both nested and independent local-style entrances use the same Atomic form. */
export function ColorStyleEditor() {
  const state=useStore(colorStyleEditorStore), root=useRef<HTMLDivElement>(null), token=state.scope?.token;
  useLayoutEffect(() => {
    if(!token||!state.snapshot)return;
    const win=window;
    root.current?.querySelector<HTMLInputElement>('[data-paint-nested-field="style-metadata:name"]')?.focus({preventScroll:true});
    root.current?.querySelector<HTMLInputElement>('[data-paint-nested-field="style-metadata:name"]')?.select();
    const resize=()=>colorStyleEditorStore.getState().publish();
    win.addEventListener('resize',resize);return()=>win.removeEventListener('resize',resize);
  },[token]);
  if(!state.snapshot||!state.position)return null;
  const current=()=>{const scope=colorStyleEditorStore.getState().scope;return scope?.available===true
    && scope.token===state.scope?.token&&scope.revision===state.scope?.revision;};
  const callbacks:PaintNestedCallbacks={
    command: command=>{if(current())colorStyleEditorStore.getState().command(command);},
    field(control,event) {
      if(!current())return;
      const store=colorStyleEditorStore.getState();
      if(event.kind==='input')store.draft(control,event.value,event.composing);
      else if(event.kind==='composition-start'||event.kind==='composition-end')store.draft(control,event.value,event.kind==='composition-start');
      else if(event.kind==='blur')store.finish();
      else if(event.kind==='key') {
        if(event.event.key==='Escape'){store.cancel();store.close();return true;}
        if(event.event.key==='Enter'&&event.event.currentTarget.tagName!=='TEXTAREA'){store.finish(true);return true;}
      }
    },
    key(_surface,event) {
      if(!current())return true;
      if(event.key==='Escape'){colorStyleEditorStore.getState().close();return true;}
      return event.key==='Enter';
    }, menuKey:()=>false,
  };
  return createPortal(<div className="design-flyout-root" ref={root} data-color-style-editor-owner="react" data-readonly-allowed="true"
    onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()}>
    <PaintLocalStyleEditor snapshot={state.snapshot} position={state.position} callbacks={callbacks} edit={state.edit} idPrefix="color-style-definition"/>
  </div>,document.body);
}
