import { responseObject as object, responseString as string } from '../admin/response';
import { parseWorkspaceOverview } from '../admin/workspace-overview';
import type { WorkspaceExport, WorkspacePlan, WorkspaceProfile, WorkspaceSettingsHost } from './types';
type Request = WorkspaceSettingsHost['request'];
export class WorkspaceSettingsAccessError extends Error {}
export class PlanOverrideDisabledError extends Error {}
export const workspacePlans: readonly WorkspacePlan[] = ['free', 'starter', 'professional', 'team', 'enterprise'];
const base = (id: string) => `/v1/workspaces/${encodeURIComponent(id)}`;
async function checked(response: Response, message: string) {
  if (response.status === 403 || response.status === 404) throw new WorkspaceSettingsAccessError('Admin access required');
  if (!response.ok) throw new Error(`${message} (${response.status})`);
  return response.json() as Promise<unknown>;
}
export function parseWorkspaceProfile(value: unknown, id: string): WorkspaceProfile {
  const row = object(value);
  if (row.id !== id || !string(row.name).trim() || !string(row.plan)) throw new Error('Invalid workspace response');
  const logo = row.logo_url == null ? null : string(row.logo_url);
  if (logo) {
    const url = new URL(logo, 'https://figmig.local');
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid workspace logo URL');
  }
  return { id, name: string(row.name), plan: string(row.plan), logo_url: logo, ...(row.your_role == null ? {} : { your_role: string(row.your_role) }) };
}
export async function fetchWorkspaceSettings(request: Request, id: string, signal: AbortSignal) {
  return parseWorkspaceOverview(await checked(await request(`${base(id)}/admin/overview`, { method: 'GET', signal }), 'Could not load workspace settings'), id);
}
export async function renameWorkspace(request: Request, id: string, name: string, signal: AbortSignal) {
  const value = name.trim(); if (!value) throw new Error('Enter a workspace name');
  return parseWorkspaceProfile(await checked(await request(base(id), { method: 'PATCH', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: value }) }), 'Could not rename workspace'), id);
}
export async function overrideWorkspacePlan(request: Request, id: string, plan: WorkspacePlan, signal: AbortSignal) {
  if (!workspacePlans.includes(plan)) throw new Error('Invalid workspace plan');
  const response = await request(`${base(id)}/plan`, { method: 'PATCH', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan }) });
  if (response.status === 403) {
    let message = ''; try { message = string(object(await response.json()).message); } catch { /* status alone does not prove the development flag */ }
    if (message.includes('DEV_ALLOW_PLAN_OVERRIDE')) throw new PlanOverrideDisabledError('Plan override is disabled on this server.');
    throw new WorkspaceSettingsAccessError('Admin access required');
  }
  const result = parseWorkspaceProfile(await checked(response, 'Could not change workspace plan'), id);
  if (result.plan !== plan) throw new Error('The plan change was not confirmed');
  return result;
}
export function validateWorkspaceLogo(file: File) {
  if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP image.');
  if (!file.size || file.size > 5 * 1024 * 1024) throw new Error('Choose an image between 1 byte and 5 MiB.');
}
export async function uploadWorkspaceLogo(request: Request, id: string, file: File, signal: AbortSignal) {
  validateWorkspaceLogo(file);
  const body = new FormData(); body.append('file', file, file.name || 'logo');
  const result = parseWorkspaceProfile(await checked(await request(`${base(id)}/logo`, { method: 'POST', signal, body }), 'Could not upload logo'), id);
  if (!result.logo_url) throw new Error('The logo upload was not confirmed');
  return result;
}
export async function exportWorkspace(request: Request, id: string, signal: AbortSignal): Promise<WorkspaceExport> {
  const row = object(await checked(await request(`${base(id)}/export`, { method: 'POST', signal }), 'Could not export workspace'));
  const workspace = object(row.workspace);
  if (workspace.id !== id || !string(workspace.name).trim() || !Number.isSafeInteger(row.schema_version) || Number(row.schema_version) < 1 || !Number.isFinite(Date.parse(string(row.exported_at))) || !Array.isArray(row.members) || !Array.isArray(row.projects) || !Array.isArray(row.documents)) throw new Error('Invalid workspace export');
  return row as WorkspaceExport;
}
export function exportFilename(payload: WorkspaceExport) {
  const slug = payload.workspace.name.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'workspace';
  return `${slug}-export-${new Date(payload.exported_at).toISOString().slice(0,10)}.json`;
}
