import { createStore } from 'zustand/vanilla';
import { canMoveIntoWorkspace, sameSharingScope, sharingAudience, validSharingEmail, visibleSharingProjects } from './policy';
import type { SharingAudience, SharingContext, SharingEditRequest, SharingEngine, SharingMember, SharingOpenOptions, SharingOperation, SharingProject, SharingRole, SharingSnapshot, SharingToken, SharingView } from './types';

type Slot = 'members' | 'requests' | 'public' | 'projects' | 'acl' | 'decision' | 'settings' | 'move' | 'copy' | 'delete';
interface Focus { readonly sequence: number; readonly target: 'main' | 'settings' | 'embed' | 'move' | 'shell' | 'copy' | 'return'; readonly origin: Element | null; readonly session: number }
export interface SharingState {
  context: SharingContext | null; snapshot: SharingSnapshot | null; open: boolean; view: SharingView;
  draft: string; toast: string; copyConfirmed: boolean;
  members: readonly SharingMember[]; membersLoading: boolean; aclBusy: boolean;
  requests: readonly SharingEditRequest[]; requestsLoading: boolean; decisionId: string;
  publicLoaded: boolean; publicEnabled: boolean; tokens: readonly SharingToken[]; publicLoading: boolean; publicBusy: boolean;
  audience: SharingAudience; role: SharingRole; initialAudience: SharingAudience; initialRole: SharingRole;
  projects: readonly SharingProject[]; projectsLoading: boolean; workspaceRole: string; moveQuery: string; moveTab: 'suggested' | 'starred' | 'all'; projectId: string; moveBusy: boolean; moveError: string;
  commentId: string; deleteBusy: boolean; focus: Focus | null;
  connect(engine: SharingEngine): void; disconnect(): void; publish(): void; isOpen(): boolean; pendingRequestCount(): number;
  show(options?: SharingOpenOptions): boolean; close(restoreFocus?: boolean): void; showMain(): void; showEmbed(): void; showSettings(): void; showMove(): void;
  setDraft(value: string): void; invite(): Promise<boolean>; updateMember(id: string, role: SharingRole | null): Promise<boolean>;
  refreshMembers(): Promise<void>; refreshRequests(): Promise<void>; refreshPublic(): Promise<void>; decide(id: string, action: 'approve' | 'deny'): Promise<boolean>;
  setAudience(value: SharingAudience): void; setRole(value: SharingRole): void; saveSettings(): Promise<boolean>;
  setMoveQuery(value: string): void; setMoveTab(value: 'suggested' | 'starred' | 'all'): void; selectProject(id: string): void; refreshProjects(): Promise<void>; submitMove(): Promise<boolean>;
  copy(kind: 'main' | 'dev' | 'prototype' | 'embed'): Promise<boolean>; confirmDelete(): Promise<boolean>; moveFromComment(): void; hint(action: 'community' | 'prototype'): void;
  canApplyFocus(sequence: number): boolean; consumeFocus(sequence: number): void; restoreFocus(sequence: number): void;
}
const initial = () => ({ context: null, snapshot: null, open: false, view: 'main' as SharingView, draft: '', toast: '', copyConfirmed: false, members: [], membersLoading: false, aclBusy: false, requests: [], requestsLoading: false, decisionId: '', publicLoaded: false, publicEnabled: false, tokens: [], publicLoading: false, publicBusy: false, audience: 'invited' as const, role: 'viewer' as const, initialAudience: 'invited' as const, initialRole: 'viewer' as const, projects: [], projectsLoading: false, workspaceRole: '', moveQuery: '', moveTab: 'suggested' as const, projectId: '', moveBusy: false, moveError: '', commentId: '', deleteBusy: false, focus: null });
export function createSharingStore({ schedule = (fn: () => void, ms: number) => setTimeout(fn, ms), cancel = (id: ReturnType<typeof setTimeout>) => clearTimeout(id), focusEnvironment = () => ({ activeElement: typeof document === 'undefined' ? null : document.activeElement, body: typeof document === 'undefined' ? null : document.body }) } = {}) {
  let engine: SharingEngine | null = null, session = 0, epoch = 0, sequence = 0, returnFocus: HTMLElement | null = null, retiring = false;
  const operations = new Map<Slot, { controller: AbortController; sequence: number }>();
  let toastTimer: ReturnType<typeof setTimeout> | null = null, copyTimer: ReturnType<typeof setTimeout> | null = null;
  return createStore<SharingState>()((set, get) => {
    const clearTimers = () => { if (toastTimer !== null) cancel(toastTimer); if (copyTimer !== null) cancel(copyTimer); toastTimer = copyTimer = null; };
    const abort = (slot: Slot) => { operations.get(slot)?.controller.abort(); operations.delete(slot); };
    const abortUi = () => { for (const slot of operations.keys()) if (slot !== 'requests') abort(slot); };
    function retire() {
      if (retiring) return;
      const hadContext = !!get().context || get().requests.length > 0;
      retiring = true;
      try { epoch++; session++; for (const slot of operations.keys()) abort(slot); clearTimers(); returnFocus = null; set(initial()); if (hadContext) engine?.requestsChanged(0); }
      finally { retiring = false; }
    }
    function current() {
      if (!engine || retiring) return null; const context = engine.context();
      if (!context.available) { if (get().context) retire(); return null; }
      if (get().context && !sameSharingScope(get().context, context)) retire();
      const previous = get().context;
      if (!previous || Object.keys(context).some(key => previous[key as keyof SharingContext] !== context[key as keyof SharingContext])) set({ context: Object.freeze({ ...context }) });
      return context;
    }
    function focus(target: Focus['target'], origin = focusEnvironment().activeElement) { set({ focus: { sequence: ++sequence, target, origin, session } }); }
    function leaveView() { for (const slot of ['settings', 'projects', 'move', 'copy', 'delete'] as const) abort(slot); if (copyTimer !== null) cancel(copyTimer); copyTimer = null; set({ publicBusy: false, projectsLoading: false, moveBusy: false, deleteBusy: false, copyConfirmed: false, focus: null }); }
    function operation(slot: Slot, background = false): SharingOperation | null {
      const context = current(), owner = engine; if (!context || !owner || !background && !get().open) return null;
      abort(slot); const controller = new AbortController(), ticket = { controller, sequence: ++sequence }, capturedEpoch = epoch, capturedSession = session;
      operations.set(slot, ticket);
      const capturedContext = Object.freeze({ ...context });
      return { context: capturedContext, signal: controller.signal, isCurrent: () => {
        if (engine !== owner || epoch !== capturedEpoch || !background && (session !== capturedSession || !get().open) || operations.get(slot) !== ticket || controller.signal.aborted) return false;
        const live = owner.context(); return live.available && sameSharingScope(capturedContext, live);
      } };
    }
    function notify(message: string) { if (toastTimer !== null) cancel(toastTimer); const ticket = session; set({ toast: message }); toastTimer = schedule(() => { if (current() && session === ticket) set({ toast: '' }); }, 2500); }
    const message = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;
    async function load(slot: 'members' | 'requests' | 'public', background = false) {
      const context = current(); if (!context || !context.documentId) return;
      if (slot !== 'public' && !context.canReview) return;
      const op = operation(slot, background), owner = engine; if (!op || !owner) return;
      if (slot === 'members') set({ membersLoading: true }); else if (slot === 'requests') set({ requestsLoading: true }); else set({ publicLoading: true });
      try {
        if (slot === 'members') { const rows = await owner.loadMembers(op); if (op.isCurrent()) set({ members: Object.freeze(rows.map(row => Object.freeze({ ...row }))) }); }
        else if (slot === 'requests') { const rows = await owner.loadRequests(op); if (op.isCurrent()) { set({ requests: Object.freeze(rows.map(row => Object.freeze({ ...row }))) }); owner.requestsChanged(rows.filter(row => row.status === 'pending').length); } }
        else { const value = await owner.loadPublic(op); if (op.isCurrent()) set({ publicEnabled: value.enabled, publicLoaded: true, tokens: Object.freeze(value.tokens.map(row => Object.freeze({ ...row }))) }); }
      } catch { if (op.isCurrent()) { if (slot === 'members') set({ members: [] }); else if (slot === 'requests') { set({ requests: [] }); owner.requestsChanged(0); } else set({ publicLoaded: true, publicEnabled: false, tokens: [] }); } }
      finally { if (op.isCurrent()) { if (slot === 'members') set({ membersLoading: false }); else if (slot === 'requests') set({ requestsLoading: false }); else set({ publicLoading: false }); } }
    }
    return {
      ...initial(),
      connect(next) { retire(); engine = next; current(); }, disconnect() { retire(); engine = null; },
      publish() { if (current() && get().open && engine) set({ snapshot: engine.snapshot() }); },
      isOpen() { current(); return get().open; },
      pendingRequestCount() { return current()?.canReview ? get().requests.filter(row => row.status === 'pending').length : 0; },
      show(options = {}) {
        if (!current() || !engine) return false; engine.beforeOpen(); if (!current()) return false;
        abortUi(); clearTimers(); session++; returnFocus = options.returnFocus || null;
        set({ open: true, view: options.view || 'main', snapshot: engine.snapshot(), toast: '', copyConfirmed: false, commentId: options.commentId || '', aclBusy: false, decisionId: '', publicBusy: false, moveBusy: false, deleteBusy: false });
        focus(options.view === 'comment-delete' || options.view === 'comment-prompt' ? 'shell' : 'main');
        if (options.view !== 'comment-delete') { void get().refreshMembers(); void get().refreshPublic(); void get().refreshRequests(); }
        return true;
      },
      close(restore = false) { if (!get().open) return; abortUi(); clearTimers(); session++; set({ open: false, view: 'main', copyConfirmed: false, toast: '', moveQuery: '', projectId: '', moveError: '', commentId: '', focus: null, membersLoading: false, publicLoading: false, projectsLoading: false, aclBusy: false, decisionId: '', publicBusy: false, moveBusy: false, deleteBusy: false }); if (restore) focus('return'); },
      showMain() { if (!current() || !get().open) return; leaveView(); set({ view: 'main' }); focus('main'); },
      showEmbed() { if (!get().isOpen() && !get().show()) return; leaveView(); set({ view: 'embed', snapshot: engine!.snapshot() }); focus('embed'); },
      showSettings() { const context = current(); if (!context?.canManagePublic || !get().open || !get().publicEnabled || get().publicLoading) return; leaveView(); const value = sharingAudience(get().tokens); set({ view: 'settings', ...value, initialAudience: value.audience, initialRole: value.role }); focus('settings'); },
      showMove() { const context = current(); if (!context?.documentId || !context.workspaceId) { engine?.hint('Move file is only available for saved workspace documents.'); return; } if (!get().open && !get().show()) return; leaveView(); set({ view: 'move', moveQuery: '', moveTab: 'suggested', projectId: '', moveError: '', workspaceRole: '', projects: [] }); focus('move'); void get().refreshProjects(); },
      setDraft(value) { if (current()?.canInvite && !get().aclBusy) set({ draft: value }); },
      refreshMembers: () => load('members'), refreshRequests: () => load('requests', true), refreshPublic: () => load('public'),
      async invite() {
        const context = current(); if (!context?.canInvite || !context.documentId || get().aclBusy) return false; const email = get().draft.trim();
        if (!validSharingEmail(email)) { notify("That doesn't look like a valid email"); return false; }
        const op = operation('acl'), owner = engine; if (!op || !owner) return false; abort('members'); set({ aclBusy: true, membersLoading: false });
        try { const label = await owner.invite(email, op); if (!op.isCurrent()) return false; set({ draft: '' }); notify(`Invited ${label || email}`); await get().refreshMembers(); return true; }
        catch (error) { if (op.isCurrent()) notify(message(error, 'Invite failed')); return false; }
        finally { if (op.isCurrent()) set({ aclBusy: false }); }
      },
      async updateMember(id, role) {
        if (!current()?.canInvite || get().aclBusy || !get().members.some(row => row.id === id) || role !== null && !['viewer', 'editor'].includes(role)) return false;
        const op = operation('acl'), owner = engine; if (!op || !owner) return false; abort('members'); const before = get().members;
        set({ aclBusy: true, membersLoading: false, members: role === null ? before.filter(row => row.id !== id) : before.map(row => row.id === id ? { ...row, role } : row) });
        try { await owner.updateMember(id, role, op); if (!op.isCurrent()) return false; notify(role === null ? 'Access removed' : 'Role updated'); return true; }
        catch { if (op.isCurrent()) { set({ members: before }); notify(role === null ? 'Remove failed' : 'Role change failed'); } return false; }
        finally { if (op.isCurrent()) set({ aclBusy: false }); }
      },
      async decide(id, action) {
        if (!current()?.canReview || get().decisionId || !get().requests.some(row => row.id === id && row.status === 'pending')) return false;
        const op = operation('decision'), owner = engine; if (!op || !owner) return false; set({ decisionId: id }); abort('requests'); set({ requestsLoading: false });
        try { await owner.decideRequest(id, action, op); if (!op.isCurrent()) return false; const rows = get().requests.filter(row => row.id !== id); set({ requests: rows }); owner.requestsChanged(rows.filter(row => row.status === 'pending').length); notify(action === 'approve' ? 'Edit access approved' : 'Edit access request denied'); if (action === 'approve') void get().refreshMembers(); return true; }
        catch { if (op.isCurrent()) notify('Could not update the edit request'); return false; }
        finally { if (op.isCurrent()) { set({ decisionId: '' }); void get().refreshRequests(); } }
      },
      setAudience(value) { if (!get().publicBusy && (value === 'invited' || value === 'anyone')) set({ audience: value }); },
      setRole(value) { if (!get().publicBusy && value === 'viewer') set({ role: value }); },
      async saveSettings() {
        const state = get(); if (!current()?.canManagePublic || !state.publicEnabled || state.publicBusy || state.view !== 'settings' || state.audience === state.initialAudience && state.role === state.initialRole) return false;
        const op = operation('settings'), owner = engine; if (!op || !owner) return false; abort('public'); set({ publicBusy: true, publicLoading: false });
        try { await owner.savePublic(state.audience, state.role, state.tokens, op); if (!op.isCurrent()) return false; await get().refreshPublic(); if (!op.isCurrent()) return false; set({ initialAudience: state.audience, initialRole: state.role }); get().showMain(); notify('Sharing settings updated'); return true; }
        catch { if (op.isCurrent()) { await get().refreshPublic(); if (op.isCurrent()) notify('Could not update sharing settings'); } return false; }
        finally { if (op.isCurrent()) set({ publicBusy: false }); }
      },
      setMoveQuery(value) { if (!get().moveBusy) { const rows = visibleSharingProjects(get().projects, get().context, value, get().moveTab); set({ moveQuery: value, moveError: '', projectId: rows.some(row => row.id === get().projectId) ? get().projectId : rows[0]?.id || '' }); } },
      setMoveTab(value) { if (!get().moveBusy && ['suggested', 'starred', 'all'].includes(value)) { set({ moveTab: value, projectId: '' }); focus('move'); } },
      selectProject(id) { if (!get().moveBusy && visibleSharingProjects(get().projects, get().context, get().moveQuery, get().moveTab).some(row => row.id === id)) set({ projectId: id, moveError: '' }); },
      async refreshProjects() {
        const op = operation('projects'), owner = engine; if (!op || !owner || get().view !== 'move') return; set({ projectsLoading: true, moveError: '' });
        try { const value = await owner.loadProjects(op); if (!op.isCurrent()) return; const allowed = canMoveIntoWorkspace(value.role), projects = allowed ? value.projects : []; const visible = visibleSharingProjects(projects, get().context, get().moveQuery, get().moveTab); set({ projects, workspaceRole: value.role, projectId: visible.some(row => row.id === get().projectId) ? get().projectId : visible[0]?.id || '', moveError: allowed ? '' : 'You need can edit access to move this file into a project.' }); }
        catch { if (op.isCurrent()) set({ projects: [], projectId: '', moveError: 'Projects could not be loaded. Try again.' }); }
        finally { if (op.isCurrent()) set({ projectsLoading: false }); }
      },
      async submitMove() {
        if (!current() || get().moveBusy || get().projectsLoading || get().moveError || !canMoveIntoWorkspace(get().workspaceRole)) return false;
        const project = visibleSharingProjects(get().projects, get().context, get().moveQuery, get().moveTab).find(row => row.id === get().projectId); if (!project) return false;
        const op = operation('move'), owner = engine; if (!op || !owner) return false; set({ moveBusy: true, moveError: '' });
        try { await owner.move(project, op); if (!op.isCurrent()) return false; get().publish(); set({ moveQuery: '', projectId: '' }); get().showMain(); notify(`Moved to ${project.name || 'project'}`); return true; }
        catch (error) { if (op.isCurrent()) set({ moveError: message(error, 'The file could not be moved. Try again.') }); return false; }
        finally { if (op.isCurrent()) set({ moveBusy: false }); }
      },
      async copy(kind) {
        if (!current() || !get().open || !engine) return false; const snapshot = engine.snapshot(), value = snapshot.links[kind];
        const op = operation('copy'), owner = engine, origin = focusEnvironment().activeElement; if (!op || !value) return false;
        const copied = await owner.copy(value, op).catch(() => false); if (!op.isCurrent()) return false;
        if (!copied) { owner.hint('Copy failed in this browser context.'); return false; }
        owner.hint({ main: 'Share link copied.', dev: 'Dev Mode link copied.', prototype: 'Prototype link copied.', embed: 'Embed code copied.' }[kind]);
        if (kind === 'main') { if (copyTimer !== null) cancel(copyTimer); set({ copyConfirmed: true }); if (op.context.prototype) focus('copy', origin); copyTimer = schedule(() => { if (op.isCurrent()) { set({ copyConfirmed: false }); if (op.context.prototype && get().view === 'main') focus('main', origin); } }, op.context.prototype ? 4000 : 1400); }
        if (kind === 'embed' && get().view === 'embed') focus('embed', origin); return true;
      },
      async confirmDelete() {
        if (!current() || get().view !== 'comment-delete' || !get().commentId || get().deleteBusy) return false;
        const op = operation('delete'), owner = engine, id = get().commentId; if (!op || !owner) return false; set({ deleteBusy: true });
        try { await owner.deleteComment(id, op); if (!op.isCurrent()) return false; get().close(); return true; }
        catch { if (op.isCurrent()) notify('The comment could not be deleted.'); return false; }
        finally { if (op.isCurrent()) set({ deleteBusy: false }); }
      },
      moveFromComment() { if (current() && get().view === 'comment-prompt') { engine?.markCommentPromptSeen(); get().showMove(); } },
      hint(action) { if (current()) engine?.hint(action === 'community' ? 'Publishing to Community is not available in this viewer yet.' : 'Prototype settings are not available in this viewer yet.'); },
      canApplyFocus(ticket) { if (!current() || get().focus?.sequence !== ticket || get().focus?.session !== session) return false; const { activeElement, body } = focusEnvironment(); return !activeElement || activeElement === body || activeElement === get().focus?.origin; },
      consumeFocus(ticket) { if (get().focus?.sequence === ticket) set({ focus: null }); },
      restoreFocus(ticket) { if (!get().canApplyFocus(ticket) || get().focus?.target !== 'return') { get().consumeFocus(ticket); return; } get().consumeFocus(ticket); if (get().context?.prototype) return; if (returnFocus?.isConnected && !returnFocus.closest('[hidden],[inert]')) returnFocus.focus({ preventScroll: true }); else engine?.focusTrigger(); },
    };
  });
}
export const sharingStore = createSharingStore();
