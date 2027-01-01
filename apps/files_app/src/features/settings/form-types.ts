export type SettingsFormKind = 'community' | 'email' | 'password' | 'two-factor' | 'token';
export interface SettingsFormModel {
  kind: SettingsFormKind;
  identity: string;
  email: string;
  twoFactorAction: 'enable' | 'disable';
}
export interface SettingsDraft {
  handle: string;
  email: string;
  password: string;
  newPassword: string;
  confirmPassword: string;
  code: string;
  tokenName: string;
  expiration: string;
  scopes: string[];
}
export type SettingsFormResult =
  | { kind: 'community'; profile: { handle: string; display_name: string; avatar_url: string | null } }
  | { kind: 'email'; email: string }
  | { kind: 'password' }
  | { kind: 'two-factor'; action: 'enable'; secret: string; uri: string; qr: string }
  | { kind: 'two-factor'; action: 'disable' }
  | { kind: 'token'; token: { id: string; name: string; secret: string; token_prefix: string; created_at: string; expires_at: string | null } };
export interface SettingsFormHost {
  request(url: string, init: RequestInit): Promise<Response>;
  identity(): string;
  commit(result: SettingsFormResult): void;
  dismissed(kind: SettingsFormKind, reason: 'close' | 'saved' | 'identity'): void;
  external(action: 'forgot-password' | 'community-guidelines'): void;
  modalChanged(): void;
}
