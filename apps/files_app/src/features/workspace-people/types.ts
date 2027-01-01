import type { AdminReadHost } from '../admin/types';
import type { WorkspaceProfile } from '../workspace-settings/types';
export type MemberRole = 'viewer' | 'editor' | 'admin';
export interface WorkspacePerson { id: string; name: string; email: string; role: MemberRole | 'owner'; seat: 'view' | 'full' | null; cycle: 'monthly' | 'annual' | null; seen: string | null }
export interface WorkspaceGroup { id: string; name: string; description: string; count: number; createdAt: string }
export interface GroupRoster { group: WorkspaceGroup; members: { id: string; name: string; email: string }[] }
export interface PeopleContext { id: string; name: string; role: string; userId: string }
export type PeopleTab = 'people' | 'groups';
export interface PeopleFilter { query: string; seat: '' | 'view' | 'full'; role: '' | MemberRole | 'owner'; activity: '' | 'online' | '7' | '30' }
export type PeopleSortKey = 'name' | 'seat' | 'cycle' | 'activity';
export interface PeopleHost extends AdminReadHost {
  workspace(): PeopleContext;
  notify(message: string): void;
  membersChanged(id: string): void;
  profileChanged(profile: WorkspaceProfile): void;
  confirm(title: string, message: string, label: string): Promise<boolean>;
  cancelConfirmation(): void;
  modalChanged(): void;
}
export interface PeopleCommands { invite(trigger: HTMLElement): void; manage(trigger: HTMLElement): void }
