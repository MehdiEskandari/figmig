export function prototypePlaybackMenuItems(menu) {
  return Array.from(
    menu?.querySelectorAll?.(
      '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]',
    ) || [],
  ).filter((item) => (
    item.hidden !== true
    && !item.closest?.('[hidden], [inert], [aria-hidden="true"]')
    && item.disabled !== true
    && item.getAttribute?.('aria-disabled') !== 'true'
  ));
}

export function focusPrototypePlaybackMenuItem(menu, currentItem, key) {
  const items = prototypePlaybackMenuItems(menu);
  if (!items.length) {
    return null;
  }
  const currentIndex = items.indexOf(currentItem);
  const checkedIndex = items.findIndex(
    (item) => item.getAttribute?.('aria-checked') === 'true',
  );
  const targetIndex = key === 'Selected'
    ? Math.max(checkedIndex, 0)
    : key === 'Current'
      ? Math.max(currentIndex, 0)
      : key === 'Home'
        ? 0
        : key === 'End'
          ? items.length - 1
          : key === 'ArrowUp'
            ? (currentIndex <= 0 ? items.length - 1 : currentIndex - 1)
            : (currentIndex < 0 || currentIndex >= items.length - 1 ? 0 : currentIndex + 1);
  const target = items[targetIndex] || null;
  items.forEach((item) => {
    item.tabIndex = item === target ? 0 : -1;
  });
  target?.focus?.({ preventScroll: true });
  return target;
}

export function prototypePlaybackDialogFocusables(dialog) {
  const inputs = Array.from(
    dialog?.querySelectorAll?.(
      'input[data-prototype-playback-accessibility-option]:not([disabled])',
    ) || [],
  );
  const close = dialog?.querySelector?.(
    '[data-prototype-playback-accessibility-close="true"]:not(.prototype-playback-accessibility-backdrop)',
  ) || null;
  return [
    ...inputs,
    ...(close ? [close] : []),
  ];
}

export function trapPrototypePlaybackDialogTab(dialog, activeElement, shiftKey = false) {
  const focusables = prototypePlaybackDialogFocusables(dialog);
  if (!focusables.length) {
    return null;
  }
  const currentIndex = focusables.indexOf(activeElement);
  const targetIndex = currentIndex < 0
    ? (shiftKey ? focusables.length - 1 : 0)
    : (currentIndex + (shiftKey ? -1 : 1) + focusables.length) % focusables.length;
  const target = focusables[targetIndex] || null;
  target?.focus?.({ preventScroll: true });
  return target;
}

export function prototypeInlinePreviewFocusables(dialog) {
  return Array.from(
    dialog?.querySelectorAll?.('button, iframe') || [],
  ).filter((item) => (
    item.hidden !== true
    && item.disabled !== true
  ));
}

export function trapPrototypeInlinePreviewTab(dialog, activeElement, shiftKey = false) {
  const focusables = prototypeInlinePreviewFocusables(dialog);
  if (!focusables.length) {
    return null;
  }
  const currentIndex = focusables.indexOf(activeElement);
  const targetIndex = currentIndex < 0
    ? (shiftKey ? focusables.length - 1 : 0)
    : (currentIndex + (shiftKey ? -1 : 1) + focusables.length) % focusables.length;
  const target = focusables[targetIndex] || null;
  target?.focus?.({ preventScroll: true });
  return target;
}

export function activatePrototypePlaybackSemanticEntry(
  entry,
  { runHyperlink, runEvent } = {},
) {
  if (!entry) {
    return false;
  }
  if (entry.kind === 'hyperlink') {
    return runHyperlink?.(entry.hyperlink) === true;
  }
  return runEvent?.(entry.node || null, 'ON_CLICK') === true;
}
