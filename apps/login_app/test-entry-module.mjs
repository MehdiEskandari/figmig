import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/account-entry/handoffs'; export * from './src/features/account-entry/entry-store'; export * from './src/features/account-entry/types'; export * from './src/platform/session-client'; export * from './src/platform/browser-storage';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022' });
export const entry = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
export { memoryStorage, deferred } from './test-auth-module.mjs';
