import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/auth/auth-store'; export * from './src/features/auth/navigation'; export * from './src/features/auth/validation'; export * from './src/platform/session'; export * from './src/platform/api'; export * from './src/platform/oauth'; export * from '../../packages/session/src/oauth-return';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022' });
export const auth = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
export const deferred = () => { let resolve, reject; const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; }); return { promise, resolve, reject }; };
export const session = { user_id: 'fixture-user', email: 'fixture@example.test', display_name: 'Fixture', avatar_url: null, access_token: 'fixture-access', expires_at: Date.now() + 3600000, added_at: Date.now(), active: true };
export function fixture(overrides = {}, initial = {}) {
  const calls = [], commits = [], navigations = [], notices = [];
  const deps = { request: async (path, body, signal) => { calls.push({ path, body, signal }); return { status: 200, ok: true, body: { access_token: 'fixture-access', expires_in: 3600 } }; }, prepareSession: async () => session, commitSession: s => commits.push(s), navigate: path => navigations.push(path), storeVerificationNotice: () => notices.push(true), clearResetLocation() {}, saveLanguage() {}, now: () => 1000, returnPath: '/design/?doc=fixture', allowDevelopmentCodes: false, ...overrides };
  const store = auth.createAuthStore(deps, { mode: 'username', token: '', lang: 'en', ...initial });
  return { store, get: store.getState, calls, commits, navigations, notices };
}
export function fill(get, values) { for (const [field, value] of Object.entries(values)) get().setField(field, value); }
export function memoryStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key), values };
}
