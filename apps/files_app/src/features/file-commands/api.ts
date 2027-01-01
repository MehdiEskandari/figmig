import { responseObject as object } from '../admin/response';
import type { CommandFile, FileCommand, FileCommandResult, FileCommandsHost } from './types';
export class FileCommandError extends Error { constructor(message: string, public unconfirmed = false, public status = 0) { super(message); } }
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
export async function writeFileCommand(request: FileCommandsHost['request'], action: FileCommand, files: CommandFile[], workspaceId: string, projectId: string | null | undefined, signal: AbortSignal): Promise<FileCommandResult> {
  const bulk = action.startsWith('bulk-'), file = files[0];
  if (action !== 'empty-trash' && (!files.length || files.length > 200 || new Set(files.map(row => row.id)).size !== files.length || (!bulk && files.length !== 1))) throw new FileCommandError('Select between 1 and 200 different files.');
  if (action === 'bulk-move' && projectId === undefined) throw new FileCommandError('Choose a destination.');
  const base = `/v1/documents/${encodeURIComponent(file?.id || '')}`;
  const url = action === 'empty-trash' ? `/v1/workspaces/${encodeURIComponent(workspaceId)}/trash/empty` : bulk ? `/v1/documents/${action}` : action === 'trash' ? base : action === 'purge' ? `${base}?purge=true` : `${base}/${action}`;
  const response = await request(url, { method: action === 'trash' || action === 'purge' ? 'DELETE' : 'POST', signal,
    ...(bulk ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ document_ids: files.map(row => row.id), ...(action === 'bulk-move' ? { project_id: projectId } : {}) }) } : {}) });
  if ((action === 'trash' || action === 'purge') && response.status === 404) return { count: 0, skipped: 1, refresh: false };
  if (!response.ok) {
    let message = ''; try { const body = object(await response.json()); message = typeof body.message === 'string' ? body.message : typeof body.detail === 'string' ? body.detail : ''; } catch { /* fall through */ }
    throw new FileCommandError(response.status === 403 ? action.includes('purge') ? 'Only file owners can permanently delete' : 'You no longer have permission to change these files.' : response.status === 402 ? 'Your workspace has reached its file limit.' : message || `Could not update files (${response.status}).`, false, response.status);
  }
  if (action === 'trash' || action === 'purge') return { count: 1, skipped: 0, refresh: false };
  let row: Record<string, unknown>; try { row = object(await response.json()); } catch { throw new FileCommandError('The result could not be confirmed. Reloading files.', true); }
  const invalid = () => new FileCommandError('The result could not be confirmed. Reloading files.', true);
  if (action === 'duplicate' || action === 'restore') {
    if (!file || typeof row.id !== 'string' || !row.id || row.workspace_id !== file.workspaceId || typeof row.name !== 'string' || !row.name.trim()
      || (row.project_id !== null && typeof row.project_id !== 'string') || row.deleted_at != null
      || (action === 'restore' ? row.id !== file.id : row.id === file.id || row.project_id !== file.projectId)) throw invalid();
    return { count: 1, skipped: 0, refresh: false, document: { ...row, id: row.id, workspace_id: file.workspaceId, name: row.name, project_id: row.project_id } };
  }
  const countKey = action === 'empty-trash' ? 'purged' : action === 'bulk-move' ? 'moved_count' : action === 'bulk-trash' ? 'trashed_count' : action === 'bulk-restore' ? 'restored_count' : 'purged_count';
  const count = row[countKey], skipped = action === 'empty-trash' || action === 'bulk-move' ? 0 : row.skipped_count;
  if (!integer(count) || !integer(skipped) || (bulk && (action === 'bulk-move' ? count !== files.length : count + skipped !== files.length))) throw invalid();
  return { count, skipped, refresh: action === 'empty-trash' || skipped > 0 };
}
