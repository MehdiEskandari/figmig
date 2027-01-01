import { responseObject as object, responseString as string } from '../admin/response';
import type { ActionProject, ProjectActionsHost } from './types';
type Request = ProjectActionsHost['request'];
export class ProjectActionError extends Error { constructor(message: string, public status: number) { super(message); } }
async function checked(response: Response, fallback: string) {
  if (response.ok) return response.json() as Promise<unknown>;
  let message = '';
  try { message = string(object(await response.json()).message); } catch { /* keep fallback */ }
  throw new ProjectActionError(response.status === 402 ? 'Your workspace has reached its project limit.' : response.status === 403 ? 'You no longer have permission to make this change.' : message || `${fallback} (${response.status})`, response.status);
}
function project(value: unknown, workspaceId: string): ActionProject {
  const row = object(value);
  if (!string(row.id) || row.workspace_id !== workspaceId || !string(row.name).trim() || row.deleted_at != null || (row.archived != null && typeof row.archived !== 'boolean')) throw new Error('Invalid project response');
  return { id: string(row.id), workspace_id: workspaceId, name: string(row.name), archived: row.archived === true,
    ...(typeof row.created_at === 'string' ? { created_at: row.created_at } : {}), ...(typeof row.updated_at === 'string' ? { updated_at: row.updated_at } : {}) };
}
export async function fetchMoveProjects(request: Request, id: string, signal: AbortSignal) {
  const row = object(await checked(await request(`/v1/workspaces/${encodeURIComponent(id)}/projects?include_archived=true`, { method: 'GET', signal }), 'Could not load projects'));
  if (!Array.isArray(row.projects) || row.next_cursor != null) throw new Error('Invalid projects response');
  const rows = row.projects.map(value => project(value, id));
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Duplicate project identity');
  return rows;
}
export async function createActionProject(request: Request, id: string, name: string, signal: AbortSignal) {
  const trimmed = name.trim(); if (!trimmed) throw new Error('Enter a project name');
  return project(await checked(await request(`/v1/workspaces/${encodeURIComponent(id)}/projects`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: trimmed }) }), 'Could not create project'), id);
}
export async function moveActionDocument(request: Request, workspaceId: string, documentId: string, projectId: string | null, signal: AbortSignal) {
  const row = object(await checked(await request(`/v1/documents/${encodeURIComponent(documentId)}`, { method: 'PATCH', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project_id: projectId }) }), 'Could not move file'));
  if (row.id !== documentId || row.workspace_id !== workspaceId || row.project_id !== projectId) throw new Error('The file move could not be confirmed. Reload files before trying again.');
}
