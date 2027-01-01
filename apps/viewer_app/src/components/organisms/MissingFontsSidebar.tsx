import { Fragment, useLayoutEffect } from 'react';
import { useStore } from 'zustand';
import { missingFontsStore as store } from '../../features/missing-fonts/store';
import { filteredFontCatalog } from '../../features/missing-fonts/policy';
import { FontCatalogCard } from '../molecules/FontCatalogCard';
export function MissingFontsSidebar() {
  const state=useStore(store),rows=filteredFontCatalog(state.snapshot);
  useLayoutEffect(()=>{const root=document.getElementById('editor-fonts-sidebar-root');if(root)root.hidden=!state.snapshot.sidebarActive;return()=>{if(root)root.hidden=true;};},[state.snapshot.sidebarActive]);
  if(!state.snapshot.sidebarActive)return null;
  const firstMissing=rows.findIndex(row=>row.installed===false),firstAvailable=rows.findIndex(row=>row.installed!==false);
  return rows.length?<>{rows.map((row,index)=><Fragment key={row.id}>{index===firstMissing&&<div className="component-section">Missing fonts</div>}{index===firstAvailable&&<div className="component-section">Available fonts</div>}<FontCatalogCard row={row} missingContext={state.open} onSelect={()=>state.sidebarSample(row.id)}/></Fragment>)}</>:<div className="empty">No fonts match this search.</div>;
}
