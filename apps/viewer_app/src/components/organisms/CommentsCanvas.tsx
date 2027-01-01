import { useEffect, useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { commentsStore as store } from '../../features/comments/store';
import { CommentsComposer, commentPlacementStyle } from '../molecules/CommentsComposer';
import { CommentsCanvasThread } from '../molecules/CommentsCanvasThread';
import { CommentsRichText } from '../atoms/CommentsRichText';
import type { CommentTarget } from '../../features/comments/types';
/** Capture dismissal must preserve every Comments menu through its later click,
 * including panel menus and body portals outside this canvas root. */
export function handleCommentsOutsidePointerDown(event: PointerEvent) {
  if (!(event.target instanceof Element)) return;
  const target = event.target,
    draft = store.getState().composer;
  if (draft && !target.closest('[data-comment-compose-shell]'))
    void store.getState().cancelComposer({ keepSelection: false });
  if (
    !target.closest(
      '[data-comments-menu-key],[data-comments-menu-trigger],.comment-compose-picker,[data-comment-thread-reaction-picker]',
    )
  )
    store.getState().closeMenus();
}
/** Mount into a persistent native camera carrier, never inside replaceable scene markup. */
export function CommentsCanvas() {
  const canvas = useStore(store, (s) => s.canvas),
    composer = useStore(store, (s) => s.composer),
    focus = useStore(store, (s) => s.focus),
    root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!focus) return;
    const element = root.current?.querySelector<HTMLElement>(focus.selector);
    if (!element) return;
    const frame = requestAnimationFrame(() => {
      if (
        store.getState().canApplyFocus(focus.sequence) &&
        element.isConnected &&
        !element.closest('[hidden],[inert]')
      ) {
        element.focus({ preventScroll: true });
        if (focus.select && element instanceof HTMLTextAreaElement)
          element.setSelectionRange(focus.select.start, focus.select.end);
      }
      store.getState().consumeFocus(focus.sequence);
    });
    return () => cancelAnimationFrame(frame);
  }, [focus?.sequence]);
  useEffect(() => {
    document.addEventListener('pointerdown', handleCommentsOutsidePointerDown, true);
    return () =>
      document.removeEventListener('pointerdown', handleCommentsOutsidePointerDown, true);
  }, []);
  if (!canvas) return null;
  return (
    <div
      ref={root}
      className="comment-layer-root"
      data-editor-comments-canvas="react"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          store.getState().handleEscape()
        )
          event.preventDefault();
      }}
    >
      {canvas.regions.map((region, index) => (
        <div
          key={region.id || `draft:${index}`}
          className={`comment-region-outline${region.draft ? ' is-draft' : ''}`}
          data-comment-region-id={region.id || undefined}
          data-comment-region-draft={region.draft ? 'true' : undefined}
          style={{ left: region.x, top: region.y, width: region.width, height: region.height }}
          aria-hidden="true"
        />
      ))}
      {canvas.pins.map((pin) => {
        const target: CommentTarget = { id: pin.id, revision: pin.revision, kind: 'thread' },
          annotation = pin.kind === 'annotation';
        return (
          <div
            key={pin.id}
            className={`comment-pin-shell${annotation ? ' annotation-pin-shell' : ''}${pin.server ? ' server-comment-pin-shell' : ''}${pin.pending ? ' is-pending-sync' : ''}${pin.syncError ? ' has-sync-error' : ''}${annotation && pin.placement.side === 'right' ? ' annotation-bubble-right' : ''}${pin.active ? ' is-active' : ''}`}
            data-comment-id={pin.id}
            style={commentPlacementStyle(pin.placement)}
          >
            <button
              className={`comment-pin${annotation ? ' annotation-pin' : ''}${pin.server ? ' server-comment-pin' : ''}${pin.active ? ' is-active' : ''}`}
              type="button"
              data-comment-id={pin.id}
              title={pin.text}
              aria-label={pin.title}
              onClick={() =>
                void store.getState().dispatch({ kind: 'select', target, origin: 'pin' })
              }
            >
              {pin.label}
            </button>
            {pin.active && !annotation ? (
              <CommentsCanvasThread pin={pin} canvas={canvas} />
            ) : (
              <div
                className={`comment-pin-bubble${annotation ? ' annotation-pin-bubble' : ''}`}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <div className="comment-thread-header">
                  <span className="comment-thread-title">{pin.title}</span>
                  <div className="comment-thread-tools">
                    <button
                      className="comment-thread-tool"
                      type="button"
                      data-comment-action="edit"
                      data-comment-id={pin.id}
                      aria-label={`Edit ${annotation ? 'annotation' : 'comment'}`}
                      disabled={!pin.canEdit}
                      onClick={() => void store.getState().dispatch({ kind: 'begin-edit', target })}
                    >
                      ···
                    </button>
                    <button
                      className="comment-thread-tool"
                      type="button"
                      data-comment-action="close"
                      data-comment-id={pin.id}
                      aria-label={`Close ${annotation ? 'annotation' : 'comment'}`}
                      onClick={() =>
                        void store.getState().dispatch({ kind: 'close-thread', target })
                      }
                    >
                      ×
                    </button>
                  </div>
                </div>
                {annotation && pin.targetLabel && (
                  <div className="annotation-thread-target">{pin.targetLabel}</div>
                )}
                <div className="comment-thread-entry">
                  <span className="comment-thread-meta">{pin.timeLabel}</span>
                  <div className="comment-pin-text">
                    <CommentsRichText text={pin.text} />
                  </div>
                  {pin.attachments.length > 0 && (
                    <span className="comment-thread-attachments">
                      {pin.attachments.map((attachment, attachmentIndex) => (
                        <img
                          key={`${attachmentIndex}:${attachment.id || attachment.url}`}
                          src={attachment.url}
                          alt=""
                        />
                      ))}
                    </span>
                  )}
                  {pin.syncError && (
                    <span className="comment-thread-sync-error">Not synced yet</span>
                  )}
                </div>
                <div className="comment-pin-actions">
                  {pin.canEdit && (
                    <button
                      className="comment-pin-action"
                      type="button"
                      data-comment-action="edit"
                      data-comment-id={pin.id}
                      onClick={() => void store.getState().dispatch({ kind: 'begin-edit', target })}
                    >
                      Edit
                    </button>
                  )}
                  {pin.canDelete && (
                    <button
                      className="comment-pin-action comment-pin-action--danger"
                      type="button"
                      data-comment-action="delete"
                      data-comment-id={pin.id}
                      onClick={() => void store.getState().dispatch({ kind: 'delete', target })}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
      {composer && <CommentsComposer draft={composer} canvas={canvas} />}
    </div>
  );
}
