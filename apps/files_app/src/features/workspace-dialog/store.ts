import { createStore } from 'zustand/vanilla';
import type { SeatRole } from '../seat-dialogs/types';
import { fetchSeatMembers, removeSeatMember } from '../seat-dialogs/api';
import { renameWorkspace } from '../workspace-settings/api';
import { cancelPendingInvitation, changeWorkspaceMemberRole, fetchPendingInvitations, inviteWorkspaceMember, WorkspaceDialogAccessError } from './api';
import type { PendingInvitation, WorkspaceDialogHost, WorkspaceDialogScope, WorkspaceMember, WorkspaceRole } from './types';
type Resource = 'members' | 'invites';
interface WorkspaceDialogState {
  open: boolean; scope: WorkspaceDialogScope | null; members: WorkspaceMember[] | null; invites: PendingInvitation[] | null;
  loading: Record<Resource, boolean>; errors: Record<Resource, string>; busy: string; confirming: boolean; error: string; denied: boolean;
  renaming: boolean; name: string; email: string; inviteRole: SeatRole; inviteUrl: string; inviteMessage: string;
  present(): void; close(reason?: 'dismiss' | 'scope'): void; sync(): void; load(resource: Resource): Promise<void>;
  canManage(): boolean; canEdit(member: WorkspaceMember): boolean;
  beginRename(): void; cancelRename(): void; editName(value: string): void; editEmail(value: string): void; editInviteRole(value: SeatRole): void;
  rename(): Promise<void>; invite(): Promise<void>; copyInvite(): Promise<void>; cancelInvite(id: string): Promise<void>;
  changeRole(id: string, role: WorkspaceRole): Promise<void>; removeMember(id: string): Promise<void>;
}
export function createWorkspaceDialogStore(host: WorkspaceDialogHost) {
  let generation = 0, mutation: AbortController | null = null;
  const reads: Partial<Record<Resource, AbortController>> = {};
  const empty = () => ({ members: null, invites: null, loading: { members: false, invites: false }, errors: { members: '', invites: '' }, busy: '', confirming: false, error: '', denied: false,
    renaming: false, name: '', email: '', inviteRole: 'editor' as const, inviteUrl: '', inviteMessage: '' });
  return createStore<WorkspaceDialogState>()((set, get) => {
    function stopReads() { for (const key of ['members', 'invites'] as const) { reads[key]?.abort(); delete reads[key]; } }
    function stop() { generation++; mutation?.abort(); mutation = null; stopReads(); if (get().confirming) host.cancelConfirmation(); }
    function valid() {
      const s = get(), now = host.scope(); if (!s.open || !s.scope) return false;
      if (!now.workspaceId || !now.identity || ['workspaceId','identity','userId','route'].some(key => s.scope![key as keyof WorkspaceDialogScope] !== now[key as keyof WorkspaceDialogScope])) { get().close('scope'); return false; }
      return true;
    }
    function permitted() {
      if (!valid()) return false; get().sync();
      if (get().canManage()) return true;
      set({ error: 'Admin access is required.' }); return false;
    }
    function member(id: string) { return get().members?.find(row => row.user_id === id); }
    async function write(key: string, action: (request: WorkspaceDialogHost['request'], signal: AbortSignal, current: () => boolean) => Promise<void>) {
      if (get().busy || !permitted()) return;
      stopReads(); const controller = new AbortController(), ticket = generation; mutation = controller;
      set({ busy: key, error: '', loading: { members: false, invites: false } });
      const current = () => {
        if (ticket !== generation || mutation !== controller || controller.signal.aborted || !valid()) return false;
        get().sync(); return ticket === generation && mutation === controller && get().canManage();
      };
      const request: WorkspaceDialogHost['request'] = (url, init) => {
        if (!current()) throw new DOMException('Dialog changed', 'AbortError');
        return host.request(url, init).then(response => { if (response.status === 403) throw new WorkspaceDialogAccessError('You no longer have permission to make this change.'); return response; });
      };
      try { await action(request, controller.signal, current); }
      catch (error) {
        if (current()) set({ error: error instanceof Error ? error.message : 'Something went wrong. Try again.', ...(error instanceof WorkspaceDialogAccessError ? { denied: true, invites: null, inviteUrl: '', inviteMessage: '' } : {}) });
      } finally {
        if (mutation === controller) { mutation = null; controller.abort(); set({ busy: '', confirming: false }); }
      }
    }
    return {
      open: false, scope: null, ...empty(),
      present() { stop(); const scope = host.scope(); set({ ...empty(), open: true, scope, error: !scope.workspaceId || !scope.identity ? 'Sign in and select a workspace.' : '' }); },
      close(reason = 'dismiss') { if (!get().open) return; stop(); set({ ...empty(), open: false, scope: null }); host.closed(reason); },
      sync() {
        if (!valid()) return;
        const now = host.scope(), before = get().scope!;
        if (now.role !== before.role) {
          stop(); set({ scope: now, busy: '', confirming: false, loading: { members: false, invites: false }, denied: false, invites: null, inviteUrl: '', inviteMessage: '', error: '' });
        } else if (now.name !== before.name || now.plan !== before.plan) set({ scope: now });
      },
      canManage() { return !!get().scope?.identity && !!get().scope?.workspaceId && !get().denied && ['owner','admin'].includes(get().scope!.role); },
      canEdit(row) { return get().canManage() && row.user_id !== get().scope?.userId && (row.role !== 'owner' || get().scope?.role === 'owner'); },
      async load(resource) {
        const s = get(); if (s.loading[resource] || s.busy || !valid()) return;
        get().sync(); if (resource === 'invites' && !get().canManage()) return;
        const controller = new AbortController(), ticket = generation, id = get().scope!.workspaceId; reads[resource] = controller;
        set({ loading: { ...get().loading, [resource]: true }, errors: { ...get().errors, [resource]: '' } });
        const current = () => ticket === generation && reads[resource] === controller && !controller.signal.aborted && valid();
        try {
          const request: WorkspaceDialogHost['request'] = (url, init) => { if (!current()) throw new DOMException('Dialog changed', 'AbortError'); get().sync(); if (!current()) throw new DOMException('Dialog changed', 'AbortError'); return host.request(url, init); };
          const rows = resource === 'members' ? await fetchSeatMembers(request, id, controller.signal) : await fetchPendingInvitations(request, id, controller.signal);
          if (current()) { get().sync(); if (current()) set(resource === 'members' ? { members: rows as WorkspaceMember[] } : { invites: rows as PendingInvitation[] }); }
        } catch (error) { if (current()) set({ [resource]: null, errors: { ...get().errors, [resource]: error instanceof Error ? error.message : 'Could not load data.' } }); }
        finally { if (reads[resource] === controller) { delete reads[resource]; controller.abort(); set({ loading: { ...get().loading, [resource]: false } }); } }
      },
      beginRename() { if (!get().busy && permitted()) set({ renaming: true, name: get().scope!.name, error: '' }); },
      cancelRename() { if (!get().busy) set({ renaming: false, name: '', error: '' }); },
      editName(name) { if (!get().busy) set({ name, error: '' }); },
      editEmail(email) { if (!get().busy) set({ email, error: '' }); },
      editInviteRole(inviteRole) { if (!get().busy && ['viewer','editor','admin'].includes(inviteRole)) set({ inviteRole, error: '' }); },
      async rename() {
        if (!get().renaming) return;
        await write('rename', async (request, signal, current) => {
          const profile = await renameWorkspace(request, get().scope!.workspaceId, get().name, signal);
          if (current()) { set({ renaming: false, name: '' }); host.profileChanged(profile); host.notify('Workspace renamed'); }
        });
      },
      async invite() {
        const ticket = generation; let confirmed = false;
        await write('invite', async (request, signal, current) => {
          const s = get(), result = await inviteWorkspaceMember(request, s.scope!.workspaceId, s.email, s.inviteRole, host.origin, signal);
          if (!current()) return;
          confirmed = true;
          if (result.kind === 'member') {
            set({ members: get().members ? [result.member, ...get().members!.filter(row => row.user_id !== result.member.user_id)] : null, email: '', inviteUrl: '', inviteMessage: `${result.member.email} was added to the workspace.` });
          } else {
            set({ invites: get().invites ? [result.invitation, ...get().invites!.filter(row => row.id !== result.invitation.id)] : null, email: '', inviteUrl: result.url, inviteMessage: result.url ? `Invitation created for ${result.invitation.email}. Copy the link to share it.` : `Invitation created for ${result.invitation.email}. A shareable link was not returned.` });
          }
          host.membersChanged(s.scope!.workspaceId);
        });
        if (confirmed && ticket === generation && valid()) await Promise.all((['members', 'invites'] as const).filter(resource => get()[resource] === null).map(resource => get().load(resource)));
      },
      async copyInvite() {
        const url = get().inviteUrl; if (!url || !permitted()) return;
        const ticket = generation;
        try { await host.copy(url); if (ticket === generation && valid()) host.notify('Invite link copied'); }
        catch { if (ticket === generation && valid()) set({ error: 'Could not copy the invite link. Try again.' }); }
      },
      async cancelInvite(id) {
        if (!get().invites?.some(row => row.id === id)) return;
        await write(`cancel:${id}`, async (request, signal, current) => {
          await cancelPendingInvitation(request, get().scope!.workspaceId, id, signal);
          if (current()) { set({ invites: get().invites!.filter(row => row.id !== id), inviteUrl: '', inviteMessage: '' }); host.notify('Invitation cancelled'); }
        });
      },
      async changeRole(id, role) {
        const target = member(id); if (!target || !get().canEdit(target) || target.role === role || (role === 'owner' && get().scope?.role !== 'owner')) return;
        await write(`role:${id}`, async (request, signal, current) => {
          if (!get().canEdit(target)) return;
          const updated = await changeWorkspaceMemberRole(request, get().scope!.workspaceId, id, role, signal);
          if (current()) { set({ members: get().members!.map(row => row.user_id === id ? updated : row) }); host.membersChanged(get().scope!.workspaceId); host.notify('Role updated'); }
        });
      },
      async removeMember(id) {
        const target = member(id); if (!target || !get().canEdit(target)) return;
        await write(`remove:${id}`, async (request, signal, current) => {
          set({ confirming: true }); const confirmed = await host.confirmRemove(target);
          if (!current()) return; set({ confirming: false });
          const latest = member(id); if (!confirmed || !latest || !get().canEdit(latest)) return;
          await removeSeatMember(request, get().scope!.workspaceId, id, signal);
          if (current()) { set({ members: get().members!.filter(row => row.user_id !== id) }); host.membersChanged(get().scope!.workspaceId); host.notify('Member removed'); }
        });
      },
    };
  });
}
