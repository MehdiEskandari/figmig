import type { CSSProperties, DragEvent } from 'react';
import { useLayerRow } from '../../features/layers/useLayerRow';
import { layersStore as store } from '../../features/layers/store';
import { layerRowClasses } from '../../features/layers/policy';
import type { LayerRowRect } from '../../features/layers/types';
import { LayersGlyph } from '../atoms/LayersGlyph';
import { LayersDisclosure } from '../atoms/LayersDisclosure';
import { LayersRowControls } from './LayersRowControls';
const isControl=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('.layer-row-control,.layer-toggle,.layer-inline-input');
const rowSelector = '.layer-row[data-node-id]';

function measureRow(row: HTMLElement): LayerRowRect {
  const { left, top, bottom, height } = row.getBoundingClientRect();
  return { id: row.dataset.nodeId || '', left, top, bottom, height, depth: Number(row.dataset.depth) || 0 };
}

// The native drop resolver needs only the hit row. Re-read its bounds after
// scrolling. In blank space, locate the preceding row in display order.
export function layersRowRects(root: Element, y: number, target?: EventTarget | null): readonly LayerRowRect[] {
  const hit = target && target instanceof Element ? target.closest<HTMLElement>(rowSelector) : null;
  if (hit && root.contains(hit)) {
    const rect = measureRow(hit);
    if (y >= rect.top && y < rect.bottom) return [rect];
  }
  const rows = root.querySelectorAll<HTMLElement>(rowSelector);
  let low = 0, high = rows.length - 1;
  let previous: LayerRowRect | undefined;
  while (low <= high) {
    const index = (low + high) >>> 1;
    const rect = measureRow(rows[index]!);
    if (y < rect.top) high = index - 1;
    else if (y >= rect.bottom) { previous = rect; low = index + 1; }
    else return [rect];
  }
  // An empty area above the first row is not a request to append at the end.
  return previous ? [previous] : [];
}
export function LayersRow({id}:{id:string}) {
  const { row, rename, dragSource, drop } = useLayerRow(id);
  if(!row)return null;
  const finish = (event: DragEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const state = store.getState();
    if (!state.drag) return; // A normal drop has already consumed the gesture.
    const root = event.currentTarget.closest('[data-editor-layers]');
    const panel = root?.closest('.sidebar-panel');
    if (!root || !panel || event.dataTransfer.dropEffect === 'none') return state.cancelDrag();
    const { clientX: x, clientY: y } = event;
    // Some hosts give dragend no coordinates. Only a still-active guide may
    // be used in that case, never a guide cleared by leaving the panel.
    if (!x && !y) { state.endDrag(); return; }
    const bounds = panel.getBoundingClientRect();
    if (x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) return state.cancelDrag();
    state.endDrag({ x, y }, layersRowRects(root, y));
  };
  return <div className={layerRowClasses(row,!!rename,dragSource,drop||undefined)} role="row" aria-level={row.depth+1} aria-selected={row.selected} aria-expanded={row.hasChildren?row.expanded:undefined} aria-description={row.description} data-immediate-presentation-revision={row.presentationRevision} tabIndex={row.tabIndex} data-depth={row.depth} data-node-id={row.id} draggable={row.canDrag&&!rename?true:undefined} style={drop?{'--layer-drop-depth':drop.depth} as CSSProperties:undefined}
    onClick={event=>{if(!isControl(event.target))store.getState().select(id,{additive:event.metaKey||event.ctrlKey,range:event.shiftKey});}}
    onDoubleClick={event=>{if(isControl(event.target))return;event.preventDefault();event.stopPropagation();store.getState().beginRename(id);}}
    onContextMenu={event=>{if(isControl(event.target))return;event.preventDefault();event.stopPropagation();store.getState().contextMenu(id,event.clientX,event.clientY);}}
    onPointerEnter={()=>store.getState().hover(id)}
    onDragStart={event=>{event.stopPropagation();if(isControl(event.target)||!store.getState().startDrag(id)){event.preventDefault();return;}store.getState().hover(null);event.dataTransfer.effectAllowed='move';try{event.dataTransfer.setData('text/plain',`${row.owner==='local'?'local':'document'}:${row.sourceId}`);}catch{/* Some embedded browsers restrict drag data; the scoped store owns the command. */}}}
    onDragEnd={finish}>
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
