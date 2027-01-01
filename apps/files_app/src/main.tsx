import * as uiPreferences from './legacy/ui-preferences-adapter';
import { startFilesPlatform } from 'virtual:figmig-files-platform';
import * as session from './legacy/session-adapter';
import * as context from './legacy/context-adapter';
import * as menuCarriers from './legacy/menu-carrier-adapter';
import * as notifications from './legacy/notifications-adapter';
import * as settingsAccount from './legacy/settings-account-adapter';
import * as settingsPreferences from './legacy/settings-preferences-adapter';
import { createOAuthReturnHandoff } from '../../../packages/session/src/oauth-return';
import * as collectionFilters from './legacy/collection-filters-adapter';
import * as navigation from './legacy/navigation-adapter';
import { installProjectCollectionAliases, connectProjectCollection, syncProjectCollection, refreshProjectCollection, loadProjectArchive, loadProjectTrash, replaceProjectCollection, replaceProjectTrash, resetProjectArchive, parseProjectCollection } from './legacy/project-collection-adapter';
import { connectDocumentCollection, installCollectionReadAliases, syncDocumentCollection, loadDocumentCollection, replaceCollectionCards, setCollectionLoading, toCollectionCard, formatDocumentTime } from './legacy/document-collection-adapter';
import { connectFileSelection, syncFileSelection, selectedFileIds, fileSelectionAnchor, fileSelectionModifier, clearFileSelection, removeFileSelection, replaceFileSelection, toggleFileSelection, rangeFileSelection, selectAllFiles, setFileSelectionModifier } from './legacy/file-selection-adapter';
import { connectPublicLinks, syncPublicLinks, hasFreshPublicLink, runPublicLink } from './legacy/public-links-adapter';
import { connectFileOrder, syncFileOrder, canReorderFile } from './legacy/file-order-adapter';
import { connectFileCreation, syncFileCreation, createDesignFile, importDesignFile } from './legacy/file-creation-adapter';
import { connectFileCommands, runFileCommand } from './legacy/file-commands-adapter';
import { connectFileMetadata, syncFileMetadata, runFileMetadata, beginFileRename, getFileRenameId, getFileMetadataStatus, captureFileRead, acceptsFileRead, shouldRefreshFileRead, invalidateFileReads } from './legacy/file-metadata-adapter';
import { mountWorkspaceLifecycle, connectWorkspaceLifecycle, showWorkspaceLifecycle, closeWorkspaceLifecycle, syncWorkspaceLifecycle, isWorkspaceLifecycleOpen } from './legacy/workspace-lifecycle-adapter';
import { connectProjectCommands, runProjectCommand, getProjectCommandStatus, syncProjectCommands, clearProjectCommandFeedback, invalidateProjectReads, captureProjectRead, acceptsProjectRead, shouldRefreshProjectRead } from './legacy/project-commands-adapter';
import { mountWorkspaceDialog, connectWorkspaceDialog, showWorkspaceDialog, closeWorkspaceDialog, isWorkspaceDialogOpen, syncWorkspaceDialog } from './legacy/workspace-dialog-adapter';
import { mountProjectActions, connectProjectActions, showProjectAction, closeProjectAction, isProjectActionOpen, syncProjectAction } from './legacy/project-actions-adapter';
import { mountUpgradeDialog, connectUpgradeDialog, showUpgradeDialog, closeUpgradeDialog, syncUpgradeDialog, isUpgradeDialogOpen } from './legacy/upgrade-adapter';
import { connectWorkspacePeople, leaveWorkspacePeople, invalidateWorkspacePeople, setPeopleTab, closePeopleDialog, isPeopleDialogOpen } from './legacy/workspace-people-adapter';
import { mountWorkspaceLogoPicker, connectWorkspaceSettings, syncWorkspaceSettings, leaveWorkspaceSettings, invalidateWorkspaceSettings, openWorkspaceLogoPicker } from './legacy/workspace-settings-adapter';
import { connectWorkspaceContent, leaveWorkspaceContent, setContentTab } from './legacy/workspace-content-adapter';
import { connectWorkspaceRegistry, leaveWorkspaceRegistry } from './legacy/workspace-registry-adapter';
import { connectWorkspaceBilling, leaveWorkspaceBilling, invalidateWorkspaceBilling, setBillingView, getBillingView, resetBillingNavigation, openBillingPortal, isBillingInvoiceOpen } from './legacy/workspace-billing-adapter';
import * as billingPresentation from './features/workspace-billing/presentation';
import { mountSeatDialogs, connectSeatDialogs, showSeatDialog, closeSeatDialog, isSeatDialogOpen } from './legacy/seat-dialog-adapter';
import { connectWorkspaceDashboard, leaveWorkspaceDashboard, invalidateWorkspaceDashboard, getDashboardPlanLimits } from './legacy/workspace-dashboard-adapter';
import * as dashboardPresentation from './features/workspace-dashboard/presentation';
import { connectWorkspaceActivity, leaveWorkspaceActivity } from './legacy/workspace-activity-adapter';
import { mountSettingsForm, connectSettingsForm, showSettingsForm, closeSettingsForm, isSettingsFormOpen } from './legacy/settings-form-adapter';
import { mountSettingsPanel, connectSettingsPanel, showSettingsPanel, updateSettingsPanel, closeSettingsPanel, suspendSettingsPanel, resumeSettingsPanel, isSettingsPanelOpen, getSettingsTab } from './legacy/settings-panel-adapter';
import { mountAvatarEditor, connectAvatarEditor, showAvatarEditor, closeAvatarEditor, isAvatarEditorOpen } from './legacy/avatar-adapter';
import { isSettingsTab, isSettingsPreferenceValid } from './features/settings/panel-policy';
import { mountSharing, connectSharing, showSharing, closeSharing, isSharingOpen } from './legacy/sharing-adapter';
import { mountProjectSettings, connectProjectSettings, syncProjectSettings, showProjectSettings, closeProjectSettings, isProjectSettingsOpen } from './legacy/project-settings-adapter';
import '@figmig/design-tokens/tokens.css';
import { renderCollection, releaseCollection, renderProjects, connectProjects, resetProjectsUi, renderOrganizationAdmin, renderWorkspaceActivity, renderWorkspaceDashboard, renderWorkspaceBilling, renderWorkspaceRegistry, renderWorkspaceContent, renderWorkspaceSettings, renderWorkspacePeople } from './legacy/collection-renderer';
import { connectOrganizationAdmin, getOrganizationRoute, setOrganizationRoute, leaveOrganizationAdmin } from './legacy/organization-admin-adapter';
import { isOrganizationTab } from './features/organization-admin/types';
import * as adminPresentation from './features/admin/presentation';
import { mountSidebar, updateSidebar, connectSidebar } from './legacy/sidebar-adapter';
import * as searchPolicy from './features/sidebar/search-policy';
import { mountCollectionControls, updateCollectionControls, connectCollectionControls, getCollectionViewMode, initializeCollectionViewMode, selectCollectionViewMode, hydrateCollectionViewMode } from './legacy/collection-controls-adapter';
import { mountToolbar, mountHelpControl, updateToolbar, connectToolbar } from './legacy/toolbar-adapter';
import { renderFloatingMenu, releaseFloatingMenu, connectFloatingMenu } from './legacy/floating-menu-adapter';

