import { createUiPreferencesStore } from '../features/ui-preferences/store';
import type { UiPreferencesHost } from '../features/ui-preferences/types';

let store: ReturnType<typeof createUiPreferencesStore> | null = null;
let dispose: (() => void) | null = null;
export function connectFilesUiPreferences(host: UiPreferencesHost) {
  dispose?.();
  const next = createUiPreferencesStore(host);
  store = next;
  const onHide = (event: PageTransitionEvent) => { if (!event.persisted) cleanup(); };
  const cleanup = () => {
    next.getState().dispose();
    window.removeEventListener('pagehide', onHide);
    if (store === next) { store = null; dispose = null; }
  };
  window.addEventListener('pagehide', onHide);
  dispose = cleanup;
  return cleanup;
}
export const readFilesUiPreferences = () => store?.getState().read() || Object.freeze({});
export const saveFilesUiPreference = (key: unknown, value: unknown) => store?.getState().save(key, value) || false;
export const hydrateFilesUiPreferences = () => store?.getState().hydrate() || Promise.resolve(false);
export const flushFilesUiPreferences = () => store?.getState().flush() || Promise.resolve();
export const syncFilesUiPreferences = () => store?.getState().sync();
export const disposeFilesUiPreferences = () => dispose?.();

export const persistFilesUiPreference = (key: unknown, value: unknown) => store?.getState().saveAndFlush(key, value) || Promise.resolve(false);
