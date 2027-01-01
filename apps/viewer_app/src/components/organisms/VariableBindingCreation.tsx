import {useLayoutEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {useStore} from 'zustand';
import {variableBindingCreationStore} from '../../features/variable-binding-creation/store';
import {BindingCreationForm} from '../../features/variable-binding-creation/components/molecules/BindingCreationForm';

export function VariableBindingCreation() {
  const state=useStore(variableBindingCreationStore),root=useRef<HTMLDivElement>(null),token=state.scope?.token;
  const store=()=>variableBindingCreationStore.getState();
  const current=()=>store().scope?.token===token&&store().scope?.revision===state.scope?.revision&&store().isCurrent();
  const focusToggle=()=>{if(current())root.current?.querySelector<HTMLButtonElement>('[data-variable-binding-create-collection-toggle]')?.focus({preventScroll:true});};
  useLayoutEffect(()=>{
    if(!token||!current())return;
    const input=root.current?.querySelector<HTMLInputElement>('[data-variable-binding-create-name]');input?.focus({preventScroll:true});input?.select();
    const resize=()=>store().publish();window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);
  },[token]);
  useLayoutEffect(()=>{
    if(!state.menuOpen||!current())return;
    root.current?.querySelectorAll<HTMLButtonElement>('[data-variable-binding-create-collection]')[state.activeIndex]?.focus({preventScroll:true});
  },[token,state.menuOpen,state.activeIndex]);
  if(!state.view||!state.scope?.available)return null;
  const view=state.view;
  const choose=(id:string)=>{if(!current())return;store().choose(id);focusToggle();};
  const create=()=>{if(!current())return;if(!store().create()&&current()){
    const input=root.current?.querySelector<HTMLInputElement>('[data-variable-binding-create-name]');input?.focus({preventScroll:true});input?.select();
  }};
  return createPortal(<div className="design-flyout-root" ref={root} data-variable-binding-creation-owner="react"
    onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onKeyDown={event=>{
      event.stopPropagation();if(!current()||event.nativeEvent.isComposing||store().composing)return;
      if(event.key==='Escape'){event.preventDefault();if(store().menuOpen){store().closeMenu();focusToggle();}else store().close();return;}
      const element=event.target as HTMLElement,option=element.closest('[data-variable-binding-create-collection]');
      if(store().menuOpen&&['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
        event.preventDefault();const count=view.collections.length;store().move(event.key==='Home'?0:event.key==='End'?count-1:state.activeIndex+(event.key==='ArrowDown'?1:-1));return;
      }
      if(option&&['Enter',' '].includes(event.key)){event.preventDefault();choose(option.getAttribute('data-variable-binding-create-collection')||'');return;}
      if(element.hasAttribute('data-variable-binding-create-collection-toggle')&&['ArrowDown','ArrowUp'].includes(event.key)){
        event.preventDefault();store().toggleMenu(event.key==='ArrowDown'?'first':'last');return;
      }
      if(event.key==='Tab'&&!store().menuOpen){
        const controls=Array.from(root.current?.querySelectorAll<HTMLElement>('[data-variable-binding-create-collection-toggle],[data-variable-binding-create-name],[data-variable-binding-create-value],[data-variable-binding-create-submit],[data-variable-binding-create-close]')||[])
          .filter(control=>!control.hasAttribute('disabled'));
        if(!controls.length)return;event.preventDefault();const index=controls.indexOf(document.activeElement as HTMLElement);
        controls[(index+(event.shiftKey?-1:1)+controls.length)%controls.length]?.focus({preventScroll:true});
      }
    }}>
    <BindingCreationForm state={state} draft={(...args)=>{if(current())store().draft(...args);}} toggle={()=>{if(current())store().toggleMenu();}}
      choose={choose} create={create} close={()=>{if(current())store().close();}}/>
  </div>,document.body);
}
