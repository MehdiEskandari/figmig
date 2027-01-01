export function safeReturnPath(location: Pick<Location, 'search' | 'origin'>, fallback = '/files/') {
  const raw = new URLSearchParams(location.search).get('return');
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(raw)) return fallback;
  try {
    const target = new URL(raw, location.origin);
    return target.origin === location.origin ? target.pathname + target.search + target.hash : fallback;
  } catch { return fallback; }
}
export function parseInitialView(location: Pick<Location, 'hash' | 'search'>): { mode: 'reset' | 'username'; token: string } {
  const match = location.hash.match(/^#\/reset\/(.+)$/);
  if (match?.[1]) {
    try { return { mode: 'reset', token: decodeURIComponent(match[1]) }; }
    catch { return { mode: 'reset', token: '' }; }
  }
  const token = new URLSearchParams(location.search).get('reset');
  return token ? { mode: 'reset', token } : { mode: 'username', token: '' };
}
export function cleanResetLocation(location: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  const search = new URLSearchParams(location.search);
  search.delete('reset');
  return location.pathname + (search.size ? `?${search}` : '') + (location.hash.startsWith('#/reset/') ? '' : location.hash);
}
