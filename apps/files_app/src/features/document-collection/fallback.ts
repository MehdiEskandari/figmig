import { CollectionError, documentMatches, fetchDocumentPage, fetchOneDocument, fetchShareNotices } from './api';
import type { CollectionHost, CollectionScope, DocumentOptions, DocumentPage, DocumentRecord } from './types';
export function supportsFallback(error: unknown): boolean {
  return !(error instanceof CollectionError) || [400,404,405,501].includes(error.status) || error.status >= 500;
}
export interface CollectionReadResult extends DocumentPage { options: DocumentOptions; warning: string }
export async function readCollection(request: CollectionHost['request'], scope: CollectionScope, options: DocumentOptions, signal: AbortSignal): Promise<CollectionReadResult> {
  try { return { ...await fetchDocumentPage(request, scope.workspaceId, options, signal), options, warning: '' }; }
  catch (primary) {
    if (signal.aborted || !supportsFallback(primary) || !options.allWorkspaces || options.organization) throw primary;
    if (options.recent) {
      const local = { ...options, allWorkspaces: false, organization: null };
      try { return { ...await fetchDocumentPage(request, scope.workspaceId, local, signal), options: local, warning: 'Showing recent files from this workspace while the global list is unavailable.' }; }
      catch (error) {
        if (signal.aborted || !supportsFallback(error)) throw error;
        const broad = { ...local, recent: false };
        return { ...await fetchDocumentPage(request, scope.workspaceId, broad, signal), options: broad, warning: 'Showing workspace files while the recent list is unavailable.' };
      }
    }
    if (!options.sharedWithMe) throw primary;
    // Compatibility discovery is bounded and read-only. It cannot publish into
    // the notification feature while a different account/route is active.
    let notices: Awaited<ReturnType<typeof fetchShareNotices>> = [], partial = false, succeeded = false;
    try { notices = await fetchShareNotices(request, signal); succeeded = true; } catch (error) { if (signal.aborted) throw error; partial = true; }
    const workspaces = [...new Set([scope.workspaceId, ...notices.map(row => row.workspace_id).filter((id): id is string => !!id)])];
    const documents = new Map<string, DocumentRecord>();
    const local = { ...options, allWorkspaces: false, organization: null, recent: false };
    for (const workspace of workspaces.slice(0, 201)) {
      let offset = 0;
      for (let page = 0; page < 10; page++) {
        if (documents.size >= 4000) { partial = true; break; }
        try {
          const reply = await fetchDocumentPage(request, workspace, local, signal, offset); succeeded = true;
          for (const doc of reply.documents) if (documentMatches(doc, options, scope.userId)) documents.set(doc.id, doc);
          if (reply.nextOffset === null) break;
          offset = reply.nextOffset; if (page === 9) partial = true;
        } catch (error) { if (signal.aborted) throw error; if (!(error instanceof CollectionError && [403,404].includes(error.status))) partial = true; break; }
      }
    }
    const missing = [...new Set(notices.map(row => row.document_id).filter((id): id is string => !!id && !documents.has(id)))];
    // Four independent reads at a time; the scoped request checks before each.
    for (let start = 0; start < Math.min(missing.length, 200); start += 4) {
      const results = await Promise.allSettled(missing.slice(start, start + 4).map(id => fetchOneDocument(request, id, signal)));
      if (signal.aborted) throw new DOMException('Collection replaced', 'AbortError');
      for (const result of results) {
        if (result.status === 'fulfilled') { succeeded = true; if (documentMatches(result.value, options, scope.userId)) documents.set(result.value.id, result.value); }
        else if (!(result.reason instanceof CollectionError && [403,404].includes(result.reason.status))) partial = true;
      }
    }
    if (!succeeded) throw primary;
    if (missing.length > 200 || workspaces.length > 201) partial = true;
    return { documents: [...documents.values()], nextOffset: null, options,
      warning: partial ? 'Some shared files could not be loaded. Retry to refresh the full list.' : 'Showing shared files from available workspaces while the global list is unavailable.' };
  }
}
