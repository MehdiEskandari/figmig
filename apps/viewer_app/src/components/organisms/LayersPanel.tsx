import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { layersStore as store, type LayersState } from '../../features/layers/store';
import type { LayerBranch } from '../../features/layers/types';
import { LayersRow, layersRowRects } from '../molecules/LayersRow';
import {DrawLayersRow} from '../molecules/DrawLayersRow';
const visible=(node:HTMLElement|null):node is HTMLElement=>!!node?.isConnected&&node.getClientRects().length>0&&!node.closest('[hidden],[inert]');

// Keep the editor and surrounding host stationary. scrollIntoView also
// scrolls outer ancestors and can move a horizontally scrolled hierarchy.
function revealLayerRow(row: HTMLElement) {
  const panel = row.closest<HTMLElement>('.sidebar-panel');
  if (!panel) return;
  const bounds = row.getBoundingClientRect();
  const top = panel.getBoundingClientRect().top + panel.clientTop;
  const bottom = top + panel.clientHeight;
  if (bounds.top < top) panel.scrollTop += bounds.top - top;
  else if (bounds.bottom > bottom) panel.scrollTop += bounds.bottom - bottom;
}

export function applyLayerRowFocus(state: LayersState, row: HTMLElement | null, sequence: number) {
  if (state.focus.sequence !== sequence || !state.isFocusCurrent(sequence)) return;
  const renaming = state.focus.target === 'rename';
  const target = renaming ? row?.querySelector<HTMLInputElement>('[data-layer-rename-input]') ?? null : row;
  if (target && target.ownerDocument.activeElement === target) {
    // A pointer may have already placed the caret before the animation frame.
    state.consumeFocus(sequence);
    return;
  }
  if (!row || !visible(target) || !state.canApplyFocus(sequence)) {
    // An input that never received focus will never blur. Retire that session
    // if the user moved elsewhere before the scheduled frame.
    if (renaming && state.rename) state.cancelRename(state.rename.session);
    else state.consumeFocus(sequence);
    return;
  }
  if (renaming) revealLayerRow(row);
  target.focus({ preventScroll: true });
  if (renaming) (target as HTMLInputElement).select();
  state.consumeFocus(sequence);
}
// Listen on the actual scroller. The React mount uses display:contents, so
// the panel owns blank-space drops and can scroll under a stationary pointer.
export function connectLayerDropSurface(panel: HTMLElement, root: HTMLElement, current = store.getState) {
  const view = panel.ownerDocument.defaultView;
  let last: { x: number; y: number; session: number } | null = null;
  let frame: number | null = null;
  const reset = () => {
    last = null;
    if (frame !== null) view?.cancelAnimationFrame(frame);
    frame = null;
  };
  const over = (event: DragEvent) => {
    const drag = current().drag;
    if (!drag) return;
    event.stopPropagation();
    reset();
    const point = { x: event.clientX, y: event.clientY };
    last = { ...point, session: drag.session };
    if (current().overDrag(point, layersRowRects(root, point.y, event.target))) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    }
  };
  const scroll = () => {
    if (!view || !last || frame !== null || last.session !== current().drag?.session) return;
    frame = view.requestAnimationFrame(() => {
      frame = null;
      if (!last || last.session !== current().drag?.session) return;
      const { x, y } = last;
      const hit = panel.ownerDocument.elementFromPoint(x, y);
      current().overDrag({ x, y }, layersRowRects(root, y, hit));
    });
  };
  const leave = (event: DragEvent) => {
    if (!last || last.session !== current().drag?.session) return;
    // Moving between an icon, its controls and the row also emits dragleave.
    // Avoid blinking the insertion guide on those nested transitions.
    if (event.relatedTarget && event.relatedTarget instanceof Node && panel.contains(event.relatedTarget)) return;
    if (!event.relatedTarget) {
      const { left, right, top, bottom } = panel.getBoundingClientRect();
      if (event.clientX >= left && event.clientX < right && event.clientY >= top && event.clientY < bottom) return;
    }
    reset();
    current().leaveDrag();
  };
  const drop = (event: DragEvent) => {
    if (!current().drag) return;
    event.stopPropagation();
    event.preventDefault();
    reset();
    current().drop({ x: event.clientX, y: event.clientY }, layersRowRects(root, event.clientY, event.target));
  };
  // A fast move across icons and row labels can reach the release point
  // with only a dragenter. Validate the new target immediately.
  panel.addEventListener('dragenter', over);
  panel.addEventListener('dragover', over);
  panel.addEventListener('dragleave', leave);
  panel.addEventListener('scroll', scroll, { passive: true });
  panel.addEventListener('drop', drop);
  return () => {
    reset();
    panel.removeEventListener('dragenter', over);
    panel.removeEventListener('dragover', over);
    panel.removeEventListener('dragleave', leave);
    panel.removeEventListener('scroll', scroll);
    panel.removeEventListener('drop', drop);
  };
}

