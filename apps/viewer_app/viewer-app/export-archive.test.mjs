import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createExportArchive, fetchExportArtifact, EXPORT_ARTIFACT_MAX_BYTES } from './export-archive.js';
import { createCapturedExportOperation } from './export-operation.js';

test('archive is independently readable with valid CRCs, unique safe names and exact bytes', async () => {
  const zip = await createExportArchive([
    { filename: '../a.png', blob: new Blob(['123456789']) },
    { filename: '../a.png', blob: new Blob(['second']) },
    { filename: 'A.svg', blob: new Blob(['<svg/>']) },
    { filename: 'a.svg', blob: new Blob(['<svg><rect/></svg>']) },
  ]);
  const read = spawnSync('python3', ['-c', 'import zipfile,io,sys,json; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; print(json.dumps({i.filename:z.read(i).decode() for i in z.infolist()}))'],
    { input: Buffer.from(await zip.arrayBuffer()), encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const files = JSON.parse(read.stdout);
  assert.equal(Object.keys(files).length, 4);
  assert.deepEqual(Object.values(files), ['123456789', 'second', '<svg/>', '<svg><rect/></svg>']);
  assert.ok(Object.keys(files).every((name) => !name.includes('/') && !name.includes('\\') && !name.startsWith('.')));
  assert.ok(Object.keys(files).some((name) => name === 'a-2.svg'));
});

test('archive rejects invalid and oversized batches before reading their bytes', async () => {
  await assert.rejects(createExportArchive([]), /count/);
  await assert.rejects(createExportArchive(Array.from({ length: 257 }, () => ({ blob: new Blob([]) }))), /count/);
  const big = new Blob([new Uint8Array(EXPORT_ARTIFACT_MAX_BYTES + 1)]);
  await assert.rejects(createExportArchive([{ filename: 'big', blob: big }]), /too large/);
});

test('signed artifact fetch strips credentials and bounds advertised and streaming bytes', async () => {
  let options;
  const artifact = await fetchExportArtifact('https://storage.example/export.svg?signature=fixture', 'a.svg', {
    baseUrl: 'http://127.0.0.1:8123/design/',
    fetchImpl: async (_url, init) => { options = init; return new Response('<svg/>'); },
  });
  assert.equal(await artifact.blob.text(), '<svg/>');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.redirect, 'error');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.headers, undefined);
  await assert.rejects(fetchExportArtifact('javascript:alert(1)', 'x'), /Invalid/);
  await assert.rejects(fetchExportArtifact('https://user:pass@storage.example/x', 'x'), /Invalid/);
  await assert.rejects(fetchExportArtifact('http://external.example/x', 'x', { baseUrl: 'https://figmig.example/' }), /Insecure/);
  await assert.rejects(fetchExportArtifact('https://storage.example/large', 'x', {
    fetchImpl: async () => new Response('small', { headers: { 'content-length': String(EXPORT_ARTIFACT_MAX_BYTES + 1) } }),
  }), /size limit/);
  let canceled = false;
  await assert.rejects(fetchExportArtifact('https://storage.example/stream', 'x', {
    fetchImpl: async () => new Response(new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); },
      cancel() { canceled = true; },
    })),
  }), /too large/);
  assert.equal(canceled, true);
});

test('archive retirement closes a held byte reader without publishing an archive', async () => {
  let entered, canceled = false;
  const held = new Promise(resolve => { entered = resolve; });
  class HeldBlob extends Blob {
    stream() { return new ReadableStream({ pull() { entered();return new Promise(() => {}); }, cancel() { canceled = true; } }); }
  }
  const operation = createCapturedExportOperation(() => ({ key: 'selection' }));
  const run = createExportArchive([{ filename: 'held.png', blob: new HeldBlob(['bytes']) }], { operation });
  await held;operation.cancel();await assert.rejects(run, { name: 'AbortError' });assert.equal(canceled, true);
});

test('retired signed downloads cancel their byte reader and preserve credential stripping', async () => {
  let entered, canceled = false, init;
  const held = new Promise(resolve => { entered = resolve; });
  const operation = createCapturedExportOperation(() => ({ key: 'selection' }));
  const run = fetchExportArtifact('https://storage.example/held', 'held.png', { operation, fetchImpl: async (_url, options) => {
    init = options;return new Response(new ReadableStream({ pull() { entered();return new Promise(() => {}); }, cancel() { canceled = true; } }));
  } });
  await held;operation.cancel();await assert.rejects(run, { name: 'AbortError' });
  assert.equal(canceled, true);assert.equal(init.signal.aborted, true);assert.equal(init.credentials, 'omit');assert.equal(init.headers, undefined);
});
