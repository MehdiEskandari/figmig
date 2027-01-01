import { responseObject as object, responseString as string } from './response';
export interface AdminPlanLimits {
  plan: string; plan_label: string; max_workspace_members: number; max_projects_per_workspace: number;
  max_documents_per_project: number; max_workspaces_per_org: number;
  current_member_count: number; current_project_count: number; current_document_count: number;
}
export function parsePlanLimits(value: unknown): AdminPlanLimits {
  const row = object(value);
  function count(value: unknown, unlimited = false) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < (unlimited ? -1 : 0)) throw new Error('Invalid plan-limit count');
    return value;
  }
  return { plan: string(row.plan), plan_label: string(row.plan_label), max_workspace_members: count(row.max_workspace_members, true),
    max_projects_per_workspace: count(row.max_projects_per_workspace, true), max_documents_per_project: count(row.max_documents_per_project, true), max_workspaces_per_org: count(row.max_workspaces_per_org, true),
    current_member_count: count(row.current_member_count), current_project_count: count(row.current_project_count), current_document_count: count(row.current_document_count) };
}
