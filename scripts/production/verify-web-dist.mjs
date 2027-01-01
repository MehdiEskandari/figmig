#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateStaticRelease } from './static-assets.mjs';
import { REQUIRED_WASM_API_VERSION } from '../../apps/viewer_app/engine-host/constants.js';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '../..');
const webRoot = path.resolve(repositoryRoot, process.env.FIGMIG_WEB_DIST || 'dist/web');
const artifactRoot = path.resolve(
  repositoryRoot,
  process.env.FIGMIG_PRODUCTION_ARTIFACTS || 'artifacts/production-gate',
);

const requiredFiles = [
  'favicon.svg',
  'runtime-config.js',
  'static-assets.json',
  'design/index.html',
  'design/viewer-app.js',
  'design/viewer-loader.js',
  'design/engine-host.js',
  'design/engine/pkg/figma_viewer_engine.js',
  'design/engine/pkg/figma_viewer_engine_bg.wasm',
  'design/vendor/yjs.bundle.mjs',
  'design/vendor/paper-core.min.js',
  'proto/index.html',
  'proto/viewer-app.js',
  'proto/viewer-loader.js',
  'proto/engine-host.js',
  'proto/engine/pkg/figma_viewer_engine.js',
  'proto/engine/pkg/figma_viewer_engine_bg.wasm',
  'proto/vendor/yjs.bundle.mjs',
  'vendor/paperjs-offset/dist/index.umd.js',
  'vendor/paperjs-offset/LICENSE',
  'files/index.html',
  'files/react-dist/files-react.js',
  'files/react-dist/files-react.css',
  'files/files-entry-guard.js',
  'login/index.html',
  'login/auth.css',
  'login/react-dist/auth-react.js',
  'login/react-dist/auth-react.css',
  'admin/index.html',
  'admin/login.html',
  'invite/index.html',
  'invite/invite.css',
  'login/react-dist/invite-react.js',
  'login/react-dist/invite-react.css',
  'share/index.html',
  'board/index.html',
  'plugins/index.html',
];

const forbiddenRuntimeFiles = new Set([
  'files/files-core.js', 'files/files.js', 'files/files-bootstrap.js',
  'files/project-navigation-workflow.js', 'files/file-context-workflow.js', 'files/files-search-workflow.js',
  'login/scripts/login-bundle.js',
  'design/figmig-codex-bridge.js',
  'proto/figmig-codex-bridge.js',
  'design/comment-rich-text.js',
  'proto/comment-rich-text.js',
  'design/inspector/appearance-section.js',
  'proto/inspector/appearance-section.js',
  'design/inspector/export-section.js',
  'proto/inspector/export-section.js',
  'login/scripts/core/login-config.js',
  'login/scripts/core/login-storage.js',
  'login/scripts/core/login-init.js',
  'login/scripts/ui/login-page.js',
  'admin/parity-ops-dashboard.js',
]);

const forbiddenPathPatterns = [
  { label: 'source map', pattern: /\.map$/i },
  { label: 'TypeScript declaration', pattern: /\.d\.ts$/i },
  { label: 'source file', pattern: /\.(?:ts|tsx|jsx|rs|toml)$/i },
  { label: 'documentation', pattern: /\.(?:md|markdown)$/i },
  { label: 'test file', pattern: /\.(?:test|spec)\.[cm]?[jt]sx?$/i },
  { label: 'test directory', pattern: /(^|\/)(?:test|tests|__tests__|testfixtures|fixtures?|screenshots?|captures?)(\/|$)/i },
  { label: 'package metadata', pattern: /(^|\/)(?:package(?:-lock)?\.json|Cargo\.(?:toml|lock))$/i },
  { label: 'container/build source', pattern: /(^|\/)(?:Dockerfile|docker-compose\.ya?ml|\.dockerignore)$/i },
  { label: 'environment file', pattern: /(^|\/)\.env(?:\.|$)/i },
];

