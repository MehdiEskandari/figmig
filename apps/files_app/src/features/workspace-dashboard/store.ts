import { createStore } from 'zustand/vanilla';
import { DashboardAccessError, fetchDashboard, fetchSeatRequests, decideSeatRequest } from './api';
import type { AdminLoadError } from '../admin/types';
import type { DashboardContext, DashboardData, DashboardHost, DashboardLimits, PendingSeatRequest } from './types';

interface RequestsState { data: PendingSeatRequest[] | null; loading: boolean; error: AdminLoadError; busyId: string; decisionError: string }
const emptyRequests = (error: AdminLoadError = ''): RequestsState => ({ data: null, loading: false, error, busyId: '', decisionError: '' });
interface DashboardState {
  context: DashboardContext; active: boolean; data: DashboardData | null; loading: boolean; error: AdminLoadError;
  requests: RequestsState;
  present(): void; leave(): void; invalidate(id: string): void; refresh(): void; planLimits(id: string): DashboardLimits | null;
  load(force?: boolean): Promise<void>; loadRequests(force?: boolean): Promise<void>; decide(id: string, action: 'approve' | 'deny'): Promise<void>;
}
export function createDashboardStore(host: DashboardHost) {
  let generation = 0, identity = '';
  const pending = new Map<string, AbortController>();
  const abort = () => { generation++; for (const controller of pending.values()) controller.abort(); pending.clear(); };
  return createStore<DashboardState>((set, get) => {
    const validScope = () => {
      if (identity === host.identity() && get().context.id === host.workspace().id) return true;
      abort(); set({ data: null, loading: false, error: 'identity', requests: { ...emptyRequests(), error: 'identity' } }); return false;
    };
    const start = (key: string) => {
      if (!get().active || !get().context.id || !identity || !validScope() || pending.has(key)) return null;
      const controller = new AbortController(), ticket = generation, id = get().context.id; pending.set(key, controller);
      return { id, signal: controller.signal, current: () => generation === ticket && pending.get(key) === controller && get().active && validScope(),
        finish: () => { controller.abort(); if (pending.get(key) === controller) pending.delete(key); } };
    };
    return {
      context: { id: '', label: 'Workspace', initial: '', logoUrl: '' }, active: false, data: null, loading: false, error: '', requests: emptyRequests(),
      present() {
        const context = host.workspace(), currentIdentity = host.identity();
        if (context.id !== get().context.id || currentIdentity !== identity || !context.id || !currentIdentity) {
          const error = !context.id || !currentIdentity ? 'identity' : '';
          abort(); identity = currentIdentity; set({ data: null, loading: false, error, requests: emptyRequests(error) });
        }
        set({ context, active: true });
      },
      leave() {
        if (!get().active) return;
        const mutating = pending.has('decision'); abort();
        set({ active: false, loading: false, error: '', ...(mutating ? { data: null } : {}), requests: { ...get().requests, ...(mutating ? { data: null } : {}), loading: false, error: '', busyId: '', decisionError: '' } });
      },
      invalidate(id) {
        if (id !== get().context.id) return;
        abort(); set({ data: null, loading: false, error: '', requests: emptyRequests() });
        if (get().active) void get().load();
      },
      planLimits(id) { return id === get().context.id && identity === host.identity() && id === host.workspace().id ? get().data?.limits || null : null; },
      refresh() { if (!pending.has('decision')) { void get().load(true); void get().loadRequests(true); } },
      async load(force = false) {
        if (!get().active || !validScope() || (!force && (get().data !== null || get().error))) return;
        const request = start('dashboard'); if (!request) return;
        set({ loading: true, error: '' });
        try {
          const data = await fetchDashboard(host.request, request.id, request.signal);
          if (request.current()) { set({ data, loading: false, error: '' }); void get().loadRequests(); }
        } catch (error) {
          if (request.current()) {
            const denied = error instanceof DashboardAccessError;
            if (denied) { pending.get('requests')?.abort(); pending.delete('requests'); }
            set({ data: null, loading: false, error: denied ? 'no_access' : 'failed', ...(denied ? { requests: { ...emptyRequests(), error: 'no_access' as const } } : {}) });
          }
        } finally { request.finish(); }
      },
      async loadRequests(force = false) {
        if (!get().active || !validScope() || (!force && (get().requests.data !== null || get().requests.error))) return;
        const request = start('requests'); if (!request) return;
        set({ requests: { ...get().requests, loading: true, error: '' } });
        try {
          const data = await fetchSeatRequests(host.request, request.id, request.signal);
          if (request.current()) set({ requests: { ...get().requests, data, loading: false, error: '' } });
        } catch (error) {
          if (request.current()) set({ requests: { ...get().requests, data: null, loading: false, error: error instanceof DashboardAccessError ? 'no_access' : 'failed' } });
        } finally { request.finish(); }
      },
      async decide(id, action) {
        if (!get().requests.data?.some(row => row.id === id) || (action !== 'approve' && action !== 'deny') || get().requests.loading) return;
        const request = start('decision'); if (!request) return;
        set({ requests: { ...get().requests, busyId: id, decisionError: '' } });
        try {
          await decideSeatRequest(host.request, request.id, id, action, request.signal);
          if (!request.current()) return;
          set({ requests: { ...get().requests, data: get().requests.data?.filter(row => row.id !== id) || [] } });
          host.membersChanged(request.id); host.notify(`Seat request ${action === 'approve' ? 'approved' : 'denied'}`);
          await Promise.all([get().load(true), get().loadRequests(true)]);
        } catch (error) {
          if (request.current()) set({ requests: { ...get().requests, decisionError: error instanceof Error ? error.message : 'Could not update seat request' } });
        } finally {
          if (request.current()) set({ requests: { ...get().requests, busyId: '' } });
          request.finish();
        }
      },
    };
  });
}
