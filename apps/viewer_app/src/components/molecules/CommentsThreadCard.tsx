import { createPortal } from 'react-dom';
import type { CommentCard, CommentTarget } from '../../features/comments/types';
import { commentsStore as store } from '../../features/comments/store';
import { CommentsIcon } from '../atoms/CommentsIcon';
import { CommentsRichText } from '../atoms/CommentsRichText';
import { CommentsAvatar } from '../atoms/CommentsAvatar';
import { CommentsMenu, CommentsMenuItem } from './CommentsMenu';
export function CommentsThreadCard({
  card,
  menu,
  local,
}: {
  card: CommentCard;
  menu: string;
  local: boolean;
}) {
  const target: CommentTarget = { kind: 'thread', id: card.id, revision: card.revision },
    menuName = `panel-thread:${card.id}`;
  const popup =
    menu === menuName ? (
      <CommentsMenu
        name={menuName}
        nativeName={`thread:${card.id}`}
        id={local ? undefined : 'viewer-comment-row-menu'}
        threadId={card.id}
        className="viewer-comment-row-menu"
      >
        <CommentsMenuItem
          data-vc-thread-action={card.unread ? 'mark-read' : 'mark-unread'}
          plain={!local}
          onClick={() => action('read')}
        >
          Mark as {card.unread ? 'read' : 'unread'}
        </CommentsMenuItem>
        <CommentsMenuItem
          data-vc-thread-action="copy-link"
          plain={!local}
          onClick={() => action('copy-link')}
        >
          Copy link
        </CommentsMenuItem>
        {card.canDelete && (
          <CommentsMenuItem
            data-vc-thread-action="delete"
            danger={local}
            plain={!local}
            onClick={() => action('delete')}
          >
            Delete thread...
          </CommentsMenuItem>
        )}
      </CommentsMenu>
    ) : null;
  const action = (kind: 'read' | 'copy-link' | 'delete') => {
    store.getState().closeMenus();
    void store
      .getState()
      .dispatch(kind === 'read' ? { kind, target, read: card.unread } : { kind, target });
  };
  return (
    <article
      className={`viewer-comment-thread${card.active ? (local ? ' is-active' : ' is-selected is-focused-from-canvas') : ''}${card.unread ? ' is-unread' : ''}${card.resolved ? ' is-resolved' : ''}`}
      data-local-panel-comment-id={local ? card.id : undefined}
      data-comment-id={card.id}
      data-vc-thread-id={card.id}
    >
      <button
        className="viewer-comment-row-select"
        type="button"
        data-vc-select-thread={card.id}
        data-vc-thread-surface={card.id}
        aria-label={[
          `Select comment by ${card.author.name}`,
          card.text,
          card.unread ? 'Unread comment thread' : '',
          `${card.replyCount} ${card.replyCount === 1 ? 'reply' : 'replies'}`,
        ]
          .filter(Boolean)
          .join(', ')}
        aria-expanded={card.active}
        onClick={() =>
          void store
            .getState()
            .dispatch({ kind: 'select', target, markRead: true, origin: 'panel' })
        }
      />
      <div className="viewer-comment-thread__inner">
        {(card.unread || !local) && (
          <div className="viewer-comment-unread" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16">
              <rect width="6" height="6" x="5" y="5" fill="#0d99ff" rx="3" />
            </svg>
          </div>
        )}
        <div className="viewer-comment-card-header">
          <div className="viewer-comment-avatar-list">
            {card.authors.map((author) => (
              <CommentsAvatar key={author.key} author={author} />
            ))}
          </div>
          <div className="viewer-comment-card-controls">
            <button
              className={local ? 'viewer-comments-icon-button viewer-comment-row-more' : undefined}
              type="button"
              data-vc-menu-trigger={`thread:${card.id}`}
              data-comments-menu-trigger={menuName}
              data-vc-row-more={card.id}
              data-vc-thread-more={card.id}
              aria-label="More Actions"
              aria-haspopup="menu"
              aria-expanded={menu === menuName}
              onClick={() => store.getState().openMenu(menuName)}
            >
              <CommentsIcon name="more" />
            </button>
            {(local || card.canResolve) && (
              <button
                className={
                  local ? 'viewer-comments-icon-button viewer-comment-row-resolve' : undefined
                }
                type="button"
                data-vc-toggle-resolve={card.id}
                data-local-panel-resolve={local ? card.id : undefined}
                data-vc-thread-action="resolve"
                aria-label={card.resolved ? 'Mark as unresolved' : 'Mark as resolved'}
                disabled={!card.canResolve}
                onClick={() =>
                  void store
                    .getState()
                    .dispatch({ kind: 'resolve', target, resolved: !card.resolved })
                }
              >
                <CommentsIcon name={card.resolved ? 'resolved' : 'resolve'} />
              </button>
            )}
          </div>
        </div>
        <div className="viewer-comment-card-content">
          <div className="viewer-comment-parent-label">
            #{card.ordinal} · {card.pageLabel}
          </div>
          <div className="viewer-comment-author-time">
            <span className="viewer-comment-author">{card.author.name}</span>
            <span className="viewer-comment-time">{card.timeLabel}</span>
          </div>
          <div className="viewer-comment-body">
            {local ? card.text : <CommentsRichText text={card.text} />}
          </div>
          {(card.replyCount > 0 || card.attachmentCount > 0) && (
            <div className="viewer-comment-counts">
              {card.replyCount > 0 && (
                <span data-vc-thread-reply-count="" data-count={card.replyCount}>
                  {card.replyCount} {card.replyCount === 1 ? 'reply' : 'replies'}
                </span>
              )}
              {card.attachmentCount > 0 && (
                <span>
                  {card.attachmentCount} {card.attachmentCount === 1 ? 'attachment' : 'attachments'}
                </span>
              )}
            </div>
          )}
        </div>
        {popup &&
          (local || typeof document === 'undefined' ? popup : createPortal(popup, document.body))}
      </div>
    </article>
  );
}
