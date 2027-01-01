import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '../..');

function directiveSources(policy, directive) {
  const value = policy.match(new RegExp(`(?:^|;)\\s*${directive}\\s+([^;]+)`))?.[1] || '';
  return value.trim().split(/\s+/u).filter(Boolean);
}

test('production CSP uses bounded image, font, and media origins', async () => {
  const nginx = await fs.readFile(
    path.join(repositoryRoot, 'deploy/production/nginx.conf'),
    'utf8',
  );
  const policies = [...nginx.matchAll(/add_header\s+Content-Security-Policy\s+"([^"]+)"\s+always;/gu)]
    .map((match) => match[1]);
  assert.equal(policies.length, 1, 'production edge must publish one auditable CSP');
  const [policy] = policies;

  assert.deepEqual(
    directiveSources(policy, 'img-src'),
    ["'self'", 'data:', 'blob:'],
  );
  assert.deepEqual(
    directiveSources(policy, 'font-src'),
    ["'self'", 'data:', 'blob:'],
  );
  assert.deepEqual(
    directiveSources(policy, 'media-src'),
    ["'self'", 'blob:', 'data:'],
  );

  for (const directive of ['img-src', 'font-src', 'media-src']) {
    const sources = directiveSources(policy, directive);
    assert.ok(!sources.some((source) => ['*', 'http:', 'https:'].includes(source)));
  }
  assert.match(policy, /script-src-attr 'none'/u);
  assert.doesNotMatch(directiveSources(policy, 'script-src').join(' '), /'unsafe-(?:inline|eval)'/u);
});

test('Files React view-mode choices are fixed literals and have no query reflection path', async () => {
  const filesRoot = path.join(repositoryRoot, 'apps/files_app');
  const control = await fs.readFile(path.join(filesRoot, 'src/components/molecules/CollectionViewToggle.tsx'), 'utf8');
  assert.match(control, /\(\['grid', 'list'\] as const\)\.map\(\(mode\)/u);
  assert.match(control, /name="files-view-mode"[^\n]*value=\{mode\}/u);
  assert.doesNotMatch(control, /dangerouslySetInnerHTML|URLSearchParams|location\.search/u);

  const moduleDirectories = [
    path.join(filesRoot, 'modules'),
    path.join(filesRoot, 'src'),
  ];
  const pending = [...moduleDirectories];
  const JavaScriptSources = [];
  while (pending.length > 0) {
    const candidate = pending.pop();
    const stat = await fs.stat(candidate);
    if (stat.isDirectory()) {
      for (const entry of await fs.readdir(candidate)) pending.push(path.join(candidate, entry));
    } else if (/\.(?:js|mjs|ts|tsx)$/u.test(candidate)) {
      JavaScriptSources.push(await fs.readFile(candidate, 'utf8'));
    }
  }
  assert.doesNotMatch(
    JavaScriptSources.join('\n'),
    /(?:URLSearchParams|location\.search)[^\n;]*files-view-mode|files-view-mode[^\n;]*(?:URLSearchParams|location\.search)/u,
  );
});

test('Files avatar uploads use a same-origin API and never prompt for a remote image URL', async () => {
  const [api, picker, plan] = await Promise.all([
    fs.readFile(path.join(repositoryRoot, 'apps/files_app/src/features/settings/avatar-api.ts'), 'utf8'),
    fs.readFile(path.join(repositoryRoot, 'apps/files_app/src/features/settings/avatar-image.ts'), 'utf8'),
    fs.readFile(path.join(repositoryRoot, 'apps/files_app/modules/modals/plan.js'), 'utf8'),
  ]);
  assert.match(api, /request\('\/v1\/me\/avatar', \{ method: 'POST', body: form, signal \}/u);
  assert.match(picker, /image\/png/u);
  assert.doesNotMatch(plan, /showAppPromptModal\(['"][^'"]*Avatar URL/u);
  assert.doesNotMatch(api, /fetch\(.*avatar_url/u);
});

test('same-origin storage proxy keeps MinIO signature boundaries explicit', async () => {
  const compose = await fs.readFile(
    path.join(repositoryRoot, 'deploy/production/compose.yml'),
    'utf8',
  );
  const nginx = await fs.readFile(
    path.join(repositoryRoot, 'deploy/production/nginx.conf'),
    'utf8',
  );
  assert.match(compose, /S3_PUBLIC_BASE: \$\{FIGMIG_PUBLIC_BASE_URL\}\/storage/u);
  assert.match(nginx, /location \^~ \/storage\/ \{/u);
  assert.match(nginx, /limit_except GET HEAD \{ deny all; \}/u);
  assert.match(nginx, /proxy_pass http:\/\/minio:9000\//u);
  assert.match(nginx, /proxy_set_header Host \$proxy_host/u);
  assert.match(nginx, /proxy_set_header Authorization ""/u);
  assert.match(nginx, /proxy_set_header Cookie ""/u);
});

test('production redirects do not expose the internal TLS listener port', async () => {
  const nginx = await fs.readFile(
    path.join(repositoryRoot, 'deploy/production/nginx.conf'),
    'utf8',
  );
  assert.match(nginx, /listen 8443 ssl;[\s\S]*?absolute_redirect off;/u);
  assert.match(nginx, /location = \/ \{\s*return 308 \/files\/;\s*\}/u);
});

test('production viewer cannot auto-connect to the local agent bridge', async () => {
  const [viewerHtml, buildSource, verifierSource] = await Promise.all([
    fs.readFile(path.join(repositoryRoot, 'apps/viewer_app/index.html'), 'utf8'),
    fs.readFile(path.join(repositoryRoot, 'scripts/production/build-web.mjs'), 'utf8'),
    fs.readFile(path.join(repositoryRoot, 'scripts/production/verify-web-dist.mjs'), 'utf8'),
  ]);

  assert.match(
    viewerHtml,
    /typeof __FIGMIG_PRODUCTION__ === 'undefined' \|\| __FIGMIG_PRODUCTION__ !== true[\s\S]*?figmig-codex-bridge\.js/u,
  );
  assert.match(viewerHtml, /window\.FIGMIG_ENABLE_CODEX_BRIDGE !== false/u);
  const viewerAllowlist = buildSource.match(/const viewerRootScripts = new Set\(\[([\s\S]*?)\]\);/u)?.[1] || '';
  assert.doesNotMatch(viewerAllowlist, /figmig-codex-bridge\.js/u);
  assert.match(verifierSource, /'design\/figmig-codex-bridge\.js'/u);
  assert.match(verifierSource, /'proto\/figmig-codex-bridge\.js'/u);
  assert.match(verifierSource, /'127\.0\.0\.1:8130'/u);
});

test('production invite landing rejects bearer tokens in request paths', async () => {
  const configs = await Promise.all([
    fs.readFile(path.join(repositoryRoot, 'deploy/production/nginx.conf'), 'utf8'),
    fs.readFile(path.join(repositoryRoot, 'apps/viewer_app/nginx.conf'), 'utf8'),
  ]);
  for (const nginx of configs) {
    assert.match(nginx, /location = \/invite\/ \{\s*try_files \/invite\/index\.html =404;\s*\}/u);
    assert.match(
      nginx,
      /location \^~ \/invite\/ \{[\s\S]*?access_log off;[\s\S]*?return 404 "Not found\\n";[\s\S]*?\}/u,
    );
    assert.doesNotMatch(nginx, /location \/invite\/ \{\s*try_files \$uri/u);
  }
});
