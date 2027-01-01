import type { CollectionCard, DocumentRecord } from './types';
export function relativeDocumentTime(iso: string | null | undefined, now = Date.now()): string {
  const time = Date.parse(iso || ''); if (!Number.isFinite(time)) return '';
  const delta = Math.max(0, now - time) / 1000;
  const format = (count: number, unit: string) => `Edited ${count} ${unit}${count === 1 ? '' : 's'} ago`;
  if (delta < 60) return format(Math.floor(delta), 'second');
  if (delta < 3600) return format(Math.floor(delta / 60), 'minute');
  if (delta < 86400) return format(Math.floor(delta / 3600), 'hour');
  if (delta < 86400 * 30) return format(Math.floor(delta / 86400), 'day');
  if (delta < 86400 * 365) return format(Math.floor(delta / (86400 * 30)), 'month');
  return format(Math.floor(delta / (86400 * 365)), 'year');
}
const palette = [['#3859ff','#7a98ff'],['#ff5d8f','#ff97b6'],['#ffb547','#ffd388'],['#27ae60','#73d6a0'],['#7e4dff','#b89cff'],['#0aa7c0','#5dd0e0']];
export function initialLetterTile(title: string, key: string): string {
  // Keep a supplementary-plane initial intact (charAt splits emoji into an
  // unpaired surrogate, which encodeURIComponent cannot encode).
  const letter = Array.from((title || '?').trim())[0]?.toUpperCase() || '?'; let hash = 0;
  const seed = key || title || ''; for (let index = 0; index < seed.length; index++) hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  const [start, end] = palette[hash % palette.length]!;
  const escaped = letter.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${start}"/><stop offset="100%" stop-color="${end}"/>
    </linearGradient></defs>
    <rect width="240" height="160" fill="url(#g)"/>
    <text x="50%" y="50%" font-family="Inter,Arial,sans-serif" font-size="72" font-weight="600"
          fill="rgba(255,255,255,0.92)" text-anchor="middle" dominant-baseline="central">${escaped}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
export function documentToCard(doc: DocumentRecord, starred = false, trash = false): CollectionCard {
  return { id: doc.id, workspaceId: doc.workspace_id, type: 'design', title: doc.name || 'Untitled', edited: relativeDocumentTime(doc.updated_at),
    created_at: doc.created_at || null, updated_at: doc.updated_at || null, lastViewedAt: doc.last_viewed_at || null,
    fit: 'cover', background: '#1f1f1f', thumb: doc.thumbnail_url || initialLetterTile(doc.name, doc.id), starred,
    manifestUrl: doc.manifest_url || null, yourRole: doc.your_role || null, projectId: doc.project_id || null, tags: [...doc.tags || []],
    ...(trash || doc.deleted_at ? { isTrashed: true } : {}) };
}
