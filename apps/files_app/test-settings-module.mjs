import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/settings/account-store'; export * from './src/features/settings/form-store'; export * from './src/features/settings/form-api'; export * from './src/features/settings/form-policy'; export * from './src/features/settings/panel-store'; export * from './src/features/settings/panel-policy'; export * from './src/features/settings/avatar-store'; export * from './src/features/settings/avatar-api'; export * from './src/features/settings/avatar-image';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022' });
export const settingsModule = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
export function settingsHarness(request = async () => Response.json({})) {
  let identity = 'account-a';
  const commits = [], dismissals = [], requests = [];
  const store = settingsModule.createSettingsFormStore({
    request: async (url, init) => { requests.push({ url, ...init }); return request(url, init); },
    identity: () => identity, commit: result => commits.push(result), dismissed: (kind, reason) => dismissals.push({ kind, reason }), external() {}, modalChanged() {},
  }, () => Date.parse('2030-01-01T00:00:00Z'));
  return { store, commits, dismissals, requests, identity: value => { identity = value; },
    open: (kind, extra = {}) => store.getState().open({ kind, identity, email: 'old@example.test', twoFactorAction: 'enable', ...extra }),
    edit: fields => { for (const [key, value] of Object.entries(fields)) store.getState().edit(key, value); },
  };
}
