// React components own their click handlers. This file supplies commands only.
window.FigmigFilesReact.connectFloatingMenu({
  utility: (action) => handleUtilityAction(action),
  workspace: (id) => selectWorkspace(id),
  workspaceAction: (action) => handleWorkspaceAction(action),
  organization: (id) => { if (id) enterOrgAdmin(id, 'overview'); },
  switchAccount: (id) => switchToAccount(id),
  theme: (mode) => selectThemeMode(mode),
  notificationTab: (tab) => window.FigmigFilesReact.selectNotificationTab(tab),
  notificationSource: (id) => window.FigmigFilesReact.selectNotificationSource(id),
  notification: (action, id, link) => window.FigmigFilesReact.notificationCommand(action, id, link),
  select: (kind, value) => selectFloatingMenuItem(kind, value),
  selectTag: (tag) => selectTagFilter(tag),
  create: (mode, action) => {
    closeFloatingMenu();
    if (mode === 'draft-create') setPageRoute('drafts');
    if (action === 'design') void handleNewDesignFileClick();
    else if (action === 'import') document.querySelector('.toolbar-icon-button[aria-label="Import"]')?.click();
  },
  action: (variant, action, label) => {
    closeFloatingMenu();
    if (variant === 'project') {
      if (action === 'copy-link') writeToClipboard(window.location.href, { okMessage: 'Project link copied', failMessage: 'Could not copy project link' });
      else if (action === 'share') openAllProjectsShareModal(allProjectsShareButton || allProjectsTitleMenuButton);
      else if (action === 'settings') openProjectSettingsModal(allProjectsTitleMenuButton || projectSettingsButton);
      else showToast(`${label.replace(/…$/, '')} isn't available yet.`);
    } else {
      if (action === 'view-members' || action === 'view-settings') openWorkspaceSettingsModal(allProjectsTitleMenuButton);
      else if (action === 'share') openAllProjectsShareModal(allProjectsTitleMenuButton || allProjectsShareButton);
      else if (action === 'copy-link') writeToClipboard(allProjectsShareUrl(), { okMessage: 'Team link copied', failMessage: 'Could not copy team link' });
      else if (action === 'leave-team') void leaveCurrentWorkspace();
    }
  },
  dismiss: () => closeFloatingMenu({ restoreFocus: true }),
});

window.FigmigFilesReact.connectToolbar({
  openMenu: (kind, trigger) => openFloatingMenu(kind, trigger),
  importFile: (file) => importFile(file),
  action: (action, trigger) => {
    switch (action) {
      case 'title-menu': openFloatingMenu(activePageRoute === 'project' ? 'project-menu' : 'team-title-menu', trigger); break;
      case 'create-project':
        if (activePageRoute === 'project') openFloatingMenu('project-create', trigger);
        else if (currentWorkspaceIsPaid()) void createNewProjectFromAllProjects(trigger);
        else openAllProjectsProjectGate(trigger);
        break;
      case 'share': openAllProjectsShareModal(trigger); break;
      case 'settings': openProjectSettingsModal(trigger); break;
      case 'favorite': if (activeProjectDetailId) void toggleProjectStar(activeProjectDetailId); break;
      case 'new-design': void handleNewDesignFileClick(); break;
      case 'empty-trash': void emptyTrashFromToolbar(); break;
    }
  },
});

window.FigmigFilesReact.connectCollectionControls({
  selectView: (mode) => setViewMode(mode),
  selectFilesTab: (tab) => setFilesTab(tab),
  selectTrashTab: (tab) => setTrashTab(tab),
  openFilter: (kind, trigger) => openFloatingMenu(kind, trigger),
});

// Typed commands are the only boundary between React Sidebar and
// the remaining API/navigation controllers. React owns its event listeners.
window.FigmigFilesReact.connectSidebar({
  navigate: (route) => setPageRoute(route),
  openMenu: (kind, trigger) => openFloatingMenu(kind, trigger),
  openUpgrade: (trigger) => openUpgradeModal(trigger),
  selectAdminPage: (page, organization) => {
    if (organization) { setOrgAdminTab(page); return; }
    if (page === 'billing') window.FigmigFilesReact.resetBillingNavigation();
    setAdminPage(page);
  },
  search: (query) => window.FigmigFilesReact.scheduleCollectionQuery(query),
  filterType: (type) => window.FigmigFilesReact.selectCollectionSearchType(type),
});

window.FigmigFilesReact.connectContextMenu({
  action: (owner, action, id) => { if (owner === 'project') handleProjectMenuAction(action, id); else handleMenuAction(action, id); },
  dismiss: () => closeContextMenu({ restoreFocus: true }),
});

window.FigmigFilesReact.connectProjects({
  open: (id) => selectProjectFilter(id),
  star: (id) => { void toggleProjectStar(id); },
  menu: (id, anchor, point) => {
    if (!point && !contextMenu.hidden && openContextProjectId === id) { closeContextMenu(); return; }
    const rect = anchor.getBoundingClientRect();
    renderProjectContextMenu(id, point?.x ?? rect.right + 8, point?.y ?? rect.bottom + 6, anchor);
  },
  expandArchive: () => {
    if (!archivedSectionHasBeenFetched) void loadArchivedProjectsForActiveWorkspace().then(() => renderCards());
  },
  upgrade: (anchor) => openUpgradeModal(anchor),
  retryTrash: () => { void loadTrashedProjectsForActiveWorkspace(); },
  restore: (id) => { void restoreProjectFromTrash(id); },
  purge: (id, anchor) => { void purgeProjectFromTrash(id, anchor); },
});
