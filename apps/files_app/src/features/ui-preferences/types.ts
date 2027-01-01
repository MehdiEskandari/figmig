export const UI_PREFERENCES_STORAGE_KEY = 'figma.ui_prefs';
export const UI_PREFERENCES_OWNER_KEY = 'figma.ui_prefs.owner';
export const UI_PREFERENCE_KEYS = [
  'workspaceId', 'pageRoute', 'viewMode', 'sort', 'order', 'projectSort',
  'projectOrder', 'draftsSort', 'draftsOrder', 'sharedWith', 'audience',
  'organizations', 'sharedDate', 'orgFilterId',
] as const;
export type UiPreferenceKey = typeof UI_PREFERENCE_KEYS[number];
export type UiPreferences = Readonly<Partial<Record<UiPreferenceKey, string>>>;
export type UiPreferencesPatch = Partial<Record<UiPreferenceKey, string | null>>;

export interface UiPreferencesHost {
  // A stable account id/subject, never an access token. Refreshing the same
  // account's token must not replace its preference lifecycle.
  identity(): string;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  request(path: string, init?: RequestInit): Promise<Response>;
  schedule?(callback: () => void, delay: number): ReturnType<typeof setTimeout>;
  cancel?(timer: ReturnType<typeof setTimeout>): void;
}

export function preferenceObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}
export function isUiPreferenceKey(key: unknown): key is UiPreferenceKey {
  return typeof key === 'string' && UI_PREFERENCE_KEYS.some(candidate => candidate === key);
}
// Each feature owns the allowed values for its own keys. The persistence
// boundary rejects malformed types, without coercing e.g. ['trash'] to a route.
export function parseUiPreferences(value: unknown): UiPreferences {
  const record = preferenceObject(value), prefs: Partial<Record<UiPreferenceKey, string>> = {};
  if (record) for (const key of UI_PREFERENCE_KEYS) {
    if (Object.hasOwn(record, key) && typeof record[key] === 'string' && record[key] !== '') prefs[key] = record[key];
  }
  return Object.freeze(prefs);
}
