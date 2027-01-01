import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { commentsStore as store } from '../../features/comments/store';
import { useCommentsMeasurement } from '../../features/comments/useCommentsMeasurement';
import type { CommentTarget } from '../../features/comments/types';
import { commentEmojiCatalog } from '../../features/comments/emoji-catalog';
import { CommentsEmojiCategoryIcon } from '../atoms/CommentsEmojiCategoryIcon';
export function CommentsEmojiPicker({
  frequent,
  commentId,
  target,
  onChoose,
  onClose,
}: {
  frequent: readonly string[];
  commentId?: string;
  target?: CommentTarget;
  onChoose: (emoji: string) => void;
  onClose: () => void;
}) {
  const query = useStore(store, (s) => s.emojiQuery),
    category = useStore(store, (s) => s.emojiCategory),
    root = useRef<HTMLDivElement>(null),
    search = useRef<HTMLInputElement>(null),
    [active, setActive] = useState(0),
    catalog = useMemo(() => commentEmojiCatalog(frequent), [frequent]);
  const measured = useCommentsMeasurement('reaction', target, root);
  const groups = catalog.map((group) => ({
      ...group,
      emojis: group.emojis.filter(
        (item) => !query.trim() || item.searchText.includes(query.trim().toLocaleLowerCase()),
      ),
    })),
    items = groups.flatMap((group) => group.emojis);
  useEffect(() => {
    const origin = document.activeElement,
      frame = requestAnimationFrame(() => {
        if (document.activeElement === origin || document.activeElement === document.body)
          search.current?.focus({ preventScroll: true });
      });
    return () => cancelAnimationFrame(frame);
  }, []);
  let index = 0;
  return (
    <div
      ref={root}
      className={`comment-compose-picker comment-compose-picker--emoji${commentId ? ' comment-thread-reaction-picker' : ''}${measured?.side === 'below' ? ' is-below' : ''}`}
      data-comment-reaction-picker-side={measured?.side}
      style={
        measured
          ? { transform: `translate(${measured.offsetX}px, ${measured.offsetY}px)` }
          : undefined
      }
      role="menu"
      aria-label={commentId ? 'Add a reaction' : 'Choose emoji'}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
          return;
        }
        const delta = (
            { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 } as Record<string, number>
          )[event.key],
          isSearch = event.target === search.current;
        if (delta !== undefined || event.key === 'Home' || event.key === 'End') {
          if (!items.length) return;
          event.preventDefault();
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? items.length - 1
                : Math.max(0, Math.min(items.length - 1, active + (delta || 0)));
          setActive(next);
          const button = root.current?.querySelectorAll<HTMLButtonElement>(
            '[data-comment-emoji]:not([hidden])',
          )[next];
          button?.scrollIntoView({ block: 'nearest' });
          if (!isSearch) button?.focus({ preventScroll: true });
        } else if (event.key === 'Enter' && isSearch && items[active]) {
          event.preventDefault();
          onChoose(items[active]!.emoji);
        }
      }}
    >
      <nav className="comment-emoji-category-nav" aria-label="Emoji categories">
        <div className="comment-emoji-category-tabs" role="tablist" aria-label="Emoji categories">
          {catalog.map((group) => (
            <button
              key={group.id}
              className={`comment-emoji-category-tab${category === group.id ? ' is-selected' : ''}`}
              type="button"
              role="tab"
              aria-selected={category === group.id}
              data-comment-emoji-category={group.id}
              aria-label={group.label}
              tabIndex={category === group.id ? 0 : -1}
              onClick={() => {
                store.getState().setEmojiQuery('');
                store.getState().setEmojiCategory(group.id);
                root.current
                  ?.querySelector(`[data-comment-emoji-section="${group.id}"]`)
                  ?.scrollIntoView({ block: 'start' });
              }}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                event.stopPropagation();
                const current = catalog.findIndex((item) => item.id === group.id),
                  next =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? catalog.length - 1
                        : (current + (event.key === 'ArrowLeft' ? -1 : 1) + catalog.length) %
                          catalog.length;
                root.current
                  ?.querySelector<HTMLButtonElement>(
                    `[data-comment-emoji-category="${catalog[next]!.id}"]`,
                  )
                  ?.click();
                root.current
                  ?.querySelector<HTMLButtonElement>(
                    `[data-comment-emoji-category="${catalog[next]!.id}"]`,
                  )
                  ?.focus();
              }}
            >
              <CommentsEmojiCategoryIcon id={group.id} />
            </button>
          ))}
        </div>
      </nav>
      <label className="comment-emoji-search-shell">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M6.5 2a4.5 4.5 0 1 0 2.828 8l3.836 3.836a.5.5 0 0 0 .707-.707l-3.836-3.836A4.5 4.5 0 0 0 6.5 2M3 6.5a3.5 3.5 0 1 1 7 0 3.5 3.5 0 0 1-7 0"
            clipRule="evenodd"
          />
        </svg>
        <input
          ref={search}
          type="search"
          role="searchbox"
          data-comment-emoji-search="true"
          placeholder="Search"
          aria-label="Search for emojis"
          aria-description="Search results will update as you type"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            store.getState().setEmojiQuery(event.target.value);
            setActive(0);
          }}
        />
      </label>
      <div className="comment-emoji-scroll" data-comment-emoji-scroll="true">
        {groups.map((group) => (
          <section
            key={group.id}
            className="comment-emoji-section"
            role="tabpanel"
            data-comment-emoji-section={group.id}
            aria-label={group.label}
            hidden={!group.emojis.length}
          >
            <div className="comment-emoji-section-heading">
              <h2>{group.label}</h2>
            </div>
            <div className="comment-emoji-grid" role="listbox" aria-label={`${group.label} emojis`}>
              {group.emojis.map((item) => {
                const itemIndex = index++;
                return (
                  <button
                    key={item.emoji}
                    className="comment-emoji-grid-button"
                    type="button"
                    role="option"
                    data-comment-emoji={item.emoji}
                    data-comment-emoji-category-label={group.label}
                    data-comment-emoji-search-terms={item.searchText}
                    data-comment-thread-reaction={commentId}
                    data-comment-thread-reaction-emoji={commentId ? item.emoji : undefined}
                    data-comment-compose-insert={commentId ? undefined : item.emoji}
                    aria-label={item.label}
                    aria-selected={itemIndex === active}
                    tabIndex={itemIndex === active ? 0 : -1}
                    onFocus={() => setActive(itemIndex)}
                    onClick={() => onChoose(item.emoji)}
                  >
                    {item.emoji}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        <div
          className="comment-emoji-search-empty"
          data-comment-emoji-search-empty="true"
          hidden={items.length > 0}
        >
          No emojis found
        </div>
      </div>
      <div className="comment-emoji-footer" aria-label="Skin tone">
        <button
          type="button"
          aria-label="Choose default skin tone, Default"
          aria-controls="comment-emoji-skin-tone-selector"
          aria-haspopup="true"
          title="Choose default skin tone"
        >
          <span className="comment-emoji-skin-tone" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
