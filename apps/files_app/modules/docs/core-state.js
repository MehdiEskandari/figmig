// Collection filter and tag snapshots are read-only Zustand aliases.

function projectFileCount(project) {
  const candidates = [
    project?.document_count,
    project?.doc_count,
    project?.file_count,
    project?.documents_count,
    project?.files_count,
  ];
  for (const candidate of candidates) {
    const parsed = Number(candidate);
    if (Number.isFinite(parsed) && parsed >= 0) return Math.round(parsed);
  }
  const projectId = String(project?.id || '');
  if (projectId && Array.isArray(fileCards)) {
    return fileCards.filter((card) => String(card?.projectId || '') === projectId).length;
  }
  return null;
}

function formatProjectFileCount(project) {
  const count = projectFileCount(project);
  if (count == null) return '';
  return `${count} ${count === 1 ? 'file' : 'files'}`;
}

function projectPreviewItems(project) {
  const raw = [
    project?.preview_documents,
    project?.previewDocuments,
    project?.recent_documents,
    project?.recentDocuments,
    project?.files,
    project?.documents,
  ].find((value) => Array.isArray(value) && value.length > 0);
  const fromProject = Array.isArray(raw)
    ? raw.map((item) => {
      if (typeof item === 'string') {
        return { id: item, title: item, thumb: '' };
      }
      if (item && typeof item === 'object') {
        return {
          id: item.id || item.document_id || item.key || item.name || item.title || '',
          title: item.title || item.name || 'Untitled',
          thumb: item.thumbnail_url || item.thumbnailUrl || item.thumb || item.thumbnail || '',
        };
      }
      return null;
    }).filter(Boolean)
    : [];
  if (fromProject.length > 0) return fromProject.slice(0, 4);

  const projectId = String(project?.id || '');
  if (!projectId || !Array.isArray(fileCards)) return [];
  return sortFileCards(
    fileCards.filter((card) => String(card?.projectId || '') === projectId),
  ).slice(0, 4).map((card) => ({
    id: card.id,
    title: card.title || 'Untitled',
    thumb: card.thumb || '',
  }));
}

function canManageProjectTrash() {
  const role = projectTrashFixtureRole
    || (apiWorkspaces || []).find((workspace) => workspace.id === apiWorkspaceId)?.your_role;
  return role === 'owner' || role === 'admin';
}

function currentProjectDetail() {
  return (apiProjects || []).find((project) => String(project.id) === String(activeProjectDetailId)) || null;
}

function currentProjectName() {
  return currentProjectDetail()?.name || "Team project";
}

// Typed presentation snapshots. React owns the visible project surfaces.
function projectFolderModel(project) {
  return {
    id: String(project.id || ''), name: String(project.name || ''), archived: !!project.archived, busy: !!window.FigmigFilesReact.getProjectCommandStatus(String(project.id || '')).busy,
    countLabel: formatProjectFileCount(project), previews: projectPreviewItems(project),
    favorite: FigmaFilesProjectNavigation.projectStarPresentation(project, starredProjectIds),
  };
}
function projectsViewModel() {
  const workspaceId = apiWorkspaceId || '';
  if (activePageRoute === 'all-projects') {
    const all = Array.isArray(apiProjects) ? apiProjects : [];
    const active = FigmaFilesProjectNavigation.sortProjects(all.filter(project => !project.archived), projectSortState);
    const archived = FigmaFilesProjectNavigation.sortProjects(all.filter(project => project.archived), projectSortState);
    return { kind: 'list', workspaceId, loading: filesRouteLoading,
      active: active.map(projectFolderModel), archived: archived.map(projectFolderModel),
      showArchived: !!workspaceId,
      showUpgrade: !currentWorkspaceIsPaid(),
    };
  }
  if (activePageRoute === 'trash') {
    return { kind: 'trash', workspaceId, loading: trashProjectsLoading, error: trashProjectsError,
      canManage: canManageProjectTrash(),
      projects: FigmaFilesProjectNavigation.sortTrashedProjects(trashedProjects).map(project => {
        const id = String(project.id || ''); const state = window.FigmigFilesReact.getProjectCommandStatus(id);
        return { id, name: project.name || 'Untitled project', busy: ['restore', 'purge'].includes(state.busy) ? state.busy : '', error: state.error || '',
          dateLabel: FigmaFilesProjectNavigation.trashedProjectDateLabel(project.deleted_at || project.deletedAt || '') };
      }),
    };
  }
  const project = currentProjectDetail() || { id: activeProjectDetailId || '', name: 'Project' };
  return { kind: 'detail', workspaceId, loading: filesRouteLoading, id: project.id, name: project.name,
    cards: sortFileCards(fileCards).map(card => ({ ...card, starred: card.starred || starredDocIds.has(card.id) })),
    renameId: window.FigmigFilesReact.getFileRenameId(),
  };
}

