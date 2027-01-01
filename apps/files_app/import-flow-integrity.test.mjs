import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/file-creation/upload';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const transport = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function importUploadHelpers(XMLHttpRequestImpl) {
  return { formatImportElapsed: transport.formatImportElapsed, uploadFileWithProgress: (url, form, options) => transport.uploadFileWithProgress(url, form, options, () => new XMLHttpRequestImpl()) };
}

class FakeXMLHttpRequest {
  static instances = [];

  constructor() {
    this.upload = {};
    this.headers = {};
    this.status = 0;
    this.responseText = '';
    FakeXMLHttpRequest.instances.push(this);
  }

  open(method, url) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name, value) {
    this.headers[name] = value;
  }

  send(body) {
    this.body = body;
  }

  abort() {
    this.onabort?.();
  }
}

test('large import changes from determinate upload to an honest processing phase', async () => {
  FakeXMLHttpRequest.instances.length = 0;
  const { formatImportElapsed, uploadFileWithProgress } = importUploadHelpers(FakeXMLHttpRequest);
  const progress = [];
  let uploadCompleteCount = 0;
  const pending = uploadFileWithProgress('/api/convert', { file: true }, {
    accessToken: 'short-lived-access',
    onProgress: (percent) => progress.push(percent),
    onUploadComplete: () => { uploadCompleteCount += 1; },
  });
  const xhr = FakeXMLHttpRequest.instances.at(-1);

  xhr.upload.onprogress({ lengthComputable: true, loaded: 7, total: 10 });
  xhr.upload.onload();
  assert.deepEqual(progress, [70]);
  assert.equal(uploadCompleteCount, 1);
  assert.equal(xhr.headers.Authorization, 'Bearer short-lived-access');
  assert.equal(formatImportElapsed(65_900), '1m 05s elapsed');

  xhr.status = 201;
  xhr.responseText = '{"ok":true}';
  xhr.onload();
  const response = await pending;
  assert.equal(response.ok, true);
  assert.deepEqual(await response.json(), { ok: true });
});

test('large import cancel aborts the active conversion request', async () => {
  FakeXMLHttpRequest.instances.length = 0;
  const { uploadFileWithProgress } = importUploadHelpers(FakeXMLHttpRequest);
  const controller = new AbortController();
  const pending = uploadFileWithProgress('/api/convert', {}, {
    signal: controller.signal,
  });

  controller.abort();
  await assert.rejects(pending, (error) => error?.name === 'AbortError');
});

test('Files import delegates to the typed lifetime and no longer owns upload events or mutable controllers', async () => {
  const stars = await readFile(new URL('./modules/docs/stars.js', import.meta.url), 'utf8');
  const plan = await readFile(new URL('./modules/modals/plan.js', import.meta.url), 'utf8');
  assert.match(stars, /FigmigFilesReact\.importDesignFile\(file\)/);
  assert.doesNotMatch(stars, /activeImportController|FormData|uploadFileWithProgress/);
  assert.doesNotMatch(plan, /function uploadFileWithProgress|function formatImportElapsed|new XMLHttpRequest/);
});
