import type { WorkspaceProfile } from '../workspace-settings/types';
export type { WorkspaceProfile };
export type WorkspaceLifecycleKind = 'create' | 'leave';
export interface WorkspaceLifecycleScope { identity: string; workspaceId: string; route: string; name: string; role: string }
export interface WorkspaceLifecycleHost {
  request(url: string, init?: RequestInit): Promise<Response>;
  scope(): WorkspaceLifecycleScope;
  created(workspace: WorkspaceProfile): void;
  left(workspaceId: string): void;
  closed(reason: 'dismiss' | 'scope' | 'complete'): void;
  notify(message: string): void;
}
