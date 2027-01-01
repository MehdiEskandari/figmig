import { responseObject as object, responseString as string } from '../admin/response';
import type { FileMetadataAction, FileMetadataChange, FileMetadataHost, MetadataFile } from './types';
export function validateFileTag(raw: string) {
  const value = raw.trim();
  if (!value || value.length > 32) throw new Error('Tag must be 1–32 characters');
  if (!/^[a-z0-9_-]+$/.test(value)) throw new Error('Tag must be lowercase letters, digits, hyphen, or underscore');
  return value;
}
export async function writeFileMetadata(request: FileMetadataHost['request'], action: FileMetadataAction, file: MetadataFile, value: string | boolean, signal: AbortSignal): Promise<FileMetadataChange> {
  const base = `/v1/documents/${encodeURIComponent(file.id)}`;
  const name = action === 'rename' ? String(value).trim() : '';
  if (action === 'rename' && !name) throw new Error("File name can't be empty");
  const tag = action.startsWith('tag-') ? validateFileTag(String(value)) : '';
  const url = action === 'star' ? `${base}/star` : action === 'tag-add' ? `${base}/tags` : action === 'tag-remove' ? `${base}/tags/${encodeURIComponent(tag)}` : base;
  const method = action === 'rename' ? 'PATCH' : action === 'tag-remove' || (action === 'star' && !value) ? 'DELETE' : 'POST';
  const response = await request(url, { method, signal, ...(action === 'rename' || action === 'tag-add' ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action === 'rename' ? { name } : { tag }) } : {}) });
  if (!response.ok) {
    let detail = ''; try { detail = string(object(await response.json()).message); } catch { /* use the status fallback */ }
    throw new Error(response.status === 403 ? 'You no longer have permission to change this file.' : response.status === 404 ? 'This file is no longer available.' : detail || `Could not update file (${response.status}). Try again.`);
  }
  if (action === 'rename') {
    const row = object(await response.json());
    if (row.id !== file.id || row.workspace_id !== file.workspaceId || !string(row.name).trim()) throw new Error('The file rename could not be confirmed. Reload files.');
    // The single-document endpoint does not hydrate tags. Its name alone is
    // authoritative for this write; merging the whole row would erase tags.
    return { title: string(row.name) };
  }
  return action === 'star' ? { starred: value === true } : action === 'tag-add' ? { addTag: tag } : { removeTag: tag };
}
