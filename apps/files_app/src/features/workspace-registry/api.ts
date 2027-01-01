import { responseObject as object, responseString as string, responseRows as rows } from '../admin/response';
import type { RegistryHost, RegistryPackage, WorkspacePlugin } from './types';
type Request = RegistryHost['request'];
export class RegistryAccessError extends Error {}
const workspacePath = (id: string) => `/v1/workspaces/${encodeURIComponent(id)}`;
function date(value: unknown) { const text = string(value); if (!Number.isFinite(Date.parse(text))) throw new Error('Invalid registry date'); return text; }
export function manifestUrl(value: string) {
  const text = value.trim();
  if (!text) throw new Error('Enter a manifest URL');
  let url: URL;
  try { url = new URL(text); } catch { throw new Error('Enter a valid http or https manifest URL'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Use an http or https URL without embedded credentials');
  return url.href;
}
function parsePlugin(value: unknown): WorkspacePlugin {
  const row = object(value);
  if (!string(row.id) || typeof row.enabled !== 'boolean') throw new Error('Invalid plugin response');
  return { id: string(row.id), name: string(row.name), version: string(row.version), manifest_url: string(row.manifest_url), enabled: row.enabled, permissions: row.permissions, installed_at: date(row.installed_at) };
}
export function pluginHostUrl(value: string) {
  try { return `/plugins/?manifest=${encodeURIComponent(manifestUrl(value))}`; } catch { return null; }
}
async function checked(response: Response) {
  if (response.status === 403) throw new RegistryAccessError('Admin access required');
  if (!response.ok) {
    let message = '';
    try { const data = object(await response.json()); if (typeof data.message === 'string') message = data.message; } catch { /* retain fallback */ }
    throw new Error(message || `Registry request failed (${response.status})`);
  }
  return response;
}
export async function fetchRegistryPackages(request: Request, id: string, signal: AbortSignal): Promise<RegistryPackage[]> {
  const response = await checked(await request(`${workspacePath(id)}/admin/npm-packages`, { method: 'GET', signal }));
  return rows(object(await response.json()).packages, row => ({ id: string(row.id), name: string(row.name), latest_version: string(row.latest_version), description: row.description == null ? null : string(row.description), updated_at: date(row.updated_at) }));
}
export async function fetchRegistryPlugins(request: Request, id: string, signal: AbortSignal): Promise<WorkspacePlugin[]> {
  const response = await checked(await request(`${workspacePath(id)}/plugins`, { method: 'GET', signal }));
  return rows(object(await response.json()).plugins, parsePlugin);
}
export async function installRegistryPlugin(request: Request, id: string, url: string, signal: AbortSignal) {
  const normalized = manifestUrl(url);
  const response = await checked(await request(`${workspacePath(id)}/plugins`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Pending…', manifest_url: normalized, version: '0.0.0', permissions: [] }) }));
  const result = parsePlugin(await response.json());
  if (manifestUrl(result.manifest_url) !== normalized) throw new Error('Mismatched installed plugin');
  return result;
}
export async function updateRegistryPlugin(request: Request, id: string, pluginId: string, enabled: boolean, signal: AbortSignal) {
  const response = await checked(await request(`${workspacePath(id)}/plugins/${encodeURIComponent(pluginId)}`, { method: 'PATCH', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) }));
  const result = parsePlugin(await response.json());
  if (result.id !== pluginId || result.enabled !== enabled) throw new Error('Plugin change was not confirmed');
  return result;
}
export async function removeRegistryPlugin(request: Request, id: string, pluginId: string, signal: AbortSignal) {
  const response = await request(`${workspacePath(id)}/plugins/${encodeURIComponent(pluginId)}`, { method: 'DELETE', signal });
  if (response.status !== 404) await checked(response);
}
