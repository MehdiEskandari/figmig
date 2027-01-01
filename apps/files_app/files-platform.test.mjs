import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { transform } from 'esbuild';
import { filesPlatformSource } from '../../scripts/files-platform-plugin.mjs';
import { installFilesHostFixture } from '../../scripts/files-host-fixture.mjs';

const source = await filesPlatformSource();
const compiled = await transform(source, { format: 'cjs', target: 'es2020' });

test('Files platform compiles into the application scope and preserves the pre-auth execution guard', () => {
  const context = vm.createContext({ module: { exports: {} }, document: { documentElement: { dataset: { figmigAuthRedirect: 'true' } } } });
  vm.runInContext(compiled.code, context);
  context.module.exports.startFilesPlatform();
  assert.equal(context.document.documentElement.dataset.filesPlatformState, undefined);
  assert.equal(context.renderCards, undefined);
  assert.equal(context.loadUiPrefs, undefined);
  assert.doesNotMatch(source, /loadScriptSequentially|files-core\.js|createElement\(['"]script|\beval\(/);
});

test('anonymous ingress prevents cached platform startup from replacing the pending Login redirect', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  const gate = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const redirects = [], storage = { getItem: () => null, removeItem() {} };
  const document = { documentElement: { style: {}, dataset: {} } };
  const window = { sessionStorage: storage, localStorage: storage,
    location: { pathname: '/files/', search: '?billing=success', hash: '#drafts', replace: value => redirects.push(value) } };
  const context = vm.createContext({ module: { exports: {} }, window, document, URLSearchParams });
  vm.runInContext(gate, context);
  assert.equal(document.documentElement.dataset.figmigAuthRedirect, 'true');
  assert.equal(redirects.length, 1);
  assert.equal(new URL(redirects[0], 'https://app.test').searchParams.get('return'), '/files/?billing=success#drafts');
  vm.runInContext(compiled.code, context);
  context.module.exports.startFilesPlatform();
  assert.equal(redirects.length, 1);
  assert.equal(window.FigmigFilesHost, undefined);
  assert.equal(document.documentElement.dataset.filesPlatformState, undefined);
});

test('the browser fixture preserves existing typed aliases and forwards only deliberate host commands', async () => {
  const existing = () => 'typed';
  const browserWindow = { loadUiPrefs: existing };
  await installFilesHostFixture({ addInitScript: async (install, payload) => {
    vm.runInNewContext(`(${install.toString()})(payload)`, { window: browserWindow, payload });
  } });
  assert.equal(browserWindow.loadUiPrefs, existing);
  assert.equal(browserWindow.renderCards, undefined);
  let role = '';
  browserWindow.FigmigFilesHost = { renderCards: () => 'rendered', setProjectTrashFixtureRole: value => { role = value; } };
  assert.equal(browserWindow.renderCards(), 'rendered');
  browserWindow.projectTrashFixtureRole = 'viewer';
  assert.equal(role, 'viewer');
  assert.equal(browserWindow.notificationState, undefined);
});

test('a failed application download reports a stable error and retires its entry listeners', async () => {
  const entryGuard = await readFile(new URL('./files-entry-guard.js', import.meta.url), 'utf8');
  const listeners = new Map(), attributes = {}, grid = { setAttribute: (key,value) => { attributes[key]=value; } };
  const document = { documentElement: { dataset: {} }, getElementById: id => id === 'files-grid' ? grid : null,
    addEventListener: (type, handler) => listeners.set(type, handler), removeEventListener: type => listeners.delete(type) };
  class HTMLScriptElement { constructor(id) { this.id=id; } }
  vm.runInNewContext(entryGuard, { document, HTMLScriptElement });
  listeners.get('error')({ target: new HTMLScriptElement('unrelated') });
  assert.equal(listeners.size, 2);
  listeners.get('error')({ target: new HTMLScriptElement('files-application-entry') });
  assert.equal(document.documentElement.dataset.filesPlatformState, 'failed');
  assert.equal(attributes['aria-busy'], 'false');
  assert.equal(attributes.role, 'alert');
  assert.match(grid.textContent, /refresh/i);
  assert.equal(listeners.size, 0);
});
