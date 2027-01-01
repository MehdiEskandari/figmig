import type { AdminReadHost } from '../admin/types';
export interface RegistryPackage { id: string; name: string; latest_version: string; description: string | null; updated_at: string }
export interface WorkspacePlugin { id: string; name: string; version: string; manifest_url: string; enabled: boolean; permissions: unknown; installed_at: string }
export interface RegistryContext { id: string; role: string }
export interface RegistryHost extends AdminReadHost {
  workspace(): RegistryContext;
  notify(message: string): void;
  confirmRemove(name: string): Promise<boolean>;
  cancelConfirmation(): void;
}
