// ── M14.x: project tile context menu ───────────────────────────
//
// Reuses the file-card `#files-context-menu` host element with a
// project-specific item list (Rename / Copy link / Delete). The
// menu is opened from either the ⋯ button rendered inside the
// project tile or the right-click `contextmenu` handler in the
// grid event listener. `data-project-menu-action` is the dispatch
// hook the grid click handler routes back into the action
// helpers below.
function menuItemsForProject(projectId) {
  const project = (apiProjects || []).find((p) => p.id === projectId);
  const isArchived = !!(project && project.archived);
  return [
    { id: "rename",     label: "Rename",     icon: "edit" },
    { id: "copy-link",  label: "Copy link",  icon: "link" },
    { separator: true },
    isArchived
      ? { id: "unarchive", label: "Unarchive project", icon: "restore" }
      : { id: "archive",   label: "Archive project",   icon: "archive" },
    { separator: true },
    { id: "delete",     label: "Delete",     icon: "trash", danger: true },
  ];
}

function renderProjectContextMenu(projectId, clientX, clientY, triggerElement = null) {
  const project = (apiProjects || []).find(row => row.id === projectId);
  if (!project) return;
  const opener = triggerElement instanceof HTMLElement ? triggerElement : document.querySelector(`[data-project-menu="${CSS.escape(projectId)}"]`);
  window.FigmigFilesReact.openFilesContextMenu({
    owner: 'project', id: project.id, title: project.name, items: menuItemsForProject(projectId),
  }, { x: clientX, y: clientY }, opener);
}

function handleProjectMenuAction(action, projectId) {
  closeContextMenu({ restoreFocus: true });
  if (action === "rename") {
    renameProject(projectId);
  } else if (action === "copy-link") {
    copyProjectLink(projectId);
  } else if (action === "archive") {
    archiveProjectById(projectId, true);
  } else if (action === "unarchive") {
    archiveProjectById(projectId, false);
  } else if (action === "delete") {
    deleteProjectById(projectId);
  }
}

