import { responseObject as object } from '../admin/response';
import type { ConverterResult, CreatedDocument, FileCreationHost, UploadResponse } from './types';
export class CreationError extends Error { constructor(message: string, public status = 0) { super(message); } }
export async function checkedCreation(response: UploadResponse, fallback: string): Promise<unknown> {
  if (response.ok) return response.json();
  let message = ''; try { const body = object(await response.json()); if (typeof body.message === 'string') message = body.message; } catch { /* keep status fallback */ }
  throw new CreationError(message || `${fallback} (${response.status})`, response.status);
}
export function convertedFile(value: unknown, converterBase: string): ConverterResult {
  const row = object(value), jobId = row.jobId;
  if (typeof jobId !== 'string' || !/^[a-f0-9]{32}$/i.test(jobId)) throw new CreationError('The converter returned an invalid job.');
  const origin = new URL(converterBase).origin;
  function asset(value: unknown, manifest: boolean) {
    if (typeof value !== 'string' || !value || value.length > 4096) throw new CreationError('The converter returned an invalid asset URL.');
    const url = new URL(value, `${converterBase.replace(/\/+$/, '')}/`);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin || url.username || url.password || url.search || url.hash
      || (manifest ? url.pathname !== `/jobs/${jobId}/manifest.json` : !url.pathname.startsWith(`/jobs/${jobId}/assets/`) || url.pathname.includes('%') || url.pathname.endsWith('/'))) throw new CreationError('The converter asset does not belong to this import.');
    return url.href;
  }
  return { jobId, manifestUrl: asset(row.manifestUrl, true), ...(row.thumbnailUrl != null ? { thumbnailUrl: asset(row.thumbnailUrl, false) } : {}) };
}
export async function createFile(request: FileCreationHost['request'], workspaceId: string, draft: boolean, signal: AbortSignal, imported?: { name: string; source: ConverterResult }): Promise<CreatedDocument> {
  const body = { workspace_id: workspaceId, name: imported?.name || 'Untitled', ...(draft ? { draft: true } : {}), ...(imported ? { manifest_url: imported.source.manifestUrl, ...(imported.source.thumbnailUrl ? { thumbnail_url: imported.source.thumbnailUrl } : {}) } : {}) };
  const row = object(await checkedCreation(await request(imported ? '/v1/documents/import' : '/v1/documents', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), 'Could not create file'));
  if (typeof row.id !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(row.id) || row.workspace_id !== workspaceId || typeof row.name !== 'string' || !row.name.trim() || row.project_id !== null || row.deleted_at != null
    || (imported && row.manifest_url !== imported.source.manifestUrl)) throw new CreationError('The created file could not be confirmed. Reload files before trying again.');
  return { id: row.id, workspaceId, name: row.name };
}
