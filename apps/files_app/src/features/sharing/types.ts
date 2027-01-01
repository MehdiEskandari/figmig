export type InviteRole = 'viewer' | 'editor';
export type MemberRole = InviteRole | 'admin';
export type SharingModel = { workspaceId: string; workspaceName: string; canManage: boolean } & (
  { kind: 'workspace' } | { kind: 'project'; projectId: string; projectUrl: string }
);
export interface ProjectMember { user_id: string; email: string; display_name: string; role: MemberRole }
export interface InviteLink { id: string; role: InviteRole; enabled: boolean; shareUrl: string }
export interface InviteResult { email: string; kind: 'member' | 'pending' | 'failed'; message: string; url?: string; member?: ProjectMember }
export interface SharingApi {
  load(model: SharingModel): Promise<{ members: ProjectMember[]; links: InviteLink[] }>;
  invite(model: SharingModel, email: string, role: InviteRole): Promise<InviteResult>;
  createLink(model: SharingModel, role: InviteRole): Promise<InviteLink>;
  disableLinks(model: SharingModel): Promise<void>;
  changeMember(model: SharingModel, id: string, role: MemberRole | null): Promise<void>;
}
export interface SharingCommands extends SharingApi {
  copy(url: string): Promise<void>;
  confirmReset(role: InviteRole): Promise<boolean>;
}