window.FigmigFilesReact.connectProjectCommands({
  request: (url, init) => authFetch(url, init),
  scope(trash) {
    const role = (apiWorkspaces || []).find(row => row.id === apiWorkspaceId)?.your_role || '';
    return { workspaceId: apiWorkspaceId || '', identity: settingsFormIdentity(), role: trash && projectTrashFixtureRole ? projectTrashFixtureRole : role };
  },
  scopeChanged() { window.FigmigFilesReact.syncProjectCollection(); },
  project(id, trash) {
    const row = (trash ? trashedProjects : apiProjects).find(row => String(row.id) === id);
    if (!row) return null;
    return { id, workspace_id: row.workspace_id || apiWorkspaceId || '', name: row.name || 'Untitled project', description: row.description || null,
      archived: !!row.archived, archived_at: row.archived_at || null, deleted_at: row.deleted_at || null,
      synthetic: trash && FigmaFilesProjectNavigation.isSyntheticTrashedProjectId(id) };
  },
  starred: id => starredProjectIds.has(id),
  promptName: project => showAppPromptModal('Rename project', project.name, { title: 'Rename project', inputLabel: 'Project name', confirmLabel: 'Save' }),
  confirm: (project, purge, opener) => showAppConfirmModal(purge
    ? `Permanently delete "${project.name}"? Files will remain in the workspace. This cannot be undone.`
    : `Move "${project.name}" to Trash? You can restore it later.`,
    { title: purge ? 'Delete project permanently?' : 'Delete project?', confirmLabel: purge ? 'Delete permanently' : 'Delete', tone: 'danger', returnFocus: opener }),
  cancelDialog: () => window.FigmigFilesReact.dismissDialog(),
  changed: () => renderCards(), notify: message => showToast(message),
  commit(action, project, updated, starred) {
    const id = project.id;
    void invalidateProjectsCache(project.workspace_id);
    if (action === 'star') {
      if (starred) starredProjectIds.add(id); else starredProjectIds.delete(id);
      if (activeProjectDetailId === id) projectFavoriteActive = starred;
    } else if (action === 'restore') {
      window.FigmigFilesReact.replaceProjectTrash(trashedProjects.filter(row => String(row.id) !== id));
      if (!project.synthetic && updated) window.FigmigFilesReact.replaceProjectCollection([updated, ...apiProjects.filter(row => row.id !== id)]);
    } else if (action === 'purge') {
      window.FigmigFilesReact.replaceProjectTrash(trashedProjects.filter(row => String(row.id) !== id));
      starredProjectIds.delete(id);
      void invalidateDocumentsCache(project.workspace_id);
    } else if (action === 'trash') {
      window.FigmigFilesReact.replaceProjectCollection(apiProjects.filter(row => row.id !== id));
      window.FigmigFilesReact.clearProjectNavigationFilter(id);
      void invalidateDocumentsCache(project.workspace_id);
      if (activePageRoute === 'project' && activeProjectDetailId === id) { setPageRoute('all-projects'); return; }
    } else if (updated) {
      window.FigmigFilesReact.replaceProjectCollection(apiProjects.map(row => row.id === id ? { ...row, ...updated } : row));
      if (updated.archived) window.FigmigFilesReact.clearProjectNavigationFilter(id);
    }
    syncPageChrome(); renderCards();
  },
});
async function toggleProjectStar(projectId) { return (await window.FigmigFilesReact.runProjectCommand('star', String(projectId || ''))).ok; }
function archiveProjectById(projectId, archived) { return window.FigmigFilesReact.runProjectCommand('archive', projectId, { archived: !!archived }); }
function renameProject(projectId) { return window.FigmigFilesReact.runProjectCommand('rename', projectId); }
function deleteProjectById(projectId) { return window.FigmigFilesReact.runProjectCommand('trash', projectId); }

function copyProjectLink(projectId) {
  const project = (apiProjects || []).find((p) => p.id === projectId);
  if (!project) return;
  // Client-side only — no API. The link is the same URL the user
  // would land on after filtering Recents to this project.
  const here = window.location;
  const href = `${here.origin}${here.pathname}#recents?project=${encodeURIComponent(projectId)}`;
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = href;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('Link copied');
    } catch (_err) {
      showToast(href);
    }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(href).then(
      () => showToast('Link copied'),
      () => fallback(),
    );
  } else {
    fallback();
  }
}

// M-211: shared clipboard helper used by the public share-link
// affordances. Tries navigator.clipboard first, falls back to a
// detached <textarea> + document.execCommand('copy') for browsers
// without the async clipboard API (Safari < 13.4, http://-served
// builds where the API silently rejects, etc).
function writeToClipboard(text, opts) {
  const options = opts || {};
  const okMessage = options.okMessage || 'Link copied';
  const failMessage = options.failMessage || 'Could not copy — copy it manually';
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      try { showToast(ok ? okMessage : failMessage); } catch (_) { /* no-op */ }
    } catch (_err) {
      try { showToast(failMessage); } catch (_) { /* no-op */ }
    }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => { try { showToast(okMessage); } catch (_) { /* no-op */ } },
      () => fallback(),
    );
  } else {
    fallback();
  }
}

