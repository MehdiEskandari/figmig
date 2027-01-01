// Build-time composition order for the remaining platform adapters. These files
// are inputs to one application bundle, never browser-loaded scripts.
export const filesPlatformSources = Object.freeze([
  './modules/infra/api.js',
  './modules/infra/user-events-transport.js',
  './modules/docs/tag-api.js',
  './modules/docs/core-state.js',
  './modules/admin/seats.js',
  './modules/admin/org-admin.js',
  './modules/docs/stars.js',
  './project-navigation-workflow.js',
  './modules/ui/avatar.js',
  './modules/docs/card-render.js',
  './file-context-workflow.js',
  './modules/modals/plan.js',
  './modules/contexts/menus.js',
  './modules/projects/picker.js',
  './modules/admin/workspace.js',
  './modules/docs/tag-ux.js',
  './modules/selection/bulk-actions.js',
  './modules/bootstrap/files-cards.js',
  './modules/bootstrap/files-grid-events.js',
  './modules/bootstrap/files-bootstrap-bundle.js',
]);

// Deliberate integration commands. The browser global namespace receives only
// FigmigFilesHost, rather than every local declaration in the composition.
export const filesHostCommands = Object.freeze([
  'loadUiPrefs', 'saveUiPref', 'loadAccounts', 'saveAccounts', 'activeAccount', 'accountIdentityKey', 'readStoredAuthRaw', 'accessTokenSubject',
  'loadDocsForActiveRoute', 'currentProjectName', 'openAddSeatsModal', 'openManageSeatsModal', 'openSeatRequestModal', 'orgAdminRoute', 'setAdminPage', 'bootstrapFromApi',
  'refreshProjectsForActiveWorkspace', 'loadTrashedProjectsForActiveWorkspace', 'loadArchivedProjectsForActiveWorkspace', 'rebuildWorkspaceMenuFromApi', 'setFilesRouteLoading',
  'syncProfileChrome', 'openPlanGate', 'closePlanGate', 'handleNewDesignFileClick', 'syncDesignPillState', 'openUpgradeModal', 'isUpgradeModalOpen',
  'loadCommunityProfile', 'openSettingsSubdialog', 'renderProfileModalLayer', 'showAppAlertModal', 'showAppConfirmModal', 'showAppPromptModal',
  'openProfileModal', 'closeProfileModal', 'handleEditProfileEmail', 'syncWorkspaceRow', 'findCard', 'showToast', 'syncFilterLabels', 'syncTabButtons', 'syncPageChrome', 'applyThemeMode',
  'toggleProjectStar', 'archiveProjectById', 'renameProject', 'deleteProjectById', 'copyPublicShareLink', 'toggleStar', 'renderStarredSidebarList', 'duplicateCard', 'renameCard',
  'openProjectPicker', 'openAllProjectsProjectGate', 'openWorkspaceSettingsModal', 'emptyTrashFromToolbar', 'promptAddTagForCard', 'clearCardSelection',
  'renderBulkActionBar', 'enterOrgAdmin', 'setPageRoute', 'renderCards',
]);
export const filesHostSelectors = Object.freeze(['starredDocIds', 'starredProjectIds', 'projectTrashFixtureRole', 'grid', 'profileButton']);