const Branch=memo(function Branch({branch}:{branch:LayerBranch}) { return <div className="layer-item"><LayersRow id={branch.id}/>{branch.children.map(child=><Branch key={child.id} branch={child}/>)}</div>; });
export function LayersPanel() {
  const active=useStore(store,state=>state.ready&&state.context.active),branches=useStore(store,state=>state.branches),empty=useStore(store,state=>state.empty);
  const draw=useStore(store,state=>state.context.mode==='draw'),order=useStore(store,state=>state.order);
  const focus=useStore(store,state=>state.focus),reveal=useStore(store,state=>state.reveal),root=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(!active||!focus.sequence||focus.target==='none')return;
    const frame=requestAnimationFrame(()=>{
      if(!store.getState().isFocusCurrent(focus.sequence))return;
      if(focus.target==='canvas'){store.getState().applyCanvasFocus(focus.sequence);return;}
      const row=root.current?.querySelector<HTMLElement>(`.layer-row[data-node-id="${CSS.escape(focus.id)}"],.draw-layer-row[data-node-id="${CSS.escape(focus.id)}"]`);
      applyLayerRowFocus(store.getState(), row ?? null, focus.sequence);
    });return()=>cancelAnimationFrame(frame);
  },[active,focus.sequence]);
  useLayoutEffect(()=>{
    if(!active||!reveal||!root.current)return;
    const row=root.current.querySelector<HTMLElement>(`.layer-row[data-node-id="${CSS.escape(reveal.id)}"],.draw-layer-row[data-node-id="${CSS.escape(reveal.id)}"]`);
    if (row) {
      revealLayerRow(row);
      store.getState().consumeReveal(reveal.sequence);
    }
  },[active,reveal?.sequence]);
  useEffect(()=>{
    if(!active)return;
    const cancel=(event:KeyboardEvent)=>{if(event.key==='Escape'&&store.getState().drag){event.preventDefault();event.stopImmediatePropagation();store.getState().cancelDrag();}};
    document.addEventListener('keydown',cancel,true);return()=>document.removeEventListener('keydown',cancel,true);
  },[active]);
  useEffect(() => {
    if (!active || !root.current) return;
    const panel = root.current.closest<HTMLElement>('.sidebar-panel');
    if (panel) return connectLayerDropSurface(panel, root.current);
  }, [active]);
  return <div ref={root} data-editor-layers="react" hidden={!active} style={{display:active?'contents':undefined}} onPointerLeave={()=>store.getState().hover(null)}>
    {active&&(empty?<div className="empty">{empty==='no-page'?'No page selected.':draw?'No draw layers on this page.':'No layers on this page.'}</div>:draw
      ?<div className="draw-layer-tree" role="treegrid" aria-label="Draw layers">{order.map(id=><DrawLayersRow key={id} id={id}/>)}</div>
      :<div className="layer-tree" role="treegrid" aria-label="Layers">{branches.map(branch=><Branch key={branch.id} branch={branch}/>)}</div>)}
  </div>;
}
