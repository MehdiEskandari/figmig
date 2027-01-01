import { createStore } from 'zustand/vanilla';
import { isUiPreferenceKey, parseUiPreferences, preferenceObject, UI_PREFERENCE_KEYS, UI_PREFERENCES_OWNER_KEY, UI_PREFERENCES_STORAGE_KEY,
  type UiPreferences, type UiPreferencesHost, type UiPreferencesPatch } from './types';

interface PreferencesState {
  identity: string;
  prefs: UiPreferences;
  hydrated: boolean;
  loading: boolean;
  saving: boolean;
  loadError: boolean;
  saveError: boolean;
  sync(): void;
  read(): UiPreferences;
  save(key: unknown, value: unknown): boolean;
  hydrate(): Promise<boolean>;
  flush(): Promise<void>;
  saveAndFlush(key: unknown, value: unknown): Promise<boolean>;
  dispose(): void;
}
type ReadTask = { controller: AbortController; promise: Promise<boolean> };
type WriteTask = { controller: AbortController; promise: Promise<void> };
const empty = (): UiPreferences => Object.freeze({});
const hasKeys = (patch: UiPreferencesPatch) => Object.keys(patch).length > 0;
function applyPatch(prefs: UiPreferences, patch: UiPreferencesPatch): UiPreferences {
  const next = { ...prefs };
  for (const key of UI_PREFERENCE_KEYS) {
    const value = patch[key];
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  return Object.freeze(next);
}

export function createUiPreferencesStore(host: UiPreferencesHost) {
  let disposed = false, initialized = false, generation = 0;
  let legacyOwner = '', timer: ReturnType<typeof setTimeout> | null = null;
  let readTask: ReadTask | null = null, writeTask: WriteTask | null = null;
  let pending: UiPreferencesPatch = {};
  const schedule = host.schedule || ((callback, delay) => setTimeout(callback, delay));
  const cancel = host.cancel || clearTimeout;
  const identity = () => { try { return host.identity(); } catch { return ''; } };
  function localRecord(): Record<string, unknown> {
    try { return preferenceObject(JSON.parse(host.storage.getItem(UI_PREFERENCES_STORAGE_KEY) || '{}')) || {}; }
    catch { return {}; }
  }
  function readLocal(account: string): UiPreferences {
    if (!account) return empty();
    let owner = '';
    try { owner = host.storage.getItem(UI_PREFERENCES_OWNER_KEY) || ''; } catch { /* Storage is optional. */ }
    if (owner && owner !== account || !owner && legacyOwner && legacyOwner !== account) return empty();
    const prefs = parseUiPreferences(localRecord());
    if (!owner) {
      // Adopt a legacy device blob once. The companion key scopes only the
      // documented Files preferences; theme and unrelated settings stay global.
      legacyOwner = account;
      try { host.storage.setItem(UI_PREFERENCES_OWNER_KEY, account); } catch { /* In-memory ownership still fences this lifetime. */ }
    }
    return prefs;
  }
  function clearTimer() {
    if (timer !== null) cancel(timer);
    timer = null;
  }
  function stop() {
    generation++; clearTimer(); pending = {};
    const reading = readTask, writing = writeTask;
    readTask = null; writeTask = null;
    reading?.controller.abort(); writing?.controller.abort();
  }

  return createStore<PreferencesState>()((set, get) => {
    const current = (ticket: number, account: string) => !disposed && generation === ticket && account !== '' && get().identity === account && identity() === account;
    function persist(prefs: UiPreferences, ticket: number, account: string) {
      if (!current(ticket, account)) return;
      const record = localRecord();
      // Do not erase unrelated/device-global keys when changing account.
      for (const key of UI_PREFERENCE_KEYS) delete record[key];
      Object.assign(record, prefs);
      try {
        // A failed/partial storage write must not label the previous account's
        // blob as this account's defaults. An interrupted handoff fails closed.
        host.storage.setItem(UI_PREFERENCES_OWNER_KEY, '!pending');
        if (!current(ticket, account)) return;
        host.storage.setItem(UI_PREFERENCES_STORAGE_KEY, JSON.stringify(record));
        if (current(ticket, account)) host.storage.setItem(UI_PREFERENCES_OWNER_KEY, account);
      } catch { /* State and server persistence remain usable in private mode. */ }
    }
    function queue() {
      clearTimer();
      const ticket = generation, account = get().identity;
      if (!get().hydrated || !current(ticket, account) || !hasKeys(pending)) return;
      timer = schedule(() => { timer = null; if (current(ticket, account)) void get().flush(); else get().sync(); }, 500);
    }
    return {
      identity: '', prefs: empty(), hydrated: false, loading: false, saving: false, loadError: false, saveError: false,
      sync() {
        if (disposed) return;
        const account = identity();
        if (initialized && get().identity === account) return;
        initialized = true; stop();
        set({ identity: account, prefs: readLocal(account), hydrated: false, loading: false, saving: false, loadError: false, saveError: false });
      },
      read() { get().sync(); return get().prefs; },
      save(key, value) {
        if (disposed || !isUiPreferenceKey(key) || value !== undefined && value !== null && typeof value !== 'string') return false;
        get().sync();
        const account = get().identity, ticket = generation;
        if (!current(ticket, account)) return false;
        const change = value === undefined || value === null || value === '' ? null : value;
        pending = { ...pending, [key]: change };
        const prefs = applyPatch(get().prefs, { [key]: change });
        set({ prefs }); persist(prefs, ticket, account); queue();
        return true;
      },
      hydrate() {
        if (disposed) return Promise.resolve(false);
        get().sync();
        if (get().hydrated) return Promise.resolve(true);
        if (readTask) return readTask.promise;
        const account = get().identity, ticket = generation;
        if (!current(ticket, account)) return Promise.resolve(false);
        const task: ReadTask = { controller: new AbortController(), promise: Promise.resolve(false) };
        readTask = task; set({ loading: true, loadError: false });
        // Install ownership before the request starts, including synchronous
        // transport failures. Explicit edits made before/during hydration win
        // over old saved defaults and are PATCHed after the server read.
        task.promise = Promise.resolve().then(async () => {
          try {
            if (!current(ticket, account)) return false;
            const response = await host.request('/v1/me/ui-preferences', { signal: task.controller.signal });
            if (!current(ticket, account) || task.controller.signal.aborted) return false;
            if (!response.ok) throw new Error('Preferences unavailable');
            const body = preferenceObject(await response.json());
            if (!current(ticket, account) || task.controller.signal.aborted) return false;
            if (!body || !preferenceObject(body.prefs)) throw new Error('Invalid preferences');
            const server = parseUiPreferences(body.prefs), local = get().prefs;
            const localOnly: UiPreferencesPatch = {};
            for (const key of UI_PREFERENCE_KEYS) if (local[key] !== undefined && !Object.hasOwn(server, key)) localOnly[key] = local[key];
            pending = { ...localOnly, ...pending };
            const prefs = applyPatch({ ...local, ...server }, pending);
            persist(prefs, ticket, account);
            if (!current(ticket, account)) return false;
            set({ prefs, hydrated: true, loading: false, loadError: false });
            void get().flush();
            return true;
          } catch {
            if (current(ticket, account)) set({ loading: false, loadError: true });
            return false;
          } finally {
            if (readTask === task) readTask = null;
            if (!disposed && identity() !== get().identity) get().sync();
          }
        });
        return task.promise;
      },
      flush() {
        if (disposed) return Promise.resolve();
        get().sync(); clearTimer();
        if (writeTask) return writeTask.promise;
        const account = get().identity, ticket = generation;
        if (!get().hydrated || !current(ticket, account) || !hasKeys(pending)) return Promise.resolve();
        const payload = pending; pending = {};
        const task: WriteTask = { controller: new AbortController(), promise: Promise.resolve() };
        writeTask = task; set({ saving: true, saveError: false });
        task.promise = Promise.resolve().then(async () => {
          let succeeded = false;
          try {
            if (!current(ticket, account)) return;
            const response = await host.request('/v1/me/ui-preferences', { method: 'PATCH', signal: task.controller.signal, body: JSON.stringify({ prefs: payload }) });
            if (!current(ticket, account) || task.controller.signal.aborted) return;
            if (!response.ok) throw new Error('Preferences were not saved');
            succeeded = true; set({ saveError: false });
          } catch {
            if (!current(ticket, account)) return;
            // Keep unsaved keys for an explicit retry/next edit. Newer edits
            // take precedence, and only one PATCH may run per account epoch.
            pending = { ...payload, ...pending }; set({ saveError: true });
          } finally {
            if (writeTask === task) {
              writeTask = null;
              if (current(ticket, account)) { set({ saving: false }); if (succeeded) queue(); }
            }
            if (!disposed && identity() !== get().identity) get().sync();
          }
        });
        return task.promise;
      },
      async saveAndFlush(key, value) {
        if (!get().save(key, value)) return false;
        const ticket = generation, account = get().identity;
        if (!get().hydrated && !(await get().hydrate())) return false;
        do {
          await get().flush();
          if (!current(ticket, account) || get().saveError) return false;
        } while (writeTask || hasKeys(pending));
        if (!isUiPreferenceKey(key)) return false;
        const expected = value === undefined || value === null || value === '' ? undefined : value;
        return current(ticket, account) && get().prefs[key] === expected;
      },
      dispose() {
        if (disposed) return;
        disposed = true; stop();
        set({ identity: '', prefs: empty(), loading: false, saving: false, hydrated: false, loadError: false, saveError: false });
      },
    };
  });
}
