import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const origin = 'https://static.figmig.invalid';
const immutableExtension = /\.(?:js|mjs|css|wasm|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot)$/i;

export async function stagePreviousStaticAssets(root) {
  let previous;
  try { previous = JSON.parse(await fs.readFile(path.join(root, 'static-assets.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (previous.schema !== 1 || !/^[a-f0-9]{64}$/.test(previous.buildId || '')) throw new Error('Invalid previous static release');
  const entries = { ...previous.integrity, ...previous.retainedIntegrity };
  if (Object.keys(entries).length > 1024) throw new Error('Previous static release exceeds the file budget');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'figmig-web-previous-'));
  const realRoot = await fs.realpath(root);
  let totalBytes = 0;
  try {
    for (const [name, digest] of Object.entries(entries)) {
      if (!name.startsWith('/') || path.posix.normalize(name) !== name || name.includes('\\')
        || !immutableExtension.test(name) || !/^[a-f0-9]{64}$/.test(digest)
        || !name.endsWith(`.${digest}${path.posix.extname(name)}`)) throw new Error('Invalid previous immutable path');
      const input = path.join(root, name);
      const relativeReal = path.relative(realRoot, await fs.realpath(input));
      if (relativeReal.startsWith('..') || path.isAbsolute(relativeReal)) throw new Error('Previous immutable path escapes its release');
      const stat = await fs.lstat(input);
      totalBytes += stat.size;
      if (!stat.isFile() || stat.size > 16 * 1024 * 1024 || totalBytes > 100 * 1024 * 1024) throw new Error('Previous static release exceeds its byte budget');
      const bytes = await fs.readFile(input);
      if (hash(bytes) !== digest) throw new Error('Previous immutable content does not match its name');
      const output = path.join(directory, name);
      await fs.mkdir(path.dirname(output), { recursive: true });
      await fs.writeFile(output, bytes);
    }
    return { directory, manifest: previous };
  } catch (error) { await fs.rm(directory, { recursive: true, force: true }); throw error; }
}

export async function retainPreviousStaticAssets(root, manifest, previous) {
  manifest.retainedIntegrity = {};
  manifest.retainedBuildId = null;
  if (previous) {
    const sameBuild = previous.manifest.buildId === manifest.buildId;
    const candidates = sameBuild ? previous.manifest.retainedIntegrity : previous.manifest.integrity;
    manifest.retainedBuildId = sameBuild ? previous.manifest.retainedBuildId || null : previous.manifest.buildId;
    for (const [name, digest] of Object.entries(candidates || {})) {
      if (manifest.integrity[name]) continue;
      const output = path.join(root, name);
      await fs.mkdir(path.dirname(output), { recursive: true });
      await fs.copyFile(path.join(previous.directory, name), output);
      manifest.retainedIntegrity[name] = digest;
    }
  }
  await fs.writeFile(path.join(root, 'static-assets.json'), `${JSON.stringify(manifest)}\n`);
}

async function walk(root, directory = root) {
  const files = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(root, filename));
    else if (entry.isFile()) files.push(path.relative(root, filename).split(path.sep).join('/'));
    else throw new Error(`Unexpected non-file in release: ${entry.name}`);
  }
  return files.sort();
}

function resolveReference(value, owner, assets) {
  if (!value || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(value)) return value;
  const url = new URL(value, `${origin}/${owner}`);
  // Query variants can change resource meaning. Only the existing static
  // version marker may be replaced by the fingerprint of these exact bytes.
  if ([...url.searchParams.keys()].some((key) => key !== 'v')) return value;
  const target = assets[url.pathname];
  if (!target) return value;
  return target + url.hash;
}

export function rewriteStyleAssets(css, owner, assets) {
  return css.replace(/url\(\s*(?:(["'])(.*?)\1|([^)'"\s][^)]*?))\s*\)/giu, (match, _quote, quoted, bare) => {
    const value = String(quoted ?? bare ?? '').trim();
    const target = resolveReference(value, owner, assets);
    return target === value ? match : `url("${target}")`;
  });
}

