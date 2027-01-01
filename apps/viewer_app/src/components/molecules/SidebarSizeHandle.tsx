import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { sidebarStore as store } from '../../features/sidebar/store';
import { sidebarPassesGlobalShortcut } from '../../features/sidebar/policy';
import type { SidebarSizeKind } from '../../features/sidebar/types';
export function SidebarSizeHandle({ kind, hidden = false }: { kind: SidebarSizeKind; hidden?: boolean }) {
  const state = useStore(store), ref = useRef<HTMLDivElement>(null);
  const metric = kind === 'width' ? state.snapshot.width : state.snapshot.pagesHeight;
  const offset = kind === 'width' ? state.snapshot.chromeWidth : 0;
  const value = Math.max(metric.value - offset, 0), min = Math.max(metric.min - offset, 0), max = Math.max(metric.max - offset, min);
  const active = state.resize?.kind === kind ? state.resize : null;
  useEffect(() => {
    if (!active) return;
    const control = ref.current, pointerId = active.pointerId;
    const className = kind === 'width' ? 'is-aside-resizing' : 'is-sidebar-pages-resizing';
    document.body.classList.add(className);
    if (kind === 'width') document.body.style.setProperty('--aside-resize-cursor', 'e-resize');
    return () => {
      document.body.classList.remove(className);
      if (kind === 'width') document.body.style.removeProperty('--aside-resize-cursor');
      try { if (control?.hasPointerCapture(pointerId)) control.releasePointerCapture(pointerId); } catch { /* Capture can already have ended. */ }
    };
  }, [active?.pointerId, kind]);
  return <div ref={ref} id={kind === 'width' ? 'sidebar-width-resizer' : 'sidebar-pages-layers-resizer'}
    className={kind === 'width' ? 'aside-width-resizer aside-width-resizer--sidebar' : 'sidebar-pages-layers-resizer'}
    style={{ display: hidden ? 'none' : '' }} data-editor-sidebar-size="react" tabIndex={0} role="slider" aria-label="Resize handle"
    aria-orientation={kind === 'width' ? 'horizontal' : 'vertical'} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
    aria-valuetext={`${value} pixels${value <= min ? ' (min)' : value >= max ? ' (max)' : ''}`}
    onKeyDown={event => {
      if (sidebarPassesGlobalShortcut(event.nativeEvent)) return;
      event.stopPropagation();
      if (event.key === 'Escape' && store.getState().resize?.kind === kind) { event.preventDefault(); store.getState().finishResize(undefined, true); }
      else if (store.getState().resizeByKey(kind, event.key, event.shiftKey ? 1 : 10)) event.preventDefault();
    }}
    onPointerDown={event => {
      if (event.button !== 0 || event.isPrimary === false) return;
      if (!store.getState().beginResize(kind, event.pointerId, kind === 'width' ? event.clientX : event.clientY)) return;
      event.preventDefault(); event.stopPropagation(); event.currentTarget.focus({ preventScroll: true });
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* The element remains the event owner without capture. */ }
    }}
    onPointerMove={event => { if (store.getState().moveResize(event.pointerId, kind === 'width' ? event.clientX : event.clientY)) { event.preventDefault(); event.stopPropagation(); } }}
    onPointerUp={event => { if (store.getState().finishResize(event.pointerId, false, kind === 'width' ? event.clientX : event.clientY)) { event.preventDefault(); event.stopPropagation(); } }}
    // Native pointer cancellation settles the preview. Escape explicitly reverts it.
    onPointerCancel={event => { if (store.getState().finishResize(event.pointerId)) event.stopPropagation(); }}
    onLostPointerCapture={event => { store.getState().finishResize(event.pointerId); }} />;
}
