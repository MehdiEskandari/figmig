import { useRef, useState, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { commentsStore as store } from '../../features/comments/store';
import { useCommentsMeasurement } from '../../features/comments/useCommentsMeasurement';
import { formatCommentsTextarea } from '../../features/comments/dom';
import type {
  CommentsCanvasSnapshot,
  CommentDraft,
  CommentPlacement,
} from '../../features/comments/types';
import { CommentsIcon } from '../atoms/CommentsIcon';
import { CommentsMentionIcon } from '../atoms/CommentsMentionIcon';
import { CommentsEmojiPicker } from './CommentsEmojiPicker';
import { CommentsMentionPicker } from './CommentsMentionPicker';
export function commentPlacementStyle(placement: CommentPlacement): CSSProperties {
  return {
    left: placement.x,
    top: placement.y,
    '--comment-inverse-scale': placement.inverseScale,
    '--comment-compose-x': `${placement.offsetX}px`,
    '--comment-compose-y': `${placement.offsetY}px`,
  } as CSSProperties;
}
export function CommentsComposer({
  draft,
  canvas,
}: {
  draft: CommentDraft;
  canvas: CommentsCanvasSnapshot;
}) {
  const [dragging, setDragging] = useState(false);
  const pending = useStore(store, (s) => s.pending),
    scope = useStore(store, (s) => s.context),
    input = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null),
    root = useRef<HTMLDivElement>(null),
    annotation = draft.kind === 'annotation',
    uploading = !!pending[`upload:${draft.sessionId}`],
    submitting = !!pending[`submit:${draft.target.id}`],
    placement = canvas.composerPlacement;
  const measured = useCommentsMeasurement('composer', draft.target, root),
    side = measured?.side || placement?.side;
  // Native CSS owns both empty and nonempty composer heights; textarea content scrolls within that box.
  if (!placement) return null;
  const mentionQuery = draft.text.slice(0, draft.selectionStart).match(/@([^\s@]*)$/)?.[1] || '',
    closePicker = () => {
      store.getState().setComposerPicker(draft.picker);
      input.current?.focus({ preventScroll: true });
    };
  return (
    <div
      ref={root}
      className={`comment-pin-shell comment-pin-shell--composer${annotation ? ' annotation-pin-shell annotation-pin-shell--composer' : ''}${annotation && side === 'right' ? ' annotation-bubble-right' : ''} is-compose-${side} is-active`}
      data-comment-compose-shell="true"
      data-comment-compose-side={side}
      style={commentPlacementStyle({ ...placement, ...measured })}
      onPointerDown={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest('[data-comment-compose-action]') &&
          input.current
        )
          store
            .getState()
            .setComposerSelection(input.current.selectionStart, input.current.selectionEnd);
        event.stopPropagation();
      }}
      onDragOver={(event) => {
        if (Array.from(event.dataTransfer.types).includes('Files')) {
          event.preventDefault();
          event.stopPropagation();
          setDragging(true);
        }
      }}
      onDragLeave={(event) => {
        if (!(
          event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
        ))
          setDragging(false);
      }}
      onDrop={(event) => {
        const files = Array.from(event.dataTransfer.files);
        if (files.length) {
          event.preventDefault();
          event.stopPropagation();
          setDragging(false);
          void store.getState().upload(files);
        }
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
          event.preventDefault();
          store.getState().escapeComposer();
        }
      }}
    >
      <button
        className={`comment-pin${annotation ? ' annotation-pin' : ''} is-active`}
        type="button"
        aria-hidden="true"
        tabIndex={-1}
      >
        {draft.pinLabel}
      </button>
      <div
        className={`comment-compose-bubble ${draft.text.trim() ? 'has-text' : 'is-empty'}${dragging ? ' is-dragging-attachment' : ''}`}
        aria-label={draft.label}
      >
        {annotation && draft.targetLabel && (
          <div className="annotation-compose-target">{draft.targetLabel}</div>
        )}
        <textarea
          ref={input}
          className="comment-compose-input"
          data-comment-compose-input="true"
          placeholder={annotation ? 'Add an annotation...' : 'Add a comment'}
          aria-label={annotation ? 'Add an annotation' : 'Add a comment'}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={draft.picker === 'mention'}
          spellCheck
          value={draft.text}
          disabled={submitting || !scope?.canCompose}
          onSelect={(event) =>
            store
              .getState()
              .setComposerSelection(
                event.currentTarget.selectionStart,
                event.currentTarget.selectionEnd,
              )
          }
          onChange={(event) => {
            const value = event.target;
            store.getState().setComposerText(value.value, value.selectionStart, value.selectionEnd);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (
              formatCommentsTextarea(event, (text, start, end) =>
                store.getState().setComposerText(text, start, end),
              )
            )
              return;
            if (
              draft.picker === 'mention' &&
              (event.key === 'ArrowDown' || event.key === 'ArrowUp')
            ) {
              event.preventDefault();
              const options = root.current?.querySelectorAll<HTMLButtonElement>(
                '.comment-compose-picker--mention button',
              );
              options?.[event.key === 'ArrowDown' ? 0 : options.length - 1]?.focus();
            } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void store.getState().submitComposer();
            }
          }}
          onPaste={(event) => {
            const images = Array.from(event.clipboardData.files).filter((item) =>
              item.type.startsWith('image/'),
            );
            if (images.length) {
              event.preventDefault();
              void store.getState().upload(images);
            }
          }}
        />
        {(draft.attachments.length > 0 || uploading) && (
          <div className="comment-compose-attachments">
            {draft.attachments.map((attachment, index) => (
              <span key={attachment.occurrenceKey} className="comment-compose-attachment">
                <img src={attachment.url} alt="" />
                <button
                  type="button"
                  data-comment-compose-remove-attachment={index}
                  aria-label="Remove attachment"
                  disabled={submitting}
                  onClick={() => store.getState().removeAttachment(index)}
                >
                  ×
                </button>
              </span>
            ))}
            {uploading && (
              <span className="comment-compose-attachment is-uploading">Uploading…</span>
            )}
          </div>
        )}
        <div className="comment-compose-actions">
          <button
            className="comment-compose-icon-button"
            type="button"
            aria-label="Add emoji"
            data-comment-compose-action="emoji"
            disabled={submitting}
            onClick={() => store.getState().setComposerPicker('emoji')}
          >
            <CommentsIcon name="emoji" />
          </button>
          <button
            className="comment-compose-icon-button"
            type="button"
            aria-label="Add mention"
            data-comment-compose-action="mention"
            disabled={submitting}
            onClick={() => store.getState().setComposerPicker('mention')}
          >
            <CommentsMentionIcon />
          </button>
          <button
            className="comment-compose-icon-button"
            type="button"
            aria-label="Upload up to 5 images and GIFs"
            data-comment-compose-action="attach"
            disabled={!scope?.canAttach || submitting || uploading || draft.attachments.length >= 5}
            onClick={() => file.current?.click()}
          >
            <CommentsIcon name="attach" />
          </button>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/gif"
            multiple
            hidden
            aria-label="Comment attachments"
            onChange={(event) => {
              const files = Array.from(event.target.files || []);
              event.target.value = '';
              void store.getState().upload(files);
            }}
          />
          <span className="comment-compose-action-spacer" aria-hidden="true" />
          <button
            className="comment-compose-send-button"
            type="button"
            data-comment-compose-action="submit"
            aria-label="Send"
            disabled={!draft.text.trim() || submitting || uploading || !scope?.canCompose}
            onClick={() => void store.getState().submitComposer()}
          >
            <CommentsIcon name="send" />
          </button>
        </div>
      </div>
      {draft.picker === 'emoji' && (
        <CommentsEmojiPicker
          frequent={canvas.frequentEmojis}
          onChoose={(emoji) => store.getState().insertComposer(emoji)}
          onClose={closePicker}
        />
      )}
      {draft.picker === 'mention' && (
        <CommentsMentionPicker
          candidates={canvas.mentions}
          query={mentionQuery}
          onChoose={(email) => store.getState().insertComposer(email, true)}
          onClose={closePicker}
        />
      )}
    </div>
  );
}
