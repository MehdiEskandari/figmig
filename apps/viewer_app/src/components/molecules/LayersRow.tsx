import type { CSSProperties, DragEvent } from 'react';
import { useStore } from 'zustand';
import { layersStore as store } from '../../features/layers/store';
import { layerRowClasses } from '../../features/layers/policy';
import type { LayerRowRect } from '../../features/layers/types';
import { LayersGlyph } from '../atoms/LayersGlyph';
import { LayersDisclosure } from '../atoms/LayersDisclosure';
import { LayersRowControls } from './LayersRowControls';
const isControl=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('.layer-row-control,.layer-toggle,.layer-inline-input');
export function layersRowRects(root:Element):readonly LayerRowRect[] {
  return [...root.querySelectorAll<HTMLElement>('.layer-row[data-node-id]')].map(row=>{const rect=row.getBoundingClientRect();return {id:row.dataset.nodeId||'',left:rect.left,top:rect.top,bottom:rect.bottom,height:rect.height,depth:Number(row.dataset.depth)||0};});
}
export function LayersRow({id}:{id:string}) {
  const row=useStore(store,state=>state.rows.get(id));
  const rename=useStore(store,state=>state.rename?.id===id?state.rename:null);
  const dragSource=useStore(store,state=>state.drag?.id===id);
  const drop=useStore(store,state=>state.drag?.target?.rowId===id?state.drag.target:null);
  if(!row)return null;
  const pointer=(event:DragEvent)=>({x:event.clientX,y:event.clientY});
  return <div className={layerRowClasses(row,!!rename,dragSource,drop||undefined)} role="row" aria-level={row.depth} aria-selected={row.selected} aria-expanded={row.hasChildren?row.expanded:undefined} aria-description={row.description} data-immediate-presentation-revision={row.presentationRevision} tabIndex={row.tabIndex} data-depth={row.depth} data-node-id={row.id} draggable={row.canDrag&&!rename?true:undefined} style={drop?{'--layer-drop-depth':drop.depth} as CSSProperties:undefined}
    onClick={event=>{if(!isControl(event.target))store.getState().select(id,{additive:event.metaKey||event.ctrlKey,range:event.shiftKey});}}
    onDoubleClick={event=>{if(isControl(event.target))return;event.preventDefault();event.stopPropagation();store.getState().beginRename(id);}}
    onContextMenu={event=>{if(isControl(event.target))return;event.preventDefault();event.stopPropagation();store.getState().contextMenu(id,event.clientX,event.clientY);}}
    onPointerOver={()=>store.getState().hover(id)}
    onDragStart={event=>{event.stopPropagation();if(isControl(event.target)||!store.getState().startDrag(id)){event.preventDefault();return;}event.dataTransfer.effectAllowed='move';try{event.dataTransfer.setData('text/plain',`${row.owner==='local'?'local':'document'}:${row.sourceId}`);}catch{/* Some embedded browsers restrict drag data; the scoped store owns the command. */}}}
    onDragEnd={event=>{event.stopPropagation();if(event.dataTransfer.dropEffect==='none'){store.getState().cancelDrag();return;}const root=event.currentTarget.closest('[data-editor-layers]');store.getState().endDrag(pointer(event),root?layersRowRects(root):[]);}}>
    <div className="layer-row-content">
      <LayersDisclosure id={id} depth={row.depth} hasChildren={row.hasChildren} expanded={row.expanded} onToggle={()=>store.getState().toggleDisclosure(id)}/>
      <span className="layer-icon-wrap"><span className={`layer-icon layer-icon--${row.glyph.key}`} aria-hidden="true"><LayersGlyph glyph={row.glyph}/></span></span>
      <div className="layer-main" role="gridcell">{rename?<input className="layer-inline-input" type="text" value={rename.value} data-layer-rename-input={id} aria-label="Layer name" autoComplete="off" spellCheck={false} onChange={event=>store.getState().editRename(event.currentTarget.value,rename.session)} onBlur={()=>store.getState().commitRename(rename.session)} onKeyDown={event=>{event.stopPropagation();if(event.nativeEvent.isComposing)return;if(event.key==='Enter'){event.preventDefault();store.getState().commitRename(rename.session,{focusCanvas:true});}else if(event.key==='Escape'){event.preventDefault();store.getState().cancelRename(rename.session,{focusCanvas:true});}}}/>:<div className="layer-name">{row.name}</div>}</div>
      {row.mask&&<div className="layer-row-trail" role="gridcell"><span>Mask</span></div>}
      <div className="layer-row-actions-spacer" aria-hidden="true"/>
      <LayersRowControls row={row} onLock={()=>store.getState().lock(id)} onVisibility={()=>store.getState().visibility(id)}/>
    </div>
  </div>;
}
