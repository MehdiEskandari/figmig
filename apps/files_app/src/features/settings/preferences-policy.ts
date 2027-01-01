import { isSettingsPreferenceValid } from './panel-policy';
export type ThemeMode = 'light' | 'dark' | 'system';
export type SettingsRecord = Record<string, unknown> & { enhanceContrast: boolean; emailNotifications: boolean; draftsLibraries: boolean; activityDigests: boolean; productTips: boolean; twoFactor: boolean; localFonts: boolean; notificationPreferences: Record<string, unknown> };
export const toggleKeys: Readonly<Record<string, string>> = { emailNotifications: 'email.master', productTips: 'email.product_tips', activityDigests: 'email.activity_digests' };
export const radioMappings: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, boolean>>>>>> = {
  fileComments: {
    all: { 'email.comments.global.everything': true, 'email.comments.global.mentions': false, 'email.comments.global.nothing': false },
    mentions: { 'email.comments.global.everything': false, 'email.comments.global.mentions': true, 'email.comments.global.nothing': false },
    none: { 'email.comments.global.everything': false, 'email.comments.global.mentions': false, 'email.comments.global.nothing': true },
  },
  // The delivery service currently maps All and Response to the same boolean.
  invites: { all: { 'inapp.requests': true }, response: { 'inapp.requests': true }, none: { 'inapp.requests': false } },
  workspace: { all: { 'inapp.workspace': true, 'inapp.docs': true, 'inapp.share': true }, none: { 'inapp.workspace': false, 'inapp.docs': false, 'inapp.share': false } },
  userGroups: { shared: { 'inapp.user_groups': true, 'inapp.share': true }, resources: { 'inapp.user_groups': false, 'inapp.share': true }, none: { 'inapp.user_groups': false, 'inapp.share': false } },
};
export const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
export function themeMode(value: unknown): value is ThemeMode { return value === 'light' || value === 'dark' || value === 'system'; }
export function defaultSettings(): SettingsRecord { return { enhanceContrast: false, emailNotifications: true, draftsLibraries: false, activityDigests: true, productTips: true, twoFactor: false, localFonts: false, notificationPreferences: { fileComments: 'mentions', invites: 'all', communityComments: 'all', workspace: 'all', userGroups: 'shared' } }; }
export function decodeSettings(value: unknown): SettingsRecord {
  if (value != null && !record(value)) throw new Error('Could not read account settings. Try again.');
  const input = value || {}, defaults = defaultSettings();
  // /me PATCH replaces the object. Retain every unowned JSON field, including
  // unowned nested preference fields, instead of reconstructing a known subset.
  const settings: SettingsRecord = { ...input, ...defaults, notificationPreferences: { ...(record(input.notificationPreferences) ? input.notificationPreferences : {}), ...defaults.notificationPreferences } };
  for (const key of Object.keys(defaults)) if (typeof defaults[key] === 'boolean' && typeof input[key] === 'boolean') settings[key] = input[key];
  if (record(input.notificationPreferences)) for (const [group, value] of Object.entries(input.notificationPreferences)) {
    if (!(group in defaults.notificationPreferences) || (typeof value === 'string' && isSettingsPreferenceValid(group,value))) settings.notificationPreferences[group] = value;
  }
  return settings;
}
export function decodeDeliveryPrefs(value: unknown): Record<string, boolean> {
  if (!record(value) || !record(value.prefs) || Object.values(value.prefs).some(value => typeof value !== 'boolean')) throw new Error('Could not read notification preferences. Try again.');
  return { ...value.prefs } as Record<string, boolean>;
}
export function browserNotificationLabel(permission: NotificationPermission | 'unsupported') {
  return permission === 'unsupported' ? 'Browser notifications not supported here' : permission === 'granted' ? 'Browser notifications enabled (send test)' : permission === 'denied' ? 'Browser notifications blocked — change in site settings' : 'Enable browser notifications';
}