const forbiddenContentMarkers = [
  'sourceMappingURL',
  'sourcesContent',
  'webpack://',
  'vite://',
  'window.__viewerDebug',
  'window.__figmaViewerDebug',
  'globalThis.__viewerDebug',
  '__viewerYDoc',
  '__viewerYText',
  '__viewerYNodes',
  '__viewerYMeta',
  '__viewerYPages',
  '__figmaViewerParityTrace',
  '__figmaViewerPencilPipelineTrace',
  'figmaViewerEngine',
  'figmaViewerRenderProfile',
  'figma-viewer-render-profile',
  'auditExactTextPatch',
  'auditPlane',
  'getInspectorPipelineAuditSnapshot',
  'getMotionPreviewDebug',
  'getScaleToolAuditSnapshot',
  'getInspectorSelectionDebug',
  'getBranchingDebug',
  '/Users/',
  '\\Users\\',
  '/home/',
  'BEGIN RSA PRIVATE KEY',
  'BEGIN EC PRIVATE KEY',
  'BEGIN OPENSSH PRIVATE KEY',
  'BEGIN PRIVATE KEY',
  'TestPass123!',
  'qa01-130951@example.local',
  '127.0.0.1:8130',
  'FIGMIG_CODEX_URL',
];

async function walkFiles(directory) {
  const result = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await walkFiles(fullPath));
    if (entry.isFile()) result.push(fullPath);
  }
  return result;
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function normalizedRelativePath(fullPath) {
  return path.relative(webRoot, fullPath).split(path.sep).join('/');
}

function executableInlineScripts(html) {
  const violations = [];
  const pattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(pattern)) {
    const attributes = match[1] || '';
    const content = (match[2] || '').trim();
    if (!content || /\bsrc\s*=/i.test(attributes)) continue;
    const type = (attributes.match(/\btype\s*=\s*["']([^"']+)["']/i)?.[1] || '').toLowerCase();
    if (type !== 'importmap' && !type.includes('json')) violations.push(match.index || 0);
  }
  return violations;
}

