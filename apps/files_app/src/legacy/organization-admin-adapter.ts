import { createOrganizationStore } from '../features/organization-admin/store';
import type { OrganizationHost } from '../features/organization-admin/types';

let host: OrganizationHost | null = null;
export const organizationStore = createOrganizationStore({
  identity: () => host?.identity() || '',
  request: (url, init) => { if (!host) throw new Error('Organization is not ready'); return host.request(url, init); },
});
export function connectOrganizationAdmin(next: OrganizationHost) { host = next; }
export function setOrganizationRoute(id: string, tab?: unknown) { organizationStore.getState().setRoute(id, tab); }
export function getOrganizationRoute() { return organizationStore.getState().route; }
export function leaveOrganizationAdmin() { organizationStore.getState().leave(); }
