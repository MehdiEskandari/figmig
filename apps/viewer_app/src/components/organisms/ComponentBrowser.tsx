import { Fragment,useLayoutEffect,useRef } from 'react';
import { useStore } from 'zustand';
import { assetsStore as store } from '../../features/assets/store';
import { ComponentBrowserRow } from '../molecules/ComponentBrowserRow';
export function ComponentBrowser() {
  const projection=useStore(store,state=>state.projection),selection=useStore(store,state=>state.selection),editable=useStore(store,state=>state.context.editable);
  const reveal=useStore(store,state=>state.reveal),root=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(!reveal||!root.current||!store.getState().isRevealCurrent(reveal.sequence))return;
    const row=root.current.querySelector<HTMLElement>(`.layer-row[data-node-id="${CSS.escape(reveal.id)}"]`),panel=root.current.closest<HTMLElement>('.sidebar-panel')||root.current.parentElement;
    if(!row?.isConnected||!row.getClientRects().length||row.closest('[hidden],[inert]')||!panel)return;
    const bounds=row.getBoundingClientRect(),viewport=panel.getBoundingClientRect();
    if(bounds.top<viewport.top||bounds.bottom>viewport.bottom)row.scrollIntoView({block:'nearest',inline:'nearest'});
    store.getState().consumeReveal(reveal.sequence);
  },[reveal?.sequence,projection.sections]);
  const all=projection.sections.flatMap(section=>section.rows),active=all.some(row=>row.id===selection.selectedId)?selection.selectedId:all[0]?.id;
  if(!projection.sections.length)return <div className="empty">No components match this search.</div>;
  return <div ref={root} className="components-browser" onPointerLeave={()=>store.getState().hover(null)}><div className="components-browser-summary"><span><strong>{projection.familyCount.toLocaleString('en-US')}</strong> families</span><span>{projection.variantCount.toLocaleString('en-US')} variants</span></div><div className="layer-tree" role="treegrid" aria-label="Components">{projection.sections.map(section=><Fragment key={section.label}><div className="component-section">{section.label}<span className="component-section-count">{section.count.toLocaleString('en-US')}</span></div>{section.rows.map(row=><ComponentBrowserRow key={row.id} row={row} selected={selection.selectedId===row.id} ancestor={selection.ancestorIds.includes(row.id)&&selection.selectedId!==row.id} tabIndex={active===row.id?0:-1} editable={editable}/>)}</Fragment>)}</div></div>;
}
