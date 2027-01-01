import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { commentsStore as store } from '../../features/comments/store';
import { useCommentsMeasurement } from '../../features/comments/useCommentsMeasurement';
import { formatCommentsTextarea } from '../../features/comments/dom';
import type {
  CommentPin,
  CommentTarget,
  CommentsCanvasSnapshot,
} from '../../features/comments/types';
import { CommentsIcon } from '../atoms/CommentsIcon';
import { CommentsAvatar } from '../atoms/CommentsAvatar';
import { CommentsRichText } from '../atoms/CommentsRichText';
import { CommentsEmojiPicker } from './CommentsEmojiPicker';
import { handleCommentsMenuKeydown } from './CommentsMenu';
export function CommentsCanvasThread({
  pin,
  canvas,
}: {
  pin: CommentPin;
  canvas: CommentsCanvasSnapshot;
}) {
  const mode = useStore(store, (s) => s.panel?.mode);
  const menu = useStore(store, (s) => s.menu),
    picker = useStore(store, (s) => s.reactionPicker),
    reply = useStore(store, (s) => s.reply),
    pending = useStore(store, (s) => s.pending),
    context = useStore(store, (s) => s.context),
    input = useRef<HTMLTextAreaElement>(null),
    root = useRef<HTMLElement>(null),
    target: CommentTarget = { id: pin.id, revision: pin.revision, kind: 'thread' },
    text = reply?.target.id === pin.id ? reply.text : '',
    threadMenu = `canvas-thread:${pin.id}`;
  const measured = useCommentsMeasurement('thread', target, root),
    side = measured?.side || pin.placement.side;
  useLayoutEffect(() => {
    if (input.current) {
      input.current.style.height = 'auto';
      input.current.style.height = `${input.current.scrollHeight}px`;
    }
  }, [text]);
  const command = (kind: 'delete' | 'begin-edit', source: CommentTarget) => {
    store.getState().closeMenus();
    void store.getState().dispatch({ kind, target: source });
  };
  const popup = (
    name: string,
    source: CommentTarget,
    canEdit: boolean,
    canDelete: boolean,
    thread = false,
  ) => (
    <div
      className={`comment-thread-dialog-menu comment-thread-dialog-${thread ? 'thread' : 'entry'}-menu`}
      role="menu"
      tabIndex={0}
      data-comments-menu-key={name}
      onKeyDown={handleCommentsMenuKeydown}
    >
      {canEdit && (
        <button
          type="button"
          role="menuitem"
          data-comment-action="edit"
          data-comment-id={source.id}
          onClick={() => command('begin-edit', source)}
        >
          {thread ? 'Edit comment' : 'Edit'}
        </button>
      )}
      {canDelete && (
        <button
          type="button"
          role="menuitem"
          data-comment-thread-delete-entry={source.id}
          onClick={() => command('delete', source)}
        >
          {thread ? 'Delete thread' : 'Delete'}
        </button>
      )}
      {!canEdit && !canDelete && (
        <span className="comment-thread-dialog-menu-empty">No actions available</span>
      )}
    </div>
  );
  const closePicker = (entryId: string) => {
    store.getState().setReactionPicker('');
    root.current
      ?.querySelector<HTMLElement>(`[data-comment-thread-message="${CSS.escape(entryId)}"]`)
      ?.focus({ preventScroll: true });
  };
  return (
    <section
      ref={root}
      className={`comment-thread-dialog is-${side === 'left' ? 'left' : 'right'}`}
      data-comment-thread-dialog={pin.id}
      data-comment-thread-side={side}
      style={
        measured
          ? ({
              '--comment-thread-x': `${measured.offsetX}px`,
              '--comment-thread-y': `${measured.offsetY}px`,
            } as CSSProperties)
          : undefined
      }
      role="dialog"
      aria-label="Currently expanded comment thread. Close this dialog to return to the board."
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
          event.preventDefault();
          if (store.getState().reactionPicker) closePicker(store.getState().reactionPicker);
          else if (store.getState().menu) store.getState().closeMenus(true);
          else void store.getState().dispatch({ kind: 'close-thread', target });
        }
      }}
    >
      <header className="comment-thread-dialog-header">
        <h2>Comment</h2>
        <div className="comment-thread-dialog-header-actions">
          <button
            className="comment-thread-dialog-icon-button"
            type="button"
            data-comment-thread-menu-toggle={`thread:${pin.id}`}
            data-comments-menu-trigger={threadMenu}
            aria-label="Thread actions"
            aria-haspopup="menu"
            aria-expanded={menu === threadMenu}
            onClick={() => store.getState().openMenu(threadMenu)}
          >
            <CommentsIcon name="more" />
          </button>
          <button
            className="comment-thread-dialog-icon-button"
            type="button"
            data-comment-thread-resolve={pin.id}
            aria-label={pin.resolved ? 'Reopen comment' : 'Mark as resolved'}
            disabled={!pin.canResolve || !!pending[`resolve:${pin.id}`]}
            onClick={() =>
              void store
                .getState()
                .dispatch({
                  kind: 'resolve',
                  target,
                  resolved: !pin.resolved,
                  toast: mode === 'account',
                })
            }
          >
            <CommentsIcon name="resolve" />
          </button>
          <button
            className="comment-thread-dialog-icon-button"
            type="button"
            data-comment-action="close"
            data-comment-id={pin.id}
            aria-label="Close comment"
            onClick={() => void store.getState().dispatch({ kind: 'close-thread', target })}
          >
            <CommentsIcon name="closeThread" />
          </button>
        </div>
        {menu === threadMenu && popup(threadMenu, target, pin.canEdit, pin.canDelete, true)}
      </header>
      <div className="comment-thread-dialog-scroll">
        {pin.entries.map((entry, index) => {
          const entryTarget: CommentTarget = {
              id: entry.id,
              revision: entry.revision,
              kind: 'entry',
            },
            entryMenu = `canvas-entry:${entry.id}`;
          return (
            <article
              key={entry.id}
              className={`comment-thread-dialog-entry${index > 0 ? ' is-reply' : ''}`}
              data-comment-thread-entry={entry.id}
            >
              <div className="comment-thread-dialog-author-row">
                <CommentsAvatar author={entry.author} className="comment-thread-dialog-avatar" />
                <h3>{entry.author.name}</h3>
                <span className="comment-thread-dialog-time">{entry.timeLabel}</span>
                <button
                  className="comment-thread-dialog-icon-button comment-thread-dialog-entry-actions"
                  type="button"
                  data-comment-thread-menu-toggle={`entry:${entry.id}`}
                  data-comments-menu-trigger={entryMenu}
                  aria-label="Comment actions"
                  aria-haspopup="menu"
                  aria-expanded={menu === entryMenu}
                  onClick={() => store.getState().openMenu(entryMenu)}
                >
                  <CommentsIcon name="more" />
                </button>
                {menu === entryMenu &&
                  popup(entryMenu, entryTarget, index === 0 && entry.canEdit, entry.canDelete)}
              </div>
              <div
                className="comment-thread-dialog-message"
                data-comment-thread-message={entry.id}
                tabIndex={-1}
              >
                <CommentsRichText text={entry.text} />
              </div>
              {entry.attachments.length > 0 && (
                <div className="comment-thread-dialog-attachments">
                  {entry.attachments.map((attachment, attachmentIndex) => (
                    <img
                      key={`${attachmentIndex}:${attachment.id || attachment.url}`}
                      src={attachment.url}
                      alt=""
                    />
                  ))}
                </div>
              )}
              <div
                className={`comment-thread-dialog-reactions${entry.reactions.length ? ' has-reactions' : ''}`}
              >
                {entry.reactions.map((reaction) => (
                  <button
                    key={reaction.emoji}
                    className={`comment-thread-dialog-reaction${reaction.mine ? ' is-mine' : ''}`}
                    type="button"
                    data-comment-thread-reaction-toggle={entry.id}
                    data-comment-thread-reaction-emoji={reaction.emoji}
                    aria-pressed={reaction.mine}
                    aria-label={`${reaction.count} user${reaction.count === 1 ? '' : 's'} reacted with ["${reaction.emoji}"], clicking will ${reaction.mine ? 'remove' : 'add'} your reaction`}
                    disabled={!!pending[`reaction:${entry.id}:${reaction.emoji}`]}
                    onClick={() =>
                      void store
                        .getState()
                        .dispatch({
                          kind: 'reaction',
                          target: entryTarget,
                          emoji: reaction.emoji,
                          active: !reaction.mine,
                        })
                    }
                  >
                    <span>{reaction.emoji}</span>
                    <strong>{reaction.count}</strong>
                  </button>
                ))}
                <button
                  className="comment-thread-dialog-add-reaction"
                  type="button"
                  data-comment-thread-reaction-picker={entry.id}
                  aria-label="Add reaction"
                  aria-expanded={picker === entry.id}
                  onClick={() => store.getState().setReactionPicker(entry.id)}
                >
                  <CommentsIcon name="reaction" />
                </button>
                {picker === entry.id && (
                  <CommentsEmojiPicker
                    frequent={canvas.frequentEmojis}
                    commentId={entry.id}
                    target={entryTarget}
                    onChoose={(emoji) => {
                      store.getState().setReactionPicker('');
                      void store
                        .getState()
                        .dispatch({ kind: 'reaction', target: entryTarget, emoji, active: true });
                    }}
                    onClose={() => closePicker(entry.id)}
                  />
                )}
              </div>
            </article>
          );
        })}
      </div>
      <form
        className="comment-thread-dialog-reply"
        data-comment-thread-reply-form={pin.id}
        onSubmit={(event) => {
          event.preventDefault();
          void store.getState().submitReply();
        }}
      >
        <CommentsAvatar
          author={canvas.currentAuthor}
          className="comment-thread-dialog-avatar is-current-user"
        />
        <textarea
          ref={input}
          data-comment-thread-reply-input={pin.id}
          aria-label={`Reply to comment with ${pin.entries[0]?.author.name || 'collaborator'}`}
          placeholder="Reply"
          rows={1}
          value={text}
          disabled={!context?.canCompose || !!pending[`reply:${pin.id}`]}
          onChange={(event) => store.getState().setReply(target, event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (formatCommentsTextarea(event, (value) => store.getState().setReply(target, value)))
              return;
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void store.getState().submitReply();
            }
          }}
        />
        <button
          type="submit"
          aria-label="Send"
          disabled={!text.trim() || !context?.canCompose || !!pending[`reply:${pin.id}`]}
        >
          <CommentsIcon name="send" />
        </button>
      </form>
    </section>
  );
}