export function rewriteHtmlAssets(html, owner, assets) {
  // Rewrite resource carriers only; never rewrite navigation, form actions,
  // document IDs, capability URLs, inline data or external resources.
  return html.replace(/<(?:script|link|img|source)\b[^>]*>/giu, (tag) => tag.replace(
    /\b(src|href)\s*=\s*(["'])([^"']+)\2/giu,
    (match, attribute, quote, value) => `${attribute}=${quote}${resolveReference(value, owner, assets)}${quote}`,
  ));
}

export function assetRuntimeSource(buildId, assets) {
  return `(() => {
    const urls = Object.freeze(${JSON.stringify(assets)});
    const api = Object.freeze({
      buildId: ${JSON.stringify(buildId)}, urls,
      resolve(value, base = document.baseURI || window.location.href) {
        try {
          const url = new URL(value, base);
          if (url.origin !== window.location.origin || url.username || url.password
            || [...url.searchParams.keys()].some(key => key !== 'v')) return value;
          const target = urls[url.pathname];
          return target ? new URL(target + url.hash, url.origin).href : value;
        } catch (_) { return value; }
      }
    });
    Object.defineProperty(window, 'FigmigAssets', { value: api, configurable: false, writable: false });
  })();\n`;
}

/** Publish byte-addressed aliases without changing legacy module directories.
 * Stable aliases are revalidated by nginx and remain for runtime compatibility.
 * Hard links avoid doubling release storage; neither link is edited afterwards.
 */
export async function publishStaticAssets(root, { minifyJavaScript = async (source) => source } = {}) {
  const originalFiles = await walk(root);
  const assets = Object.create(null);
  const integrity = Object.create(null);
  const eligible = originalFiles.filter((name) => immutableExtension.test(name)
    && !/(?:^|\/)(?:runtime-config|offline-service-worker)\.js$/.test(name)
    && name !== 'favicon.svg');
  async function publish(name) {
    const bytes = await fs.readFile(path.join(root, name));
    const digest = hash(bytes);
    const extension = path.posix.extname(name);
    const fingerprint = `${name.slice(0, -extension.length)}.${digest}${extension}`;
    await fs.link(path.join(root, name), path.join(root, fingerprint));
    assets[`/${name}`] = `/${fingerprint}`;
    integrity[`/${fingerprint}`] = digest;
  }
  for (const name of eligible.filter((name) => !name.endsWith('.css'))) await publish(name);
  for (const name of eligible.filter((name) => name.endsWith('.css'))) {
    const filename = path.join(root, name);
    const css = rewriteStyleAssets(await fs.readFile(filename, 'utf8'), name, assets);
    await fs.writeFile(filename, css);
    await publish(name);
  }

  const htmlFiles = originalFiles.filter((name) => name.endsWith('.html'));
  const workers = originalFiles.filter((name) => name.endsWith('/offline-service-worker.js'));
  const releaseParts = [JSON.stringify(assets), hash(await fs.readFile(new URL('./static-assets.mjs', import.meta.url)))];
  for (const name of [...htmlFiles, ...workers, 'runtime-config.js'].sort()) {
    releaseParts.push(name, hash(await fs.readFile(path.join(root, name))));
  }
  const buildId = hash(`figmig-static-v1\n${releaseParts.join('\n')}`);
  const configPath = path.join(root, 'runtime-config.js');
  const config = await fs.readFile(configPath, 'utf8');
  // This generated bootstrap contains only public static URLs, never API data
  // or build-machine paths. It has its own hash; it is not self-referential.
  await fs.writeFile(configPath, await minifyJavaScript(config + assetRuntimeSource(buildId, assets)));
  await publish('runtime-config.js');

  const shells = Object.create(null);
  for (const name of htmlFiles) {
    const filename = path.join(root, name);
    const html = rewriteHtmlAssets(await fs.readFile(filename, 'utf8'), name, assets);
    await fs.writeFile(filename, html);
    shells[`/${name}`] = hash(html);
  }
  for (const worker of workers) {
    const directory = `/${path.posix.dirname(worker)}/`;
    const shellName = `${directory}index.html`;
    const html = await fs.readFile(path.join(root, shellName), 'utf8');
    const allowed = Object.keys(integrity).filter((url) => url.startsWith(directory)
      || url.startsWith('/fonts/') || url.startsWith('/vendor/') || url === assets['/runtime-config.js']
      || url === assets['/files/files-theme.js']);
    const core = new Set([directory]);
    for (const match of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)\s*=\s*["']([^"']+)["'][^>]*>/giu)) {
      const url = new URL(match[1], origin + shellName);
      if (integrity[url.pathname]) core.add(url.pathname);
    }
    for (const name of [`${directory}engine/pkg/figma_viewer_engine.js`, `${directory}engine/pkg/figma_viewer_engine_bg.wasm`]) {
      if (assets[name]) core.add(assets[name]);
    }
    if (directory === '/design/') {
      for (const name of ['/design/assets/toolbar-draw/brush-presets.js', '/design/assets/toolbar-draw/pencil-presets.js',
        '/design/vendor/paper-core.min.js', '/vendor/paperjs-offset/dist/index.umd.js', '/vendor/opentype.js/dist/opentype.module.js']) {
        if (assets[name]) core.add(assets[name]);
      }
    }
    // These fonts are used by the editor shell's first CSS paint. Cache them
    // together with that CSS, rather than discover missing glyphs offline.
    for (const url of allowed.filter((url) => url.startsWith('/fonts/'))) core.add(url);
    const release = { buildId, assets: allowed, core: [...core], shellHash: shells[shellName] };
    const filename = path.join(root, worker);
    const source = await fs.readFile(filename, 'utf8');
    await fs.writeFile(filename, `const FIGMIG_SHELL_RELEASE=${JSON.stringify(release)};\n${source}`);
  }
  const manifest = { schema: 1, buildId, assets, integrity, shells };
  await fs.writeFile(path.join(root, 'static-assets.json'), `${JSON.stringify(manifest)}\n`);
  return manifest;
}

