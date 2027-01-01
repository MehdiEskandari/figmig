import { sharingLink, sharingEmbedSrc } from './sharing-links.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const titleRowSource = await readFile(new URL('../src/components/molecules/FileTitleRow.tsx', import.meta.url), 'utf8');
const headerStoreSource = await readFile(new URL('../src/features/file-header/store.ts', import.meta.url), 'utf8');
const headerAdapterSource = await readFile(new URL('./file-header-controller.js', import.meta.url), 'utf8');

test('React title preserves single-click, selected draft, commit/cancel and canonical engine ownership', () => {
  assert.match(titleRowSource, /id="sidebar-file-title-button"[\s\S]*?onClick=\{\(\) => state\.beginRename\(\)\}/);
  assert.doesNotMatch(titleRowSource, /onDoubleClick/);
  assert.doesNotMatch(viewerSource, /sidebarFileTitle(?:Button|Input)\?\.addEventListener/);
  assert.doesNotMatch(viewerSource, /state\.renamingFileTitle/);
  assert.match(headerStoreSource, /renaming: true, draft: get\(\)\.snapshot\.fileName/);
  assert.match(titleRowSource, /input\.current\?\.focus\(\);\s*input\.current\?\.select\(\);/);
  assert.match(titleRowSource, /event\.key === 'Enter'[\s\S]*?state\.commitRename\(\{ focusTrigger: true, session: renameSession \}\)/);
  assert.match(titleRowSource, /event\.key === 'Escape'[\s\S]*?state\.cancelRename\(\{ focusTrigger: true, session: renameSession \}\)/);
  assert.match(titleRowSource, /onBlur=\{[\s\S]*?state\.commitRename\(\{ session: renameSession \}\)/);
  assert.match(titleRowSource, /event\.nativeEvent\.isComposing/);
  assert.match(titleRowSource, /aria-label=\{`\$\{snapshot\.displayName\}, file name`\}/);
  assert.match(titleRowSource, /id="sidebar-file-title-input"[^>]*aria-label="File name"/);
  assert.match(headerAdapterSource, /startFileTitleRename: \(\) => ui\.beginFileRename\(\)/);
  assert.match(headerStoreSource, /host\.commitFileName\(name, context\)/);
  assert.match(viewerSource, /commitFileName: commitFileTitleRename/);
  assert.match(viewerSource, /function commitFileTitleRename\(value, contextKey\)[\s\S]*?contextKey !== fileHeaderContextKey\(\)[\s\S]*?setFileName\(nextName, \{ renameOperation: true \}\)[\s\S]*?persistLocalScene\(\)[\s\S]*?mirrorFileNameToRealtime\(nextName, previousName\)[\s\S]*?persistFileNameToBackend\(nextName, previousName\)/);
  assert.match(
    viewerSource,
    /function setFileName\(nextName, options = \{\}\) \{[\s\S]*?if \(!options\.renameOperation\) fileNamePersistence\?\.invalidate\(\);[\s\S]*?file_name: normalized,[\s\S]*?document\.title = `\$\{normalized\} - Figmig Viewer`;/,
  );
});

test('file title editing carrier matches the locked Figma border geometry', () => {
  const start = viewerCss.indexOf('.sidebar-file-header.is-renaming .sidebar-title-row {');
  const end = viewerCss.indexOf('}', start);
  const rule = viewerCss.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(rule, /min-height:\s*24px/);
  assert.match(rule, /padding:\s*0 4px/);
  assert.match(rule, /border:\s*1px solid #0c8ce9/);
  assert.match(rule, /border-radius:\s*5px/);
  assert.doesNotMatch(rule, /box-shadow/);
  assert.match(
    viewerCss,
    /\.sidebar-file-title-button\s*\{[^}]*cursor:\s*default;/s,
  );
});

const { outputFiles } = await build({ stdin: { contents: "export {sharingStore} from './src/features/sharing/store';export {SharingDialog} from './src/components/organisms/SharingDialog';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';", resolveDir: fileURLToPath(new URL('..', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const { sharingStore: store, SharingDialog, createElement, renderToStaticMarkup } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function sharing(prototype = false) {
  const context = { scopeKey: 'actor:doc', pageId: 'page', permissionKey: 'owner', available: true, prototype, documentId: 'doc', workspaceId: 'workspace', projectId: '', canInvite: true, canReview: true, canManagePublic: true };
  const engine = { context: () => context, snapshot: () => ({ fileName: 'File', role: 'owner', identity: { name: 'Owner', prototypeName: 'Owner', avatar: '', userId: 'me' }, links: { main: 'literal', embed: '<iframe />', dev: 'dev', prototype: 'proto' } }), beforeOpen() {}, loadMembers: async () => [], loadRequests: async () => [], loadPublic: async () => ({ enabled: true, tokens: [] }), copy: async () => true, requestsChanged() {}, hint() {}, focusTrigger() {} };
  store.getState().connect(engine); return { state: () => store.getState(), render: () => { const initial = store.getInitialState; store.getInitialState = store.getState; try { return renderToStaticMarkup(createElement(SharingDialog)); } finally { store.getInitialState = initial; } }, engine };
}
test('Share React modal preserves focus/reset, disabled password and live feature-flag ownership', async () => {
  const h = sharing(); h.state().show(); await tick();
  assert.match(h.render(), /class="share-modal-stack"[^>]*data-share-modal-shell=""[^>]*aria-labelledby="share-modal-title"[^>]*role="dialog"[^>]*aria-modal="true"/);
  assert.equal(h.state().focus.target, 'main');
  h.state().showSettings(); assert.equal(h.state().focus.target, 'settings');
  const settings = h.render(); assert.match(settings, /share-modal-stack--settings/); assert.match(settings, /aria-labelledby="share-settings-title"/);
  assert.match(settings, /data-share-settings-password=""[^>]*aria-describedby="share-settings-password-policy"[^>]*disabled=""/);
  assert.match(settings, /Password-protected links aren’t available in this invite-only beta\./);
  h.state().showMain(); assert.equal(h.state().focus.target, 'main');
  h.engine.loadPublic = async () => ({ enabled: false, tokens: [] }); await h.state().refreshPublic(); assert.match(h.render(), /Public links are off/); h.state().showSettings(); assert.equal(h.state().view, 'main');
  assert.doesNotMatch(viewerSource, /function (?:focusShareMainModal|showShareMainModalView|openShareSettingsModal)\(/);
  assert.doesNotMatch(viewerSource, /shareModalRoot\??\.innerHTML|state\.shareModal/); h.state().disconnect();
});
test('prototype Share preserves actual main/copied/embed components and native scaling URL generation', async () => {
  const h = sharing(true); h.state().show(); await tick(); const initial = h.render();
  assert.match(initial, />Share this prototype<\/h2>/); assert.match(initial, /class="share-modal-banner" role="status"/); assert.match(initial, />Who has access<\/h2>/); assert.match(initial, /share-modal-card--bottom[\s\S]*share-modal-close-button--prototype/);
  assert.equal(await h.state().copy('main'), true); const copied = h.render(); assert.match(copied, /role="status" aria-live="polite" data-share-modal-action="copy-link"/); assert.match(copied, />Link copied!<\/span>/); assert.doesNotMatch(copied, /inspector-visually-hidden[^>]*role="status">Link copied!/);
  h.state().showEmbed(); const embed = h.render(); assert.match(embed, /share-modal-stack--prototype-embed/); assert.match(embed, /<\/section><button class="share-modal-close-button share-modal-close-button--prototype"/); assert.equal(h.state().focus.target, 'embed');
  const link = sharingLink({
    href: 'https://studio.example/design/?doc=doc-7&branch-id=v2&debug=1&token=secret#transient',
    mode: 'prototype', frame: { id: '1:2', pageId: '4:5', type: 'FRAME' },
  });
  const url = new URL(sharingEmbedSrc({ link, prototype: true, scaleMode: 'fit', contentScaling: 'responsive' }));
  assert.equal(url.origin, 'https://studio.example');
  assert.equal(url.pathname, '/proto/');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    doc: 'doc-7', 'branch-id': 'v2', 'prototype-flow-session': '1:2', 'prototype-flow-session-mode': 'present',
    'embed-host': 'share', scaling: 'scale-down', 'content-scaling': 'responsive',
  });
  assert.equal(new URLSearchParams(url.hash.slice(1)).get('selection'), '1-2');
  h.state().disconnect();
});

test('editor embeds use the local manifest path, selection and page without leaking query credentials', () => {
  const link = sharingLink({
    href: 'http://localhost:8123/design/?manifest=%2Fjobs%2Fjob-7%2Fmanifest.json%3Ftoken%3Dsecret',
    pageId: '1:2', selectionId: '3:4',
  });
  const url = new URL(sharingEmbedSrc({ link, prototype: false }));
  assert.equal(url.origin, 'http://localhost:8123');
  assert.equal(url.pathname, '/design/');
  assert.deepEqual(Object.fromEntries(url.searchParams), { manifest: '/jobs/job-7/manifest.json', 'embed-host': 'share' });
  assert.deepEqual(Object.fromEntries(new URLSearchParams(url.hash.slice(1))), { page: '1:2', selection: '3:4' });
});
