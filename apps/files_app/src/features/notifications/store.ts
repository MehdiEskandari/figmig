import { createStore } from 'zustand/vanilla';
import { decodeNotification, isNotificationActionable, isNotificationRequest, legacySources, matchesNotificationScope, matchesNotificationSource, notificationScope, notificationSources } from './policy';
import type { NotificationApi, NotificationConnection, NotificationRecord, NotificationsHost, NotificationSource, NotificationTab } from './types';

export interface NotificationsState {
  identity: string; source: string; sources: readonly NotificationSource[]; tab: NotificationTab;
  list: readonly NotificationRecord[]; unreadCount: number; loaded: boolean; loading: boolean; loadingMore: boolean;
  nextCursor: string | null; error: 'initial' | 'more' | null; countError: boolean; connection: NotificationConnection;
  pending: Readonly<Record<string, 'accept' | 'decline'>>; completed: Readonly<Record<string, boolean>>; markAllBusy: boolean;
  syncActor(): boolean; syncSources(): void; selectSource(source: string): void; selectTab(tab: string): void;
  load(): Promise<void>; more(): Promise<void>; retry(): Promise<void>; refreshCount(): Promise<void>;
  push(raw: unknown): boolean; markRead(id: string): Promise<boolean>; markAll(): Promise<void>;
  accept(id: string): Promise<void>; decline(id: string): Promise<void>; open(id: string, link?: string): void;
  setConnection(value: NotificationConnection): void; dispose(): void;
}
const freezeRows = (rows: readonly NotificationRecord[]) => Object.freeze([...rows]);
const empty = () => ({ identity: '', source: 'all', sources: notificationSources([]), tab: 'all' as NotificationTab,
  list: freezeRows([]), unreadCount: 0, loaded: false, loading: false, loadingMore: false, nextCursor: null,
  error: null, countError: false, connection: 'stopped' as NotificationConnection,
  pending: Object.freeze({}), completed: Object.freeze({}), markAllBusy: false });