export function validateStaticRelease(manifest, inventory) {
  const failures = [];
  const files = new Map(inventory.map((file) => [`/${file.path}`, file.sha256]));
  if (manifest?.schema !== 1 || !/^[a-f0-9]{64}$/.test(manifest?.buildId || '')
    || !manifest.assets || !manifest.integrity || !manifest.shells) return ['Invalid static release manifest'];
  for (const [source, target] of Object.entries(manifest.assets)) {
    const digest = typeof target === 'string' ? target.match(/\.([a-f0-9]{64})\.[^./]+$/)?.[1] : null;
    const extension = path.posix.extname(source);
    const expected = `${source.slice(0, -extension.length)}.${digest}${extension}`;
    if (!source.startsWith('/') || !immutableExtension.test(source) || target !== expected
      || !digest || files.get(target) !== digest || files.get(source) !== digest
      || manifest.integrity[target] !== digest) failures.push(`Invalid immutable asset: ${source}`);
  }
  for (const [filename, digest] of files) {
    const advertised = filename.match(/\.([a-f0-9]{64})\.[^./]+$/)?.[1];
    if (advertised && (advertised !== digest
      || (manifest.integrity[filename] !== digest && manifest.retainedIntegrity?.[filename] !== digest))) {
      failures.push(`Unverified fingerprint: ${filename}`);
    }
  }
  for (const [filename, digest] of Object.entries(manifest.retainedIntegrity || {})) {
    if (files.get(filename) !== digest || !immutableExtension.test(filename)
      || filename.match(/\.([a-f0-9]{64})\.[^./]+$/)?.[1] !== digest
      || !/^[a-f0-9]{64}$/.test(manifest.retainedBuildId || '')) failures.push(`Invalid retained asset: ${filename}`);
  }
  for (const [filename, digest] of Object.entries(manifest.integrity)) {
    if (files.get(filename) !== digest || !Object.values(manifest.assets).includes(filename)) {
      failures.push(`Unowned immutable entry: ${filename}`);
    }
  }
  for (const [filename, digest] of Object.entries(manifest.shells)) {
    if (!filename.endsWith('.html') || files.get(filename) !== digest) failures.push(`Stale shell digest: ${filename}`);
  }
  return failures;
}
