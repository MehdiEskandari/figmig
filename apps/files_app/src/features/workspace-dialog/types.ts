import type { SeatMember, SeatRole } from '../seat-dialogs/types';
import type { WorkspaceProfile } from '../workspace-settings/types';
export type WorkspaceMember = SeatMember;
export type WorkspaceRole = SeatRole | 'owner';
export interface PendingInvitation { id: string; email: string; role: WorkspaceRole; expiresAt: string }
export type InvitationResult = { kind: 'member'; member: WorkspaceMember } | { kind: 'pending'; invitation: PendingInvitation; url: string };
export interface WorkspaceDialogScope { workspaceId: string; identity: string; userId: string; route: string; role: string; name: string; plan: string }
export interface WorkspaceDialogHost {
  request(url: string, init: RequestInit): Promise<Response>;
  scope(): WorkspaceDialogScope;
  origin: string;
  profileChanged(profile: WorkspaceProfile): void;
  membersChanged(workspaceId: string): void;
  confirmRemove(member: WorkspaceMember): Promise<boolean>;
  cancelConfirmation(): void;
  copy(url: string): Promise<void>;
  notify(message: string): void;
  closed(reason: 'dismiss' | 'scope'): void;
}
