import type { CollectionHost, CollectionScope, DocumentOptions, DocumentPage, DocumentRecord, ShareNotice } from './types';
const idPattern = /^[a-z0-9_-]{1,128}$/i;
export class CollectionError extends Error { constructor(message: string, public status = 0) { super(message); } }
export function collectionOptions(scope: CollectionScope): DocumentOptions {
  if (scope.route === 'all-projects') return {};
  const options: DocumentOptions = { drafts: scope.route === 'drafts', trash: scope.route === 'trash', query: scope.query.trim() || null, tag: scope.tag || null };
  if (scope.route === 'project' && scope.projectId) options.project = scope.projectId;
  else if (scope.route === 'recents' && scope.projectFilter) options.project = scope.projectFilter;
  if (scope.organization) options.organization = scope.organization;
  if (scope.route === 'recents' && scope.tab === 'recently-viewed' && !scope.organization) { options.recent = true; options.allWorkspaces = true; }
  if (scope.route === 'recents' && ['shared-files','shared-projects'].includes(scope.tab)) { options.sharedWithMe = true; if (!scope.organization) options.allWorkspaces = true; }
  return options;
}
export function documentListUrl(workspaceId: string, options: DocumentOptions, offset = 0): string {
  const params = new URLSearchParams({ limit: '200' });
  if (options.organization) params.set('organization', options.organization); else if (!options.allWorkspaces) params.set('workspace', workspaceId);
  for (const [key, value] of Object.entries({ drafts: options.drafts, trash: options.trash, query: options.query, project: options.project, shared_with_me: options.sharedWithMe, recent: options.recent, tag: options.tag })) if (value) params.set(key, String(value));
  if (offset) params.set('offset', String(offset));
  return `/v1/documents?${params}`;
}
function invalid(): never { throw new CollectionError('The file list could not be verified. Try again.'); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}
export function decodeDocument(value: unknown): DocumentRecord {
  const row = object(value);
  if (typeof row.id !== 'string' || !idPattern.test(row.id) || typeof row.workspace_id !== 'string' || !idPattern.test(row.workspace_id) || typeof row.name !== 'string') return invalid();
  if (row.project_id != null && (typeof row.project_id !== 'string' || !idPattern.test(row.project_id))) return invalid();
  if (row.your_role != null && !['owner','admin','editor','viewer'].includes(String(row.your_role))) return invalid();
  if (row.tags != null && (!Array.isArray(row.tags) || row.tags.some(tag => typeof tag !== 'string'))) return invalid();
  for (const key of ['created_at','updated_at','last_viewed_at','manifest_url','thumbnail_url','deleted_at','owner_user_id']) if (row[key] != null && typeof row[key] !== 'string') return invalid();
  return { id: row.id, workspace_id: row.workspace_id, name: row.name,
    project_id: row.project_id as string | null | undefined, your_role: row.your_role as string | null | undefined,
    owner_user_id: row.owner_user_id as string | undefined, created_at: row.created_at as string | null | undefined, updated_at: row.updated_at as string | null | undefined,
    last_viewed_at: row.last_viewed_at as string | null | undefined, manifest_url: row.manifest_url as string | null | undefined, thumbnail_url: row.thumbnail_url as string | null | undefined,
    deleted_at: row.deleted_at as string | null | undefined, tags: row.tags == null ? [] : [...row.tags as string[]] };
}
async function checked(response: Response): Promise<unknown> {
  if (!response.ok) throw new CollectionError(response.status === 403 ? 'You no longer have access to these files.' : `Could not load files (${response.status}). Try again.`, response.status);
  try { return await response.json(); } catch { return invalid(); }
}
export async function fetchDocumentPage(request: CollectionHost['request'], workspaceId: string, options: DocumentOptions, signal: AbortSignal, offset = 0): Promise<DocumentPage> {
  const row = object(await checked(await request(documentListUrl(workspaceId, options, offset), { signal })));
  if (!Array.isArray(row.documents)) return invalid();
  const documents = row.documents.map(decodeDocument), next = row.next_offset;
  if (new Set(documents.map(doc => doc.id)).size !== documents.length || (next != null && (typeof next !== 'number' || !Number.isSafeInteger(next) || next <= offset))) return invalid();
  return { documents, nextOffset: next == null ? null : next as number };
}
export async function fetchOneDocument(request: CollectionHost['request'], id: string, signal: AbortSignal): Promise<DocumentRecord> {
  const document = decodeDocument(await checked(await request(`/v1/documents/${encodeURIComponent(id)}`, { signal })));
  if (document.id !== id) return invalid();
  return document;
}
export async function fetchShareNotices(request: CollectionHost['request'], signal: AbortSignal): Promise<ShareNotice[]> {
  const body = object(await checked(await request('/v1/notifications?limit=200', { signal })));
  if (!Array.isArray(body.notifications)) return invalid();
  return body.notifications.flatMap(value => {
    const row = object(value);
    if (row.kind !== 'document_shared') return [];
    if (row.workspace_id != null && (typeof row.workspace_id !== 'string' || !idPattern.test(row.workspace_id))) return invalid();
    if (row.document_id != null && (typeof row.document_id !== 'string' || !idPattern.test(row.document_id))) return invalid();
    return [{ kind: 'document_shared', workspace_id: row.workspace_id as string | undefined, document_id: row.document_id as string | undefined }];
  });
}
export function documentMatches(document: DocumentRecord, options: DocumentOptions, userId = ''): boolean {
  return (!options.query || document.name.toLowerCase().includes(options.query.trim().toLowerCase()))
    && (!options.project || document.project_id === options.project)
    && (!options.tag || !!document.tags?.includes(options.tag))
    && (!options.drafts || !!options.project || !document.project_id)
    && (options.trash ? !!document.deleted_at : !document.deleted_at)
    && (!options.sharedWithMe || !userId || document.owner_user_id !== userId);
}
