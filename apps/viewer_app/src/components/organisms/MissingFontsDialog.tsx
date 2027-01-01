import { useEffect, useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { missingFontsStore as store } from '../../features/missing-fonts/store';
import { MissingFontIcon } from '../atoms/MissingFontIcon';
import { MissingFontFamily } from '../molecules/MissingFontFamily';
import { MissingFontPicker } from '../molecules/MissingFontPicker';
const visible=(node:HTMLElement|null):node is HTMLElement=>!!node?.isConnected&&node.getClientRects().length>0&&!node.closest('[hidden],[inert]');
export function MissingFontsDialog() {
  const state=useStore(store),shell=useRef<HTMLDivElement>(null),dialog=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{const root=document.getElementById('missing-fonts-modal-root');if(root)root.hidden=!state.open;return()=>{if(root)root.hidden=true;};},[state.open]);
  useLayoutEffect(()=>{
    const {sequence,target,id}=state.focus;if(!sequence)return;
    if(target==='return') {
      // Sidebar/header is a separate React root and becomes visible after the
      // native sidebar context is restored. Do not focus a retired session.
      const frame=requestAnimationFrame(()=>{if(store.getState().open||store.getState().focus.sequence!==sequence)return;const previous=store.getState().returnFocus;if(visible(previous))previous.focus({preventScroll:true});else [...document.querySelectorAll<HTMLElement>('#missing-fonts-trigger,#sidebar-menu-trigger,#sidebar-left-rail-main-menu-trigger')].find(visible)?.focus({preventScroll:true});});
      return()=>cancelAnimationFrame(frame);
    }
    let element:HTMLElement|null|undefined=dialog.current;
    if(target==='family')element=[...shell.current?.querySelectorAll<HTMLElement>('[data-missing-font-toggle]')||[]].find(node=>node.dataset.missingFontToggle===id);
    if(target==='trigger')element=[...shell.current?.querySelectorAll<HTMLElement>('[data-missing-font-style-id]')||[]].find(node=>node.dataset.missingFontStyleId===id);
    if(target==='search')element=shell.current?.querySelector<HTMLElement>('[data-missing-font-picker-search]');
    if(target==='option')element=[...shell.current?.querySelectorAll<HTMLElement>('[data-missing-font-option-id]')||[]].find(node=>node.dataset.missingFontOptionId===id);
    if(visible(element||null))element!.focus({preventScroll:true});
  },[state.focus.sequence]);
  useEffect(()=>{
    if(!state.open)return;
    const outside=(event:MouseEvent)=>{
      // A catalog card owns sample navigation and dismissal as one command.
      // Restoring the sidebar here would retire that card before its click.
      if(event.target instanceof Element&&event.target.closest('#editor-fonts-sidebar-root [data-font-sample-node-id]'))return;
      if(!event.composedPath().includes(shell.current!))store.getState().close({restoreFocus:false});
    };
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.defaultPrevented||event.target instanceof Node&&shell.current?.contains(event.target))return;
      const peer=[...document.querySelectorAll<HTMLElement>('[role="menu"],[role="dialog"],[role="listbox"]')].some(node=>!shell.current?.contains(node)&&visible(node));
      if(peer)return;
      event.preventDefault();event.stopImmediatePropagation();if(store.getState().picker)store.getState().closePicker();else store.getState().close();
    };
    document.addEventListener('click',outside,true);document.addEventListener('keydown',escape,true);
    return()=>{document.removeEventListener('click',outside,true);document.removeEventListener('keydown',escape,true);};
  },[state.open]);
  if(!state.open)return null;
  const pending=state.pending.size>0;
  return <div className="missing-fonts-overlay" data-missing-fonts-overlay=""><div ref={shell} className="missing-fonts-stack" data-missing-fonts-shell="" onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();if(store.getState().picker)state.closePicker();else state.close();}}} onClick={event=>{if(store.getState().picker&&event.target instanceof Element&&!event.target.closest('[data-missing-font-picker],[data-missing-font-picker-trigger]'))state.closePicker();}}>
    <div ref={dialog} className="missing-fonts-dialog" role="dialog" aria-labelledby="missing-fonts-dialog-title" data-missing-fonts-dialog="" tabIndex={-1}>
      <button className="missing-fonts-close-button" type="button" data-action="close-missing-fonts" aria-label="Close" onClick={()=>state.close()}><MissingFontIcon name="close"/></button>
      <div className="missing-fonts-dialog-header"><h2 className="missing-fonts-dialog-title" id="missing-fonts-dialog-title">Missing font</h2><h2 className="missing-fonts-dialog-title">Replacement</h2></div>
      <div className="missing-fonts-dialog-body">{state.snapshot.missing.length?<ul className="missing-fonts-list">{state.snapshot.missing.map(group=><MissingFontFamily key={group.id} group={group}/>)}</ul>:<div className="missing-fonts-empty">All fonts in this file are available on this machine.</div>}</div>
      <div className="missing-fonts-dialog-footer"><button className={`missing-fonts-footer-button${pending?' missing-fonts-footer-button--primary':''}`} type="button" data-action={pending?'apply-missing-fonts':'close-missing-fonts'} disabled={state.applying} onClick={()=>pending?state.apply():state.close()}>{pending?'Replace fonts':'Close'}</button></div>
    </div>
    {!state.bannerDismissed&&<div className="missing-fonts-banner"><div className="missing-fonts-banner-row"><div className="missing-fonts-banner-text">Install missing fonts on your device or choose replacements. <a className="missing-fonts-banner-link" href="/design/assets/help.html#fonts" target="_blank" rel="noreferrer">Learn more</a></div><button className="missing-fonts-close-button" type="button" data-action="dismiss-missing-fonts-banner" aria-label="Close" onClick={state.dismissBanner}><MissingFontIcon name="close"/></button></div></div>}
    <MissingFontPicker/>
  </div></div>;
}
