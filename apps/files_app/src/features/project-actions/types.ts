import type { FileOperationLease } from '../file-metadata/operations';
export interface ActionProject { id: string; workspace_id: string; name: string; archived: boolean; created_at?: string; updated_at?: string }
export interface MoveDocument { id: string; workspaceId: string; title: string; projectId: string | null; role: string }
export interface ProjectActionScope { workspaceId: string; identity: string; route: string; role: string; name: string }
export type ProjectActionKind = 'quota' | 'create' | 'move';
export interface ProjectActionsHost {
  reserveDocument(id: string, signal: AbortSignal, valid: () => boolean): FileOperationLease | null;
  invalidateFileReads(): void;
  request(url: string, init: RequestInit): Promise<Response>;
  scope(documentId?: string): ProjectActionScope;
  document(id: string): MoveDocument | null;
  created(project: ActionProject): void;
  moved(workspaceId: string, documentId: string, projectId: string | null): void;
  notify(message: string): void;
  closed(reason: 'dismiss' | 'scope' | 'complete'): void;
}
