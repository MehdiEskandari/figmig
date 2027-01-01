import { isolateDialog } from './dialog-isolation';
import { useLayoutEffect, useRef, type HTMLAttributes } from 'react';

interface DialogSurfaceProps extends HTMLAttributes<HTMLElement> {
  active?: boolean;
  as?: 'section' | 'form';
  role?: 'dialog' | 'alertdialog';
  initialFocus: string;
  selectInitialInput?: boolean;
  onDismiss(): void;
}

export function DialogSurface({ active = true, as: Surface = 'section', role = 'dialog', initialFocus, selectInitialInput = false, onDismiss, onKeyDown, children, ...props }: DialogSurfaceProps) {
  const root = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !active) return;
    const release = isolateDialog(element);
    const target = element.querySelector<HTMLElement>(initialFocus) || element;
    target.focus({ preventScroll: true });
    if (selectInitialInput && target instanceof HTMLInputElement) target.select();
    return release;
  }, [active, initialFocus, selectInitialInput]);
  return <Surface {...props} ref={(node: HTMLElement | null) => { root.current = node; }} role={role} aria-modal="true" tabIndex={-1} onKeyDown={(event) => {
    // Dialog keys must not reach document-level editor/file shortcuts.
    event.stopPropagation(); onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') { event.preventDefault(); onDismiss(); return; }
    if (event.key !== 'Tab') return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
      .filter((item) => !item.closest('[hidden], [inert]') && item.getClientRects().length > 0);
    const first = items[0]; const last = items.at(-1);
    if (!first || !last) { event.preventDefault(); return; }
    if (event.shiftKey && (document.activeElement === first || !items.includes(document.activeElement as HTMLElement))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || !items.includes(document.activeElement as HTMLElement))) { event.preventDefault(); first.focus(); }
  }}>{children}</Surface>;
}
