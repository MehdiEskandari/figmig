import { responseObject as object, responseString as string } from '../admin/response';
import type { ProjectChange, ProjectCommandsHost, ProjectRecord } from './types';
type Request = ProjectCommandsHost['request'];
export class ProjectCommandError extends Error { constructor(message: string, public status: number) { super(message); } }
const path = (id: string) => `/v1/projects/${encodeURIComponent(id)}`;
async function checked(response: Response, action: string, admin = false) {
  if (!response.ok) {
    let message = ''; try { const body = object(await response.json()); message = typeof body.message === 'string' ? body.message : ''; } catch { /* retain fallback */ }
    throw new ProjectCommandError(response.status === 403 ? admin ? `Workspace admin permission is required to ${action} this project.` : 'You no longer have permission to edit this project.'
      : response.status === 404 ? 'This project is no longer available.' : message || `Could not ${action} this project. Try again.`, response.status);
  }
  return response;
}
export function parseProjectRecord(value: unknown, workspaceId: string, projectId: string): ProjectRecord {
  const row = object(value);
  if (row.id !== projectId || row.workspace_id !== workspaceId || !string(row.name).trim() || (row.archived != null && typeof row.archived !== 'boolean') || (row.description != null && typeof row.description !== 'string')) throw new Error('Invalid project response. Reload projects.');
  const timestamp = (value: unknown) => { if (value == null) return null; const text = string(value); if (!Number.isFinite(Date.parse(text))) throw new Error('Invalid project timestamp'); return text; };
  return { id: projectId, workspace_id: workspaceId, name: string(row.name), description: row.description == null ? null : string(row.description), archived: row.archived === true,
    archived_at: timestamp(row.archived_at), deleted_at: timestamp(row.deleted_at), ...(row.created_at == null ? {} : { created_at: timestamp(row.created_at)! }), ...(row.updated_at == null ? {} : { updated_at: timestamp(row.updated_at)! }) };
}
export async function patchProject(request: Request, project: ProjectRecord, change: ProjectChange, signal: AbortSignal) {
  const body = 'name' in change ? { name: change.name.trim() } : 'description' in change ? { description: change.description?.trim() || null } : { archived: change.archived };
  if ('name' in body && !body.name) throw new Error("Project name can't be empty");
  const updated = parseProjectRecord(await (await checked(await request(path(project.id), { method: 'PATCH', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), 'save')).json(), project.workspace_id, project.id);
  if (updated.deleted_at || ('archived' in body && updated.archived !== body.archived)) throw new Error('Project change could not be confirmed. Reload projects.');
  return updated;
}
export async function setProjectStar(request: Request, id: string, starred: boolean, signal: AbortSignal) {
  await checked(await request(`${path(id)}/star`, { method: starred ? 'POST' : 'DELETE', signal }), 'update star for');
}
export async function trashProject(request: Request, id: string, signal: AbortSignal) {
  await checked(await request(path(id), { method: 'DELETE', signal }), 'move to trash', true);
}
export async function restoreProject(request: Request, project: ProjectRecord, signal: AbortSignal) {
  const updated = parseProjectRecord(await (await checked(await request(`${path(project.id)}/restore`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: '{}' }), 'restore', true)).json(), project.workspace_id, project.id);
  if (updated.deleted_at) throw new Error('Project restore could not be confirmed. Reload Trash.');
  return updated;
}
export async function purgeProject(request: Request, id: string, signal: AbortSignal) {
  await checked(await request(`${path(id)}?purge=true`, { method: 'DELETE', signal }), 'permanently delete', true);
}
