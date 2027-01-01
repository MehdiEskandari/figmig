window.FigmigFilesReact.connectCollectionFilters({
  // The typed session keeps refresh/profile backfill stable and advances on
  // account replacement, including replacement using the same opaque token.
  scope: () => ({ identity: settingsFormIdentity(), workspaceId: apiWorkspaceId || '' }),
  route: () => activePageRoute,
  request: (url, init) => authFetch(url, init, { handlePlanLimit: false }),
  persist: (key, value) => saveUiPref(key, value),
  changed(effect) {
    syncFilterLabels(); syncTagFilterLabel();
    if (effect === 'documents') void loadDocsForActiveRoute();
    else if (effect === 'local') renderCards();
  },
  catalogChanged(kind) {
    if (kind === 'tags') {
      if (openFloatingMenuKind === 'tag-filter') renderFloatingMenuKind('tag-filter');
      syncTagFilterLabel();
    } else {
      syncFilterLabels();
      if (activePageRoute === 'org-admin' && orgAdminRoute().id) { syncPageChrome(); renderCards(); }
    }
  },
  dismiss: () => closeFloatingMenu(),
});

window.FigmigFilesReact.connectProjectCollection({
  scope: () => ({ identity: settingsFormIdentity(), userId: currentUserId || '', workspaceId: apiWorkspaceId || '', trashActive: activePageRoute === 'trash' && activeTrashTab === 'projects' }),
  request: (url, init) => authFetch(url, init, { handlePlanLimit: false }),
  readCache: (...args) => getCachedProjects(...args),
  writeCache: (...args) => putCachedProjects(...args),
  trashFixture() {
    const fixture = FigmaFilesProjectNavigation.syntheticProjectTrashFixture({ hostname: location.hostname, search: location.search });
    projectTrashFixtureRole = fixture?.role || '';
    return fixture ? window.FigmigFilesReact.parseProjectCollection(fixture.projects.map(row => ({ ...row, workspace_id: apiWorkspaceId })), apiWorkspaceId) : null;
  },
  clearTrashFeedback: () => window.FigmigFilesReact.clearProjectCommandFeedback(),
  changed() { if (activePageRoute === 'all-projects' || activePageRoute === 'project' || (activePageRoute === 'trash' && activeTrashTab === 'projects')) { syncPageChrome(); renderCards(); } },
  resetUi: () => window.FigmigFilesReact.resetProjectsUi(),
});

window.FigmigFilesReact.connectDocumentCollection({
  scope: () => ({ identity: settingsFormIdentity(), userId: currentUserId || '', workspaceId: apiWorkspaceId || '', route: activePageRoute, tab: activeFilesTab, trashTab: activeTrashTab,
    projectId: activeProjectDetailId || '', projectFilter: activeProjectFilterId || '', organization: activeOrgFilterId || '', tag: activeTagFilter || '', query: activeSearchQuery.trim() }),
  request: (url, init) => authFetch(url, init, { handlePlanLimit: false }),
  starred: id => starredDocIds.has(id),
  cache: (workspace, variant, options, documents, current) => putCachedDocuments(workspace, variant, options, documents, current),
  changed() { syncFilesLoadingChrome(); renderCards(); },
  projectTrash: () => loadTrashedProjectsForActiveWorkspace(),
});

window.FigmigFilesReact.connectFileSelection({
  context() {
    const active = ['recents', 'drafts', 'project'].includes(activePageRoute) || (activePageRoute === 'trash' && activeTrashTab === 'files');
    const filtered = activePageRoute === 'project' || !activeFilesKindFilter || activeFilesKindFilter === 'all-files'
      ? fileCards : fileCards.filter(card => (card.type || 'design') === activeFilesKindFilter);
    return { key: JSON.stringify([settingsFormIdentity(), apiWorkspaceId, activePageRoute, activeFilesTab, activeTrashTab, activeProjectDetailId, activeProjectFilterId, activeOrgFilterId, activeTagFilter, activeSearchQuery.trim(), activeFilesKindFilter]),
      active, loading: filesRouteLoading, ids: active ? sortFileCards(filtered).map(card => card.id) : [] };
  },
  changed: () => renderCards(),
  open(id) { closeContextMenu(); openFile(id); },
  menu(id, anchor, point) {
    if (!point && !contextMenu.hidden && openContextCardId === id) { closeContextMenu({ restoreFocus: true }); return; }
    const rect = anchor.getBoundingClientRect(); renderContextMenu(id, point?.x ?? rect.right + 8, point?.y ?? rect.bottom + 6, anchor);
  },
  filterTag: tag => selectTagFilter(tag),
});

// React owns drag events; the typed feature owns order and request lifetime.
window.FigmigFilesReact.connectFileOrder({
  scope: () => ({ identity: settingsFormIdentity(), workspaceId: apiWorkspaceId || '', enabled: activePageRoute === 'recents' && !filesRouteLoading,
    view: JSON.stringify([activePageRoute, activeFilesTab, activeProjectDetailId, activeProjectFilterId, activeOrgFilterId, activeTagFilter, activeSearchQuery.trim(), filterState.sort, filterState.order, activeFilesKindFilter]) }),
  files: () => sortFileCards(fileCards).map(card => ({ id: card.id, workspaceId: card.workspaceId || apiWorkspaceId || '', role: card.yourRole || '',
    workspaceRole: apiWorkspaces.find(row => row.id === (card.workspaceId || apiWorkspaceId))?.your_role || '', trashed: !!card.isTrashed })),
  request: (url, init) => authFetch(url, init, { handlePlanLimit: false }),
  committed(ids, workspaces) {
    workspaces.forEach(id => { void invalidateDocumentsCache(id); });
    const byId = new Map(fileCards.map(card => [card.id, card]));
    window.FigmigFilesReact.replaceCollectionCards([...ids.map(id => byId.get(id)).filter(Boolean), ...fileCards.filter(card => !ids.includes(card.id))]);
    renderCards();
  },
  notify: message => showToast(message),
});
function isCardReorderAllowed(card) { return !!card && window.FigmigFilesReact.canReorderFile(card.id); }

