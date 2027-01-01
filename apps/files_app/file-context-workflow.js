(function installFileContextWorkflow(globalScope) {
  function menuItemsForCard(card, options = {}) {
    if (card?.isTrashed) {
      return [
        { id: 'duplicate', label: 'Duplicate', icon: 'copy' },
        { id: 'restore', label: 'Restore', icon: 'restore' },
        { id: 'delete-forever', label: 'Permanently delete', icon: 'trash', danger: true },
      ];
    }

    const publicLinkLabel = options.hasFreshPublicToken
      ? 'Copy public link'
      : 'Create public link';
    const publicLinkItems = options.publicShareEnabled === true && ['owner', 'admin', 'editor'].includes(card?.yourRole)
      ? [
          { id: 'public-link', label: publicLinkLabel, icon: 'link' },
          { id: 'revoke-public-links', label: 'Revoke public links', icon: 'trash' },
        ]
      : [];
    return [
      { id: 'open', label: 'Open file', icon: 'open', shortcut: 'Enter' },
      { id: 'open-tab', label: 'Open in new tab', icon: 'link' },
      ...publicLinkItems,
      { separator: true },
      { id: 'rename', label: 'Rename', icon: 'edit' },
      { id: 'duplicate', label: 'Duplicate', icon: 'copy' },
      { id: 'move', label: 'Move file…', icon: 'folder' },
      { id: 'add-tag', label: 'Add tag', icon: 'edit' },
      {
        id: 'star',
        label: card?.starred ? 'Remove from sidebar' : 'Add to sidebar',
        icon: 'star',
      },
      { separator: true },
      { id: 'delete', label: 'Move to trash', icon: 'trash', danger: true },
    ];
  }

  function nextMenuItemIndex(key, activeIndex, itemCount) {
    const count = Number.isFinite(itemCount) ? Math.max(0, Math.floor(itemCount)) : 0;
    if (count === 0) return -1;
    const current = Number.isFinite(activeIndex) ? Math.floor(activeIndex) : -1;
    if (key === 'Home') return 0;
    if (key === 'End') return count - 1;
    if (key === 'ArrowDown') return current < 0 ? 0 : (current + 1) % count;
    if (key === 'ArrowUp') return current < 0 ? count - 1 : (current - 1 + count) % count;
    return current;
  }

  function normalizeRenameCandidate(currentTitle, candidate) {
    const trimmed = String(candidate || '').trim();
    if (!trimmed || trimmed === String(currentTitle || '')) return null;
    return trimmed;
  }

  function moveToTrashDialog(fileTitle) {
    const title = String(fileTitle || 'Untitled');
    return {
      title: 'Move file to trash',
      message: `You're about to move the file ${title} to trash.\nYou can always restore it later from the Trash section.`,
      confirmLabel: 'Move file to trash',
      tone: 'danger',
      initialFocus: 'confirm',
    };
  }

  function permanentDeleteDialog(fileTitle) {
    const title = String(fileTitle || 'Untitled');
    return {
      title: 'Permanently delete file',
      message: `You're about to permanently delete the file ${title}. You won't be able to restore it.`,
      confirmLabel: 'Permanently delete',
      tone: 'danger',
      initialFocus: 'cancel',
    };
  }

  function workspaceNameValidationMessage(value) {
    return String(value || '').trim() ? '' : 'Name is required';
  }

  function freePlanUpgradeNudge({
    hasWorkspace = false,
    paid = false,
    documentCount = 0,
  } = {}) {
    const count = Math.max(Number(documentCount) || 0, 0);
    if (!hasWorkspace || paid || count === 0) {
      return { hidden: true, message: '' };
    }
    return {
      hidden: false,
      message: `You're using ${count} file${count === 1 ? '' : 's'} on your Free team. Upgrade when you need more room.`,
    };
  }

  const api = Object.freeze({
    menuItemsForCard,
    moveToTrashDialog,
    nextMenuItemIndex,
    normalizeRenameCandidate,
    permanentDeleteDialog,
    workspaceNameValidationMessage,
    freePlanUpgradeNudge,
  });

  globalScope.FigmaFilesContextWorkflow = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