function hasExecutableHtmlAttributes(html) {
  return /\son[a-z]+\s*=/iu.test(html) || /(?:href|src)\s*=\s*["']\s*javascript:/iu.test(html);
}

function localRuntimeReferences(html) {
  const references = [];
  const pattern = /<(?:script|link)\b[^>]*(?:src|href)\s*=\s*["']([^"']+)["'][^>]*>/gi;
  for (const match of html.matchAll(pattern)) {
    const value = match[1].trim();
    if (!value || /^(?:https?:|data:|blob:|mailto:|#|\/\/)/i.test(value)) continue;
    references.push(value.split(/[?#]/, 1)[0]);
  }
  return references;
}

function localCssReferences(css) {
  const references = [];
  const pattern = /url\(\s*(?:(["'])(.*?)\1|([^)'"\s][^)]*?))\s*\)/giu;
  for (const match of css.matchAll(pattern)) {
    const value = String(match[2] ?? match[3] ?? '').trim();
    if (!value || /^(?:https?:|data:|blob:|#|\/\/)/iu.test(value)) continue;
    references.push(value.split(/[?#]/, 1)[0]);
  }
  return references;
}

async function assertLocalReferencesExist(sourcePath, references, failures) {
  for (const reference of references) {
    const resolved = reference.startsWith('/')
      ? path.join(webRoot, reference.replace(/^\/+/, ''))
      : path.resolve(path.dirname(sourcePath), reference);
    try {
      const stat = await fs.stat(resolved);
      if (!stat.isFile() && !stat.isDirectory()) throw new Error('not a runtime path');
    } catch (_error) {
      failures.push(`${normalizedRelativePath(sourcePath)} references missing asset ${reference}`);
    }
  }
}

async function assertRuntimeReferencesExist(htmlPath, html, failures) {
  await assertLocalReferencesExist(htmlPath, localRuntimeReferences(html), failures);
}

async function main() {
  const failures = [];
  let staticRelease = null;
  try { staticRelease = JSON.parse(await fs.readFile(path.join(webRoot, 'static-assets.json'), 'utf8')); }
  catch (_error) { failures.push('Missing or invalid static release manifest'); }
  await fs.mkdir(artifactRoot, { recursive: true });
  for (const relativePath of requiredFiles) {
    try {
      const stat = await fs.stat(path.join(webRoot, relativePath));
      if (!stat.isFile()) failures.push(`required runtime file is not a file: ${relativePath}`);
    } catch (_error) {
      failures.push(`missing required runtime file: ${relativePath}`);
    }
  }

  let files = [];
  try {
    files = await walkFiles(webRoot);
  } catch (error) {
    failures.push(`cannot read production artifact: ${error.message}`);
  }

  const inventory = [];
  for (const fullPath of files.sort()) {
    const relativePath = normalizedRelativePath(fullPath);
    const buffer = await fs.readFile(fullPath);
    inventory.push({ path: relativePath, bytes: buffer.length, sha256: sha256(buffer) });
    // Previous immutable dependencies remain available to already-open tabs.
    // Only a verified retained hash can bypass retirement of the old path;
    // the complete manifest/content validation below still applies to it.
    const retainedPreviousAsset = staticRelease?.retainedIntegrity?.[`/${relativePath}`] === sha256(buffer)
      && !staticRelease?.integrity?.[`/${relativePath}`];
    if (/^files\/modules\//i.test(relativePath) && !retainedPreviousAsset) {
      failures.push(`unbundled Files platform source shipped: ${relativePath}`);
    }
    if (forbiddenRuntimeFiles.has(relativePath)) {
      failures.push(`forbidden production runtime file shipped: ${relativePath}`);
    }
    for (const check of forbiddenPathPatterns) {
      if (check.pattern.test(relativePath)) failures.push(`${check.label} shipped: ${relativePath}`);
    }
    const searchable = buffer.toString('utf8');
    for (const marker of forbiddenContentMarkers) {
      if (searchable.includes(marker)) failures.push(`forbidden marker ${JSON.stringify(marker)} in ${relativePath}`);
    }
    if (/\bAKIA[0-9A-Z]{16}\b/.test(searchable)) {
      failures.push(`AWS access key pattern in ${relativePath}`);
    }
    if (/\bgh[opusr]_[A-Za-z0-9]{36,255}\b/.test(searchable)) {
      failures.push(`GitHub token pattern in ${relativePath}`);
    }
    if (/(?:window|globalThis)\.__[A-Za-z0-9_]+/u.test(searchable)) {
      failures.push(`double-underscore browser diagnostic surface in ${relativePath}`);
    }
    if (/\bqa\d{2}-\d+@example\.local\b/iu.test(searchable)) {
      failures.push(`QA account identifier in ${relativePath}`);
    }
    if (relativePath === 'files/react-dist/files-react.js') {
      if (!searchable.includes('FigmigFilesHost') || !searchable.includes('filesPlatformState')) failures.push('Files application bundle is missing its platform composition');
      if (/files-core\.js|loadScriptSequentially/.test(searchable)) failures.push('Files application still contains the retired runtime loader');
    }
    if (relativePath.endsWith('.html')) {
      if (/<!--[\s\S]*?-->/u.test(searchable)) {
        failures.push(`HTML source comment shipped in ${relativePath}`);
      }
      const inlineViolations = executableInlineScripts(searchable);
      if (inlineViolations.length) {
        failures.push(`inline executable script shipped in ${relativePath}`);
      }
      if (hasExecutableHtmlAttributes(searchable)) {
        failures.push(`inline event handler or javascript URL shipped in ${relativePath}`);
      }
      if (!staticRelease?.assets?.['/runtime-config.js']
        || !searchable.includes(`src="${staticRelease.assets['/runtime-config.js']}"`)) {
        failures.push(`runtime config is not loaded by ${relativePath}`);
      }
      if (!/<link\b[^>]*\brel\s*=\s*["'][^"']*\bicon\b[^>]*\bhref\s*=\s*["']\/favicon\.svg["']/iu.test(searchable)
        && !/<link\b[^>]*\bhref\s*=\s*["']\/favicon\.svg["'][^>]*\brel\s*=\s*["'][^"']*\bicon\b/iu.test(searchable)) {
        failures.push(`favicon is not declared by ${relativePath}`);
      }
      if (relativePath === 'login/index.html') {
        if (!staticRelease?.assets?.['/login/react-dist/auth-react.js']
          || !searchable.includes(`src="${staticRelease.assets['/login/react-dist/auth-react.js']}"`)) {
          failures.push('login/index.html does not load the production React Auth bundle');
        }
        for (const legacyReference of forbiddenRuntimeFiles) {
          const loginRelativeReference = legacyReference.replace(/^login\//, './');
          if (searchable.includes(loginRelativeReference)) {
            failures.push(`login/index.html still loads ${loginRelativeReference}`);
          }
        }
      }
      if (relativePath === 'files/index.html') {
        for (const asset of ['/files/files-entry-guard.js', '/files/react-dist/files-react.js']) {
          if (!staticRelease?.assets?.[asset] || !searchable.includes(`src="${staticRelease.assets[asset]}"`)) {
            failures.push(`files/index.html does not load its application asset: ${asset}`);
          }
        }
        if (/files-core(?:\.[a-f0-9]+)?\.js|\/files\/modules\//i.test(searchable)) {
          failures.push('files/index.html still loads the retired runtime loader or platform fragments');
        }
      }
      if (relativePath === 'invite/index.html') {
        for (const [asset, attribute] of [['/login/react-dist/invite-react.js', 'src'], ['/login/react-dist/invite-react.css', 'href']]) {
          if (!staticRelease?.assets?.[asset] || !searchable.includes(`${attribute}="${staticRelease.assets[asset]}"`)) {
            failures.push(`invite/index.html does not load its React Auth asset: ${asset}`);
          }
        }
      }
      if (relativePath === 'admin/index.html'
        && searchable.includes('parity-ops-dashboard.js')) {
        failures.push('admin/index.html still loads the developer-only Parity Ops dashboard');
      }
      await assertRuntimeReferencesExist(fullPath, searchable, failures);
    }
    if (relativePath.endsWith('.css')) {
      await assertLocalReferencesExist(fullPath, localCssReferences(searchable), failures);
    }
    if (relativePath.endsWith('/offline-service-worker.js')) {
      try {
        const release = JSON.parse(searchable.match(/^const FIGMIG_SHELL_RELEASE=(.*);\n/)?.[1] || 'null');
        const route = `/${path.posix.dirname(relativePath)}/`;
        const allowed = new Set(Object.keys(staticRelease?.integrity || {}));
        if (release?.buildId !== staticRelease?.buildId
          || release?.shellHash !== staticRelease?.shells?.[`${route}index.html`]
          || !Array.isArray(release?.assets) || !Array.isArray(release?.core)
          || release.assets.some((url) => !allowed.has(url))
          || release.core.some((url) => url !== route && !release.assets.includes(url))) {
          throw new Error('worker and HTML/assets do not belong to one release');
        }
      } catch (error) { failures.push(`${relativePath}: ${error.message}`); }
    }
  }

  const totalBytes = inventory.reduce((sum, file) => sum + file.bytes, 0);
  failures.push(...validateStaticRelease(staticRelease, inventory));
  for (const route of ['design', 'proto']) {
    try {
      const glue = await fs.readFile(path.join(webRoot, route, 'engine/pkg/figma_viewer_engine.js'));
      const module = await import(`data:text/javascript;base64,${glue.toString('base64')}`);
      if (typeof module.default !== 'function' || typeof module.Engine !== 'function') {
        throw new Error('The engine module lost its browser exports');
      }
      await module.default({ module_or_path: await fs.readFile(path.join(webRoot, route, 'engine/pkg/figma_viewer_engine_bg.wasm')) });
      const engine = new module.Engine();
      try {
        if (engine.api_version() < REQUIRED_WASM_API_VERSION) throw new Error('The engine API is outdated');
      } finally { engine.free(); }
    } catch (error) { failures.push(`${route} release engine cannot initialize: ${error.message}`); }
  }
  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    status: failures.length ? 'failed' : 'passed',
    root: webRoot,
    fileCount: inventory.length,
    totalBytes,
    failures,
    files: inventory,
  };
  await fs.writeFile(
    path.join(artifactRoot, 'web-verification.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  );

  if (failures.length) {
    process.stderr.write(`Production web verification failed (${failures.length}):\n`);
    for (const failure of failures) process.stderr.write(`- ${failure}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `Production web verification passed: ${inventory.length} files, ${(totalBytes / 1024 / 1024).toFixed(2)} MiB\n`,
  );
}

await main();