function renderCards() {
  window.FigmigFilesReact.syncCollectionFilters();
  window.FigmigFilesReact.syncProjectCollection();
  window.FigmigFilesReact.syncDocumentCollection();
  syncFilesLoadingChrome();
  window.FigmigFilesReact.syncFileMetadata();
  window.FigmigFilesReact.syncPublicLinks();
  window.FigmigFilesReact.syncFileCreation();
  window.FigmigFilesReact.syncFileOrder();
  window.FigmigFilesReact.syncFileSelection();
  window.FigmigFilesReact.syncWorkspaceLifecycle();
  window.FigmigFilesReact.syncProjectCommands();
  window.FigmigFilesReact.syncProjectSettings();
  window.FigmigFilesReact.syncWorkspaceDialog();
  window.FigmigFilesReact.syncProjectAction();
  window.FigmigFilesReact.syncUpgradeDialog();
  if (!grid) {
    return;
  }
  syncSidebarPlanState();
  applyViewMode();
  syncEmptyTrashButton();
  renderBulkActionBar();

  if (activePageRoute !== 'admin' || activeAdminPage !== 'people') window.FigmigFilesReact.leaveWorkspacePeople();
  window.FigmigFilesReact.syncWorkspaceSettings();
  if (activePageRoute !== 'admin' || activeAdminPage !== 'settings') window.FigmigFilesReact.leaveWorkspaceSettings();
  if (activePageRoute !== 'admin' || activeAdminPage !== 'content') window.FigmigFilesReact.leaveWorkspaceContent();
  if (activePageRoute !== 'admin' || activeAdminPage !== 'npm-registry') window.FigmigFilesReact.leaveWorkspaceRegistry();
  if (activePageRoute !== 'admin' || activeAdminPage !== 'billing') window.FigmigFilesReact.leaveWorkspaceBilling();
  if (activePageRoute !== 'org-admin') window.FigmigFilesReact.leaveOrganizationAdmin();
  if (activePageRoute === 'admin' && activeAdminPage === 'dashboard') {
    window.FigmigFilesReact.leaveWorkspaceActivity();
    window.FigmigFilesReact.renderWorkspaceDashboard(grid);
    return;
  }
  window.FigmigFilesReact.leaveWorkspaceDashboard();
  if (activePageRoute === 'admin' && activeAdminPage === 'activity') {
    window.FigmigFilesReact.renderWorkspaceActivity(grid);
    return;
  }
  window.FigmigFilesReact.leaveWorkspaceActivity();
  if (activePageRoute === 'admin' && activeAdminPage === 'billing') {
    window.FigmigFilesReact.renderWorkspaceBilling(grid);
    return;
  }
  if (activePageRoute === 'admin' && activeAdminPage === 'npm-registry') {
    window.FigmigFilesReact.renderWorkspaceRegistry(grid);
    return;
  }
  if (activePageRoute === 'admin' && activeAdminPage === 'content') {
    window.FigmigFilesReact.renderWorkspaceContent(grid);
    return;
  }
  if (activePageRoute === 'admin' && activeAdminPage === 'settings') {
    window.FigmigFilesReact.renderWorkspaceSettings(grid);
    return;
  }
  if (activePageRoute === 'admin' && activeAdminPage === 'people') {
    window.FigmigFilesReact.renderWorkspacePeople(grid);
    return;
  }
  if (activePageRoute === 'admin') throw new Error('Unknown workspace admin route');

  // Task 252 — org-admin: dedicated full-page view. Uses the same
  // .is-admin-console shell as the workspace admin console (set in
  // syncPageChrome) but renders its own header + tab strip.
  if (activePageRoute === 'org-admin') {
    window.FigmigFilesReact.renderOrganizationAdmin(grid, findOrgById(orgAdminRoute().id)?.name || '');
    return;
  }

  if (activePageRoute === 'all-projects' || activePageRoute === 'project'
      || (activePageRoute === 'trash' && activeTrashTab === 'projects')) {
    window.FigmigFilesReact.renderProjects(grid, projectsViewModel());
    return;
  }

  const filteredCards = (activeFilesKindFilter && activeFilesKindFilter !== 'all-files')
    ? fileCards.filter((card) => (card.type || 'design') === activeFilesKindFilter)
    : fileCards;
  const visibleCards = filesRouteLoading ? [] : sortFileCards(filteredCards);

  window.FigmigFilesReact.renderCollection(grid, {
    cards: visibleCards,
    viewMode: window.FigmigFilesReact.getCollectionViewMode(),
    draggableIds: visibleCards.filter(isCardReorderAllowed).map((card) => card.id),
    renameId: window.FigmigFilesReact.getFileRenameId(),
    loading: filesRouteLoading,
    emptyMessage: emptyStateText(),
  });
}

routeTriggerButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const route = button.getAttribute("data-sidebar-route") || "";
    if (route) {
      setPageRoute(route);
    }
  });
});
