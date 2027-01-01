export interface ProjectRecord {
  id: string; workspace_id: string; name: string; description: string | null;
  archived: boolean; archived_at: string | null; deleted_at: string | null;
  created_at?: string; updated_at?: string;
}
export interface ProjectTarget extends ProjectRecord { synthetic?: boolean }
export type ProjectChange = { name: string } | { description: string | null } | { archived: boolean };
export type ProjectCommand = 'star' | 'rename' | 'update' | 'archive' | 'trash' | 'restore' | 'purge';
export interface ProjectScope { workspaceId: string; identity: string; role: string }
export interface ProjectCommandStatus { busy: ProjectCommand | ''; error: string }
export interface ProjectReadTicket { scope: string; revision: number; resource: 'active' | 'trash'; sequence: number; cache: boolean }
export type ProjectCommandResult = { ok: true; project?: ProjectRecord } | { ok: false; error: string; cancelled: boolean };
export interface ProjectCommandsHost {
  scope(trash?: boolean): ProjectScope;
  scopeChanged?(): void;
  project(id: string, trash: boolean): ProjectTarget | null;
  starred(id: string): boolean;
  request(url: string, init: RequestInit): Promise<Response>;
  promptName(project: ProjectTarget): Promise<string | null>;
  confirm(project: ProjectTarget, purge: boolean, opener?: HTMLElement): Promise<boolean>;
  cancelDialog(): void;
  commit(action: ProjectCommand, project: ProjectTarget, updated?: ProjectRecord, starred?: boolean): void;
  changed(): void;
  notify(message: string): void;
}
