import { createStore } from 'zustand/vanilla';

export interface ProjectSettingsModel {
  id: string; workspaceId: string; name: string; description: string;
  canEdit: boolean; canTrash: boolean;
}
export type ProjectSettingsPage = 'overview' | 'name' | 'description' | 'trash';
export type ProjectSettingsChange = { name: string } | { description: string | null };
export interface ProjectSettingsCommands {
  save(model: ProjectSettingsModel, change: ProjectSettingsChange, signal: AbortSignal): Promise<ProjectSettingsModel>;
  trash(model: ProjectSettingsModel, signal: AbortSignal): Promise<void>;
}
interface ProjectSettingsState {
  model: ProjectSettingsModel | null; page: ProjectSettingsPage; draft: string; busy: boolean; error: string;
  present(model: ProjectSettingsModel): void; sync(model: ProjectSettingsModel): void; close(): void; navigate(page: ProjectSettingsPage): void;
  edit(value: string): void; submit(commands: ProjectSettingsCommands): Promise<'saved' | 'trashed' | null>;
}
export function createProjectSettingsStore() {
  let generation = 0, controller: AbortController | null = null;
  function cancel() { generation++; const pending = controller; controller = null; pending?.abort(); }
  return createStore<ProjectSettingsState>()((set, get) => ({
    model: null, page: 'overview', draft: '', busy: false, error: '',
    present(model) { set({ model: { ...model }, page: 'overview', draft: '', busy: false, error: '' }); cancel(); },
    close() { set({ model: null, page: 'overview', draft: '', busy: false, error: '' }); cancel(); },
    sync(model) {
      const state = get();
      if (!state.model) return;
      if (state.model.id !== model.id || state.model.workspaceId !== model.workspaceId) { get().close(); return; }
      const denied = state.page === 'trash' ? !model.canTrash : state.page !== 'overview' && !model.canEdit;
      set({ model: { ...model }, ...(denied ? { busy: false, error: 'Your project permissions changed.' } : {}) });
      if (denied && controller) cancel();
    },
    navigate(page) {
      const { model, busy } = get();
      if (!model || busy || (page === 'trash' ? !model.canTrash : page !== 'overview' && !model.canEdit)) return;
      set({ page, error: '', draft: page === 'name' ? model.name : page === 'description' ? model.description : '' });
    },
    edit(draft) { if (!get().busy) set({ draft, error: '' }); },
    async submit(commands) {
      const { model, page, draft, busy } = get();
      if (!model || busy || page === 'overview') return null;
      if (page === 'trash' ? !model.canTrash : !model.canEdit) return null;
      const value = draft.trim();
      if (page === 'name' && !value) { set({ error: "Project name can't be empty" }); return null; }
      if ((page === 'name' && value === model.name) || (page === 'description' && value === model.description)) {
        set({ page: 'overview', draft: '', error: '' }); return 'saved';
      }
      const requestGeneration = generation;
      const pending = new AbortController(); controller = pending;
      set({ busy: true, error: '' });
      try {
        if (page === 'trash') {
          await commands.trash({ ...model }, pending.signal);
          if (requestGeneration !== generation) return null;
          set({ busy: false }); return 'trashed';
        }
        const updated = await commands.save({ ...model }, page === 'name' ? { name: value } : { description: value || null }, pending.signal);
        if (requestGeneration !== generation) return null;
        set({ model: { ...updated }, busy: false, page: 'overview', draft: '', error: '' }); return 'saved';
      } catch (error) {
        if (requestGeneration === generation) set({ busy: false, error: error instanceof Error ? error.message : 'Could not save changes. Try again.' });
        return null;
      } finally { if (controller === pending) controller = null; }
    },
  }));
}
export const projectSettingsStore = createProjectSettingsStore();
