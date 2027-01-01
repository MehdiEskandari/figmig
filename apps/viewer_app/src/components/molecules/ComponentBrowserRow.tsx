import { memo } from 'react';
import type { CSSProperties } from 'react';
import type { ComponentBrowserRow as Row } from '../../features/assets/types';
import { assetsStore as store } from '../../features/assets/store';
import { componentKeyboardAction } from '../../features/assets/policy';
import { AssetsIcon } from '../atoms/AssetsIcon';
import { SidebarFindLayerIcon } from '../atoms/SidebarFindLayerIcon';
export const ComponentBrowserRow=memo(function ComponentBrowserRow({row,selected,ancestor,tabIndex,editable}:{row:Row;selected:boolean;ancestor:boolean;tabIndex:0|-1;editable:boolean}) {
  const depth=row.parentSetId?1:0,hasChildren=row.kind==='set'&&row.variantCount>0;
  return <div className={`component-entry-shell component-entry-${row.kind}`}>
    <div className={`layer-row layer-row--accent${selected?' is-selected':''}${ancestor?' is-ancestor':''}`} role="row" aria-level={depth} aria-selected={selected} aria-expanded={hasChildren?row.expanded:undefined} tabIndex={tabIndex} data-depth={depth} data-node-id={row.id} style={{'--layer-depth':depth} as CSSProperties}
      onClick={()=>store.getState().selectSource(row.id)} onContextMenu={event=>{event.preventDefault();event.stopPropagation();store.getState().contextMenu(row.id,event.clientX,event.clientY,true);}}
      onPointerOver={()=>store.getState().hover(row.id)}
      onKeyDown={event=>{if(event.target!==event.currentTarget)return;const action=componentKeyboardAction(event.nativeEvent);if(!action)return;event.preventDefault();event.stopPropagation();store.getState().navigate(row.id,action);}}>
      <div className="layer-row-content"><span className="layer-indents">{depth>0&&<span className="layer-indent"/>}{hasChildren?<button className="layer-toggle" type="button" tabIndex={-1} aria-hidden="true" data-component-toggle-id={row.id} onClick={event=>{event.stopPropagation();store.getState().toggleDisclosure(row.id);}}><svg width="16" height="16" fill="none" viewBox="0 0 16 16" data-fpl-icon-size="16"><path fill="var(--fpl-icon-color, var(--color-icon))" d={row.expanded?'M9.768 6.768a.5.5 0 0 1 .707.707l-2.12 2.121a.5.5 0 0 1-.708 0L5.525 7.475a.5.5 0 0 1 .708-.707l1.768 1.767z':'M6.768 5.525a.5.5 0 0 1 .707 0l2.121 2.121a.5.5 0 0 1 0 .707l-2.121 2.122a.5.5 0 0 1-.707-.708L8.535 8 6.768 6.232a.5.5 0 0 1 0-.707'}/></svg></button>:<span className="layer-spacer"/>}</span>
      <span className="layer-icon-wrap"><span className={`layer-icon layer-icon--${row.kind==='set'?'component-set':'component'}`} aria-hidden="true"><SidebarFindLayerIcon name={row.kind==='set'?'component-set':'component'}/></span></span><div className="layer-main" role="gridcell"><div className="layer-name">{row.name}</div></div><div className="layer-row-actions-spacer" aria-hidden="true"/>
      <div className="component-row-actions"><button className="component-row-action" type="button" tabIndex={-1} title="Insert instance" aria-label="Insert instance" data-component-insert-id={row.sourceId} disabled={!editable||!row.canInsert} onClick={event=>{event.stopPropagation();store.getState().insert(row.sourceId,row.sourceVersion,event.altKey);}}><AssetsIcon name="insert"/></button><button className="component-row-action" type="button" tabIndex={-1} title="Component actions" aria-label="Component actions" data-component-menu-id={row.id} onClick={event=>{event.stopPropagation();store.getState().contextMenu(row.id,event.clientX,event.clientY);}}><AssetsIcon name="more"/></button></div></div>
    </div>{(row.summary||row.chips.length>0)&&<div className="component-entry-meta">{row.summary&&<div className="component-entry-line">{row.summary}</div>}{row.chips.length>0&&<div className="component-entry-chips">{row.chips.map((chip,index)=><span className="component-entry-chip" key={index}>{chip}</span>)}</div>}</div>}
  </div>;
});
