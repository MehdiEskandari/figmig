import { createStore } from 'zustand/vanilla';
import { CollectionError, collectionOptions, fetchDocumentPage } from './api';
import { readCollection } from './fallback';
import { documentToCard } from './presentation';
import type { CollectionCard, CollectionHost, DocumentOptions } from './types';
interface CollectionState {
  scope: string; cards: readonly CollectionCard[]; loading: boolean; loadingMore: boolean;
  error: string; moreError: string; warning: string; nextOffset: number | null;
  sync(): void; load(): Promise<void>; more(): Promise<void>;
  replace(cards: readonly CollectionCard[]): void; setLoading(loading: boolean): void;
}
export function createDocumentCollectionStore(host: CollectionHost) {
  type Task = { controller: AbortController; scope: string; promise: Promise<void> };
  let task: Task | null = null, paging: DocumentOptions | null = null, started = false;
  const scopeKey = () => JSON.stringify(host.scope());
  return createStore<CollectionState>()((set, get) => {
    const stop = () => { const old = task; task = null; old?.controller.abort(); };
    async function load(more: boolean): Promise<void> {
      get().sync(); started = true; const scope = { ...host.scope() }, key = get().scope;
      if (task) { if (more) return task.promise; stop(); }
      const offset = more ? get().nextOffset : 0;
      if (more && (offset === null || !paging)) return;
      if (!scope.identity || !scope.workspaceId || ['admin','org-admin'].includes(scope.route)) {
        set({ cards: [], loading: false, loadingMore: false, error: '', warning: '', nextOffset: null }); host.changed(); return;
      }
      if (scope.route === 'trash' && scope.trashTab === 'projects') { set({ cards: [], loading: false }); host.changed(); await host.projectTrash(); return; }
      const ticket = host.captureRead(), controller = new AbortController();
      const currentTask: Task = { controller, scope: key, promise: Promise.resolve() }; task = currentTask;
      const sameScope = () => scopeKey() === key;
      const cacheCurrent = () => sameScope() && host.acceptsRead(ticket);
      const current = () => task === currentTask && !controller.signal.aborted && cacheCurrent();
      const request: CollectionHost['request'] = (url, init) => { if (!current()) throw new DOMException('Collection replaced', 'AbortError'); return host.request(url, init); };
      const options = more ? paging! : collectionOptions(scope);
      set(more ? { loadingMore: true, moreError: '' } : { loading: true, loadingMore: false, error: '', moreError: '', warning: '' }); host.changed();
      currentTask.promise = (async () => {
        try {
          const result = more ? { ...await fetchDocumentPage(request, scope.workspaceId, options, controller.signal, offset!), options, warning: get().warning }
            : await readCollection(request, scope, options, controller.signal);
          if (!current()) return;
          const incoming = result.documents.map(row => documentToCard(row, host.starred(row.id), scope.route === 'trash'));
          const known = new Set(get().cards.map(row => row.id));
          paging = result.options;
          set({ cards: more ? [...get().cards, ...incoming.filter(row => !known.has(row.id))] : incoming,
            nextOffset: result.nextOffset, loading: false, loadingMore: false, error: '', moreError: '', warning: result.warning });
          host.changed();
          const variant = scope.route === 'all-projects' ? 'all-projects|project-previews' : `${scope.route}|${scope.tab}`;
          void host.cache(scope.workspaceId, more ? `${variant}|offset:${offset}` : variant, result.options, result.documents, cacheCurrent).catch(() => {});
        } catch (error) {
          if (!current()) return;
          const message = error instanceof Error ? error.message : 'Could not load files. Try again.';
          const denied = error instanceof CollectionError && [401,403].includes(error.status);
          set(more && !denied ? { loadingMore: false, moreError: message } : { loading: false, loadingMore: false, error: message, ...(denied ? { cards: [], nextOffset: null } : {}) }); host.changed();
        } finally {
          if (task !== currentTask) return;
          task = null;
          if (sameScope() && host.shouldRefreshRead(ticket)) { void load(false); }
          else if (!sameScope()) { get().sync(); host.changed(); }
        }
      })();
      return currentTask.promise;
    }
    return {
      scope: '', cards: [], loading: true, loadingMore: false, error: '', moreError: '', warning: '', nextOffset: null,
      sync() {
        const scope = scopeKey(); if (get().scope === scope) return;
        stop(); paging = null; set({ scope, cards: [], loading: started ? false : get().loading, loadingMore: false, error: '', moreError: '', warning: '', nextOffset: null });
      },
      load: () => load(false), more: () => load(true),
      replace(cards) { get().sync(); set({ cards: [...cards] }); },
      setLoading(loading) { get().sync(); set({ loading }); },
    };
  });
}
