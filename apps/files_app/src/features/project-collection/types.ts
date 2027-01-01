import type { ProjectReadTicket, ProjectRecord } from '../project-commands/types';
export interface ProjectCollectionRecord extends ProjectRecord {
  document_count?: number;
  preview_documents?: { id: string; title: string; thumbnail_url: string }[];
}
export interface ProjectCollectionScope { identity: string; userId: string; workspaceId: string; trashActive: boolean }
export interface ProjectCollectionHost {
  scope(): ProjectCollectionScope;
  request(url: string, init: RequestInit): Promise<Response>;
  captureRead(kind: 'active' | 'trash'): ProjectReadTicket;
  acceptsRead(ticket: ProjectReadTicket): boolean;
  shouldRefreshRead(ticket: ProjectReadTicket): boolean;
  readCache(workspace: string, userId: string, archived: boolean): Promise<unknown>;
  writeCache(workspace: string, userId: string, archived: boolean, projects: readonly ProjectCollectionRecord[], current: () => boolean): Promise<void>;
  trashFixture(): readonly ProjectCollectionRecord[] | null;
  clearTrashFeedback(): void;
  changed(): void;
  resetUi(): void;
}
