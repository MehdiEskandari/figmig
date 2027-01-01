interface ExportKeyboardEvent {
  readonly key: string;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation?(): void;
}

export function exportConstraintShortcutMenuId(event: Pick<ExportKeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  target: Pick<Element, 'closest'> | null): string {
  if (event.key !== 'ArrowDown' || (!event.metaKey && !event.ctrlKey) || event.altKey || event.shiftKey || !target) return '';
  const field = target.closest('.design-export-constraint-field') as HTMLElement | null;
  if (field?.getAttribute?.('aria-disabled') === 'true') return '';
  const index = Number.parseInt(field?.dataset.designIndex || '', 10);
  return Number.isInteger(index) && index >= 0 ? `export-constraint-${index}` : '';
}

/** The mounted menu owns navigation and keeps document shortcuts isolated. */
export function handleExportChoiceKeydown(event: ExportKeyboardEvent, menu: HTMLElement | null, activeElement: Element | null): boolean {
  if (!menu) return false;
  event.stopPropagation();
  const choices = Array.from(menu.querySelectorAll<HTMLButtonElement>('[data-design-menu-option]:not([disabled])'));
  if (!choices.length) return false;
  const focused = choices.indexOf(activeElement as HTMLButtonElement);
  const selected = choices.findIndex(choice => choice.getAttribute('aria-selected') === 'true' || choice.getAttribute('aria-checked') === 'true');
  const current = focused >= 0 ? focused : Math.max(selected, 0);
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();event.stopImmediatePropagation?.();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1
      : Math.min(Math.max(current + (event.key === 'ArrowDown' ? 1 : -1), 0), choices.length - 1);
    choices.forEach((choice, index) => { choice.tabIndex = index === next ? 0 : -1; });
    choices[next]?.focus({ preventScroll: true });return true;
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();event.stopImmediatePropagation?.();choices[current]?.click();return true;
  }
  return false;
}
