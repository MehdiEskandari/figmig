import type { EntryHandoffs, CaptureResult } from './handoffs';
export type EntryPhase = 'loading' | 'invite' | 'unavailable' | 'preview-error' | 'verification-pending' | 'verification-retry' | 'already-member' | 'success' | 'session-changed' | 'redirecting';
export type InvitePreview = { workspaceName: string; workspaceId: string; role: string; recipientHint: string; inviter: string; isPublic: boolean };
export interface EntryDependencies {
  handoffs: EntryHandoffs;
  capture(): CaptureResult;
  identity(): string | null;
  inspect(token: string, signal: AbortSignal): Promise<Response>;
  request(path: string, init: RequestInit): Promise<Response>;
  navigateFiles(workspaceId?: string): void;
  navigateLogin(options?: { expired?: boolean; otherAccount?: boolean }): void;
  now(): number;
  schedule(callback: () => void, delay: number): () => void;
}
export interface EntryState {
  phase: EntryPhase; busy: '' | 'inspect' | 'accept' | 'verify' | 'resend';
  preview: InvitePreview | null; note: string; message: { kind: 'error' | 'info'; text: string } | null;
  start(): Promise<void>; retry(): Promise<void>; accept(): Promise<void>; resend(): Promise<void>;
  back(): void; enterWorkspace(): void; switchAccount(): void; sessionExpired(): void; dispose(): void;
}
const string = (value: unknown) => typeof value === 'string' ? value : '';
export function parsePreview(data: Record<string, unknown>): InvitePreview {
  const workspace = data.workspace && typeof data.workspace === 'object' ? data.workspace as Record<string, unknown> : {};
  return {
    workspaceName: string(data.workspace_name) || string(workspace.name), workspaceId: string(data.workspace_id) || string(workspace.id),
    role: string(data.role) || 'member', recipientHint: string(data.recipient_hint), inviter: string(data.invited_by_display_name) || string(data.inviter_display_name),
    // A legacy recipient email can identify a targeted invitation, but it is never a presentation field.
    isPublic: data.kind === 'link' || data.invite_kind === 'link' || data.type === 'workspace_invite_link' || data.is_link_invite === true || data.is_public === true || !(data.recipient_hint || data.email),
  };
}
export async function responseBody(response: Response): Promise<Record<string, unknown>> {
  try { const value: unknown = await response.json(); return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
  catch { return {}; }
}
