import { createRegistryStore } from '../features/workspace-registry/store';
import type { RegistryHost } from '../features/workspace-registry/types';
let host: RegistryHost | null = null;
export const registryStore = createRegistryStore({
  request: (url, init) => { if (!host) throw new Error('Registry is not ready'); return host.request(url, init); },
  workspace: () => host?.workspace() || { id: '', role: '' }, identity: () => host?.identity() || '',
  notify: message => host?.notify(message), confirmRemove: name => host?.confirmRemove(name) || Promise.resolve(false), cancelConfirmation: () => host?.cancelConfirmation(),
});
export function connectWorkspaceRegistry(next: RegistryHost) { host = next; }
export function leaveWorkspaceRegistry() { registryStore.getState().leave(); }
