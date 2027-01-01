import { createStore } from 'zustand/vanilla';
import { parseInviteEmails } from './sharing-api';
import type { SharingCommands, SharingModel, ProjectMember, InviteLink, InviteRole, MemberRole, InviteResult } from './types';
export type SharingMenu = '' | 'permission' | 'settings';
interface SharingState {
  model: SharingModel | null; members: ProjectMember[]; links: InviteLink[]; results: InviteResult[];
  loading: boolean; loadError: string; error: string; status: string; busy: string;
  draft: string; role: InviteRole; menu: SharingMenu; removingId: string; accessExpanded: boolean;
  present(model: SharingModel): void; close(): void; load(): Promise<void>;
  edit(draft: string): void; selectRole(role: InviteRole): void; setMenu(menu: SharingMenu): void;
  showAccess(): void; requestRemove(id: string): void;
  invite(): Promise<void>; createLink(): Promise<void>; disableLinks(): Promise<void>;
  changeMember(id: string, role: MemberRole | null): Promise<void>; copy(url: string): Promise<void>;
}
const message = (error: unknown) => error instanceof Error ? error.message : 'The request failed. Try again.';
export function createSharingStore(commands: SharingCommands) {
  let generation = 0;
  const empty = { model: null, members: [], links: [], results: [], loading: false, loadError: '', error: '', status: '', busy: '', draft: '', role: 'editor' as const, menu: '' as const, removingId: '', accessExpanded: false };
  return createStore<SharingState>()((set, get) => ({
    ...empty,
    present(model) { generation++; set({ ...empty, model: { ...model } }); },
    close() { generation++; set({ ...empty }); },
    edit(draft) { if (!get().busy) set({ draft, error: '', status: '' }); },
    selectRole(role) { if (!get().busy) set({ role, menu: '', error: '', status: '' }); },
    setMenu(menu) { if (!get().busy) set({ menu }); },
    showAccess() { set({ accessExpanded: !get().accessExpanded }); },
    requestRemove(removingId) { if (!get().busy) set({ removingId, error: '', status: '' }); },
    async load() {
      const { model, loading, busy } = get(); if (!model || loading || busy) return;
      const version = generation; set({ loading: true, loadError: '' });
      try { const data = await commands.load({ ...model }); if (version === generation) set({ ...data, loading: false }); }
      catch (error) { if (version === generation) set({ loading: false, loadError: message(error) }); }
    },
    async invite() {
      const { model, draft, role, busy, loading } = get(); if (!model?.canManage || busy || loading) return;
      let emails: string[]; try { emails = parseInviteEmails(draft); } catch (error) { set({ error: message(error) }); return; }
      const version = generation; const failed: string[] = []; const results: InviteResult[] = get().results.filter(result => !emails.includes(result.email));
      set({ busy: 'invite', results: [...results], error: '', status: '', menu: '' });
      for (const email of emails) {
        if (version !== generation) return;
        try {
          const result = await commands.invite({ ...model }, email, role);
          if (version !== generation) return;
          results.push(result);
          if (result.member) set({ members: [...get().members.filter(row => row.user_id !== result.member!.user_id), result.member] });
        } catch (error) { if (version !== generation) return; failed.push(email); results.push({ email, kind: 'failed', message: message(error) }); }
        set({ results: [...results] });
      }
      set({ busy: '', draft: failed.join(', '), error: failed.length ? 'Some invitations failed. The remaining addresses are ready to retry.' : '', status: failed.length ? '' : 'Invitations processed.' });
    },
    async createLink() {
      const { model, role, busy, loading, loadError, links } = get();
      if (model?.kind !== 'workspace' || !model.canManage || busy || loading || loadError) return;
      const version = generation; const exists = links.some(link => link.role === role);
      set({ busy: 'link', error: '', status: '', menu: '' });
      try {
        if (exists && !await commands.confirmReset(role)) { if (version === generation) set({ busy: '' }); return; }
        if (version !== generation) return;
        // A successful POST invalidates the previous token, even when the
        // response is interrupted or malformed. Never keep offering that URL.
        set({ links: get().links.map(link => link.role === role ? { ...link, shareUrl: '' } : link) });
        const link = await commands.createLink({ ...model }, role);
        if (version === generation) set({ links: [...get().links.filter(item => item.role !== role), link], busy: '', status: link.shareUrl ? 'New invite link ready to copy.' : '', error: link.shareUrl ? '' : 'The link was created, but no valid share URL was returned. Check the server configuration.' });
      } catch (error) { if (version === generation) set({ busy: '', error: message(error) }); }
    },
    async disableLinks() {
      const { model, busy, loading, links } = get(); if (model?.kind !== 'workspace' || !model.canManage || busy || loading || !links.length) return;
      const version = generation; set({ busy: 'links', error: '', status: '', menu: '' });
      try { await commands.disableLinks({ ...model }); if (version === generation) set({ links: [], busy: '', status: 'Invite links turned off.' }); }
      catch (error) { if (version === generation) set({ busy: '', error: message(error) }); }
    },
    async changeMember(id, role) {
      const { model, busy, loading, members, removingId } = get();
      if (model?.kind !== 'project' || !model.canManage || busy || loading || !members.some(row => row.user_id === id) || (role === null && removingId !== id)) return;
      const version = generation; set({ busy: id, error: '', status: '' });
      try {
        await commands.changeMember({ ...model }, id, role);
        if (version === generation) set({ busy: '', removingId: '', members: role === null ? get().members.filter(row => row.user_id !== id) : get().members.map(row => row.user_id === id ? { ...row, role } : row), status: role === null ? 'Project membership removed. Workspace access, if any, is unchanged.' : 'Project role updated.' });
      } catch (error) { if (version === generation) set({ busy: '', error: message(error) }); }
    },
    async copy(url) {
      const { model, links, results, busy } = get(); if (!model || busy) return;
      // Only a current visible result/link or the captured project URL may be copied.
      if (!url || !(model.kind === 'project' && model.projectUrl === url) && !links.some(link => link.shareUrl === url) && !results.some(result => result.url === url)) return;
      const version = generation; set({ busy: 'copy', error: '', status: '' });
      try { await commands.copy(url); if (version === generation) set({ busy: '', status: 'Link copied.' }); }
      catch { if (version === generation) set({ busy: '', error: 'Could not copy the link. Try again.' }); }
    },
  }));
}
