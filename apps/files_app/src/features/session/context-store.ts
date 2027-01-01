import { createStore } from 'zustand/vanilla';
import { resolveInitialWorkspace } from './initial-workspace';
import type { SessionCapture, SessionSnapshot } from './types';
export interface Workspace { readonly id: string; readonly [key: string]: unknown }
export type WorkspaceActivation = 'bootstrap' | 'user' | 'create' | 'leave';
export interface ContextHost {
  session: { capture(): SessionCapture; isCurrent(ticket: SessionCapture): boolean; subscribe(listener: (snapshot: SessionSnapshot) => void): () => void };
  ensureAuth(): Promise<unknown>; redirect(): void; migrateAccount(): Promise<unknown>;
  hydratePreferences(): Promise<unknown>; preferences(): Record<string, unknown>; applyPreferences(prefs: Record<string, unknown>): void;
  ensureAssets(): Promise<unknown>; request(path: string, init?: RequestInit): Promise<Response>;
  captureProfile(): unknown; profile(me: Record<string, unknown>, ticket: unknown): void;
  backfill(me: Record<string, unknown>, ticket: SessionCapture): void;
  loadStars(userId: string): Promise<Set<string>>; loadProjectStars(userId: string): Promise<Set<string>>;
  publishStars(documents: Set<string>, projects: Set<string>): void;
  search(): string; consumeWorkspaceSearch(): void; saveWorkspace(id: string): void; persistWorkspace(id: string): Promise<boolean>;
  workspacesChanged(): void;
  activating(id: string, reason: WorkspaceActivation): boolean;
  loadDocuments(): Promise<unknown>; projects(): void; starredSidebar(): void; organizations(): void;
  notifications(): void; stopNotifications(): void; syncNotificationSources(): void;
  empty(reason: WorkspaceActivation): void; failed(error: unknown): void; retired(): void;
  warn(message: string, error: unknown): void;
}
interface ContextState {
  workspaces: readonly Workspace[]; workspaceId: string | null; userId: string | null; publicShare: boolean;
  loading: boolean; error: boolean; generation: number; activationRevision: number;
  bootstrap(): Promise<boolean>; activate(id: string | null, reason?: WorkspaceActivation): Promise<boolean>;
  replaceWorkspaces(rows: unknown): void; updateWorkspace(row: unknown): void; removeWorkspace(id: string): void;
  restore(values: { workspaces?: unknown; workspaceId?: string | null; userId?: string | null; publicShare?: boolean }): void;
  dispose(): void;
}
const record = (value: unknown): Record<string, unknown> | null => !!value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const frozenRows = (value: unknown): readonly Workspace[] => Object.freeze(Array.isArray(value) ? value.flatMap(item => {
  const row = record(item); return row && typeof row.id === 'string' && row.id ? [Object.freeze({ ...row, id: row.id })] : [];
}).filter((row, index, rows) => rows.findIndex(other => other.id === row.id) === index) : []);
export function createFilesContextStore(host: ContextHost) {
  let disposed = false, revision = 0, run: AbortController | null = null, unsubscribe = () => {};
  let session = host.session.capture(), searchConsumed = false;
  const store = createStore<ContextState>((set, get) => {
    const invalidate = () => { revision++; run?.abort(); run = null; };
    const valid = (ticket: SessionCapture, operation: number) => !disposed && operation === revision && host.session.isCurrent(ticket);
    const replaceWorkspaces = (rows: unknown) => { if (!disposed) { invalidate(); set({ workspaces: frozenRows(rows), loading: false }); } };
    async function activate(id: string | null, reason: WorkspaceActivation = 'user') {
      if (disposed) return false;
      const target = id || null;
      if (target && !get().workspaces.some(row => row.id === target)) return false;
      if (reason !== 'bootstrap') { invalidate(); set({ activationRevision: get().activationRevision + 1, loading: false, error: false }); }
      const ticket = host.session.capture(), operation = revision;
      set({ workspaceId: target });
      if (reason !== 'bootstrap') { searchConsumed = true; host.consumeWorkspaceSearch(); host.saveWorkspace(target || ''); }
      const load = host.activating(target || '', reason);
      if (!valid(ticket, operation)) return false;
      if (!target) { host.empty(reason); return true; }
      if (load) await host.loadDocuments();
      if (!valid(ticket, operation)) return false;
      host.projects(); if (reason !== 'bootstrap') host.notifications(); return true;
    }
    async function bootstrap() {
      invalidate(); if (disposed) return false;
      const operation = revision, ticket = host.session.capture(), controller = new AbortController(); run = controller;
      const profileTicket = host.captureProfile();
      const guard = () => { if (!valid(ticket, operation) || controller.signal.aborted) throw new Error('bootstrap replaced'); };
      const read = async (path: string) => { const response = await host.request(path, { signal: controller.signal }); guard(); if (!response.ok) throw new Error(`${path} ${response.status}`); const body: unknown = await response.json(); guard(); return body; };
      set({ loading: true, error: false, generation: operation });
      try {
        const auth = await host.ensureAuth(); guard(); if (!auth) { host.redirect(); set({ loading: false }); return false; }
        await host.migrateAccount(); guard();
        await host.hydratePreferences(); guard();
        const preferences = host.preferences(); host.applyPreferences(preferences); guard();
        await host.ensureAssets(); guard();
        const [profileValue, workspaceValue, flagsValue] = await Promise.all([
          read('/v1/me').catch(error => { guard(); host.warn('files_app: /v1/me failed', error); return null; }),
          read('/v1/workspaces'),
          read('/v1/me/feature-flags').catch(error => { guard(); host.warn('files_app: feature flags unavailable; public sharing remains off', error); return null; }),
        ]); guard();
        const profile = record(profileValue), workspaceResponse = record(workspaceValue), flags = record(record(flagsValue)?.flags);
        const userId = typeof profile?.id === 'string' ? profile.id : null;
        let documents = new Set<string>(), projects = new Set<string>();
        if (userId) {
          documents = await host.loadStars(userId); guard();
          projects = await host.loadProjectStars(userId); guard();
        }
        // Publish the completed identity and membership snapshot only after every
        // awaited read is fenced. A user activation invalidates this entire run.
        set({ userId, publicShare: flags?.public_share === true, workspaces: frozenRows(workspaceResponse?.workspaces) });
        if (profile) { host.backfill(profile, ticket); guard(); host.profile(profile, profileTicket); guard(); }
        host.publishStars(documents, projects); guard();
        host.workspacesChanged(); host.syncNotificationSources(); guard();
        const choice = resolveInitialWorkspace(searchConsumed ? '' : host.search(), get().workspaces.map(row => row.id), preferences.workspaceId);
        if (!searchConsumed) {
          // An explicit URL membership is one-shot only after validation. Bad or
          // duplicate hints are also stripped without authorizing a workspace.
          searchConsumed = true;
          if (choice.source === 'url' && choice.workspaceId) {
            const selected = choice.workspaceId;
            // Keep the authorized URL through a quick reload until its preference
            // PATCH is acknowledged. A later user activation retires this cleanup.
            void host.persistWorkspace(selected).then(saved => {
              if (saved && valid(ticket, operation) && get().workspaceId === selected) host.consumeWorkspaceSearch();
            }).catch(() => {});
          } else host.consumeWorkspaceSearch();
        }
        await activate(choice.workspaceId, 'bootstrap'); guard();
        host.starredSidebar(); host.notifications(); host.organizations();
        set({ loading: false, error: false }); return true;
      } catch (error) {
        if (!valid(ticket, operation) || controller.signal.aborted) return false;
        set({ loading: false, error: true }); host.failed(error); return false;
      } finally { if (run === controller) run = null; }
    }
    return { workspaces: Object.freeze([]), workspaceId: null, userId: null, publicShare: false, loading: false, error: false, generation: 0, activationRevision: 0,
      bootstrap, activate, replaceWorkspaces,
      updateWorkspace(value) { if (disposed) return; const row = record(value); if (!row || typeof row.id !== 'string' || !row.id) return; const rows = get().workspaces; replaceWorkspaces(rows.some(item => item.id === row.id) ? rows.map(item => item.id === row.id ? { ...item, ...row } : item) : [...rows, row]); },
      removeWorkspace(id) { if (disposed) return; replaceWorkspaces(get().workspaces.filter(row => row.id !== id)); },
      restore(values) { if (disposed) return; invalidate(); set({ loading: false, error: false, activationRevision: get().activationRevision + 1,
        ...(values.workspaces !== undefined ? { workspaces: frozenRows(values.workspaces) } : {}),
        ...(values.workspaceId !== undefined ? { workspaceId: values.workspaceId || null } : {}),
        ...(values.userId !== undefined ? { userId: values.userId || null } : {}),
        ...(values.publicShare !== undefined ? { publicShare: values.publicShare === true } : {}),
      }); },
      dispose() { if (disposed) return; disposed = true; invalidate(); unsubscribe(); host.stopNotifications(); },
    };
  });
  unsubscribe = host.session.subscribe(next => {
    if (next.epoch === session.epoch && next.identity === session.identity) return;
    session = next; revision++; run?.abort(); run = null; searchConsumed = false;
    store.setState({ workspaces: Object.freeze([]), workspaceId: null, userId: null, publicShare: false, loading: false, error: false, activationRevision: store.getState().activationRevision + 1 });
    host.consumeWorkspaceSearch();
    host.stopNotifications(); host.publishStars(new Set(), new Set()); host.retired();
  });
  return store;
}
