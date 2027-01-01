// The nonmodal drawer yields Escape to another visible popup or dialog. Its
// own layout picker is handled inside the drawer subtree before this policy.
export function hasVisibleShortcutEscapePeer(panel: HTMLElement, documentRef: Document = document) {
  const selector = '[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"], [data-fpl-menu-container="true"], .design-flyout-popover, .design-color-picker-popover, .design-text-style-editor, .design-text-link-popover';
  return Array.from(documentRef.querySelectorAll<HTMLElement>(selector)).some(element => {
    if (panel.contains(element) || !element.getClientRects().length || element.closest('[hidden], [aria-hidden="true"]')) return false;
    return documentRef.defaultView?.getComputedStyle(element).visibility !== 'hidden';
  });
}
