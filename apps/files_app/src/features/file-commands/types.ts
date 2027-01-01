import type { FileOperationLease, FileOperationOptions } from '../file-metadata/operations';
export type FileCommand = 'duplicate' | 'trash' | 'restore' | 'purge' | 'bulk-trash' | 'bulk-restore' | 'bulk-purge' | 'bulk-move' | 'empty-trash';
export interface CommandFile { id: string; workspaceId: string; title: string; role: string; workspaceRole: string; projectId: string | null; trashed: boolean }
export interface CommandScope { identity: string; workspaceId: string; view: string; trash: boolean }
export interface CommandDocument { id: string; workspace_id: string; name: string; project_id: string | null; [key: string]: unknown }
export interface FileCommandResult { count: number; skipped: number; refresh: boolean; document?: CommandDocument }
export interface FileCommandOptions { projectId?: string | null; opener?: HTMLElement | null }
export interface FileCommandsHost {
  scope(): CommandScope; file(id: string): CommandFile | null; workspaceRole(id: string): string;
  projectWorkspace(id: string): string | null;
  request(url: string, init: RequestInit): Promise<Response>;
  reserve(ids: readonly string[], options: FileOperationOptions): FileOperationLease | null;
  invalidateReads(): void;
  confirm(action: FileCommand, files: CommandFile[], workspaceId: string, opener?: HTMLElement | null): Promise<boolean>;
  cancelConfirm(action: FileCommand): void;
  commit(action: FileCommand, files: CommandFile[], result: FileCommandResult, workspaceId: string, projectId?: string | null): void;
  limit(workspaceId: string, opener?: HTMLElement | null): void;
  restoreFocus(opener: HTMLElement | null | undefined, ids: readonly string[]): void;
  notify(message: string): void;
}