window.FigmigFilesReact.connectPublicLinks({
  scope: () => ({ identity: settingsFormIdentity(), workspaceId: apiWorkspaceId || '', enabled: publicShareFeatureEnabled === true,
    view: JSON.stringify([activePageRoute, activeFilesTab, activeTrashTab, activeProjectDetailId, activeProjectFilterId, activeOrgFilterId, activeTagFilter, activeSearchQuery.trim()]) }),
  file(id) {
    const card = findCard(id); if (!card) return null;
    return { id, workspaceId: card.workspaceId || apiWorkspaceId || '', title: card.title || 'Untitled', role: card.yourRole || '', trashed: !!card.isTrashed };
  },
  request: (url, init) => authFetch(url, init),
  confirm: (file, opener) => showAppConfirmModal(`Revoke all public links for "${file.title}"? Existing link users will lose access.`,
    { title: 'Revoke public links?', confirmLabel: 'Revoke links', tone: 'danger', initialFocus: 'cancel', returnFocus: opener }),
  cancelConfirm: () => window.FigmigFilesReact.dismissDialog(),
  restoreFocus(id, opener) { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); else focusFileCard(id); },
  notify: message => showToast(message),
});
function copyPublicShareLink(id, opener) { return window.FigmigFilesReact.runPublicLink('copy', id, opener); }
function revokePublicShareLinks(id, opener) { return window.FigmigFilesReact.runPublicLink('revoke', id, opener); }

function updateCard(cardId, updater) {
  window.FigmigFilesReact.replaceCollectionCards(fileCards.map((card) => {
    if (card.id !== cardId) {
      return card;
    }
    return updater(card);
  }));
}

window.FigmigFilesReact.connectFileMetadata({
  request: (url, init) => authFetch(url, init),
  scope: () => ({ identity: settingsFormIdentity(), workspaceId: apiWorkspaceId || '',
    view: JSON.stringify([activePageRoute, activeFilesTab, activeTrashTab, activeProjectDetailId, activeProjectFilterId, activeOrgFilterId, activeTagFilter, activeSearchQuery.trim()]) }),
  file(id) {
    const card = findCard(id); if (!card) return null;
    return { id, workspaceId: card.workspaceId || apiWorkspaceId || '', title: card.title || 'Untitled', role: card.yourRole || '', tags: Array.isArray(card.tags) ? card.tags : [] };
  },
  starred: id => starredDocIds.has(id),
  promptTag: () => showAppPromptModal('Add a tag (lowercase letters, digits, hyphen, or underscore; 1–32 chars):', '', { title: 'Add tag', inputLabel: 'Tag', confirmLabel: 'Add' }),
  confirmRemoveTag: (file, tag) => showAppConfirmModal(`Remove tag "${tag}" from "${file.title}"?`, { title: 'Remove tag?', confirmLabel: 'Remove tag', tone: 'danger' }),
  cancelDialog: () => window.FigmigFilesReact.dismissDialog(),
  changed: () => renderCards(), notify: message => showToast(message), focus: id => focusFileCard(id),
  commit(file, change) {
    void invalidateDocumentsCache(file.workspaceId);
    if (typeof change.starred === 'boolean') {
      if (change.starred) starredDocIds.add(file.id); else starredDocIds.delete(file.id);
    }
    updateCard(file.id, card => ({ ...card,
      ...(change.title !== undefined ? { title: change.title, edited: 'Edited just now' } : {}),
      ...(change.starred !== undefined ? { starred: change.starred } : {}),
      ...(change.addTag ? { tags: [...new Set([...(card.tags || []), change.addTag])] } : {}),
      ...(change.removeTag ? { tags: (card.tags || []).filter(tag => tag !== change.removeTag) } : {}),
    }));
    if ((change.addTag || change.removeTag) && file.workspaceId === apiWorkspaceId) invalidateWorkspaceTagsCache();
    renderCards(); renderStarredSidebarList();
  },
});
function toggleStar(cardId, silent) { return window.FigmigFilesReact.runFileMetadata('star', cardId, undefined, !!silent); }

/// Render the small list of starred docs underneath the Starred
/// toggle in the sidebar. React/Zustand owns expansion independently
/// of this document snapshot.
function renderStarredSidebarList() {
  const byId = new Map(fileCards.map((card) => [card.id, card]));
  window.FigmigFilesReact.updateSidebar({ starred: Array.from(starredDocIds, (id) => ({
    id, title: byId.get(id)?.title || `(${id.slice(0, 8)}…)`,
    href: `${FIGMA_VIEWER_PATH}?doc=${encodeURIComponent(id)}`,
  })) });
}

