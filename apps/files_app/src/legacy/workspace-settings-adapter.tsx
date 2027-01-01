import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { createWorkspaceSettingsStore } from '../features/workspace-settings/store';
import type { WorkspaceSettingsHost, WorkspaceSettingsCommands } from '../features/workspace-settings/types';
let host: Omit<WorkspaceSettingsHost, 'download'> | null = null;
export let workspaceSettingsCommands: WorkspaceSettingsCommands | null = null;
const input = createRef<HTMLInputElement>();
let pickerScope = '';
export const workspaceSettingsStore = createWorkspaceSettingsStore({
  request: (url, init) => { if (!host) throw new Error('Workspace settings are not ready'); return host.request(url, init); },
  workspace: () => host?.workspace() || { id: '', name: '', plan: '', logo_url: null },
  identity: () => host?.identity() || '', route: () => host?.route() || '',
  changed: profile => host?.changed(profile), notify: message => host?.notify(message),
  download(payload, filename) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename;
    try { document.body.appendChild(anchor); anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  },
});
export function connectWorkspaceSettings(next: NonNullable<typeof host>, commands: Omit<WorkspaceSettingsCommands, 'logo'>) { host = next; workspaceSettingsCommands = { ...commands, logo: openWorkspaceLogoPicker }; }
export function mountWorkspaceLogoPicker(element: HTMLElement) {
  const root = createRoot(element);
  flushSync(() => root.render(<input ref={input} type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="Choose team avatar" onChange={event => {
    const file = event.currentTarget.files?.[0], scope = pickerScope;
    event.currentTarget.value = ''; pickerScope = '';
    if (file && scope) void workspaceSettingsStore.getState().uploadLogo(file, scope);
  }} />));
}
export function openWorkspaceLogoPicker() {
  pickerScope = workspaceSettingsStore.getState().logoScope();
  if (!workspaceSettingsStore.getState().busy) input.current?.click();
}
export function syncWorkspaceSettings() { workspaceSettingsStore.getState().sync(); }
export function leaveWorkspaceSettings() { workspaceSettingsStore.getState().leave(); }
export function invalidateWorkspaceSettings(id: string) { workspaceSettingsStore.getState().invalidate(id); }
