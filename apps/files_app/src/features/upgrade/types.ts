import type { SeatPlan } from '../seat-dialogs/types';
export type UpgradePlan = SeatPlan;
export interface UpgradeScope { workspaceId: string; identity: string; name: string; role: string; plan: string; nearLimit?: boolean; navigationWorkspaceId?: string }
export interface UpgradeHost {
  request(url: string, init: RequestInit): Promise<Response>;
  scope(workspaceId?: string): UpgradeScope;
  origin: string;
  checkout(url: string): void;
  closed(reason: 'dismiss' | 'scope'): void;
}