import { renderContextMenu, releaseContextMenu, connectContextMenu } from './legacy/context-menu-adapter';

import { mountFeedback, showDialog, dismissDialog, isDialogOpen, showToast } from './legacy/feedback-adapter';

import { mountFileActions, connectFileActions, updateBulkActions, showBulkTrashDialog, requestBulkTrashDialog, closeBulkTrashDialog, showPlanGate, closePlanGate, isFileActionDialogOpen } from './legacy/file-actions-adapter';

const renderer = Object.freeze({
  ...session,
  ...context,
  ...menuCarriers,
  ...notifications,
  ...settingsAccount,
  ...settingsPreferences,
  ...uiPreferences,
  ...navigation,
  ...collectionFilters,
  connectProjectCollection, syncProjectCollection, refreshProjectCollection, loadProjectArchive, loadProjectTrash, replaceProjectCollection, replaceProjectTrash, resetProjectArchive, parseProjectCollection,
  connectDocumentCollection, syncDocumentCollection, loadDocumentCollection, replaceCollectionCards, setCollectionLoading, toCollectionCard, formatDocumentTime,
  connectFileSelection, syncFileSelection, selectedFileIds, fileSelectionAnchor, fileSelectionModifier, clearFileSelection, removeFileSelection, replaceFileSelection, toggleFileSelection, rangeFileSelection, selectAllFiles, setFileSelectionModifier,
  connectPublicLinks, syncPublicLinks, hasFreshPublicLink, runPublicLink,
  connectFileOrder, syncFileOrder, canReorderFile,
  connectFileCreation, syncFileCreation, createDesignFile, importDesignFile,
  connectFileCommands, runFileCommand,
  connectFileMetadata, syncFileMetadata, runFileMetadata, beginFileRename, getFileRenameId, getFileMetadataStatus, captureFileRead, acceptsFileRead, shouldRefreshFileRead, invalidateFileReads,
  connectWorkspaceLifecycle, showWorkspaceLifecycle, closeWorkspaceLifecycle, syncWorkspaceLifecycle, isWorkspaceLifecycleOpen,
  connectProjectCommands, runProjectCommand, getProjectCommandStatus, syncProjectCommands, clearProjectCommandFeedback, invalidateProjectReads, captureProjectRead, acceptsProjectRead, shouldRefreshProjectRead,
  connectWorkspaceDialog, showWorkspaceDialog, closeWorkspaceDialog, isWorkspaceDialogOpen, syncWorkspaceDialog,
  connectProjectActions, showProjectAction, closeProjectAction, isProjectActionOpen, syncProjectAction,
  connectUpgradeDialog, showUpgradeDialog, closeUpgradeDialog, syncUpgradeDialog, isUpgradeDialogOpen,
  connectWorkspacePeople, leaveWorkspacePeople, invalidateWorkspacePeople, setPeopleTab, closePeopleDialog, isPeopleDialogOpen, renderWorkspacePeople,
  connectWorkspaceSettings, syncWorkspaceSettings, leaveWorkspaceSettings, invalidateWorkspaceSettings, openWorkspaceLogoPicker, renderWorkspaceSettings,
  connectWorkspaceContent, leaveWorkspaceContent, setContentTab, renderWorkspaceContent,
  connectWorkspaceRegistry, leaveWorkspaceRegistry, renderWorkspaceRegistry,
  connectWorkspaceBilling, leaveWorkspaceBilling, invalidateWorkspaceBilling, setBillingView, getBillingView, resetBillingNavigation, openBillingPortal, isBillingInvoiceOpen, renderWorkspaceBilling, billingPresentation,
  connectSeatDialogs, showSeatDialog, closeSeatDialog, isSeatDialogOpen,
  connectWorkspaceDashboard, leaveWorkspaceDashboard, invalidateWorkspaceDashboard, getDashboardPlanLimits, renderWorkspaceDashboard, dashboardPresentation,
  connectWorkspaceActivity, leaveWorkspaceActivity, renderWorkspaceActivity,
  connectOrganizationAdmin, getOrganizationRoute, setOrganizationRoute, leaveOrganizationAdmin, renderOrganizationAdmin, isOrganizationTab, adminPresentation,
  connectAvatarEditor, showAvatarEditor, closeAvatarEditor, isAvatarEditorOpen,
  connectSettingsPanel, showSettingsPanel, updateSettingsPanel, closeSettingsPanel, suspendSettingsPanel, resumeSettingsPanel, isSettingsPanelOpen, getSettingsTab, isSettingsTab, isSettingsPreferenceValid,
  connectSettingsForm, showSettingsForm, closeSettingsForm, isSettingsFormOpen,
  connectSharing, showSharing, closeSharing, isSharingOpen,
  connectProjectSettings, syncProjectSettings, showProjectSettings, closeProjectSettings, isProjectSettingsOpen,
  connectFileActions, updateBulkActions, showBulkTrashDialog, requestBulkTrashDialog, closeBulkTrashDialog, showPlanGate, closePlanGate, isFileActionDialogOpen,
  showDialog, dismissDialog, isDialogOpen, showToast,
  renderContextMenu, releaseContextMenu, connectContextMenu,
  renderCollection, releaseCollection, renderProjects, connectProjects, resetProjectsUi,
  updateSidebar, connectSidebar, searchPolicy,
  updateCollectionControls, connectCollectionControls, getCollectionViewMode, initializeCollectionViewMode, selectCollectionViewMode, hydrateCollectionViewMode,
  updateToolbar, connectToolbar,
  renderFloatingMenu, releaseFloatingMenu, connectFloatingMenu,
});

