import { access, mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AGENT_DESIGN_METHODS,
  agentDesignMethod,
} from '../viewer_app/viewer-app/agent-design-methods.js';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ALLOWED_IMAGE_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);
const IMAGE_EXTENSIONS = Object.freeze([...new Set(ALLOWED_IMAGE_TYPES.values())]);
const MAX_REFERENCE_BYTES = 8 * 1024 * 1024;

export function designReferenceCacheRoot(override = '') {
  return path.resolve(String(
    override
      || process.env.FIGMIG_DESIGN_REFERENCE_DIR
      || path.join(REPOSITORY_ROOT, '.figmig-cache', 'design-references'),
  ));
}

function validReference(reference) {
  if (!reference || !/^[a-z0-9][a-z0-9-]{1,79}$/.test(String(reference.id || ''))) return false;
  try {
    const imageUrl = new URL(String(reference.imageUrl || ''));
    const sourceUrl = new URL(String(reference.sourceUrl || ''));
    return imageUrl.protocol === 'https:'
      && imageUrl.hostname === 'cdn.dribbble.com'
      && sourceUrl.protocol === 'https:'
      && sourceUrl.hostname === 'dribbble.com';
  } catch {
    return false;
  }
}

export function publicDesignReference(reference) {
  if (!reference) return null;
  return Object.freeze({
    id: String(reference.id),
    title: String(reference.title || reference.id),
    sourceUrl: String(reference.sourceUrl || ''),
  });
}

export function enabledDesignReferences(methodId) {
  const references = agentDesignMethod(methodId).referenceImages || [];
  return references.filter((reference) => reference.enabled !== false && validReference(reference));
}

export function allDesignReferences() {
  const references = new Map();
  AGENT_DESIGN_METHODS.forEach((definition) => {
    (definition.referenceImages || []).forEach((reference) => {
      if (reference.enabled === false || !validReference(reference)) return;
      const existing = references.get(reference.id);
      if (existing && existing.imageUrl !== reference.imageUrl) {
        throw new Error(`Design reference id "${reference.id}" maps to multiple image URLs.`);
      }
      references.set(reference.id, reference);
    });
  });
  return [...references.values()];
}

export function selectDesignReference(methodId, options = {}) {
  const references = enabledDesignReferences(methodId);
  if (!references.length || process.env.FIGMIG_DESIGN_REFERENCES_DISABLED === '1') return null;
  const requestedId = String(options.referenceId || process.env.FIGMIG_DESIGN_REFERENCE_ID || '').trim();
  if (requestedId) {
    const requested = references.find((reference) => reference.id === requestedId);
    if (!requested) {
      throw new Error(`Design reference "${requestedId}" is not enabled for method "${methodId}".`);
    }
    return requested;
  }
  const random = typeof options.random === 'function' ? options.random : Math.random;
  const sample = Number(random());
  const boundedSample = Number.isFinite(sample) ? Math.min(Math.max(sample, 0), 0.999999999) : 0;
  return references[Math.floor(boundedSample * references.length)];
}

async function cachedReferencePath(reference, cacheRoot) {
  for (const extension of IMAGE_EXTENSIONS) {
    const candidate = path.join(cacheRoot, `${reference.id}.${extension}`);
    try {
      const metadata = await stat(candidate);
      if (metadata.isFile() && metadata.size > 0 && metadata.size <= MAX_REFERENCE_BYTES) return candidate;
    } catch {
      // A cache miss is expected on the first use.
    }
  }
  return '';
}

async function fetchReferenceBytes(reference) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    timeout.unref?.();
    try {
      const response = await fetch(reference.imageUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': 'Figmig controlled design reference library/1.0' },
      });
      if (!response.ok) continue;
      const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const extension = ALLOWED_IMAGE_TYPES.get(contentType);
      if (!extension) continue;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_REFERENCE_BYTES) continue;
      return { bytes, extension };
    } catch {
      // Retry once, then let the caller degrade to text-only evidence.
    } finally {
      clearTimeout(timeout);
    }
  }
  return null;
}

export async function ensureDesignReference(reference, options = {}) {
  if (!validReference(reference)) return '';
  const cacheRoot = designReferenceCacheRoot(options.cacheRoot);
  await mkdir(cacheRoot, { recursive: true, mode: 0o700 });
  const cached = await cachedReferencePath(reference, cacheRoot);
  if (cached) return cached;

  const downloaded = await fetchReferenceBytes(reference);
  if (!downloaded) return '';
  const destination = path.join(cacheRoot, `${reference.id}.${downloaded.extension}`);
  const temporary = path.join(cacheRoot, `.${reference.id}-${process.pid}-${Date.now()}.tmp`);
  try {
    await writeFile(temporary, downloaded.bytes, { mode: 0o600 });
    await rename(temporary, destination);
    await access(destination);
    return destination;
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

export async function syncDesignReferenceLibrary(options = {}) {
  const downloaded = [];
  const failed = [];
  for (const reference of allDesignReferences()) {
    const filePath = await ensureDesignReference(reference, options);
    if (filePath) downloaded.push({ reference: publicDesignReference(reference), path: filePath });
    else failed.push(publicDesignReference(reference));
  }
  return { downloaded, failed };
}
