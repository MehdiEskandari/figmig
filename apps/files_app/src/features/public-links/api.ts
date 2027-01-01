import { responseObject as object } from '../admin/response';
import type { PublicLink, PublicLinksHost } from './types';
const idPattern = /^[a-z0-9_-]{1,128}$/i;
const secretPattern = /^fmshr_[a-zA-Z0-9_-]{43}$/;
const base = (id: string) => `/v1/documents/${encodeURIComponent(id)}/share-tokens`;
export class PublicLinkError extends Error { constructor(message: string, public status = 0) { super(message); } }
async function checked(response: Response): Promise<Response> {
  if (!response.ok) throw new PublicLinkError(response.status === 403 ? 'You no longer have permission to manage public links.'
    : response.status === 404 ? 'Public links or this file are no longer available.' : `Could not update public links (${response.status}). Try again.`, response.status);
  return response;
}
function invalid(): never { throw new PublicLinkError('The public-link response could not be verified. Try again.'); }
export async function createPublicLink(request: PublicLinksHost['request'], id: string, origin: string, signal: AbortSignal, now: () => number): Promise<PublicLink> {
  const response = await checked(await request(base(id), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'viewer' }), signal }));
  let row: Record<string, unknown>; try { row = object(await response.json()); } catch { return invalid(); }
  if (typeof row.id !== 'string' || !idPattern.test(row.id) || row.role !== 'viewer' || typeof row.token !== 'string' || !secretPattern.test(row.token) || typeof row.share_url !== 'string' || row.share_url.length > 4096) return invalid();
  let url: URL; try { url = new URL(row.share_url); } catch { return invalid(); }
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== new URL(origin).origin || url.username || url.password || url.pathname !== '/share/' || url.search || url.hash !== `#share=${row.token}`) return invalid();
  const expiresAt = row.expires_at == null ? null : typeof row.expires_at === 'string' ? Date.parse(row.expires_at) : NaN;
  if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= now())) return invalid();
  return { id: row.id, url: url.href, expiresAt };
}
export async function listPublicLinks(request: PublicLinksHost['request'], id: string, signal: AbortSignal): Promise<string[]> {
  const response = await checked(await request(base(id), { method: 'GET', signal }));
  let row: Record<string, unknown>; try { row = object(await response.json()); } catch { return invalid(); }
  if (!Array.isArray(row.tokens)) return invalid();
  const ids: string[] = [], seen = new Set<string>();
  for (const value of row.tokens) {
    const token = object(value);
    if (typeof token.id !== 'string' || !idPattern.test(token.id) || typeof token.revoked !== 'boolean' || seen.has(token.id)) return invalid();
    seen.add(token.id); if (!token.revoked) ids.push(token.id);
  }
  return ids;
}
export async function deletePublicLink(request: PublicLinksHost['request'], id: string, tokenId: string, signal: AbortSignal): Promise<void> {
  const response = await request(`${base(id)}/${encodeURIComponent(tokenId)}`, { method: 'DELETE', signal });
  // Another administrator may have revoked this row after the list was read.
  if (response.status !== 404) await checked(response);
}
