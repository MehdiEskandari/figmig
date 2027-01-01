import { sanitizeDownloadFilename } from './export-utils.js';
import { assertExportOperationCurrent, waitForExportTurn } from './export-operation.js';

export const EXPORT_ARCHIVE_MAX_BYTES = 128 * 1024 * 1024;
export const EXPORT_ARTIFACT_MAX_BYTES = 64 * 1024 * 1024;
export const EXPORT_ARCHIVE_MAX_FILES = 256;

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value >>> 0;
});

async function blobCrc32(blob, operation) {
  const reader = blob.stream().getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  operation?.signal?.addEventListener('abort', cancel, { once: true });
  let crc = 0xffffffff;
  let processed = 0;
  let completed = false;
  try {
    while (true) {
      assertExportOperationCurrent(operation);
      const { value, done } = await reader.read();
      assertExportOperationCurrent(operation);
      if (done) { completed = true; break; }
      for (const byte of value) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
      processed += value.byteLength;
      if (processed >= 1024 * 1024) {
        processed = 0;
        await waitForExportTurn(0, operation);
      }
    }
  } finally {
    operation?.signal?.removeEventListener('abort', cancel);
    if (!completed) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function uniqueFilename(filename, names) {
  const safe = sanitizeDownloadFilename(filename).replace(/^\.+/, '_').slice(0, 180);
  const dot = safe.lastIndexOf('.');
  const base = dot > 0 ? safe.slice(0, dot) : safe;
  const extension = dot > 0 ? safe.slice(dot) : '';
  let candidate = safe;
  let index = 2;
  while (names.has(candidate.toLowerCase())) candidate = `${base}-${index++}${extension}`;
  names.add(candidate.toLowerCase());
  return candidate;
}

// A bounded ZIP "stored" writer. Exported PNG/JPG/PDF bytes are already
// compressed; wrapping Blob parts avoids another whole-archive byte copy.
// Format: PKWARE APPNOTE 6.3.10 sections 4.3.7, 4.3.12 and 4.3.16.
export async function createExportArchive(artifacts, { operation } = {}) {
  assertExportOperationCurrent(operation);
  if (!Array.isArray(artifacts) || !artifacts.length || artifacts.length > EXPORT_ARCHIVE_MAX_FILES) {
    throw new Error('Invalid export file count.');
  }
  let bytes = 0;
  for (const { blob } of artifacts) {
    if (!(blob instanceof Blob) || blob.size > EXPORT_ARTIFACT_MAX_BYTES) throw new Error('Export file is too large.');
    bytes += blob.size;
    if (bytes > EXPORT_ARCHIVE_MAX_BYTES) throw new Error('Export is too large. Select fewer layers or smaller sizes.');
  }
  const localParts = [];
  const directoryParts = [];
  const names = new Set();
  const encoder = new TextEncoder();
  let offset = 0;
  let directorySize = 0;
  for (const { blob, filename } of artifacts) {
    assertExportOperationCurrent(operation);
    const name = encoder.encode(uniqueFilename(filename, names));
    const crc = await blobCrc32(blob, operation);
    assertExportOperationCurrent(operation);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x800, true); // UTF-8 names, stored, no data descriptor.
    lv.setUint16(12, 33, true); // 1980-01-01, deterministic archive metadata.
    lv.setUint32(14, crc, true);
    lv.setUint32(18, blob.size, true);
    lv.setUint32(22, blob.size, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x800, true);
    cv.setUint16(14, 33, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, blob.size, true);
    cv.setUint32(24, blob.size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    localParts.push(local, blob);
    directoryParts.push(central);
    offset += local.length + blob.size;
    directorySize += central.length;
  }
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, artifacts.length, true);
  ev.setUint16(10, artifacts.length, true);
  ev.setUint32(12, directorySize, true);
  ev.setUint32(16, offset, true);
  assertExportOperationCurrent(operation);
  return new Blob([...localParts, ...directoryParts, end], { type: 'application/zip' });
}

export async function fetchExportArtifact(url, filename, { baseUrl = globalThis.location?.href, fetchImpl = globalThis.fetch, operation } = {}) {
  assertExportOperationCurrent(operation);
  const parsed = new URL(url, baseUrl);
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error('Invalid export download URL.');
  }
  if (parsed.protocol === 'http:' && parsed.hostname !== new URL(baseUrl).hostname) {
    throw new Error('Insecure export download URL.');
  }
  // Signed storage URLs need no viewer token, cookies or referrer. Never pass
  // the authenticated API helper to this remote download.
  const abort = new AbortController();
  let reader;
  const retire = () => {
    abort.abort(operation?.signal?.reason);
    void reader?.cancel().catch(() => {});
  };
  operation?.signal?.addEventListener('abort', retire, { once: true });
  if (operation?.signal?.aborted) retire();
  const timer = setTimeout(() => abort.abort(), 30000);
  try {
    const response = await fetchImpl(parsed.href, { credentials: 'omit', referrerPolicy: 'no-referrer',
      redirect: 'error', cache: 'no-store', signal: abort.signal });
    reader = response.body?.getReader();
    assertExportOperationCurrent(operation);
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > EXPORT_ARTIFACT_MAX_BYTES) {
      throw new Error('Export download failed or exceeded its size limit.');
    }
    const parts = [];
    let size = 0;
    while (true) {
      assertExportOperationCurrent(operation);
      const { value, done } = await reader.read();
      assertExportOperationCurrent(operation);
      if (done) break;
      size += value.byteLength;
      if (size > EXPORT_ARTIFACT_MAX_BYTES) throw new Error('Export file is too large.');
      parts.push(value);
    }
    if (!size) throw new Error('Export download was empty.');
    return { blob: new Blob(parts, { type: response.headers.get('content-type') || 'application/octet-stream' }), filename };
  } finally {
    clearTimeout(timer);
    operation?.signal?.removeEventListener('abort', retire);
    await reader?.cancel().catch(() => {});
    reader?.releaseLock();
    abort.abort();
  }
}
