import type { KeyboardEvent, ReactNode } from 'react';
import { commentsMenuIndex } from '../../features/comments/policy';
import { commentsStore as store } from '../../features/comments/store';
import { CommentsIcon } from '../atoms/CommentsIcon';
export function handleCommentsMenuKeydown(event: KeyboardEvent<HTMLElement>) {
  event.stopPropagation();
  if (event.nativeEvent.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    store.getState().closeMenus(true);
    return;
  }
  if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    const rows = Array.from(
        event.currentTarget.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]'),
      ).filter((row) => !row.disabled && row.getAttribute('aria-disabled') !== 'true'),
      index = commentsMenuIndex(
        rows.length,
        rows.indexOf(document.activeElement as HTMLButtonElement),
        event.key,
      );
    rows.forEach((row) => (row.tabIndex = -1));
    if (rows[index]) {
      rows[index]!.tabIndex = 0;
      rows[index]!.focus({ preventScroll: true });
    }
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
  if (event.key === 'Tab') store.getState().closeMenus();
}
export function CommentsMenu({
  name,
  className = '',
  children,
  label,
  id,
  threadId,
  nativeName,
}: {
  name: string;
  className?: string;
  children: ReactNode;
  label?: string;
  id?: string;
  threadId?: string;
  nativeName?: string;
}) {
  return (
    <div
      id={id}
      className={`viewer-comments-menu ${className}`}
      data-vc-row-menu={threadId}
      data-vc-thread-menu={threadId}
      data-vc-menu={nativeName || name}
      data-comments-menu-key={name}
      role="menu"
      aria-label={label}
      tabIndex={0}
      onKeyDown={handleCommentsMenuKeydown}
    >
      {children}
    </div>
  );
}
export function CommentsMenuItem({
  children,
  checked,
  radio = false,
  disabled = false,
  danger = false,
  plain = false,
  shortcut,
  onClick,
  ...data
}: {
  children: ReactNode;
  checked?: boolean;
  radio?: boolean;
  disabled?: boolean;
  danger?: boolean;
  plain?: boolean;
  shortcut?: ReactNode;
  onClick: () => void;
  [key: `data-${string}`]: string | undefined;
}) {
  return (
    <button
      className={`viewer-comments-menu__item${danger ? ' viewer-comments-menu__item--danger' : ''}${plain ? ' viewer-comments-menu__item--plain' : ''}${shortcut != null ? ' viewer-comments-menu__item--shortcut' : ''}`}
      type="button"
      role={checked === undefined ? 'menuitem' : radio ? 'menuitemradio' : 'menuitemcheckbox'}
      tabIndex={-1}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onClick();
      }}
      {...data}
    >
      {!plain && (
        <span className="viewer-comments-menu__item-check" aria-hidden="true">
          {checked !== undefined && <CommentsIcon name="check" />}
        </span>
      )}
      {plain ? children : <span className="viewer-comments-menu__item-label">{children}</span>}
      {shortcut != null && <span className="viewer-comments-menu__shortcut">{shortcut}</span>}
    </button>
  );
}
