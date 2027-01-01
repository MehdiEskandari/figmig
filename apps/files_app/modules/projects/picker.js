// React/Zustand owns project creation, destination selection and scoped writes.
window.FigmigFilesReact.connectProjectActions({
  request: (url, init) => authFetch(url, init, { handlePlanLimit: false }),
  scope(documentId) {
    const workspaceId = documentId ? findCard(documentId)?.workspaceId || '' : apiWorkspaceId || '';
    const ws = apiWorkspaces.find(row => row.id === workspaceId);
    return { workspaceId, identity: settingsFormIdentity(), route: `${apiWorkspaceId}:${activePageRoute}:${activeFilesTab}:${activeProjectDetailId || ''}:${activeOrgFilterId || ''}`, role: ws?.your_role || '', name: ws?.name || '' };
  },
  document(id) {
    const card = findCard(id);
    return card ? { id: card.id, workspaceId: card.workspaceId || '', title: card.title, projectId: card.projectId || null, role: card.yourRole || '' } : null;
  },
  created(project) {
    if (apiWorkspaceId === project.workspace_id) window.FigmigFilesReact.invalidateProjectReads();
    void invalidateProjectsCache(project.workspace_id);
    if (apiWorkspaceId !== project.workspace_id) return;
    window.FigmigFilesReact.replaceProjectCollection([project, ...(apiProjects || []).filter(row => row.id !== project.id)]);
    renderCards();
  },
  moved(workspaceId, id, projectId) {
    if (apiWorkspaceId === workspaceId) window.FigmigFilesReact.invalidateProjectReads();
    void invalidateDocumentsCache(workspaceId);
    void invalidateProjectsCache(workspaceId);
    if (findCard(id)?.workspaceId !== workspaceId) return;
    updateCard(id, card => ({ ...card, projectId }));
    if ((activePageRoute === 'project' && projectId !== activeProjectDetailId) || (activePageRoute === 'drafts' && projectId !== null) || (activePageRoute === 'recents' && activeProjectFilterId && projectId !== activeProjectFilterId)) window.FigmigFilesReact.replaceCollectionCards(fileCards.filter(card => card.id !== id));
    renderCards();
  },
  notify: message => showToast(message), modalChanged: () => syncBodyModalState(),
  upgrade: (trigger, workspaceId) => openUpgradeModal(trigger, { workspaceId }),
});
function openProjectPicker(card, options = {}) {
  const opener = filesModalReturnFocus(options.returnFocus);
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showProjectAction('move', opener, { id: card.id, workspaceId: card.workspaceId || '', title: card.title, projectId: card.projectId || null, role: card.yourRole || '' });
}
function closeProjectPicker(options = {}) { window.FigmigFilesReact.closeProjectAction(options); }
function createNewProjectFromAllProjects(trigger) {
  const opener = filesModalReturnFocus(trigger);
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showProjectAction('create', opener);
}
function openAllProjectsProjectGate(trigger) {
  const opener = filesModalReturnFocus(trigger);
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showProjectAction('quota', opener);
}

function selectFloatingMenuItem(kind, value) { window.FigmigFilesReact.selectCollectionFilter(kind, value); }
function sortFileCards(cards) {
  return Array.isArray(cards) ? window.FigmigFilesReact.sortCollectionFiles(cards, activePageRoute) : cards;
}

function selectWorkspace(workspaceId) {
  return window.FigmigFilesReact.activateFilesWorkspace(workspaceId, 'user');
}
