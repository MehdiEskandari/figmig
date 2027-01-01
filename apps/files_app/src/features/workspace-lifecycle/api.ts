import { responseObject as object, responseString as string } from '../admin/response';
import { parseWorkspaceProfile } from '../workspace-settings/api';
import type { WorkspaceLifecycleHost } from './types';
type Request = WorkspaceLifecycleHost['request'];
async function checked(response: Response, fallback: string) {
  if (response.ok) return response;
  let message = '';
  try { message = string(object(await response.json()).message); } catch { /* use the action-specific message */ }
  throw new Error(message || `${fallback} (${response.status})`);
}
export async function createWorkspace(request: Request, name: string, signal: AbortSignal) {
  const value = name.trim(); if (!value) throw new Error('Name is required');
  const body = object(await (await checked(await request('/v1/workspaces', { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: value }) }), 'Could not create workspace')).json());
  const id = string(body.id); if (!id) throw new Error('The workspace creation could not be confirmed. Reload workspaces.');
  const workspace = parseWorkspaceProfile(body, id);
  if (workspace.your_role !== 'owner') throw new Error('The new workspace owner could not be confirmed. Reload workspaces.');
  return workspace;
}
export async function leaveWorkspace(request: Request, id: string, signal: AbortSignal) {
  const response = await request(`/v1/workspaces/${encodeURIComponent(id)}/membership`, { method: 'DELETE', signal });
  if (response.status !== 404) await checked(response, 'Could not leave team');
}
