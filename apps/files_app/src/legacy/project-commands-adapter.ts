import { projectCommandsStore as store } from '../features/project-commands/controller';
export { connectProjectCommands } from '../features/project-commands/controller';
import type { ProjectCommandOptions } from '../features/project-commands/store';
import type { ProjectCommand, ProjectReadTicket } from '../features/project-commands/types';
export async function runProjectCommand(action: ProjectCommand, id: string, options: ProjectCommandOptions = {}) {
  const result = await store.getState().execute(action, id, options);
  if (!result.ok && !result.cancelled && (action === 'restore' || action === 'purge')) document.querySelector<HTMLElement>(`[data-project-trash-${action}="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  return result;
}
export function getProjectCommandStatus(id: string) { return store.getState().statuses[id] || { busy: '', error: '' }; }
export function syncProjectCommands() { store.getState().sync(); }
export function clearProjectCommandFeedback() { store.getState().clearFeedback(); }
export function invalidateProjectReads() { store.getState().invalidateReads(); }
export function captureProjectRead(resource: 'active' | 'trash') { return store.getState().captureRead(resource); }
export function acceptsProjectRead(ticket: ProjectReadTicket) { return store.getState().acceptsRead(ticket); }

export function shouldRefreshProjectRead(ticket: ProjectReadTicket) { return store.getState().shouldRefreshRead(ticket); }
