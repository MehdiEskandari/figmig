import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ProjectSettingsDialog } from '../components/organisms/ProjectSettingsDialog';
import { projectSettingsStore, type ProjectSettingsModel, type ProjectSettingsCommands } from '../features/projects/project-settings-store';
import { runProjectCommand } from './project-commands-adapter';

interface Host { context(): string; model(id: string): ProjectSettingsModel | null; modalChanged(): void; notify(message: string): void }
let host: Host | null = null;
let returnFocus: HTMLElement | null = null, context = '', completingTrash = false;
const commands: ProjectSettingsCommands = {
  async save(model, change, signal) {
    const result = await runProjectCommand('update', model.id, { change, signal, quiet: true });
    if (!result.ok) throw new Error(result.error || 'Project context changed.');
    if (!result.project) throw new Error('Project change could not be confirmed.');
    host?.notify('name' in change ? `Renamed to ${result.project.name}` : result.project.description ? 'Description saved' : 'Description cleared');
    return { ...model, name: result.project.name, description: result.project.description || '' };
  },
  async trash(model, signal) {
    const result = await runProjectCommand('trash', model.id, { confirm: false, signal, quiet: true,
      // Preserve the dialog through its own confirmed route transition so
      // dismissal restores focus after the removed project's opener is gone.
      onConfirmed: () => { completingTrash = true; },
    });
    if (!result.ok) throw new Error(result.error || 'Project context changed.');
    host?.notify(`Moved "${model.name}" to trash`);
  },
};
export function connectProjectSettings(next: Host) { host = next; }
export function showProjectSettings(model: ProjectSettingsModel, opener: HTMLElement | null) {
  returnFocus = opener; context = host?.context() || ''; completingTrash = false;
  flushSync(() => projectSettingsStore.getState().present(model)); host?.modalChanged();
}
export function syncProjectSettings() {
  const state = projectSettingsStore.getState();
  if (!state.model || completingTrash) return;
  const model = host?.model(state.model.id);
  if (!model || context !== host?.context()) { closeProjectSettings({ restoreFocus: false }); return; }
  state.sync(model);
}
export function closeProjectSettings({ restoreFocus = true } = {}) {
  if (!projectSettingsStore.getState().model) return;
  flushSync(() => projectSettingsStore.getState().close());
  if (restoreFocus) {
    const target = returnFocus?.isConnected && returnFocus.getClientRects().length ? returnFocus : document.querySelector<HTMLElement>('.sidebar-link[data-sidebar-route="all-projects"]');
    target?.focus({ preventScroll: true });
  }
  returnFocus = null; context = ''; host?.modalChanged();
}
export function isProjectSettingsOpen() { return Boolean(projectSettingsStore.getState().model); }
export function mountProjectSettings(hostElement: HTMLElement) {
  const root = createRoot(hostElement);
  flushSync(() => root.render(<ProjectSettingsDialog dismiss={() => closeProjectSettings()} submit={() => {
    syncProjectSettings();
    void projectSettingsStore.getState().submit(commands).then(result => {
      if (result === 'trashed') closeProjectSettings();
      completingTrash = false; syncProjectSettings();
    });
  }} />));
}