export function createNotificationsStore(api: NotificationApi, host: NotificationsHost) {
  let epoch = 0, feedEpoch = 0, mutation = 0, countSequence = 0, acceptedCountSequence = 0;
  let listRequest: AbortController | null = null, countRequest: AbortController | null = null, countAgain = false;
  const controllers = new Set<AbortController>();
  const reads = new Map<string, Promise<boolean>>();
  const changes = new Map<string, { row: NotificationRecord; version: number }>();
  const seen = new Set<string>();
  function controller() { const item = new AbortController(); controllers.add(item); return item; }
  function retire() {
    epoch++; feedEpoch++; mutation++; acceptedCountSequence = ++countSequence;
    for (const item of controllers) item.abort(); controllers.clear();
    listRequest = countRequest = null; countAgain = false; reads.clear(); changes.clear(); seen.clear();
  }
  return createStore<NotificationsState>((set, get) => {
    const current = (version: number) => version === epoch && !!get().identity && host.identity() === get().identity;
    function remember(row: NotificationRecord) {
      changes.set(row.id, { row, version: ++mutation });
      // A bounded history only reconciles requests from the current feed epoch.
      // Visible rows and pending commands are never evicted from this journal.
      if (changes.size > 2048) for (const id of changes.keys()) {
        if (!get().list.some(item => item.id === id) && !reads.has(id)) { changes.delete(id); if (changes.size <= 1024) break; }
      }
    }
    function count(value: number | null, version: number, sequence: number) {
      if (value !== null && mutation === version && !reads.size && !get().markAllBusy && sequence >= acceptedCountSequence) {
        acceptedCountSequence = sequence; set({ unreadCount: value, countError: false });
      }
    }
    function safeEffect(effect: () => Promise<void>, version: number) {
      if (current(version)) void effect().catch(() => { /* bookkeeping must not turn a successful action into failure */ });
    }
    function background(action: (signal: AbortSignal) => Promise<void>, version: number) {
      if (!current(version)) return;
      const request = controller(); void action(request.signal).catch(() => {}).finally(() => controllers.delete(request));
    }
    async function fetchPage(more: boolean) {
      if (!get().syncActor()) return;
      const state = get();
      if (state.loading || state.markAllBusy || (more && (state.loadingMore || !state.nextCursor))) return;
      if (!more) { listRequest?.abort(); feedEpoch++; }
      const version = epoch, feed = feedEpoch, changedAt = mutation, sequence = ++countSequence;
      const source = state.source, cursor = more ? state.nextCursor : null;
      const request = controller(); listRequest = request;
      const valid = () => current(version) && feed === feedEpoch && !request.signal.aborted;
      set(more ? { loadingMore: true, error: null } : { loading: true, loadingMore: false, error: null });
      try {
        const page = await api.list(notificationScope(source), cursor, request.signal);
        if (!valid()) return;
        const rows = more ? [...get().list] : get().list.filter(row => (changes.get(row.id)?.version || 0) > changedAt);
        const ids = new Set(rows.map(row => row.id));
        for (const incoming of page.rows) {
          const change = changes.get(incoming.id);
          const row = change && (change.version > changedAt || reads.has(incoming.id) || get().markAllBusy) ? change.row : incoming;
          if (!matchesNotificationSource(row, source) || ids.has(row.id)) continue;
          ids.add(row.id); rows.push(row); seen.add(row.id);
        }
        // A server cursor must advance; repeating it cannot produce an endless Load more loop.
        set({ list: freezeRows(rows), loaded: true, nextCursor: page.cursor === cursor ? null : page.cursor });
        count(page.unreadCount, changedAt, sequence);
        if (mutation !== changedAt && !reads.size && !get().markAllBusy) void get().refreshCount();
      } catch {
        if (valid()) set({ error: more ? 'more' : 'initial' });
      } finally {
        controllers.delete(request);
        if (valid()) { set({ loading: false, loadingMore: false }); if (listRequest === request) listRequest = null; }
      }
    }
    async function act(id: string, action: 'accept' | 'decline') {
      if (!get().syncActor()) return;
      const row = get().list.find(item => item.id === id);
      if (!row || !isNotificationActionable(row) || row.read_at || get().pending[id] || get().completed[id]) return;
      const userId = host.userId(); if (action === 'decline' && !userId) { host.toast('Sign in to decline'); return; }
      const version = epoch; const request = controller();
      set({ pending: Object.freeze({ ...get().pending, [id]: action }) });
      try {
        if (action === 'decline') await api.decline(row, userId, request.signal);
        else if (row.kind === 'document_edit_requested') await api.decide(row, 'approve', request.signal);
        if (!current(version) || request.signal.aborted) return;
        set({ completed: Object.freeze({ ...get().completed, [id]: true }) });
        void get().markRead(id);
        if (row.kind === 'document_edit_requested') {
          if (action === 'accept' && row.workspace_id) host.documentsChanged(row.workspace_id, false);
          host.toast(action === 'accept' ? `${row.actor_display_name || 'Viewer'} can now edit` : 'Edit access request denied');
        } else if (row.kind === 'document_shared' && row.document_id && action === 'accept') {
          background(signal => api.verify(row.document_id, signal), version);
          background(signal => api.view(row.document_id, signal), version);
          host.documentsChanged(row.workspace_id, true);
          host.navigate(row.link.startsWith('/design/') ? row.link : `${host.viewerPath}?doc=${encodeURIComponent(row.document_id)}`, false);
        } else if (row.kind === 'workspace_member_added') {
          host.toast(action === 'accept' ? row.workspace_name ? `Joined "${row.workspace_name}"` : 'Workspace added' : row.workspace_name ? `Left "${row.workspace_name}"` : 'Left workspace');
          if (action === 'accept') safeEffect(() => host.refreshAccount(), version);
          else if (row.workspace_id) host.workspaceLeft(row.workspace_id);
        }
      } catch (error) {
        if (current(version) && !request.signal.aborted) host.toast(error instanceof Error ? error.message : `${action === 'accept' ? 'Accept' : 'Decline'} failed — try again`);
      } finally {
        controllers.delete(request);
        if (current(version)) { const next = { ...get().pending }; delete next[id]; set({ pending: Object.freeze(next) }); }
      }
    }
    return {
      ...empty(),
      syncActor() {
        const identity = host.identity();
        if (get().identity !== identity) {
          retire(); const sources = notificationSources(host.sources()); const stored = identity ? host.readSource(identity) : null;
          const source = stored && (sources.some(item => item.id === stored) || legacySources.has(stored)) ? stored : 'all';
          set({ ...empty(), identity, sources, source });
          if (identity && stored && stored !== source) host.saveSource(source, identity);
        }
        return !!identity;
      },
      syncSources() {
        if (!get().syncActor()) return;
        const sources = notificationSources(host.sources());
        set({ sources });
        if (!sources.some(item => item.id === get().source) && !legacySources.has(get().source)) get().selectSource('all');
      },
      selectSource(source) {
        if (!get().syncActor() || !get().sources.some(item => item.id === source) || get().source === source) return;
        listRequest?.abort(); listRequest = null; feedEpoch++;
        set({ source, list: freezeRows([]), loaded: false, loading: false, loadingMore: false, nextCursor: null, error: null });
        host.saveSource(source, get().identity); void get().load();
      },
      selectTab(tab) { if (['all', 'unread', 'requests'].includes(tab) && get().syncActor()) set({ tab: tab as NotificationTab }); },
      load: () => fetchPage(false), more: () => fetchPage(true), retry: () => fetchPage(get().error === 'more'),
      async refreshCount() {
        if (!get().syncActor()) return;
        if (countRequest) { countAgain = true; return; }
        if (reads.size || get().markAllBusy) { countAgain = true; return; }
        const version = epoch, changedAt = mutation, sequence = ++countSequence;
        const request = controller(); countRequest = request; countAgain = false;
        try { const value = await api.count(request.signal); if (current(version) && !request.signal.aborted) count(value, changedAt, sequence); }
        catch { if (current(version) && !request.signal.aborted) set({ countError: true }); }
        finally {
          controllers.delete(request);
          if (countRequest === request) {
            countRequest = null;
            if (current(version) && (countAgain || mutation !== changedAt) && !reads.size && !get().markAllBusy) void get().refreshCount();
          }
        }
      },
      push(raw) {
        if (!get().syncActor()) return false;
        const row = decodeNotification(raw); if (!row || seen.has(row.id) || get().list.some(item => item.id === row.id)) return false;
        seen.add(row.id); if (seen.size > 4096) { const first = seen.values().next().value; if (first) seen.delete(first); }
        remember(row);
        set({ unreadCount: get().unreadCount + (row.read_at ? 0 : 1), ...(matchesNotificationSource(row, get().source) ? { list: freezeRows([row, ...get().list]) } : {}) });
        return true;
      },
      markRead(id) {
        if (!get().syncActor()) return Promise.resolve(false);
        const existing = reads.get(id); if (existing) return existing;
        const before = get().list.find(row => row.id === id); if (!before || before.read_at) return Promise.resolve(false);
        const version = epoch, request = controller(); const decrement = get().unreadCount > 0 ? 1 : 0; const row = Object.freeze({ ...before, read_at: new Date(host.now()).toISOString() });
        remember(row); const stamp = mutation;
        set({ list: freezeRows(get().list.map(item => item.id === id ? row : item)), unreadCount: Math.max(0, get().unreadCount - 1) });
        const task = (async () => {
          try {
            await api.read(id, request.signal);
            if (!current(version) || request.signal.aborted) return false;
            // A load started during the optimistic command must retain its confirmed read state.
            const accepted = changes.get(id)?.row; if (accepted?.read_at) remember(accepted);
            return true;
          }
          catch {
            if (current(version) && !request.signal.aborted && changes.get(id)?.version === stamp) {
              remember(before);
              set({ list: freezeRows(get().list.map(item => item.id === id ? before : item)), unreadCount: get().unreadCount + decrement });
              host.toast('Could not mark notification as read. Try again.');
            }
            return false;
          } finally {
            controllers.delete(request);
            if (current(version)) { reads.delete(id); mutation++; void get().refreshCount(); }
          }
        })();
        reads.set(id, task); return task;
      },
      async markAll() {
        if (!get().syncActor() || get().markAllBusy || !get().unreadCount || reads.size) return;
        const version = epoch, source = get().source, tab = get().tab;
        const scope = { ...notificationScope(source), request: tab === 'requests' };
        const label = get().sources.find(item => item.id === source)?.label || '';
        set({ markAllBusy: true });
        let request: AbortController | null = null;
        try {
          const confirmed = await host.confirmReadAll(scope, label);
          if (!confirmed || !current(version) || get().source !== source || get().tab !== tab) return;
          const changed = new Map<string, { before: NotificationRecord; version: number }>();
          const rows = get().list.map(before => {
            if (before.read_at || !matchesNotificationScope(before, scope)) return before;
            const row = Object.freeze({ ...before, read_at: new Date(host.now()).toISOString() }); remember(row); changed.set(row.id, { before, version: mutation }); return row;
          });
          // Even an unloaded-row bulk mutation invalidates any outstanding count request.
          const decrement = Math.min(get().unreadCount, changed.size);
          mutation++; set({ list: freezeRows(rows), unreadCount: get().unreadCount - decrement });
          request = controller();
          try {
            await api.readAll(scope, request.signal);
            if (!current(version) || request.signal.aborted) return;
            for (const [id] of changed) { const accepted = changes.get(id)?.row; if (accepted?.read_at) remember(accepted); }
          }
          catch {
            if (!current(version) || request.signal.aborted) return;
            let restored = 0;
            for (const [id, entry] of changed) if (changes.get(id)?.version === entry.version) { remember(entry.before); restored++; }
            set({ list: freezeRows(get().list.map(row => changes.get(row.id)?.row || row)), unreadCount: get().unreadCount + Math.min(restored, decrement) });
            host.toast('Mark all as read failed');
          }
        } finally {
          if (request) controllers.delete(request);
          if (current(version)) { set({ markAllBusy: false }); mutation++; void get().refreshCount(); }
        }
      },
      accept: id => act(id, 'accept'), decline: id => act(id, 'decline'),
      open(id, suppliedLink) {
        if (!get().syncActor()) return;
        const row = get().list.find(item => item.id === id); const link = row?.link || suppliedLink || '';
        void get().markRead(id); host.dismiss();
        if (link.startsWith('/design/')) {
          let documentId = row?.document_id || ''; try { documentId ||= new URL(link, 'https://local.invalid').searchParams.get('doc') || ''; } catch { /* invalid link */ }
          if (documentId) background(signal => api.view(documentId, signal), epoch);
          host.navigate(link, false);
        } else if (/^https?:\/\//.test(link)) host.navigate(link, true);
      },
      setConnection: connection => set({ connection }),
      dispose() { retire(); set(empty()); },
    };
  });
}

export function visibleNotifications(state: NotificationsState) {
  const scoped = state.list.filter(row => matchesNotificationSource(row, state.source));
  return { rows: state.tab === 'unread' ? scoped.filter(row => !row.read_at) : state.tab === 'requests' ? scoped.filter(isNotificationRequest) : scoped,
    unreadCount: scoped.filter(row => !row.read_at).length, requestCount: scoped.filter(row => !row.read_at && isNotificationRequest(row)).length };
}
