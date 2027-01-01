import { useLayoutEffect, type RefObject } from 'react';
import { useStore } from 'zustand';
import { commentsStore as store } from './store';
import type { CommentScreenRect, CommentSurfaceKind, CommentTarget } from './types';

const rect = (element: Element): CommentScreenRect => {
  const value = element.getBoundingClientRect();
  return {
    left: value.left,
    top: value.top,
    right: value.right,
    bottom: value.bottom,
    width: value.width,
    height: value.height,
  };
};

/** Read React-owned chrome only. The native port retains placement policy and
 * the canvas camera. An old observer cannot move a replacement UI session. */
export function useCommentsMeasurement(
  kind: CommentSurfaceKind,
  target: CommentTarget | undefined,
  root: RefObject<HTMLElement | null>,
) {
  const canvas = useStore(store, (state) => state.canvas);
  const session = useStore(store, (state) => state.measurementRevision);
  const measured = useStore(store, (state) => state.placements[kind]);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !target) return;
    const viewport = document.getElementById('viewport');
    const container =
      kind === 'reaction'
        ? element.closest<HTMLElement>('.comment-thread-dialog-reactions')
        : element.closest<HTMLElement>('.comment-pin-shell');
    const anchor =
      kind === 'reaction'
        ? container?.querySelector<HTMLElement>('[data-comment-thread-reaction-picker]')
        : container?.querySelector<HTMLElement>('.comment-pin');
    const surface =
      kind === 'composer' ? element.querySelector<HTMLElement>('.comment-compose-bubble') : element;
    if (!viewport || !container || !anchor || !surface) return;
    let disposed = false,
      frame: number | null = null;
    const measure = () => {
      if (disposed || !element.isConnected || element.closest('[hidden],[inert]')) return;
      const bounds = rect(surface),
        scaleX = surface.offsetWidth > 0 ? bounds.width / surface.offsetWidth : 1,
        scaleY = surface.offsetHeight > 0 ? bounds.height / surface.offsetHeight : 1;
      if (kind === 'reaction') {
        const previous = store.getState().placements.reaction;
        if (previous?.target.id === target.id && previous.target.revision === target.revision) {
          const dx = previous.placement.offsetX * scaleX,
            dy = previous.placement.offsetY * scaleY;
          bounds.left -= dx;
          bounds.right -= dx;
          bounds.top -= dy;
          bounds.bottom -= dy;
        }
      }
      store
        .getState()
        .measureSurface({
          kind,
          target,
          session,
          anchor: rect(anchor),
          surface: bounds,
          container: rect(container),
          scaleX,
          scaleY,
        });
    };
    const schedule = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        measure();
      });
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    for (const value of [viewport, container, anchor, surface]) observer?.observe(value);
    window.addEventListener('resize', schedule);
    viewport.addEventListener('scroll', schedule, true);
    measure();
    return () => {
      disposed = true;
      if (frame !== null) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      viewport.removeEventListener('scroll', schedule, true);
    };
  }, [kind, target?.id, target?.revision, target?.kind, canvas, session, root]);
  return target && measured?.target.id === target.id && measured.target.revision === target.revision
    ? measured.placement
    : null;
}
