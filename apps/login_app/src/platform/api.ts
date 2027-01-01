import type { AuthDependencies } from '../features/auth/types';
/** All credential exchange flows share the same cookie and cancellation contract. */
export function createAuthApi(apiBase: string, fetcher: typeof fetch): AuthDependencies['request'] {
  return async (path, body, signal) => {
    const response = await fetcher(`${apiBase}${path}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    let data: unknown = {};
    try { data = await response.json(); } catch { /* Reset confirmation can return 204; errors can have empty bodies. */ }
    return { status: response.status, ok: response.ok, body: data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : {} };
  };
}
