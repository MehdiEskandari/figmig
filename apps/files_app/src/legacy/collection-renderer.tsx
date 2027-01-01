import { WorkspacePeoplePage } from '../components/templates/WorkspacePeoplePage';
import { peopleStore, peopleCommands } from './workspace-people-adapter';
import { WorkspaceSettingsPage } from '../components/templates/WorkspaceSettingsPage';
import { workspaceSettingsStore, workspaceSettingsCommands } from './workspace-settings-adapter';
import { WorkspaceContentPage } from '../components/templates/WorkspaceContentPage';
import { contentStore } from './workspace-content-adapter';
import { WorkspaceRegistryPage } from '../components/templates/WorkspaceRegistryPage';
import { registryStore } from './workspace-registry-adapter';
import { WorkspaceBillingPage } from '../components/templates/WorkspaceBillingPage';
import { billingStore, billingCommands } from './workspace-billing-adapter';
import { WorkspaceDashboardPage } from '../components/templates/WorkspaceDashboardPage';
import { dashboardStore, dashboardCommands } from './workspace-dashboard-adapter';
import { WorkspaceActivityPage } from '../components/templates/WorkspaceActivityPage';
import { activityStore } from './workspace-activity-adapter';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ProjectsPage } from '../components/templates/ProjectsPage';
import { projectsStore, type ProjectsModel, type ProjectsCommands } from '../features/projects/projects-store';
import { FilesCollection } from '../components/templates/FilesCollection';
import type { FileCollectionModel } from '../features/documents/types';
import { OrganizationAdminPage } from '../components/templates/OrganizationAdminPage';
import { organizationStore } from './organization-admin-adapter';

const roots = new WeakMap<HTMLElement, Root>();

export function renderCollection(container: HTMLElement, model: FileCollectionModel) {
  let root = roots.get(container);
  if (!root) {
    root = createRoot(container);
    roots.set(container, root);
  }
  // The legacy controller focuses inputs and measures cards immediately after
  // renderCards(). Keep this synchronous only at the migration boundary.
  flushSync(() => root.render(<FilesCollection {...model} />));
  container.dataset.renderer = 'react';
  delete container.dataset.surface;
}

export function renderProjects(container: HTMLElement, model: ProjectsModel) {
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  container.dataset.surface = 'projects';
  flushSync(() => { projectsStore.getState().present(model); root.render(<ProjectsPage />); });
  container.dataset.renderer = 'react';
}
export function connectProjects(commands: ProjectsCommands) { projectsStore.getState().connect(commands); }
export function renderOrganizationAdmin(container: HTMLElement, name: string) {
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  container.dataset.surface = 'organization';
  flushSync(() => { organizationStore.getState().present(name); root.render(<OrganizationAdminPage store={organizationStore} />); });
  container.dataset.renderer = 'react';
  void organizationStore.getState().load();
}
export function renderWorkspaceActivity(container: HTMLElement) {
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  container.dataset.surface = 'workspace-activity';
  flushSync(() => { activityStore.getState().present(); root.render(<WorkspaceActivityPage store={activityStore} />); });
  container.dataset.renderer = 'react';
  void activityStore.getState().load();
}
export function renderWorkspaceDashboard(container: HTMLElement) {
  if (!dashboardCommands) throw new Error('Dashboard commands are not connected');
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  container.dataset.surface = 'workspace-dashboard';
  flushSync(() => { dashboardStore.getState().present(); root.render(<WorkspaceDashboardPage store={dashboardStore} commands={dashboardCommands!} />); });
  container.dataset.renderer = 'react';
  void dashboardStore.getState().load();
}
export function resetProjectsUi() { projectsStore.getState().setArchivedExpanded(false); }

export function releaseCollection(container: HTMLElement) {
  const root = roots.get(container);
  if (!root) return;
  roots.delete(container);
  root.unmount();
  delete container.dataset.renderer;
  delete container.dataset.surface;
}

export function renderWorkspaceBilling(container: HTMLElement) {
  if (!billingCommands) throw new Error('Billing commands are not connected');
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  container.dataset.surface = 'workspace-billing';
  flushSync(() => { billingStore.getState().present(); root.render(<WorkspaceBillingPage store={billingStore} commands={billingCommands!} />); });
  container.dataset.renderer = 'react';
  billingStore.getState().load();
}

export function renderWorkspaceRegistry(container: HTMLElement) {
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  container.dataset.surface = 'workspace-registry';
  flushSync(() => { registryStore.getState().present(); root.render(<WorkspaceRegistryPage store={registryStore} />); });
  container.dataset.renderer = 'react';
  registryStore.getState().load();
}

export function renderWorkspaceContent(container: HTMLElement) {
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  container.dataset.surface = 'workspace-content';
  flushSync(() => { contentStore.getState().present(); root.render(<WorkspaceContentPage store={contentStore} />); });
  container.dataset.renderer = 'react';
  void contentStore.getState().load();
}

export function renderWorkspaceSettings(container: HTMLElement) {
  if (!workspaceSettingsCommands) throw new Error('Workspace settings are not connected');
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  container.dataset.surface = 'workspace-settings';
  flushSync(() => { workspaceSettingsStore.getState().present(); root.render(<WorkspaceSettingsPage store={workspaceSettingsStore} commands={workspaceSettingsCommands!} />); });
  container.dataset.renderer = 'react';
  void workspaceSettingsStore.getState().load();
}

export function renderWorkspacePeople(container: HTMLElement) {
  if (!peopleCommands) throw new Error('People commands are not connected');
  let root = roots.get(container);
  if (!root) { root = createRoot(container); roots.set(container, root); }
  container.dataset.surface = 'workspace-people';
  flushSync(() => { peopleStore.getState().present(); root.render(<WorkspacePeoplePage store={peopleStore} commands={peopleCommands!} />); });
  container.dataset.renderer = 'react';
  void peopleStore.getState().load();
}
