#!/usr/bin/env node

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { buildFilesReact } from '../build-files-react.mjs';
import { buildAuthReact } from '../build-auth-react.mjs';
import { buildEditorReact } from '../build-editor-react.mjs';
import { publishStaticAssets, retainPreviousStaticAssets, stagePreviousStaticAssets } from './static-assets.mjs';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '../..');
const outputRoot = path.resolve(
  repositoryRoot,
  process.env.FIGMIG_WEB_DIST || 'dist/web',
);
const artifactRoot = path.resolve(
  repositoryRoot,
  process.env.FIGMIG_PRODUCTION_ARTIFACTS || 'artifacts/production-gate',
);
const enginePackageRoot = path.resolve(
  repositoryRoot,
  process.env.FIGMIG_ENGINE_PKG || 'apps/viewer_app/engine/pkg',
);

if (outputRoot === repositoryRoot || !outputRoot.startsWith(`${repositoryRoot}${path.sep}`)) {
  throw new Error(`Refusing unsafe production output path: ${outputRoot}`);
}

const applicationRoutes = [
  { source: 'apps/viewer_app', route: 'design', kind: 'viewer' },
  { source: 'apps/viewer_app', route: 'proto', kind: 'viewer' },
  { source: 'apps/files_app', route: 'files', kind: 'files' },
  { source: 'apps/login_app', route: 'login', kind: 'auth' },
  {
    source: 'apps/admin_app',
    route: 'admin',
    kind: 'runtime',
    excludedFiles: new Set([
      // The Parity Ops console controls a developer-local Codex sidecar. It is
      // not a customer or production-admin dependency and publishes internal
      // engineering workflow details when copied to the public web image.
      'parity-ops-dashboard.js',
    ]),
  },
  { source: 'apps/invite_app', route: 'invite', kind: 'runtime' },
  { source: 'apps/share_viewer_app', route: 'share', kind: 'runtime' },
  { source: 'apps/board_app', route: 'board', kind: 'runtime' },
  { source: 'apps/plugin_app', route: 'plugins', kind: 'runtime' },
  { source: 'apps/fonts', route: 'fonts', kind: 'runtime' },
];

const viewerRootScripts = new Set([
  'auth-gate.js',
  'public-mode.js',
  'scene-graph.js',
  'engine-host.js',
  'yjs-loader.js',
  'realtime-codec.js',
  'realtime-client.js',
  'realtime-sync.js',
  'offline-document-cache.js',
  'offline-service-worker.js',
  'realtime-outbox.js',
  'spotlight-controller.js',
  'cursor-chat-controller.js',
  'remote-selection-overlay.js',
  'cursor-limit-controller.js',
  'presence-roster.js',
  'realtime-event-dedupe.js',
  'browser-manifest-transport.js',
  'viewer-loader.js',
  'viewer-app.js',
]);
const executableScriptTypes = new Set([
  '',
  'application/javascript',
  'application/ecmascript',
  'text/javascript',
  'text/ecmascript',
  'module',
]);
const copiedFiles = [];

function posixPath(value) {
  return value.split(path.sep).join('/');
}

function isTestPath(relativePath) {
  return /(^|\/)(?:test|tests|testfixtures|fixtures?|screenshots?|captures?)(\/|$)/i.test(relativePath)
    || /\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(relativePath)
    || /(?:^|\/)__tests__(?:\/|$)/i.test(relativePath);
}

function isRuntimeExtension(relativePath) {
  return /\.(?:html|css|js|mjs|json|wasm|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp4|webm|txt)$/i.test(relativePath);
}

function viewerPathAllowed(relativePath) {
  if (relativePath === 'index.html' || relativePath === 'viewer.css') return true;
  if (viewerRootScripts.has(relativePath)) return true;
  if (relativePath.startsWith('assets/')) return isRuntimeExtension(relativePath);
  if (relativePath.startsWith('cursors/')) return isRuntimeExtension(relativePath);
  if (/^engine\/pkg\/figma_viewer_engine(?:_bg)?\.(?:js|wasm)$/i.test(relativePath)) return true;
  return false;
}

function filesPathAllowed(relativePath) {
  return relativePath === 'index.html'
    || relativePath === 'files.css'
    || relativePath === 'files-theme.css'
    || relativePath === 'files-theme.js'
    || relativePath === 'files-entry-guard.js'
    || relativePath.startsWith('assets/');
}

