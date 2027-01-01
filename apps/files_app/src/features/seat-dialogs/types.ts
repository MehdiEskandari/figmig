export type SeatDialogKind = 'add' | 'manage' | 'request';
export type SeatPlan = 'professional' | 'team' | 'enterprise';
export type SeatRole = 'viewer' | 'editor' | 'admin';
export type RequestedRole = Exclude<SeatRole, 'viewer'>;
export type SeatRequestSource = 'dashboard' | 'create-file' | 'edit-access' | 'share';
export interface SeatMember { workspace_id: string; user_id: string; role: SeatRole | 'owner'; display_name: string; email: string }
export interface SeatScope { workspaceId: string; identity: string; userId: string }
export interface SeatOverview { seats?: { assigned?: number; total?: number } }
export interface SeatDialogHost {
  request(url: string, init: RequestInit): Promise<Response>;
  scope(): SeatScope;
  origin: string;
  checkout(url: string): void;
  membersChanged(workspaceId: string): void;
  requestSent(workspaceId: string): void;
  confirmRemove(member: SeatMember): Promise<boolean>;
  notify(message: string): void;
  closed(): void;
}
