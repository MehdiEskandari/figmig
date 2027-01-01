import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/session/initial-workspace';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { resolveInitialWorkspace: resolve } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
test('a single allowed URL workspace wins over preference and response order', () => {
  assert.deepEqual(resolve('?workspace=second', ['first', 'second'], 'first'), { workspaceId: 'second', source: 'url' });
  assert.deepEqual(resolve('?workspace=ws%2Fopaque%3Aid', ['first', 'ws/opaque:id'], 'first'), { workspaceId: 'ws/opaque:id', source: 'url' });
});
test('unknown, empty, duplicate and malformed workspace intents fall back without admitting a new id', () => {
  for (const query of ['', '?workspace=', '?workspace=private', '?workspace=first&workspace=second', '?workspace=second&workspace=second', '?workspace=%E0%A4%A']) {
    assert.deepEqual(resolve(query, ['first', 'second'], 'second'), { workspaceId: 'second', source: 'preference' });
  }
  assert.deepEqual(resolve('?workspace=ws%252Fopaque', ['first', 'ws/opaque'], 'first'), { workspaceId: 'first', source: 'preference' });
});
test('missing or invalid preferences choose the first current membership, or no workspace', () => {
  for (const saved of [undefined, null, [], {}, 1, '', 'old']) assert.deepEqual(resolve('', ['first', 'second'], saved), { workspaceId: 'first', source: 'first' });
  assert.deepEqual(resolve('?workspace=private', [], 'private'), { workspaceId: null, source: 'none' });
});
