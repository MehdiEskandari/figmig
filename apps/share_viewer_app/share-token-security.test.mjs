import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const [
  landing,
  loader,
  sharingAdapter,
  sharingStore,
  sharingAccess,
  filesWorkflow,
  filesBootstrap,
  apiApp,
  apiSettings,
  apiHandlers,
  apiShare,
  protocol,
  converter,
] = await Promise.all([
  readFile(new URL('./index.html', import.meta.url), 'utf8'),
  readFile(new URL('../viewer_app/viewer-loader.js', import.meta.url), 'utf8'),
  readFile(new URL('../viewer_app/viewer-app/sharing-react-adapter.js', import.meta.url), 'utf8'),
  readFile(new URL('../viewer_app/src/features/sharing/store.ts', import.meta.url), 'utf8'),
  readFile(new URL('../viewer_app/src/components/molecules/SharingAccess.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../files_app/file-context-workflow.js', import.meta.url), 'utf8'),
  readFile(new URL('../files_app/src/features/session/context-store.ts', import.meta.url), 'utf8'),
  readFile(new URL('../../backend/crates/figma-api/src/app.rs', import.meta.url), 'utf8'),
  readFile(new URL('../../backend/crates/figma-api/src/app_settings.rs', import.meta.url), 'utf8'),
  readFile(new URL('../../backend/crates/figma-api/src/handlers.rs', import.meta.url), 'utf8'),
  readFile(new URL('../../backend/crates/figma-api/src/share.rs', import.meta.url), 'utf8'),
  readFile(new URL('../../backend/crates/figma-protocol/src/rest.rs', import.meta.url), 'utf8'),
  readFile(new URL('../converter_app/server.py', import.meta.url), 'utf8'),
]);

test('share bearer is synchronously stripped from a fragment into tab storage', () => {
  assert.match(landing, /PUBLIC_SHARE_TOKEN_PATTERN = \/\^fmshr_/);
  assert.match(landing, /window\.sessionStorage\.setItem\(PENDING_PUBLIC_SHARE_STORAGE_KEY/);
  const captureIndex = landing.indexOf('const capture = captureShareFragment();');
  const fetchIndex = landing.indexOf('const preview = await loadPreview(token);');
  assert.ok(captureIndex >= 0 && fetchIndex > captureIndex, 'fragment capture must precede preview fetch');
  const replaceIndex = landing.indexOf('window.history.replaceState(', landing.indexOf('function captureShareFragment'));
  const storeIndex = landing.indexOf('storePendingShareToken(values[0])');
  assert.ok(replaceIndex >= 0 && storeIndex > replaceIndex, 'URL stripping must precede credential storage/use');
  assert.match(landing, /legacyPath \|\| legacyQuery \|\| legacyRawHash/);
  assert.match(landing, /return `\$\{LOGIN_PATH\}\?return=\$\{encodeURIComponent\('\/share\/'\)\}`/);
  assert.doesNotMatch(landing, /\?returnTo=/);
});

test('share API exchanges use fixed paths and JSON bodies only', () => {
  for (const source of [landing, loader]) {
    assert.match(source, /\/v1\/share\/inspect/);
    assert.match(source, /\/v1\/share\/session/);
    assert.doesNotMatch(source, /\/v1\/share\/\$\{encodeURIComponent/);
    assert.doesNotMatch(source, /\/share\/\?token=/);
  }
  assert.match(apiApp, /"\/v1\/share\/inspect", post\(share::share_preview\)/);
  assert.match(apiApp, /"\/v1\/share\/session", post\(share::share_session\)/);
  assert.doesNotMatch(apiApp, /"\/v1\/share\/\{token\}/);
  assert.match(apiShare, /Json\(req\): Json<SharePreviewRequest>/);
  assert.match(apiShare, /lookup_active_share\(&state\.pg, &req\.token\)/);
  assert.match(protocol, /pub struct SharePreviewRequest \{[\s\S]*?pub token: String/);
  assert.match(protocol, /pub struct ShareSessionRequest \{[\s\S]*?pub token: String/);
});

test('all generated and recovery links keep the bearer in a named fragment', async () => {
  assert.match(apiShare, /format!\("\{trimmed\}\/share\/#share=\{token\}"\)/);
  assert.match(loader, /`\/share\/#share=\$\{encodeURIComponent\(token\)\}`/);
  // Files owns the copyable public link. Exercise its typed validator with
  // a simulated server response instead of looking for old editor markup.
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../files_app/src/features/public-links/api.ts', import.meta.url))],
    bundle: true, write: false, platform: 'node', format: 'esm',
  });
  const { createPublicLink } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
  const origin = 'https://app.example.test';
  const token = 'fmshr_' + 'a'.repeat(43);
  const create = share_url => createPublicLink(
    async () => Response.json({ id: 'public-1', role: 'viewer', token, share_url }),
    'doc', origin, new AbortController().signal, Date.now,
  );
  const url = origin + '/share/#share=' + token;
  assert.equal((await create(url)).url, url);
  for (const invalid of [origin + '/share/' + token, origin + '/share/?token=' + token,
    origin + '/share/?token=' + token + '#share=' + token, url + 'extra',
    'https://other.example.test/share/#share=' + token]) {
    await assert.rejects(create(invalid), /could not be verified/);
  }
  assert.doesNotMatch(apiShare, /format!\("\{trimmed\}\/share\/\{token\}"\)/);
});

test('development server serves only the exact share landing path', () => {
  assert.match(converter, /if path == "\/share\/":[\s\S]*?_serve_static\(SHARE_VIEWER_ROOT/);
  assert.match(converter, /if path\.startswith\("\/share\/"\):[\s\S]*?send_error\(HTTPStatus\.NOT_FOUND\)/);
});

test('invite-only beta keeps public sharing fail-closed in backend and UI', () => {
  assert.match(
    apiSettings,
    /pub fn public_share_enabled\(\) -> bool \{\s*env_bool\("PUBLIC_SHARE_ENABLED"\)\.unwrap_or\(false\)/,
  );
  assert.match(apiHandlers, /"public_share"\.into\(\),\s*crate::app_settings::public_share_enabled\(\)/);
  assert.match(apiShare, /fn require_public_share_enabled\(\)[\s\S]*?Err\(ApiError::NotFound\)/);
  assert.equal((apiShare.match(/require_public_share_enabled\(\)\?;/g) || []).length, 3);

  assert.match(sharingStore, /publicLoaded: false, publicEnabled: false/);
  assert.match(sharingStore, /publicLoaded: true, publicEnabled: false, tokens: \[\]/);
  assert.match(sharingAdapter, /flags\?\.flags\?\.public_share === true/);
  assert.match(sharingAccess, /Public links are off/);
  assert.match(filesWorkflow, /options\.publicShareEnabled === true/);
  assert.match(filesBootstrap, /publicShare: false/);
  assert.match(filesBootstrap, /publicShare: flags\?\.public_share === true/);
});
