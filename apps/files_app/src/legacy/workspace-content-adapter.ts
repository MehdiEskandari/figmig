import { createContentStore } from '../features/workspace-content/store';
import type { ContentHost, ContentTab } from '../features/workspace-content/types';
let host: ContentHost | null = null;
export const contentStore = createContentStore({
  request: (url, init) => { if (!host) throw new Error('Content is not ready'); return host.request(url, init); },
  workspace: () => host?.workspace() || { id: '', label: '' }, identity: () => host?.identity() || '',
});
export function connectWorkspaceContent(next: ContentHost) { host = next; }
export function leaveWorkspaceContent() { contentStore.getState().leave(); }
export function setContentTab(tab: ContentTab) { contentStore.getState().selectTab(tab); }