function fileCardElement(cardId) {
  return document.querySelector(`[data-card-id="${String(cardId || '')}"]`);
}

function focusFileCard(cardId) {
  const card = fileCardElement(cardId);
  if (card instanceof HTMLElement) {
    card.focus({ preventScroll: true });
    return true;
  }
  return false;
}

function focusFileCardAtIndex(index) {
  const cards = Array.from(grid?.querySelectorAll('[data-card-id]') || []);
  if (cards.length === 0) {
    if (grid instanceof HTMLElement) grid.focus?.({ preventScroll: true });
    return;
  }
  const bounded = Math.max(0, Math.min(Number(index) || 0, cards.length - 1));
  cards[bounded]?.focus?.({ preventScroll: true });
}

function beginCardRename(cardId) { window.FigmigFilesReact.beginFileRename(cardId); }

function duplicateCard(cardId, options = {}) { return window.FigmigFilesReact.runFileCommand('duplicate', [cardId], { opener: options.returnFocus }); }

function renameCard(cardId) {
  beginCardRename(cardId);
}

function deleteCard(cardId, options = {}) { return window.FigmigFilesReact.runFileCommand('trash', [cardId], { opener: options.returnFocus }); }

function openFile(cardId) {
  const card = findCard(cardId);
  if (!card) {
    return;
  }
  // M13.3: cards are real documents now. Navigate to the viewer
  // with `?doc=<uuid>` — viewer_app then fetches GET
  // /v1/documents/:id (for manifest_url + your_role) and POSTs
  // /v1/documents/:id/session for the realtime token.
  void markDocumentViewed(card.id).catch((err) => {
    console.warn('files_app: mark viewed failed', err);
  });
  window.location.href = `${FIGMA_VIEWER_PATH}?doc=${encodeURIComponent(card.id)}`;
}

function openFileInNewTab(cardId) {
  const card = findCard(cardId);
  if (!card) {
    return;
  }
  void markDocumentViewed(card.id).catch((err) => {
    console.warn('files_app: mark viewed failed', err);
  });
  window.open(`${FIGMA_VIEWER_PATH}?doc=${encodeURIComponent(card.id)}`, '_blank', 'noopener');
}

async function moveToProject(cardId, options = {}) {
  const card = findCard(cardId);
  if (!card) {
    showToast('Move failed');
    return;
  }
  openProjectPicker(card, options);
}

