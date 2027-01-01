// Selection and navigation remain adapters; typed file commands own persistence.
window.FigmigFilesReact.connectFileActions({
  clear: () => clearCardSelection(),
  requestTrash: () => { void handleBulkTrash(); },
  restore: () => { void handleBulkRestore(); },
  purge: () => { void handleBulkPurge(); },
  move: (projectId) => { void handleBulkMove(projectId); },
  createDraft: () => { setPageRoute('drafts'); void handleNewDesignFileClick(); },
  upgrade: () => openUpgradeModal(document.activeElement),
  modalChanged: () => syncBodyModalState(),
});

function renderBulkActionBar() {
  window.FigmigFilesReact.updateBulkActions({
    ids: window.FigmigFilesReact.selectedFileIds(), count: window.FigmigFilesReact.selectedFileIds().length,
    isTrash: activePageRoute === 'trash',
    deleteModifierHeld: window.FigmigFilesReact.fileSelectionModifier(),
    projects: (apiProjects || []).filter((project) => !project.archived).map((project) => ({ id: project.id, name: project.name || 'Untitled project' })),
  });
}

function closeBulkTrashConfirmModal() {
  window.FigmigFilesReact.closeBulkTrashDialog();
}
function handleBulkMove(projectId) { return window.FigmigFilesReact.runFileCommand('bulk-move', window.FigmigFilesReact.selectedFileIds(), { projectId }); }
function handleBulkTrash() { return window.FigmigFilesReact.runFileCommand('bulk-trash', window.FigmigFilesReact.selectedFileIds()); }
function handleBulkRestore() { return window.FigmigFilesReact.runFileCommand('bulk-restore', window.FigmigFilesReact.selectedFileIds()); }
function handleBulkPurge() { return window.FigmigFilesReact.runFileCommand('bulk-purge', window.FigmigFilesReact.selectedFileIds()); }

function applyViewMode() {
  if (!grid) {
    return;
  }
  const viewMode = window.FigmigFilesReact.getCollectionViewMode();
  const tabConfig = filesTabConfigs[activeFilesTab] || filesTabConfigs["recently-viewed"];
  const ariaBaseLabel = activePageRoute === "all-projects"
    ? `${currentWorkspace().label} projects`
    : activePageRoute === "trash" && activeTrashTab === "projects"
      ? "Trashed projects"
      : tabConfig.ariaLabel;
  grid.setAttribute("data-view-mode", viewMode);
  grid.setAttribute(
    "aria-label",
    viewMode === "list" ? `${ariaBaseLabel} list` : `${ariaBaseLabel} grid`
  );
}

function setViewMode(nextMode) {
  if (!isValidViewMode(nextMode)) return;
  const changed = window.FigmigFilesReact.selectCollectionViewMode(nextMode);
  saveUiPref('viewMode', nextMode);
  if (changed) renderCards();
}

// The typed navigation owner chooses the route and collection reads. This
// adapter connects the remaining shell chrome and authenticated data owners.
window.FigmigFilesReact.connectFilesNavigation({
  replaceHash(hash) {
    if (window.location.hash !== hash) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
  },
  persistRoute: route => saveUiPref('pageRoute', route),
  changed(state) {
    if (state.route === 'org-admin') window.FigmigFilesReact.setOrganizationRoute(state.orgId, state.orgTab);
    projectFavoriteActive = !!state.projectId && starredProjectIds.has(state.projectId);
    window.FigmigFilesReact.clearFileSelection(false);
    window.FigmigFilesReact.syncDocumentCollection();
    window.FigmigFilesReact.syncProjectCollection();
    closeContextMenu(); closeFloatingMenu();
    syncTabButtons(); syncPageChrome(); syncEmptyTrashButton(); renderCards();
  },
  loadDocuments: () => loadDocsForActiveRoute(),
  loadProjects: () => refreshProjectsForActiveWorkspace(),
});
function updatePageHash() { window.FigmigFilesReact.publishFilesHash(); }
function enterOrgAdmin(orgId, tab) { window.FigmigFilesReact.navigateOrganization(orgId, tab); }
function setOrgAdminTab(tab) { window.FigmigFilesReact.navigateOrganizationTab(tab); }
function setPageRoute(route) { window.FigmigFilesReact.navigateFilesPage(route); }
function setFilesTab(tab) { window.FigmigFilesReact.navigateFilesTab(tab); }
function setTrashTab(tab) { window.FigmigFilesReact.navigateTrashTab(tab); }