declare global {
  interface Window { FigmigFilesReact: typeof renderer }
}

// A single explicit seam; components never reach into the legacy runtime.
navigation.installNavigationAliases();
settingsAccount.installSettingsAccountAliases();
settingsPreferences.installSettingsPreferencesAliases();
collectionFilters.installCollectionFilterAliases();
installCollectionReadAliases();
installProjectCollectionAliases();
window.FigmigFilesReact = renderer;
// Only the synchronous callback ingress may authorize consuming this one-shot
// destination. Ordinary Files visits must not consume another login's handoff.
if (document.documentElement.dataset.figmigOauthCallback === 'true') {
  delete document.documentElement.dataset.figmigOauthCallback;
  let persistent: Storage | null = null;
  try { persistent = window.localStorage; } catch { /* Optional legacy cleanup must not block tab storage. */ }
  let destination: string | null = null;
  try { destination = createOAuthReturnHandoff(window.sessionStorage, persistent).consume(window.location.origin, true); }
  catch { /* Missing tab storage cannot authorize a return. */ }
  if (destination && destination !== window.location.pathname + window.location.search + window.location.hash) {
    if (new URL(destination, window.location.origin).pathname === window.location.pathname) {
      // A hash-only replace does not reload this document. Publish its safe
      // initial route before platform initialization instead of stopping startup.
      window.history.replaceState(null, '', destination);
    } else {
      document.documentElement.dataset.figmigAuthRedirect = 'true';
      window.location.replace(destination);
    }
  }
}
const sidebar = document.querySelector<HTMLElement>('.files-sidebar');
if (sidebar) mountSidebar(sidebar);
const controls = document.querySelector<HTMLElement>('.page-header-row');
if (controls) mountCollectionControls(controls);
const toolbar = document.querySelector<HTMLElement>('.files-toolbar');
if (toolbar) mountToolbar(toolbar);
const help = document.querySelector<HTMLElement>('#files-help-root');
if (help) mountHelpControl(help);

