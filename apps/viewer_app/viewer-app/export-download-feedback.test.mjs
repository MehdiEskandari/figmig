import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { triggerBlobDownload } from './export-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('triggerBlobDownload reports native click success and browser failure', () => {
  const originalDocument = globalThis.document;
  const originalCreateObjectUrl = URL.createObjectURL;
  const originalRevokeObjectUrl = URL.revokeObjectURL;
  const originalWarn = console.warn;
  const appended = [];
  const revoked = [];
  let shouldThrow = false;
  URL.createObjectURL = () => 'blob:figmig-export';
  URL.revokeObjectURL = (url) => revoked.push(url);
  console.warn = () => {};
  globalThis.document = {
    body: { appendChild: (node) => appended.push(node) },
    createElement: () => ({
      click() {
        if (shouldThrow) throw new Error('blocked');
      },
      remove() {},
    }),
  };
  try {
    assert.equal(triggerBlobDownload(new Blob(['ok']), 'frame.svg'), true);
    assert.equal(appended[0].download, 'frame.svg');
    shouldThrow = true;
    assert.equal(triggerBlobDownload(new Blob(['blocked']), 'blocked.svg'), false);
    assert.ok(revoked.includes('blob:figmig-export'));
  } finally {
    globalThis.document = originalDocument;
    URL.createObjectURL = originalCreateObjectUrl;
    URL.revokeObjectURL = originalRevokeObjectUrl;
    console.warn = originalWarn;
  }
});

test('local SVG, raster, and PDF fallback downloads expose success or failure feedback', () => {
  const start = viewerSource.indexOf('async function downloadCurrentFrame(options = {})');
  const end = viewerSource.indexOf('function fitViewport(', start);
  const downloadOwner = viewerSource.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(downloadOwner, /ok \? 'Downloaded SVG\.' : 'Browser blocked the SVG download\.'/);
  assert.match(downloadOwner, /Browser blocked the \$\{format === 'PNG' \? 'PNG' : 'JPG'\} download\./);
  assert.match(downloadOwner, /ok \? 'Downloaded SVG fallback\.' : 'Browser blocked the SVG fallback download\.'/);
});
