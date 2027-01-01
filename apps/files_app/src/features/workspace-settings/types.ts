import type { AdminReadHost } from '../admin/types';
import type { WorkspaceOverview } from '../admin/workspace-overview';
export type WorkspacePlan = 'free' | 'starter' | 'professional' | 'team' | 'enterprise';
export interface WorkspaceProfile { id: string; name: string; plan: string; logo_url: string | null; your_role?: string }
export interface WorkspaceSettingsHost extends AdminReadHost {
  workspace(): WorkspaceProfile;
  route(): string;
  changed(profile: WorkspaceProfile): void;
  notify(message: string): void;
  download(payload: WorkspaceExport, filename: string): void;
}
export interface WorkspaceExport extends Record<string, unknown> {
  schema_version: number; exported_at: string; workspace: Record<string, unknown> & { id: string; name: string };
  members: unknown[]; projects: unknown[]; documents: unknown[];
}
export interface WorkspaceSettingsCommands {
  upgrade(trigger: HTMLButtonElement): void;
  addSeats(trigger: HTMLButtonElement, overview: WorkspaceOverview): void;
  portal(): void;
  logo(): void;
}
