export function quickActionsToggleShortcutFromEditableTarget(options = {}) {
  const primary = options.metaKey === true || options.ctrlKey === true;
  return (
    options.panelOpen === true
    && options.targetInsidePanel === true
    && primary
    && options.altKey !== true
    && options.shiftKey !== true
    && String(options.key || '').toLowerCase() === 'k'
  );
}
