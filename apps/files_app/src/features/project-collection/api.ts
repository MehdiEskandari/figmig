import { parseProjectRecord } from '../project-commands/api';
import type { ProjectCollectionHost, ProjectCollectionRecord } from './types';
export class ProjectCollectionError extends Error { constructor(message: string, public status = 0) { super(message); } }
const invalid = (): never => { throw new ProjectCollectionError('The project list could not be verified. Try again.'); };
const idPattern = /^[a-z0-9_-]{1,128}$/i;
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid(); return value as Record<string, unknown>; }
export function parseProjectCollection(value: unknown, workspace: string): ProjectCollectionRecord[] {
  if (!Array.isArray(value)) return invalid();
  const rows = value.map(input => {
    const row = object(input); if (typeof row.id !== 'string' || !idPattern.test(row.id)) return invalid();
    let project: ProjectCollectionRecord;
    try { project = parseProjectRecord(row, workspace, row.id); } catch { return invalid(); }
    // Optional compatibility metadata is normalized without changing canonical
    // project identity or passing arbitrary response fields to components.
    const count = ['document_count','doc_count','file_count','documents_count','files_count'].map(key => row[key]).find(value => value != null);
    if (count != null) { const number = typeof count === 'string' && count.trim() ? Number(count) : count; if (typeof number !== 'number' || !Number.isFinite(number) || number < 0) return invalid(); project.document_count = Math.round(number); }
    const previews = ['preview_documents','previewDocuments','recent_documents','recentDocuments','files','documents'].map(key => row[key]).find(value => Array.isArray(value) && value.length);
    if (Array.isArray(previews)) project.preview_documents = previews.slice(0, 4).map(value => {
      if (typeof value === 'string') return { id: value, title: value, thumbnail_url: '' };
      const preview = object(value);
      const first = (keys: string[], fallback: string) => { const value = keys.map(key => preview[key]).find(value => typeof value === 'string' && value); return typeof value === 'string' ? value : fallback; };
      return { id: first(['id','document_id','key','name','title'], ''), title: first(['title','name'], 'Untitled'), thumbnail_url: first(['thumbnail_url','thumbnailUrl','thumb','thumbnail'], '') };
    });
    return project;
  });
  if (new Set(rows.map(row => row.id)).size !== rows.length) return invalid();
  return rows;
}
export async function fetchProjectCollection(request: ProjectCollectionHost['request'], workspace: string, archived: boolean, trash: boolean, signal: AbortSignal) {
  const params = new URLSearchParams(); if (archived) params.set('include_archived', 'true'); if (trash) params.set('trash', 'true');
  const suffix = params.size ? `?${params}` : '';
  const response = await request(`/v1/workspaces/${encodeURIComponent(workspace)}/projects${suffix}`, { signal });
  if (!response.ok) throw new ProjectCollectionError(response.status === 403 ? 'You do not have permission to view these projects.' : `Could not load projects (${response.status}). Try again.`, response.status);
  let body: unknown; try { body = await response.json(); } catch { return invalid(); }
  return parseProjectCollection(object(body).projects, workspace);
}