const dialogHost = document.querySelector<HTMLElement>('#files-dialog-root');
const toastHost = document.querySelector<HTMLElement>('#files-toast-root');
if (dialogHost && toastHost) mountFeedback(dialogHost, toastHost);

const bulkHost = document.querySelector<HTMLElement>('#files-bulk-root');
const bulkDialogHost = document.querySelector<HTMLElement>('#files-bulk-dialog-root');
const planGateHost = document.querySelector<HTMLElement>('#files-plan-gate-root');
if (bulkHost && bulkDialogHost && planGateHost) mountFileActions(bulkHost, bulkDialogHost, planGateHost);

const projectSettingsHost = document.querySelector<HTMLElement>('#files-project-settings-root');
if (projectSettingsHost) mountProjectSettings(projectSettingsHost);

const sharingHost = document.querySelector<HTMLElement>('#files-sharing-root');
if (sharingHost) mountSharing(sharingHost);

const settingsFormHost = document.querySelector<HTMLElement>('#files-settings-form-root');
if (settingsFormHost) mountSettingsForm(settingsFormHost);

const settingsPanelHost = document.querySelector<HTMLElement>('#files-settings-root');
if (settingsPanelHost) mountSettingsPanel(settingsPanelHost);

const avatarHost = document.querySelector<HTMLElement>('#files-avatar-root');
if (avatarHost) mountAvatarEditor(avatarHost);

const seatDialogHost = document.querySelector<HTMLElement>('#files-seat-dialog-root');
if (seatDialogHost) mountSeatDialogs(seatDialogHost);

const workspaceLogoHost = document.querySelector<HTMLElement>('#files-workspace-logo-root');
if (workspaceLogoHost) mountWorkspaceLogoPicker(workspaceLogoHost);

const upgradeHost = document.querySelector<HTMLElement>('#files-upgrade-modal-layer');
if (upgradeHost) mountUpgradeDialog(upgradeHost);

const projectActionsHost = document.querySelector<HTMLElement>('#files-project-actions-root');
if (projectActionsHost) mountProjectActions(projectActionsHost);

const workspaceDialogHost = document.querySelector<HTMLElement>('#files-workspace-dialog-root');
if (workspaceDialogHost) mountWorkspaceDialog(workspaceDialogHost);

const workspaceLifecycleHost = document.querySelector<HTMLElement>('#files-workspace-lifecycle-root');
if (workspaceLifecycleHost) mountWorkspaceLifecycle(workspaceLifecycleHost);

startFilesPlatform();
