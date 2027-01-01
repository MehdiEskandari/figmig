import type { HTMLAttributes } from 'react';

interface MenuSurfaceProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'ul';
  role: 'menu' | 'listbox';
  onDismiss(): void;
}

export function MenuSurface({ as: Surface = 'div', children, onDismiss, onKeyDown, onClick, ...props }: MenuSurfaceProps) {
  return <Surface {...props} onClick={(event) => { event.stopPropagation(); onClick?.(event); }} onKeyDown={(event) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); onDismiss(); return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const item = (event.target as HTMLElement).closest<HTMLElement>('[role="menuitem"]');
      if (item && item.tagName !== 'BUTTON' && item.getAttribute('aria-disabled') !== 'true') {
        event.preventDefault(); event.stopPropagation(); item.click(); return;
      }
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
      '[role="option"]:not([aria-disabled="true"]), [role="menuitem"]:not([aria-disabled="true"]), [role="menuitemcheckbox"]:not([aria-disabled="true"]), [role="menuitemradio"]:not([aria-disabled="true"])',
    )).filter((item) => !item.matches(':disabled') && !item.closest('[hidden]') && item.closest('[role="menu"], [role="listbox"]') === event.currentTarget);
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : event.key === 'ArrowDown' ? (current + 1) % items.length : (current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length);
    event.preventDefault(); event.stopPropagation(); items[next]?.focus({ preventScroll: true });
  }}>{children}</Surface>;
}
