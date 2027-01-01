import type { AvatarProps } from '@figmig/ui';
export type SettingsToggle = 'enhanceContrast' | 'emailNotifications' | 'activityDigests' | 'productTips';
export interface SettingsPanelModel {
  saveError?: string; saving?: boolean;
  identity: string;
  account: { name: string; email: string; role: string; language: string; avatar: AvatarProps };
  theme: 'system' | 'light' | 'dark';
  localFontsEnabled: boolean;
  browserNotificationsLabel: string;
  toggles: Record<SettingsToggle, boolean>;
  preferences: Record<string, string>;
  community: { profile: { handle: string; url: string } | null; loaded: boolean; loading: boolean; error: string };
  security: {
    error?: string; tokensError?: string; appsError?: string; pending?: string[];
    enabled: boolean; setupSecret: string; setupQr: string; confirming: boolean;
    sessionsLoading: boolean; sessionsError: string;
    sessions: { id: string; current: boolean; location: string; provider: string; ip: string; os: string; browser: string; lastAccessed: string; created: string }[];
    tokensLoading: boolean; tokensLoaded: boolean; secret: string;
    tokens: { id: string; name: string; secondary: string; lastUsed: string }[];
    appsLoading: boolean; appsLoaded: boolean;
    apps: { id: string; name: string; logo: string; homepage: string; scopes: string; lastUsed: string }[];
  };
}
export type SettingsAction = 'change-name' | 'edit-avatar' | 'change-email' | 'change-role' | 'change-language'
  | 'sign-out-session' | 'generate-token' | 'revoke-token' | 'revoke-app' | 'enable-browser-notifications'
  | 'use-local-fonts' | 'refresh-local-fonts' | 'delete-account' | 'enable-two-factor' | 'disable-two-factor'
  | 'cancel-two-factor' | 'change-password' | 'retry-community' | 'claim-handle' | 'enable-libraries'
  | 'view-plans' | 'your-spaces' | 'learn-closed-captions' | 'privacy-policy' | 'retry-security' | 'retry-settings';
export interface SettingsPanelCommands {
  action(action: SettingsAction, opener: HTMLElement): void;
  tabChanged(tab: import('./panel-policy').SettingsTab): void;
  toggle(key: SettingsToggle, value: boolean): void;
  choose(group: string, value: string): void;
  theme(mode: SettingsPanelModel['theme']): void;
  confirmCode(code: string): Promise<boolean>;
  modalChanged(): void;
}
