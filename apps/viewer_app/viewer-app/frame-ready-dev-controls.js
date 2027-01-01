export function nodeDevModeCompleted(node) {
  if (!node) {
    return false;
  }
  const explicit = node.devModeCompleted
    ?? node.readyForDevelopmentCompleted
    ?? node.readyForDevCompleted
    ?? node.devCompleted;
  if (typeof explicit === 'boolean') {
    return explicit;
  }
  const status = String(
    node.devModeStatus
    || node.devStatus
    || node.handoffStatus
    || node.developmentStatus
    || '',
  ).trim().toLowerCase();
  return [
    'complete',
    'completed',
    'ready_complete',
    'ready_completed',
    'ready_for_dev_completed',
    'ready_for_development_completed',
  ].includes(status);
}

export function frameReadyDevControlMarkup({
  ready = false,
  supported = true,
  menuOpen = false,
  devIconMarkup = '',
  caretMarkup = '',
} = {}) {
  if (!supported) {
    return `
      <button class="design-icon-button design-icon-button--ghost design-ready-dev-primary design-ready-dev-primary--standalone" type="button" title="Code view" aria-label="Code view">${devIconMarkup}</button>
    `;
  }
  const primary = `
    <button class="design-icon-button design-icon-button--ghost design-ready-dev-primary${ready ? '' : ' design-ready-dev-primary--standalone'}" type="button" title="Toggle ready for dev status" aria-label="Toggle ready for dev status" role="checkbox" aria-checked="${ready ? 'true' : 'false'}" data-design-action="toggle-ready-for-dev">${devIconMarkup}</button>
  `;
  if (!ready) {
    return primary;
  }
  return `
    <span class="design-ready-dev-button-group" role="group" aria-label="Toggle ready for dev status">
      ${primary}
      <button class="design-icon-button design-icon-button--ghost design-ready-dev-trigger${menuOpen ? ' is-open' : ''}" type="button" title="Ready for dev actions" aria-label="Ready for dev actions" aria-haspopup="menu" aria-expanded="${menuOpen ? 'true' : 'false'}" data-design-menu-trigger="ready-for-dev-actions">${caretMarkup}</button>
    </span>
  `;
}

export function frameReadyDevMenuMarkup({
  anchorRect,
  completed = false,
  viewportWidth = 0,
  viewportHeight = 0,
} = {}) {
  if (!anchorRect) {
    return '';
  }
  const width = 132.828125;
  const height = 79;
  const left = Math.max(12, Math.min(
    Math.round(anchorRect.right - width),
    Math.max(12, viewportWidth - width - 12),
  ));
  const top = Math.max(12, Math.min(
    anchorRect.bottom + 4,
    Math.max(12, viewportHeight - height - 12),
  ));
  return `
    <div class="design-flyout-popover design-ready-dev-menu" data-design-menu-popover="ready-for-dev-actions" style="left:${left}px;top:${top}px;width:${width}px;" role="menu" aria-label="Ready for dev actions">
      <button class="design-ready-dev-menu-item" type="button" role="menuitem" data-design-menu-option="true" data-design-action="set-ready-for-dev-completed" data-design-value="${completed ? 'false' : 'true'}">${completed ? 'Mark as incomplete' : 'Mark as completed'}</button>
      <div class="design-ready-dev-menu-separator" role="separator"></div>
      <button class="design-ready-dev-menu-item" type="button" role="menuitem" data-design-menu-option="true" data-design-action="remove-ready-for-dev-status">Remove status</button>
    </div>
  `;
}
