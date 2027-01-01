export function validImportSource(value: string): string | null {
  const url = value.trim();
  if (!/^https?:\/\//i.test(url) || /[\u0000-\u001f\u007f\\]/.test(url)) return null;
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) && parsed.hostname ? url : null;
  } catch { return null; }
}

// The converter's _send_job_created contract is one local design route pointing
// to one generated job manifest. A server error or malformed response must not
// turn this import action into arbitrary browser navigation.
export function importViewerDestination(payload: unknown, origin: string): string {
  const row = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const raw = typeof row.viewerUrl === 'string' ? row.viewerUrl : '';
  const fail = () => { throw new Error('Import returned an invalid viewer address. Please try again.'); };
  if (!raw || raw !== raw.trim() || /[\u0000-\u0020\u007f\\]/.test(raw)) return fail();
  let destination: URL;
  try { destination = new URL(raw, origin); } catch { return fail(); }
  if (destination.origin !== origin || destination.pathname !== '/design/' || destination.username || destination.password || destination.hash) return fail();
  const entries = [...destination.searchParams.entries()];
  if (entries.length !== 1 || entries[0]?.[0] !== 'manifest') return fail();
  const manifest = entries[0][1];
  const match = /^\/jobs\/([0-9a-f]{12}|[0-9a-f]{32})\/manifest\.json$/.exec(manifest);
  if (!match || ('jobId' in row && row.jobId !== match[1])) return fail();
  return `${destination.pathname}${destination.search}`;
}

export async function requestUrlImport(url: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<unknown> {
  const response = await fetcher('/api/import-url', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }), signal,
  });
  signal.throwIfAborted();
  const payload: unknown = await response.json().catch(() => null);
  signal.throwIfAborted();
  if (!response.ok) {
    const error = payload && typeof payload === 'object' && 'error' in payload ? payload.error : null;
    throw new Error(typeof error === 'string' && error.trim() ? error : 'Import failed. Please try again.');
  }
  return payload;
}
