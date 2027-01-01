import { useEffect, useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { createPortal } from 'react-dom';
import { commentsStore as store } from '../../features/comments/store';
import { visibleCommentCards } from '../../features/comments/policy';
import { CommentsIcon } from '../atoms/CommentsIcon';
import { CommentsMenu, CommentsMenuItem } from '../molecules/CommentsMenu';
import { CommentsThreadCard } from '../molecules/CommentsThreadCard';
export function CommentsPanel() {
  const scope = useStore(store, (s) => s.context),
    panel = useStore(store, (s) => s.panel),
    filters = useStore(store, (s) => s.filters),
    menu = useStore(store, (s) => s.menu),
    toast = useStore(store, (s) => s.toast),
    error = useStore(store, (s) => s.error),
    focus = useStore(store, (s) => s.focus),
    root = useRef<HTMLElement>(null),
    search = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (!focus) return;
    const target =
      (root.current?.matches(focus.selector)
        ? root.current
        : root.current?.querySelector<HTMLElement>(focus.selector)) ||
      document.querySelector<HTMLElement>(`#viewer-comment-row-menu${focus.selector}`);
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      if (
        store.getState().canApplyFocus(focus.sequence) &&
        target.isConnected &&
        !target.closest('[hidden],[inert]')
      )
        target.focus({ preventScroll: true });
      store.getState().consumeFocus(focus.sequence);
    });
    return () => cancelAnimationFrame(frame);
  }, [focus?.sequence]);
  useLayoutEffect(() => {
    if (!menu.startsWith('panel-thread:')) return;
    const popup =
        root.current?.querySelector<HTMLElement>('[data-comments-menu-key]') ||
        document.getElementById('viewer-comment-row-menu'),
      trigger = root.current?.querySelector<HTMLElement>(
        `[data-comments-menu-trigger="${CSS.escape(menu)}"]`,
      );
    if (!popup || !trigger) return;
    const place = () => {
      const rect = trigger.getBoundingClientRect(),
        bounds = popup.getBoundingClientRect();
      popup.style.left = `${Math.round(Math.min(Math.max(8, rect.right - bounds.width), Math.max(8, innerWidth - bounds.width - 8)))}px`;
      popup.style.top = `${Math.round(rect.bottom + bounds.height + 4 <= innerHeight - 8 ? rect.bottom + 4 : Math.max(8, rect.top - bounds.height - 4))}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [menu, panel]);
  useLayoutEffect(() => {
    const selected = panel?.threads.find((card) => card.active);
    if (scope?.panelVisible && selected)
      root.current
        ?.querySelector<HTMLElement>(`[data-vc-thread-id=${JSON.stringify(selected.id)}]`)
        ?.scrollIntoView({ block: 'nearest' });
  }, [scope?.panelVisible, panel?.threads.find((card) => card.active)?.id]);
  useEffect(() => {
    const outside = (event: MouseEvent) => {
      if (
        event.target instanceof Node &&
        !root.current?.contains(event.target) &&
        !(
          event.target instanceof Element && event.target.closest('[data-editor-comments-canvas]')
        ) &&
        !(
          event.target instanceof Element &&
          event.target.closest('#viewer-comment-resolution-toast,#viewer-comment-row-menu')
        )
      )
        store.getState().closeMenus();
    };
    document.addEventListener('click', outside);
    return () => document.removeEventListener('click', outside);
  }, []);
  if (!scope || !panel) return null;
  const cards = visibleCommentCards(panel.threads, filters, scope.pageId),
    trigger = (name: 'filter' | 'settings', label: string) => (
      <button
        className="viewer-comments-icon-button"
        type="button"
        data-vc-menu-trigger={name}
        data-comments-menu-trigger={name}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={menu === name}
        onClick={() => store.getState().openMenu(name)}
      >
        <CommentsIcon name={name === 'filter' ? 'filter' : 'more'} />
      </button>
    );
  const close = (
    <button
      className="viewer-comments-icon-button viewer-comments-mobile-close"
      type="button"
      data-vc-close=""
      aria-label={scope.player ? 'Close' : 'Close comments'}
      onClick={() => void store.getState().dispatch({ kind: 'panel', open: false })}
    >
      <CommentsIcon name={scope.player ? 'close' : 'back'} />
    </button>
  );
  return (
    <>
      <section
        ref={root}
        id="viewer-comments-panel"
        className={`viewer-comments-panel${panel.mode === 'local' ? ' viewer-comments-panel--local' : ''}`}
        aria-label="Comments panel"
        role="dialog"
        tabIndex={-1}
        hidden={!scope.panelVisible}
        data-editor-comments="react"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault();
            if (store.getState().menu) store.getState().closeMenus(true);
            else if (event.target === search.current) {
              store.getState().setFilter('query', '');
              root.current?.focus({ preventScroll: true });
            } else void store.getState().dispatch({ kind: 'panel', open: false });
          }
        }}
      >
        <div className="viewer-comments-header">
          <label className="viewer-comments-search" aria-label="Search comments">
            <CommentsIcon name="search" />
            <input
              ref={search}
              data-vc-search=""
              type="search"
              placeholder="Search"
              aria-label="Search for comments"
              autoComplete="off"
              spellCheck={false}
              value={filters.query}
              onChange={(event) => store.getState().setFilter('query', event.target.value)}
            />
            <button
              className="viewer-comments-search-clear"
              type="button"
              data-vc-clear-search=""
              aria-label="Clear search"
              hidden={!filters.query}
              onClick={() => {
                store.getState().setFilter('query', '');
                search.current?.focus({ preventScroll: true });
              }}
            >
              <CommentsIcon name="clear" />
            </button>
          </label>
          <div className="viewer-comments-actions">
            {!scope.player && close}
            {trigger('filter', 'Sort/Filter')}
            {trigger('settings', 'Settings')}
            {scope.player && close}
          </div>
        </div>
        {menu === 'filter' && (
          <CommentsMenu name="filter" className="viewer-comments-menu--filter" label="Sort/Filter">
            <div className="viewer-comments-menu__group" role="group" aria-label="Sort">
              <div className="viewer-comments-menu__label">Sort</div>
              {(['date', 'unread'] as const).map((value) => (
                <CommentsMenuItem
                  key={value}
                  data-vc-sort={value}
                  checked={filters.sort === value}
                  radio
                  onClick={() => store.getState().setFilter('sort', value)}
                >
                  Sort by {value}
                </CommentsMenuItem>
              ))}
            </div>
            <div className="viewer-comments-menu__separator" role="separator" />
            <div className="viewer-comments-menu__group" role="group" aria-label="Filter">
              <div className="viewer-comments-menu__label">Filter</div>
              {(
                [
                  { key: 'resolved', label: 'Show resolved comments' },
                  { key: 'mine', label: 'Only your threads' },
                  { key: 'page', label: 'Only current page' },
                ] as const
              ).map((item) => (
                <CommentsMenuItem
                  key={item.key}
                  data-vc-filter-toggle={item.key}
                  checked={filters[item.key]}
                  onClick={() => store.getState().setFilter(item.key, !filters[item.key])}
                >
                  {item.label}
                </CommentsMenuItem>
              ))}
            </div>
          </CommentsMenu>
        )}
        {menu === 'settings' && (
          <CommentsMenu name="settings" className="viewer-comments-menu--settings">
            <CommentsMenuItem
              data-vc-hide-comments=""
              shortcut="⇧C"
              checked={!panel.visible}
              onClick={() => {
                store.getState().closeMenus();
                void store.getState().dispatch({ kind: 'visibility', visible: !panel.visible });
              }}
            >
              Hide comments
            </CommentsMenuItem>
            <div className="viewer-comments-menu__separator" role="separator" />
            <div className="viewer-comments-menu__label">Comment notifications</div>
            {(
              [
                { id: 'everything', label: 'Everything' },
                { id: 'mentions', label: 'Just mentions and replies' },
                { id: 'nothing', label: 'Nothing' },
              ] as const
            ).map((item) => (
              <CommentsMenuItem
                key={item.id}
                data-vc-notification={item.id}
                checked={panel.notification === item.id}
                radio
                onClick={() => {
                  store.getState().closeMenus();
                  void store.getState().dispatch({ kind: 'notification', mode: item.id });
                }}
              >
                {item.label}
              </CommentsMenuItem>
            ))}
            <div className="viewer-comments-menu__separator" role="separator" />
            <CommentsMenuItem
              data-vc-mark-all-read=""
              disabled={!panel.canMarkAllRead}
              onClick={() => {
                store.getState().closeMenus();
                void store.getState().dispatch({ kind: 'read-all' });
              }}
            >
              Mark all as read
            </CommentsMenuItem>
          </CommentsMenu>
        )}
        <div
          className="viewer-comments-list"
          data-vc-list=""
          onScroll={() => {
            if (store.getState().menu.startsWith('panel-thread:')) store.getState().closeMenus();
          }}
        >
          {cards.length ? (
            cards.map((card) => (
              <CommentsThreadCard
                key={card.id}
                card={card}
                menu={menu}
                local={panel.mode === 'local'}
              />
            ))
          ) : (
            <div className="viewer-comments-empty" role={filters.query ? 'alert' : undefined}>
              <CommentsIcon name="empty" />
              <div className="viewer-comments-empty__text">
                {filters.query
                  ? 'No comments matched your search.'
                  : panel.threads.length
                    ? 'No comments match these filters.'
                    : 'Give feedback, ask a question, or just leave a note of appreciation. Click anywhere in the file to leave a comment.'}
              </div>
            </div>
          )}
        </div>
        {error && <div role="alert">{error}</div>}
      </section>
      {toast &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id="viewer-comment-resolution-toast"
            className="viewer-comment-resolution-toast"
            role="group"
            onKeyDown={(event) => event.stopPropagation()}
          >
            <span className="viewer-comment-resolution-toast__message" role="alert">
              {toast.message}
            </span>
            {toast.undo && (
              <>
                <button
                  type="button"
                  data-vc-resolve-undo=""
                  onClick={() => void store.getState().undoResolve()}
                >
                  Undo
                </button>
                <button
                  type="button"
                  data-vc-resolve-dismiss=""
                  aria-label="Dismiss"
                  onClick={() => store.getState().dismissToast()}
                >
                  <CommentsIcon name="close" />
                </button>
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
