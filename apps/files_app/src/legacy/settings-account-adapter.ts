import { createSettingsAccountStore, type SettingsAccountHost } from '../features/settings/account-store';
import type { SettingsFormResult } from '../features/settings/form-types';
import { subscribeFilesSession } from './session-adapter';

let host: SettingsAccountHost | null = null;
let unsubscribe = () => {};
const owner = createSettingsAccountStore({
  identity: () => host?.identity() || '',
  request: (url, init) => host ? host.request(url, init) : Promise.reject(new Error('Settings unavailable')),
  notify: message => host?.notify(message), changed: () => host?.changed(),
  profileChanged: profile => host?.profileChanged(profile),
  confirm: (message, options) => host?.confirm(message, options) || Promise.resolve(false),
  prompt: (message, initial, options) => host?.prompt(message, initial, options) || Promise.resolve(null),
  deleted: () => host?.deleted(),
});
function readonly<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  const copy = Array.isArray(value) ? value.map(readonly) : Object.fromEntries(Object.entries(value).map(([key, row]) => [key, readonly(row)]));
  return Object.freeze(copy) as T;
}
export function installSettingsAccountAliases() {
  for (const [name, key] of Object.entries({ accountProfile: 'profile', communityProfileState: 'community', totpState: 'totp', securityState: 'security', currentSessionId: 'currentSessionId' } as const)) {
    Object.defineProperty(window, name, { configurable: true, get: () => readonly(owner.snapshot()[key]) });
  }
}
export function connectSettingsAccount(next: SettingsAccountHost) {
  unsubscribe(); host = next; owner.sync();
  unsubscribe = subscribeFilesSession(() => { owner.sync(); host?.changed(); });
}
export function syncSettingsAccount() { owner.sync(); host?.changed(); }
export function settingsAccountSnapshot() { return readonly(owner.snapshot()); }
export function captureSettingsAccountProfile() { return owner.captureProfile(); }
export function hydrateSettingsAccountProfile(value: unknown, ticket?: ReturnType<typeof captureSettingsAccountProfile>) { return owner.hydrate(value, ticket); }
export function acceptSettingsAccountProfile(value: unknown) { owner.acceptProfile(value); }
export function acceptSettingsFormResult(result: SettingsFormResult) { owner.acceptForm(result); }
export function loadSettingsResource(kind: Parameters<typeof owner.load>[0], force = false) { return owner.load(kind, force); }
export function revokeSettingsResource(kind: Parameters<typeof owner.revoke>[0], id: string) { return owner.revoke(kind, id); }
export function editSettingsAccount(field: Parameters<typeof owner.edit>[0]) { return owner.edit(field); }
export function deleteSettingsAccount() { return owner.deleteAccount(); }
export function confirmSettingsTotp(code: string) { return owner.confirmTotp(code); }
export function clearSettingsSecrets() { owner.clearSecrets(); }
export function disposeSettingsAccount() { unsubscribe(); owner.dispose(); }
