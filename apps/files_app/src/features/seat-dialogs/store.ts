import { createStore } from 'zustand/vanilla';
import { changeSeatRole, fetchSeatMembers, removeSeatMember, seatPlans, seatRoles, sendSeatRequest, startSeatCheckout } from './api';
import type { RequestedRole, SeatDialogHost, SeatDialogKind, SeatMember, SeatOverview, SeatPlan, SeatRequestSource, SeatRole, SeatScope } from './types';
interface SeatDialogState {
  kind: SeatDialogKind | null; scope: SeatScope | null; count: string; plan: SeatPlan; role: RequestedRole; note: string; source: SeatRequestSource;
  members: SeatMember[] | null; loading: boolean; busy: boolean; busyUserId: string; confirming: boolean; error: string;
  present(kind: SeatDialogKind, overview?: SeatOverview, source?: SeatRequestSource): void;
  close(): void; editCount(value: string): void; step(delta: number): void; editPlan(value: SeatPlan): void;
  editRole(value: RequestedRole): void; editNote(value: string): void;
  load(): Promise<void>; submit(): Promise<void>; changeRole(userId: string, role: SeatRole): Promise<void>; remove(userId: string): Promise<void>;
  canEdit(member: SeatMember): boolean;
}
export function createSeatDialogStore(host: SeatDialogHost) {
  let generation = 0, pending: AbortController | null = null;
  const reset = { members: null, loading: false, busy: false, busyUserId: '', confirming: false, error: '' };
  return createStore<SeatDialogState>()((set, get) => {
    function stop() { generation++; pending?.abort(); pending = null; }
    function valid() {
      const scope = get().scope, now = host.scope();
      if (scope && scope.workspaceId === now.workspaceId && scope.identity === now.identity && scope.userId === now.userId && scope.workspaceId && scope.identity) return true;
      stop(); set({ ...reset, scope: null, error: 'Your workspace or account changed. Reopen this dialog.' }); return false;
    }
    function begin() { const controller = new AbortController(); pending = controller; return { generation, controller }; }
    function current(ticket: ReturnType<typeof begin>) { return ticket.generation === generation && pending === ticket.controller && !ticket.controller.signal.aborted && valid(); }
    function requestFor(ticket: ReturnType<typeof begin>): SeatDialogHost['request'] {
      return (url, init) => {
        if (!current(ticket)) throw new DOMException('The dialog is no longer active', 'AbortError');
        return host.request(url, init);
      };
    }
    function finish(ticket: ReturnType<typeof begin>) { if (pending === ticket.controller) { pending = null; ticket.controller.abort(); } }
    const failure = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Try again.';
    return {
      kind: null, scope: null, count: '1', plan: 'professional', role: 'editor', note: '', source: 'dashboard', ...reset,
      present(kind, overview, source = 'dashboard') {
        const old = get(), scope = host.scope(); stop();
        const sameScope = old.scope?.workspaceId === scope.workspaceId && old.scope.identity === scope.identity;
        const assigned = overview?.seats?.assigned ?? 0, total = overview?.seats?.total ?? 0;
        const gap = Number.isFinite(assigned - total) ? assigned - total : 1;
        set({ ...reset, kind, scope, count: String(Math.min(100, Math.max(1, Math.ceil(gap)))), plan: sameScope ? old.plan : 'professional', role: sameScope ? old.role : 'editor', note: '', source,
          error: !scope.workspaceId ? 'No workspace selected' : !scope.identity ? 'Sign in to continue' : '' });
      },
      close() { if (!get().kind) return; stop(); set({ ...reset, kind: null, note: '' }); host.closed(); },
      editCount(count) { if (!get().busy && get().kind === 'add') set({ count, error: '' }); },
      step(delta) { if (!get().busy && get().kind === 'add') set({ count: String(Math.max(1, Math.min(1000, Math.round(Number(get().count) || 1) + delta))), error: '' }); },
      editPlan(plan) { if (!get().busy && seatPlans.includes(plan)) set({ plan, error: '' }); },
      editRole(role) { if (!get().busy && (role === 'editor' || role === 'admin')) set({ role, error: '' }); },
      editNote(note) { if (!get().busy) set({ note: note.slice(0, 500), error: '' }); },
      canEdit(member) { return member.role !== 'owner' && member.user_id !== get().scope?.userId; },
      async load() {
        if (get().kind !== 'manage' || get().loading || get().busy || !valid()) return;
        const scope = get().scope!, ticket = begin(); set({ loading: true, error: '' });
        try { const members = await fetchSeatMembers(requestFor(ticket), scope.workspaceId, ticket.controller.signal); if (current(ticket)) set({ members, loading: false }); }
        catch (error) { if (current(ticket)) set({ loading: false, error: failure(error) }); }
        finally { finish(ticket); }
      },
      async submit() {
        const state = get();
        if (!state.kind || state.kind === 'manage' || state.busy || !valid()) return;
        const scope = get().scope!, count = Number(state.count);
        if (state.kind === 'add' && (!state.count.trim() || !Number.isInteger(count) || count < 1 || count > 1000)) { set({ error: 'Enter a whole number of seats from 1 to 1000' }); return; }
        const ticket = begin(); set({ busy: true, error: '' });
        try {
          if (state.kind === 'add') {
            const url = await startSeatCheckout(requestFor(ticket), scope.workspaceId, state.plan, count, host.origin, ticket.controller.signal);
            if (current(ticket)) host.checkout(url);
          } else {
            await sendSeatRequest(requestFor(ticket), scope.workspaceId, scope.userId, state.role, state.source, state.note, ticket.controller.signal);
            if (current(ticket)) { host.requestSent(scope.workspaceId); host.notify('Seat request sent. You have 3 days of temporary access.'); get().close(); }
          }
        } catch (error) { if (current(ticket)) set({ busy: false, error: failure(error) }); }
        finally { finish(ticket); }
      },
      async changeRole(userId, role) {
        const state = get(), member = state.members?.find(row => row.user_id === userId);
        if (state.kind !== 'manage' || state.busy || state.loading || !member || !state.canEdit(member) || member.role === role || !seatRoles.includes(role) || !valid()) return;
        const scope = get().scope!, ticket = begin(); set({ busy: true, busyUserId: userId, error: '' });
        try {
          const updated = await changeSeatRole(requestFor(ticket), scope.workspaceId, userId, role, ticket.controller.signal);
          if (current(ticket)) { set({ members: get().members!.map(row => row.user_id === userId ? updated : row), busy: false, busyUserId: '' }); host.membersChanged(scope.workspaceId); }
        } catch (error) { if (current(ticket)) set({ busy: false, busyUserId: '', error: failure(error) }); }
        finally { finish(ticket); }
      },
      async remove(userId) {
        const state = get(), member = state.members?.find(row => row.user_id === userId);
        if (state.kind !== 'manage' || state.busy || state.loading || !member || !state.canEdit(member) || !valid()) return;
        const scope = get().scope!, ticket = begin(); set({ busy: true, busyUserId: userId, confirming: true, error: '' });
        try {
          const confirmed = await host.confirmRemove(member);
          if (!current(ticket)) return;
          set({ confirming: false });
          if (confirmed) {
            await removeSeatMember(requestFor(ticket), scope.workspaceId, userId, ticket.controller.signal);
            if (!current(ticket)) return;
            set({ members: get().members!.filter(row => row.user_id !== userId) }); host.membersChanged(scope.workspaceId); host.notify('Member removed');
          }
          set({ busy: false, busyUserId: '' });
        } catch (error) { if (current(ticket)) set({ busy: false, confirming: false, busyUserId: '', error: failure(error) }); }
        finally { finish(ticket); }
      },
    };
  });
}