async function walkFiles(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const result = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      result.push(...await walkFiles(fullPath));
    } else if (entry.isFile()) {
      result.push(fullPath);
    }
  }
  return result;
}

function relativeImportSpecifiers(source) {
  const specifiers = new Set();
  const patterns = [
    /\b(?:from)\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      if (match[1].startsWith('.')) specifiers.add(match[1]);
    }
  }
  return specifiers;
}

async function collectViewerModuleClosure() {
  const viewerRoot = path.join(repositoryRoot, 'apps/viewer_app');
  const pending = ['viewer-app.js', 'engine-host.js'];
  const closure = new Set();
  while (pending.length > 0) {
    const relativePath = pending.pop();
    if (closure.has(relativePath)) continue;
    const fullPath = path.join(viewerRoot, relativePath);
    const source = await fs.readFile(fullPath, 'utf8');
    closure.add(relativePath);
    for (const specifier of relativeImportSpecifiers(source)) {
      const cleanSpecifier = specifier.split(/[?#]/, 1)[0];
      const resolved = posixPath(path.normalize(path.join(path.dirname(relativePath), cleanSpecifier)));
      if (!resolved.startsWith('../') && !closure.has(resolved)) pending.push(resolved);
    }
  }
  return closure;
}

async function transformJavaScript(source, sourceFile, options = {}) {
  const absoluteSourceFile = path.isAbsolute(sourceFile)
    ? sourceFile
    : path.join(repositoryRoot, sourceFile);
  // wasm-pack output can already be minified, with its export list at the
  // end of a single line. Preserve that entry's module format explicitly.
  const isModule = path.extname(absoluteSourceFile) === '.mjs'
    || path.basename(absoluteSourceFile) === 'figma_viewer_engine.js'
    || /^\s*(?:import|export)\b/m.test(source);
  const isBrowserUmd = /typeof\s+module\s*===?\s*["']object["']/u.test(source)
    && /module\.exports/u.test(source);
  if (isBrowserUmd || options.preserveClassicGlobals) {
    // These files intentionally choose between CommonJS in node:test and a
    // window global in a classic browser <script>. Bundling them makes
    // esbuild synthesize `module.exports`, so the CommonJS branch wins in the
    // browser and the expected FigmaRealtime* global is never published.
    const result = await esbuild.transform(source, {
      charset: 'utf8',
      define: { __FIGMIG_PRODUCTION__: 'true' },
      drop: ['debugger'],
      legalComments: 'inline',
      loader: 'js',
      minify: true,
      platform: 'browser',
      pure: ['console.debug', 'console.info', 'console.log', 'console.trace'],
      sourcefile: path.basename(absoluteSourceFile),
      sourcemap: false,
      target: ['es2020'],
    });
    return result.code;
  }
  const result = await esbuild.build({
    absWorkingDir: repositoryRoot,
    bundle: true,
    charset: 'utf8',
    define: { __FIGMIG_PRODUCTION__: 'true' },
    drop: ['debugger'],
    external: ['/vendor/*'],
    format: isModule ? 'esm' : 'iife',
    legalComments: 'inline',
    minify: true,
    platform: 'browser',
    pure: ['console.debug', 'console.info', 'console.log', 'console.trace'],
    sourcemap: false,
    stdin: {
      contents: source,
      loader: 'js',
      resolveDir: path.dirname(absoluteSourceFile),
      sourcefile: path.basename(absoluteSourceFile),
    },
    target: ['es2020'],
    treeShaking: true,
    write: false,
  });
  return result.outputFiles[0].text;
}

async function transformCss(source, sourceFile) {
  const result = await esbuild.transform(source, {
    charset: 'utf8',
    legalComments: 'inline',
    loader: 'css',
    minify: true,
    sourcefile: sourceFile,
    sourcemap: false,
    target: ['es2020'],
  });
  return result.code;
}

function normalizeRuntimeReference(value) {
  return String(value || '')
    .trim()
    .split(/[?#]/, 1)[0]
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

function replaceClassicBundleScripts(html, bundle, sourcePath) {
  if (!bundle) return html;

  const expectedSources = new Set(bundle.sources.map(normalizeRuntimeReference));
  const matchedSources = new Set();
  let inserted = false;
  const scriptPattern = /<script\b([^>]*)\bsrc\s*=\s*(["'])([^"']+)\2([^>]*)>\s*<\/script>/gi;
  const processed = html.replace(
    scriptPattern,
    (fullMatch, beforeSource, _quote, sourceValue) => {
      const normalizedSource = normalizeRuntimeReference(sourceValue);
      if (!expectedSources.has(normalizedSource)) return fullMatch;
      matchedSources.add(normalizedSource);
      if (inserted) return '';
      inserted = true;
      return `<script src="./${bundle.output}"></script>`;
    },
  );

  const missingSources = [...expectedSources].filter((source) => !matchedSources.has(source));
  if (missingSources.length > 0) {
    throw new Error(
      `${posixPath(path.relative(repositoryRoot, sourcePath))} is missing classic bundle scripts: ${missingSources.join(', ')}`,
    );
  }
  return processed;
}

function removeExcludedScriptReferences(html, excludedFiles = new Set()) {
  if (!excludedFiles.size) return html;
  const scriptPattern = /<script\b([^>]*)\bsrc\s*=\s*(["'])([^"']+)\2([^>]*)>\s*<\/script>/gi;
  return html.replace(scriptPattern, (fullMatch, _beforeSource, _quote, sourceValue) => {
    const normalizedSource = normalizeRuntimeReference(sourceValue);
    return excludedFiles.has(normalizedSource) ? '' : fullMatch;
  });
}

function scriptType(attributes) {
  return (attributes.match(/\btype\s*=\s*["']([^"']+)["']/i)?.[1] || '').trim().toLowerCase();
}

function scriptHasSource(attributes) {
  return /\bsrc\s*=/i.test(attributes);
}

function stripHtmlComments(html) {
  return html.replace(/<!--(?!\[if\b)[\s\S]*?-->/giu, '');
}

async function processHtml(source, sourcePath, destinationPath, options = {}) {
  const destinationDirectory = path.dirname(destinationPath);
  const pageName = path.basename(destinationPath, '.html').replace(/[^a-z0-9_-]/gi, '-');
  let inlineIndex = 0;
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let cursor = 0;
  let processed = '';
  for (const match of source.matchAll(scriptPattern)) {
    processed += source.slice(cursor, match.index);
    cursor = match.index + match[0].length;
    const attributes = match[1] || '';
    const content = match[2] || '';
    const type = scriptType(attributes);
    if (scriptHasSource(attributes) || !content.trim()) {
      processed += match[0];
      continue;
    }
    if (type === 'importmap') {
      // Production entry points bundle every bare module import. The development
      // import map is therefore unnecessary and would require an inline-script
      // CSP exception.
      continue;
    }
    if (!executableScriptTypes.has(type)) {
      processed += match[0];
      continue;
    }
    const outputName = `inline-${pageName}-${inlineIndex}.js`;
    inlineIndex += 1;
    const outputPath = path.join(destinationDirectory, outputName);
    await fs.writeFile(outputPath, await transformJavaScript(content, sourcePath), 'utf8');
    copiedFiles.push(path.relative(outputRoot, outputPath));
    const cleanAttributes = attributes.replace(/\s*src\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/ig, '');
    processed += `<script${cleanAttributes} src="./${outputName}"></script>`;
  }
  processed += source.slice(cursor);
  processed = replaceClassicBundleScripts(processed, options.classicBundle, sourcePath);
  processed = removeExcludedScriptReferences(processed, options.excludedFiles);
  const runtimeConfigTag = '  <script src="/runtime-config.js"></script>\n';
  if (!processed.includes('/runtime-config.js')) {
    processed = processed.replace(/<head([^>]*)>/i, `<head$1>\n${runtimeConfigTag}`);
  }
  const faviconTag = '  <link rel="icon" href="/favicon.svg" type="image/svg+xml">\n';
  if (!/<link\b[^>]*\brel\s*=\s*["'][^"']*\bicon\b/iu.test(processed)) {
    processed = processed.replace(/<head([^>]*)>/i, `<head$1>\n${faviconTag}`);
  }
  processed = stripHtmlComments(processed);
  await fs.writeFile(destinationPath, processed, 'utf8');
}

async function copyRuntimeFile(sourcePath, destinationPath, options = {}) {
  await fs.mkdir(path.dirname(destinationPath), { recursive: true });
  const extension = path.extname(sourcePath).toLowerCase();
  if (extension === '.html') {
    await processHtml(
      await fs.readFile(sourcePath, 'utf8'),
      sourcePath,
      destinationPath,
      options,
    );
  } else if (extension === '.js' || extension === '.mjs') {
    await fs.writeFile(
      destinationPath,
      await transformJavaScript(
        await fs.readFile(sourcePath, 'utf8'),
        sourcePath,
        options,
      ),
      'utf8',
    );
  } else if (extension === '.css') {
    await fs.writeFile(
      destinationPath,
      await transformCss(await fs.readFile(sourcePath, 'utf8'), sourcePath),
      'utf8',
    );
  } else {
    await fs.copyFile(sourcePath, destinationPath);
  }
  copiedFiles.push(path.relative(outputRoot, destinationPath));
}

async function buildClassicBundle(sourceRoot, destinationRoot, bundle) {
  const chunks = [];
  for (const relativePath of bundle.sources) {
    const sourcePath = path.join(sourceRoot, relativePath);
    chunks.push(
      `\n/* ${relativePath} */\n${await fs.readFile(sourcePath, 'utf8')}\n`,
    );
  }

  const destinationPath = path.join(destinationRoot, bundle.output);
  await fs.mkdir(path.dirname(destinationPath), { recursive: true });
  await fs.writeFile(
    destinationPath,
    await transformJavaScript(
      chunks.join('\n;\n'),
      path.join(sourceRoot, bundle.output),
    ),
    'utf8',
  );
  copiedFiles.push(path.relative(outputRoot, destinationPath));
}

async function copyApplication(config) {
  const sourceRoot = path.join(repositoryRoot, config.source);
  const destinationRoot = path.join(outputRoot, config.route);
  if (config.kind === 'files' || config.kind === 'auth' || config.kind === 'viewer') {
    const rendererRoot = path.join(destinationRoot, 'react-dist');
    if (config.kind === 'auth') await buildAuthReact(rendererRoot, { production: true });
    else if (config.kind === 'viewer') await buildEditorReact(rendererRoot);
    else await buildFilesReact(rendererRoot);
    for (const file of await walkFiles(rendererRoot)) {
      copiedFiles.push(path.relative(outputRoot, file));
    }
  }
  const bundledSources = new Set(
    (config.classicBundle?.sources || []).map(normalizeRuntimeReference),
  );
  for (const sourcePath of await walkFiles(sourceRoot)) {
    const relativePath = posixPath(path.relative(sourceRoot, sourcePath));
    if (isTestPath(relativePath) || !isRuntimeExtension(relativePath)) continue;
    if (config.excludedFiles?.has(relativePath)) continue;
    if (config.kind === 'viewer' && !viewerPathAllowed(relativePath)) continue;
    if (config.kind === 'files' && !filesPathAllowed(relativePath)) continue;
    if (config.kind === 'auth' && relativePath !== 'index.html' && relativePath !== 'auth.css' && !relativePath.startsWith('assets/')) continue;
    if (bundledSources.has(normalizeRuntimeReference(relativePath))) continue;
    await copyRuntimeFile(
      sourcePath,
      path.join(destinationRoot, relativePath),
      {
        classicBundle: config.classicBundle,
        excludedFiles: config.excludedFiles,
        preserveClassicGlobals: false,
      },
    );
  }
  if (config.classicBundle) {
    await buildClassicBundle(sourceRoot, destinationRoot, config.classicBundle);
  }
}

async function copyVendorFile(sourceRelativePath, destinationRelativePath = sourceRelativePath) {
  const sourcePath = path.join(repositoryRoot, sourceRelativePath);
  const destinationPath = path.join(outputRoot, destinationRelativePath);
  await copyRuntimeFile(sourcePath, destinationPath);
}

async function buildWeb(previous) {
  await fs.rm(outputRoot, { recursive: true, force: true });
  await fs.mkdir(outputRoot, { recursive: true });
  await fs.mkdir(artifactRoot, { recursive: true });

  for (const config of applicationRoutes) {
    await copyApplication(config);
  }

  await copyRuntimeFile(
    path.join(repositoryRoot, 'apps/figmig-favicon.svg'),
    path.join(outputRoot, 'favicon.svg'),
  );

  for (const viewerRoute of ['design', 'proto']) {
    for (const engineFile of ['figma_viewer_engine.js', 'figma_viewer_engine_bg.wasm']) {
      await copyRuntimeFile(
        path.join(enginePackageRoot, engineFile),
        path.join(outputRoot, viewerRoute, 'engine/pkg', engineFile),
      );
    }
  }

  const yjsLicense = path.join(repositoryRoot, 'apps/viewer_app/vendor/yjs.bundle.LICENSE.txt');
  for (const viewerRoute of ['design', 'proto']) {
    await copyVendorFile(
      'apps/viewer_app/vendor/yjs.bundle.mjs',
      `${viewerRoute}/vendor/yjs.bundle.mjs`,
    );
    try {
      await fs.access(yjsLicense);
      await fs.copyFile(
        yjsLicense,
        path.join(outputRoot, viewerRoute, 'vendor/yjs.bundle.LICENSE.txt'),
      );
    } catch (_error) {
      // The JS banner remains intact even when the optional aggregate license file is absent.
    }
  }
  await fs.copyFile(
    path.join(repositoryRoot, 'apps/viewer_app/vendor/paper-core.min.js'),
    path.join(outputRoot, 'design/vendor/paper-core.min.js'),
  );
  await fs.copyFile(
    path.join(repositoryRoot, 'apps/viewer_app/vendor/paper-core.LICENSE.txt'),
    path.join(outputRoot, 'design/vendor/paper-core.LICENSE.txt'),
  );
  const paperOffsetOutput = path.join(outputRoot, 'vendor/paperjs-offset/dist/index.umd.js');
  const paperOffsetSource = await fs.readFile(
    path.join(repositoryRoot, 'node_modules/paperjs-offset/dist/index.umd.js'),
    'utf8',
  );
  await fs.mkdir(path.dirname(paperOffsetOutput), { recursive: true });
  await fs.writeFile(
    paperOffsetOutput,
    paperOffsetSource.replace(/\n?\/\/# sourceMappingURL=[^\r\n]*(?:\r?\n)?$/u, ''),
    'utf8',
  );
  copiedFiles.push('vendor/paperjs-offset/dist/index.umd.js');
  await fs.copyFile(
    path.join(repositoryRoot, 'node_modules/paperjs-offset/LICENSE'),
    path.join(outputRoot, 'vendor/paperjs-offset/LICENSE'),
  );
  await copyVendorFile('node_modules/fzstd/esm/index.mjs', 'vendor/fzstd/esm/index.mjs');
  await copyVendorFile(
    'node_modules/opentype.js/dist/opentype.module.js',
    'vendor/opentype.js/dist/opentype.module.js',
  );

  const runtimeConfigSource = `(() => {\n`
    + `  const origin = window.location.origin;\n`
    + `  Object.assign(window, {\n`
    + `    FIGMA_API_BASE: origin,\n`
    + `    FIGMA_CONVERTER_BASE: origin,\n`
    + `    FIGMA_FILES_PATH: '/files/',\n`
    + `    FIGMA_LOGIN_PATH: '/login/',\n`
    + `    FIGMA_VIEWER_PATH: '/design/',\n`
    + `  });\n`
    + `})();\n`;
  await fs.writeFile(
    path.join(outputRoot, 'runtime-config.js'),
    await transformJavaScript(runtimeConfigSource, 'runtime-config.js'),
    'utf8',
  );
  copiedFiles.push('runtime-config.js');

  const staticRelease = await publishStaticAssets(outputRoot, {
    minifyJavaScript: (source) => transformJavaScript(source, 'runtime-config.js'),
  });
  await retainPreviousStaticAssets(outputRoot, staticRelease, previous);
  const outputFiles = await walkFiles(outputRoot);
  const metadata = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    outputRoot,
    fileCount: outputFiles.length,
    inlineScriptHashes: [],
    buildId: staticRelease.buildId,
    immutableAssets: Object.keys(staticRelease.assets).length,
    retainedImmutableAssets: Object.keys(staticRelease.retainedIntegrity).length,
  };
  await fs.writeFile(
    path.join(artifactRoot, 'web-build.json'),
    `${JSON.stringify(metadata, null, 2)}\n`,
    'utf8',
  );
  process.stdout.write(
    `Production web artifact: ${metadata.fileCount} files at ${outputRoot}\n`
      + `CSP inline script hashes: ${metadata.inlineScriptHashes.join(' ') || '(none)'}\n`,
  );
}

async function main() {
  const previous = await stagePreviousStaticAssets(path.resolve(repositoryRoot, process.env.FIGMIG_PREVIOUS_WEB_DIST || outputRoot));
  try { await buildWeb(previous); }
  finally { if (previous) await fs.rm(previous.directory, { recursive: true, force: true }); }
}

await main();
