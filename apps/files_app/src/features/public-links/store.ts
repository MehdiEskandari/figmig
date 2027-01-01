import { createStore } from 'zustand/vanilla';
import { createPublicLink, deletePublicLink, listPublicLinks, PublicLinkError } from './api';
import type { FileOperationLease } from '../file-metadata/operations';
import type { PublicLink, PublicLinkFile, PublicLinksHost } from './types';
interface PublicLinksState {
  statuses: Record<string, { busy: boolean; error: string }>;
  sync(): void;
  hasFresh(id: string): boolean;
  execute(action: 'copy' | 'revoke', id: string, opener?: HTMLElement | null): Promise<boolean>;
}
export function createPublicLinksStore(host: PublicLinksHost, now = Date.now) {
  // Bearers stay in this page's memory, never in persisted Zustand/session state.
  const cache = new Map<string, PublicLink & { file: PublicLinkFile }>();
  const tasks = new Map<string, { lease: FileOperationLease; token: symbol; valid(): boolean }>();
  let cacheScope = '', dialog: symbol | null = null;
  const allowed = (file: PublicLinkFile | null): file is PublicLinkFile => !!file && !file.trashed && ['owner', 'admin', 'editor'].includes(file.role);
  const sameFile = (a: PublicLinkFile, b: PublicLinkFile | null) => !!b && a.workspaceId === b.workspaceId && a.role === b.role && a.trashed === b.trashed;
  return createStore<PublicLinksState>()((set, get) => {
    const status = (id: string, busy: boolean, error = '') => set({ statuses: { ...get().statuses, [id]: { busy, error } } });
    return {
      statuses: {},
      sync() {
        const scope = host.scope(), key = JSON.stringify([scope.identity, scope.workspaceId, scope.enabled]);
        if (key !== cacheScope) { cacheScope = key; cache.clear(); set({ statuses: {} }); }
        for (const [id, entry] of cache) if (!sameFile(entry.file, host.file(id)) || (entry.expiresAt !== null && entry.expiresAt <= now())) cache.delete(id);
        for (const [id, task] of tasks) if (!task.valid()) {
          tasks.delete(id); task.lease.release(); status(id, false);
          if (dialog === task.token) { dialog = null; host.cancelConfirm(); }
        }
      },
      hasFresh(id) { get().sync(); return cache.has(id); },
      async execute(action, id, opener) {
        get().sync(); const scope = host.scope(), key = JSON.stringify(scope), source = host.file(id);
        if (!scope.identity || !scope.workspaceId || !allowed(source)) return false;
        if (!scope.enabled) { host.notify('Public links are unavailable in this invite-only beta'); return false; }
        if (tasks.has(id) || (action === 'revoke' && dialog)) return false;
        const token = Symbol(action), file = { ...source }, valid = () => JSON.stringify(host.scope()) === key && sameFile(file, host.file(id));
        const lease = host.reserve([id], { valid, cancelled() {
          if (tasks.get(id)?.token === token) { tasks.delete(id); status(id, false); }
          if (dialog === token) { dialog = null; host.cancelConfirm(); }
        } });
        if (!lease) return false;
        const task = { lease, valid, token }; tasks.set(id, task); status(id, true);
        const current = () => { get().sync(); return tasks.get(id) === task && lease.current() && valid(); };
        const request: PublicLinksHost['request'] = (url, init) => { if (!current()) throw new DOMException('File context changed', 'AbortError'); return host.request(url, init); };
        let revoked = 0;
        try {
          if (action === 'revoke') {
            dialog = token;
            const confirmed = await host.confirm(file, opener);
            if (dialog === token) dialog = null;
            if (!current()) return false;
            if (!confirmed) { lease.release(); host.restoreFocus(id, opener); return false; }
            const ids = await listPublicLinks(request, id, lease.signal);
            if (!current()) return false;
            // A failed/aborted deletion may already have applied remotely. Never re-copy that cache.
            cache.delete(id);
            for (const tokenId of ids) {
              await deletePublicLink(request, id, tokenId, lease.signal);
              if (!current()) return false;
              revoked++;
            }
            host.notify(ids.length ? 'Public links revoked' : 'No active public links to revoke');
            return true;
          }
          let link = cache.get(id), created = false;
          if (!link) {
            const result = await createPublicLink(request, id, host.origin, lease.signal, now);
            if (!current()) return false;
            link = { ...result, file }; cache.set(id, link); created = true;
          }
          if (!current()) return false;
          try { await host.copy(link.url, current); }
          catch {
            if (!current()) return false;
            const message = 'Link created but copy failed. Choose Copy public link to retry.';
            status(id, true, message); host.notify(message); return false;
          }
          if (!current()) return false;
          host.notify(created ? 'Public viewer link copied — anyone with this link can view' : 'Public link copied');
          return true;
        } catch (error) {
          if (!current()) return false;
          if (error instanceof PublicLinkError && (error.status === 403 || error.status === 404)) cache.delete(id);
          const message = `${revoked ? `${revoked} link${revoked === 1 ? '' : 's'} revoked. ` : ''}${error instanceof Error ? error.message : 'Could not update public links. Try again.'}`;
          status(id, true, message); host.notify(message); return false;
        } finally {
          if (tasks.get(id) === task) { tasks.delete(id); status(id, false, get().statuses[id]?.error); }
          if (dialog === token) dialog = null;
          lease.release();
        }
      },
    };
  });
}
