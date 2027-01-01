import { createStore } from 'zustand/vanilla';
import type { FileCardModel } from '../documents/types';

export interface ProjectFolderModel {
  id: string; name: string; archived: boolean; busy?: boolean; countLabel: string;
  favorite: { isStarred: boolean; label: string };
  previews: readonly { id: string; title: string; thumb: string }[];
}
export interface TrashedProjectModel { id: string; name: string; dateLabel: string; busy: '' | 'restore' | 'purge'; error: string }
interface ProjectViewBase { workspaceId: string; loading: boolean }
export type ProjectsModel = ProjectViewBase & (
  { kind: 'list'; active: readonly ProjectFolderModel[]; archived: readonly ProjectFolderModel[]; showArchived: boolean; showUpgrade: boolean }
  | { kind: 'trash'; error: string; canManage: boolean; projects: readonly TrashedProjectModel[] }
  | { kind: 'detail'; id: string; name: string; cards: readonly FileCardModel[]; renameId: string }
);
export interface ProjectsCommands {
  open(id: string): void; star(id: string): void;
  menu(id: string, anchor: HTMLElement, point?: { x: number; y: number }): void;
  expandArchive(): void; upgrade(anchor: HTMLElement): void;
  retryTrash(): void; restore(id: string): void; purge(id: string, anchor: HTMLElement): void;

}
interface ProjectsState {
  model: ProjectsModel | null; commands: ProjectsCommands | null; archivedExpanded: boolean;
  present(model: ProjectsModel): void; connect(commands: ProjectsCommands): void; setArchivedExpanded(expanded: boolean): void;
}
export const createProjectsStore = () => createStore<ProjectsState>()((set, get) => ({
  model: null, commands: null, archivedExpanded: false,
  present: model => set({ model, archivedExpanded: get().model?.workspaceId === model.workspaceId && get().archivedExpanded }),
  connect: commands => set({ commands }), setArchivedExpanded: archivedExpanded => set({ archivedExpanded }),
}));
export const projectsStore = createProjectsStore();