function fileCommandScope() {
  return { identity: settingsFormIdentity(), workspaceId: apiWorkspaceId || '', trash: activePageRoute === 'trash' && activeTrashTab === 'files',
    view: JSON.stringify([activePageRoute, activeFilesTab, activeTrashTab, activeProjectDetailId, activeProjectFilterId, activeOrgFilterId, activeTagFilter, activeSearchQuery.trim()]) };
}
window.FigmigFilesReact.connectFileCommands({
  request: (url, init) => authFetch(url, init, { handlePlanLimit: false }),
  scope: fileCommandScope,
  workspaceRole: id => apiWorkspaces.find(row => row.id === id)?.your_role || '',
  projectWorkspace: id => apiProjects.find(row => row.id === id && !row.archived)?.workspace_id || null,
  file(id) {
    const card = findCard(id); if (!card) return null;
    const workspaceId = card.workspaceId || apiWorkspaceId || '';
    return { id, workspaceId, title: card.title || 'Untitled', role: card.yourRole || '', workspaceRole: apiWorkspaces.find(row => row.id === workspaceId)?.your_role || '', projectId: card.projectId || null, trashed: !!card.isTrashed };
  },
  confirm(action, files, workspaceId, opener) {
    if (action === 'bulk-trash') return window.FigmigFilesReact.requestBulkTrashDialog({ ids: files.map(row => row.id), singleTitle: files[0]?.title || '' });
    if (action === 'trash' || action === 'purge') {
      const dialog = action === 'trash' ? FigmaFilesContextWorkflow.moveToTrashDialog(files[0].title) : FigmaFilesContextWorkflow.permanentDeleteDialog(files[0].title);
      return showAppConfirmModal(dialog.message, { ...dialog, returnFocus: opener });
    }
    return showAppConfirmModal(action === 'empty-trash'
      ? 'Permanently delete all files you own in this workspace’s trash? This cannot be undone.'
      : `Permanently delete ${files.length} file${files.length === 1 ? '' : 's'}? This cannot be undone.`,
    { title: action === 'empty-trash' ? 'Empty trash?' : 'Delete permanently?', confirmLabel: 'Delete permanently', tone: 'danger', initialFocus: 'cancel', returnFocus: opener });
  },
  cancelConfirm(action) { if (action === 'bulk-trash') window.FigmigFilesReact.closeBulkTrashDialog(); else window.FigmigFilesReact.dismissDialog(); },
  limit: (workspaceId, opener) => openUpgradeModal(opener, { workspaceId }),
  restoreFocus(opener, ids) {
    if (opener instanceof HTMLElement && opener.isConnected && opener.getClientRects().length && !opener.matches(':disabled')) { opener.focus({ preventScroll: true }); return; }
    if (ids.length === 1 && focusFileCard(ids[0])) return;
    document.querySelector('[data-bulk-action="restore"], [data-bulk-action="trash"], [data-bulk-clear]')?.focus({ preventScroll: true });
  },
  commit(action, files, result, workspaceId, projectId) {
    const workspaces = new Set(action === 'empty-trash' ? [workspaceId] : files.map(row => row.workspaceId));
    for (const id of workspaces) { void invalidateDocumentsCache(id); void invalidateProjectsCache(id); }
    if (workspaces.has(apiWorkspaceId)) window.FigmigFilesReact.invalidateProjectReads();
    if (result.refresh) {
      const scope = JSON.stringify(fileCommandScope());
      void loadDocsForActiveRoute().then(() => {
        if (scope !== JSON.stringify(fileCommandScope()) || filesRouteLoading) return;
        // Only a confirmed list can identify the skipped IDs of a partial batch.
        window.FigmigFilesReact.syncFileSelection();
        renderCards();
      });
      return;
    }
    const ids = new Set(files.map(row => row.id)), removedIndex = fileCards.findIndex(row => ids.has(row.id));
    if (action === 'duplicate') {
      // The server preserves source workspace/project. Trash and shared-only
      // views do not contain the newly owned active document.
      if (activePageRoute !== 'trash' && !['shared-files', 'shared-projects'].includes(activeFilesTab) && !activeTagFilter && !activeSearchQuery.trim()) {
        const card = documentToCard(result.document);
        window.FigmigFilesReact.replaceCollectionCards([card, ...fileCards.filter(row => row.id !== card.id)]); renderCards(); focusFileCard(card.id);
      }
      return;
    }
    if (action === 'bulk-move') {
      window.FigmigFilesReact.replaceCollectionCards(fileCards.map(row => ids.has(row.id) ? { ...row, projectId } : row).filter(row => !ids.has(row.id)
        || !((activePageRoute === 'project' && projectId !== activeProjectDetailId) || (activePageRoute === 'drafts' && projectId !== null) || (activePageRoute === 'recents' && activeProjectFilterId && projectId !== activeProjectFilterId))));
    } else window.FigmigFilesReact.replaceCollectionCards(fileCards.filter(row => !ids.has(row.id)));
    // A changed background selection is independent of this captured batch.
    window.FigmigFilesReact.removeFileSelection([...ids], false);
    renderCards(); syncEmptyTrashButton();
    if (!action.startsWith('bulk-')) focusFileCardAtIndex(removedIndex);
  },
  notify: message => showToast(message),
});
