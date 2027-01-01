import { createProjectCommandsStore } from './store';
import type { ProjectCommandsHost } from './types';
let host: ProjectCommandsHost | null = null;
export const projectCommandsStore = createProjectCommandsStore({
  scope: trash => host?.scope(trash) || { workspaceId: '', identity: '', role: '' }, project: (id, trash) => host?.project(id, trash) || null,
  scopeChanged: () => host?.scopeChanged?.(),
  starred: id => host?.starred(id) || false,
  request: (url, init) => { if (!host) throw new Error('Projects are not ready'); return host.request(url, init); },
  promptName: project => host?.promptName(project) || Promise.resolve(null), confirm: (project, purge, opener) => host?.confirm(project, purge, opener) || Promise.resolve(false),
  cancelDialog: () => host?.cancelDialog(), commit: (...args) => host?.commit(...args), changed: () => host?.changed(), notify: message => host?.notify(message),
});
export function connectProjectCommands(next: ProjectCommandsHost) { host = next; }