function allProjectsShareUrl() {
  const here = window.location;
  const workspaceId = apiWorkspaceId || activeWorkspaceId || 'team';
  return `${here.origin}${here.pathname}#all-projects?team=${encodeURIComponent(workspaceId)}`;
}

function projectSettingsModel(id) {
  const project = (apiProjects || []).find(row => row.id === id);
  if (!project || !apiWorkspaceId || (project.workspace_id && project.workspace_id !== apiWorkspaceId)) return null;
  const role = (apiWorkspaces || []).find(workspace => workspace.id === apiWorkspaceId)?.your_role;
  return { id: project.id, workspaceId: apiWorkspaceId, name: project.name || 'Project',
    description: String(project.description || ''), canEdit: ['owner', 'admin', 'editor'].includes(role), canTrash: ['owner', 'admin'].includes(role) };
}

function openProjectSettingsModal(triggerButton) {
  const model = projectSettingsModel(activeProjectDetailId);
  if (!model) return;
  const opener = triggerButton instanceof HTMLElement ? triggerButton : document.activeElement;
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showProjectSettings(model, opener instanceof HTMLElement ? opener : null);
}

window.FigmigFilesReact.connectProjectSettings({
  context: () => JSON.stringify([settingsFormIdentity(), apiWorkspaceId, activePageRoute, activeProjectDetailId]),
  model: projectSettingsModel,
  modalChanged: () => syncBodyModalState(),
  notify: message => showToast(message),
});

function openAllProjectsShareModal(triggerButton) {
  if (!apiWorkspaceId) return;
  const workspace = currentWorkspace();
  const role = (apiWorkspaces || []).find(item => item.id === apiWorkspaceId)?.your_role;
  const project = activePageRoute === 'project';
  if (project && !activeProjectDetailId) return;
  const opener = triggerButton instanceof HTMLElement ? triggerButton : document.activeElement;
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showSharing({
    workspaceId: apiWorkspaceId, workspaceName: workspace.label,
    canManage: (project ? ['owner', 'admin', 'editor'] : ['owner', 'admin']).includes(role),
    ...(project ? { kind: 'project', projectId: activeProjectDetailId,
      projectUrl: `${window.location.origin}${window.location.pathname}#project/${encodeURIComponent(activeProjectDetailId)}` } : { kind: 'workspace' }),
  }, opener instanceof HTMLElement ? opener : null);
}

window.FigmigFilesReact.connectSharing({
  request: (path, init) => authFetch(path, init),
  modalChanged: () => syncBodyModalState(),
  confirmReset: role => showAppConfirmModal(`The previous ${role} link will stop working. Create a replacement?`, { title: 'Reset invite link?', confirmLabel: 'Reset link' }),
  linksChanged() {},
  membersChanged: workspaceId => { void invalidateMembersCache(workspaceId); window.FigmigFilesReact.invalidateWorkspacePeople(workspaceId); },
});

function syncAdminSidebarChrome() {
  const organization = activePageRoute === 'org-admin';
  const admin = activePageRoute === 'admin' || organization ? {
    organization,
    title: organization ? (findOrgById(orgAdminRoute().id)?.name || 'Organization') : `${currentWorkspace().label} admin`,
    active: organization ? orgAdminRoute().tab : activeAdminPage,
    pages: organization ? [
      { id: 'overview', label: 'Overview', icon: 'dashboard' },
      { id: 'workspaces', label: 'Workspaces', icon: 'people' },
      { id: 'audit-log', label: 'Audit log', icon: 'activity' },
    ] : adminConsolePages,
  } : null;
  window.FigmigFilesReact.updateSidebar({ admin });
}
