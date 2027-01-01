import type { AdminReadHost } from '../admin/types';

export interface DashboardOverview {
  workspace_id: string; workspace_name: string;
  seats: { total: number; assigned: number; available: number; view_only: number };
  ai_credits: { people_using: number; people_at_limit: number; reset_at: string | null };
}
export interface DashboardMetrics {
  document_count: number; draft_count: number; trashed_count: number; project_count: number;
  member_count: number; admin_count: number; comment_count: number; storage_bytes: number; storage_bytes_human: string;
  top_contributors: { user_id: string; display_name: string; document_count: number }[];
}
export type { AdminPlanLimits as DashboardLimits } from '../admin/plan-limits';
import type { AdminPlanLimits as DashboardLimits } from '../admin/plan-limits';
export interface DashboardData { overview: DashboardOverview; metrics: DashboardMetrics; limits: DashboardLimits | null }
export interface PendingSeatRequest {
  id: string; workspace_id: string; user_id: string; user_email: string; user_display_name: string;
  current_role: string; requested_role: 'editor' | 'admin'; source: string; note: string | null;
  status: 'pending'; created_at: string;
}
export interface DashboardContext { id: string; label: string; initial: string; logoUrl: string }
export interface DashboardHost extends AdminReadHost {
  workspace(): DashboardContext;
  notify(message: string): void;
  membersChanged(workspaceId: string): void;
}
export interface DashboardCommands {
  addSeats(trigger: HTMLButtonElement, overview: DashboardOverview): void;
  manageSeats(trigger: HTMLButtonElement): void;
  editAvatar(): void;
  viewUsage(): void;
}
