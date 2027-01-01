import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/notifications/api'; export * from './src/features/notifications/store'; export * from './src/features/notifications/controller'; export * from './src/features/notifications/policy';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
export const feature = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
export const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
export const flush = () => new Promise(resolve => setImmediate(resolve));
export const row = (id, extra = {}) => feature.decodeNotification({ id, kind: 'comment.reply', workspace_id: 'w1', read_at: null, created_at: '2026-10-01T12:00:00Z', ...extra });
export const page = (rows, cursor = null, unreadCount = rows.filter(item => !item.read_at).length) => ({ rows, cursor, unreadCount });
export function harness() {
  const scope = { identity: 'account-a', userId: 'a', sources: [{ id: 'w1', label: 'One' }, { id: 'w2', label: 'Two' }], stored: null }, effects = [], requests = [];
  const api = Object.fromEntries(['list','count','read','readAll','decide','decline','view','verify','ticket'].map(name => [name, (...args) => { const task = deferred(); requests.push({ name, args, ...task }); return task.promise; }]));
  const host = { identity: () => scope.identity, userId: () => scope.userId, sources: () => scope.sources, readSource: () => scope.stored, saveSource: (...args) => effects.push(['save',...args]), now: () => Date.parse('2026-10-01T12:00:00Z'),
    confirmReadAll: async () => true, toast: message => effects.push(['toast',message]), dismiss: () => effects.push(['dismiss']), navigate: (...args) => effects.push(['navigate',...args]), viewerPath: '/design/',
    documentsChanged: (...args) => effects.push(['documents',...args]), workspaceLeft: id => effects.push(['left',id]), refreshAccount: async () => effects.push(['account']) };
  const store = feature.createNotificationsStore(api, host), state = () => store.getState(); state().syncActor();
  const pending = (name, index = -1) => requests.filter(item => item.name === name).at(index);
  const seed = async (rows, cursor = null, count = rows.length) => { const promise = state().load(); pending('list').resolve(page(rows,cursor,count)); await promise; };
  return { scope, effects, requests, api, host, store, state, pending, seed };
}
