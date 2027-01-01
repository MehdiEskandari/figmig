export type SharingView = 'main' | 'settings' | 'embed' | 'move' | 'comment-prompt' | 'comment-delete';
export type SharingRole = 'viewer' | 'editor';
export type SharingAudience = 'invited' | 'anyone';
export interface SharingContext {
  readonly scopeKey: string; readonly pageId: string; readonly permissionKey: string;
  readonly available: boolean; readonly prototype: boolean;
  readonly documentId: string; readonly workspaceId: string; readonly projectId: string;
  readonly canInvite: boolean; readonly canReview: boolean;
  /** Role/access eligibility only; the separately fetched feature flag belongs to the store. */
  readonly canManagePublic: boolean;
}
export interface SharingSnapshot {
  readonly fileName: string; readonly identity: { readonly name: string; readonly avatar: string; readonly userId: string; readonly prototypeName: string };
  readonly role: string; readonly links: { readonly main: string; readonly dev: string; readonly prototype: string; readonly embed: string };
}
export interface SharingMember { readonly id: string; readonly name: string; readonly email: string; readonly role: string }
export interface SharingEditRequest { readonly id: string; readonly name: string; readonly email: string; readonly avatar: string; readonly status: string }
export interface SharingToken { readonly id: string; readonly role: SharingRole; readonly revoked: boolean }
export interface SharingPublic { readonly enabled: boolean; readonly tokens: readonly SharingToken[] }
export interface SharingProject { readonly id: string; readonly name: string; readonly parent: string; readonly starred: boolean; readonly drafts: boolean }
export interface SharingProjects { readonly role: string; readonly projects: readonly SharingProject[] }
export interface SharingOperation { readonly context: SharingContext; readonly signal: AbortSignal; isCurrent(): boolean }
export interface SharingEngine {
  context(): SharingContext; snapshot(): SharingSnapshot;
  beforeOpen(): void;
  loadMembers(operation: SharingOperation): Promise<readonly SharingMember[]>;
  loadRequests(operation: SharingOperation): Promise<readonly SharingEditRequest[]>;
  loadPublic(operation: SharingOperation): Promise<SharingPublic>;
  loadProjects(operation: SharingOperation): Promise<SharingProjects>;
  invite(email: string, operation: SharingOperation): Promise<string>;
  updateMember(id: string, role: SharingRole | null, operation: SharingOperation): Promise<void>;
  decideRequest(id: string, action: 'approve' | 'deny', operation: SharingOperation): Promise<void>;
  savePublic(audience: SharingAudience, role: SharingRole, tokens: readonly SharingToken[], operation: SharingOperation): Promise<void>;
  move(project: SharingProject, operation: SharingOperation): Promise<void>;
  deleteComment(id: string, operation: SharingOperation): Promise<void>;
  copy(value: string, operation: SharingOperation): Promise<boolean>;
  requestsChanged(count: number): void;
  markCommentPromptSeen(): void;
  hint(message: string): void;
  focusTrigger(): void;
}
export interface SharingOpenOptions { readonly view?: 'main' | 'comment-prompt' | 'comment-delete'; readonly commentId?: string; readonly returnFocus?: HTMLElement | null }
