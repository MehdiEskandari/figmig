import type { AdminAuditEntry, AdminLoadError, AdminReadHost } from '../admin/types';
export const organizationTabs = ['overview', 'workspaces', 'audit-log'] as const;
export type OrganizationTab = typeof organizationTabs[number];
export function isOrganizationTab(value: unknown): value is OrganizationTab { return organizationTabs.some(tab => tab === value); }
export const organizationTabLabels = { overview: 'Overview', workspaces: 'Workspaces', 'audit-log': 'Audit log' } as const;
export interface OrganizationOverview {
  organization_id: string; organization_name: string;
  workspace_count: number; member_count: number; admin_count: number; document_count: number;
  storage_bytes: number; storage_bytes_human: string;
}
export interface OrganizationWorkspace { id: string; name: string; plan: string; member_count: number; document_count: number; created_at: string }
export interface OrganizationData { overview: OrganizationOverview; workspaces: OrganizationWorkspace[]; 'audit-log': AdminAuditEntry[] }
export type OrganizationError = AdminLoadError;
export interface OrganizationResource<T> { data: T | null; loading: boolean; error: OrganizationError }
export type OrganizationResources = { [Tab in OrganizationTab]: OrganizationResource<OrganizationData[Tab]> };
export type OrganizationHost = AdminReadHost;
