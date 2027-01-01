import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeFlowPreviewStartup,
  prototypePresentFrameHref,
} from './prototype-flow-preview.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('a persisted local-node frame round-trips through the dedicated Present route', () => {
  const frame = {
    id: 'local-node-beta-frame',
    pageId: 'page-1',
    parentId: 'page-1',
    type: 'FRAME',
    name: 'Frame 1',
  };
  const href = prototypePresentFrameHref(
    'http://127.0.0.1:8123/design/?doc=beta#page=page-1',
    frame,
  );
  const url = new URL(href);
  assert.equal(url.pathname, '/proto/');
  assert.equal(url.searchParams.get('prototype-flow-session'), frame.id);
  assert.equal(url.searchParams.get('prototype-flow-session-mode'), 'present');
  assert.deepEqual(
    prototypeFlowPreviewStartup(href, (id) => id === frame.id ? frame : null),
    { nodeId: frame.id, pageId: frame.pageId, mode: 'present' },
  );
});

test('Present makes its new-tab handoff visible and retains the blocked-popup fallback', () => {
  const start = viewerSource.indexOf('function presentPrototypeEditorSelection()');
  const end = viewerSource.indexOf('function beginPrototypeCanvasFlowStartingPointDrag', start);
  const presentOwner = viewerSource.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(presentOwner, /flashToolHint\('Opening presentation…'/);
  assert.match(presentOwner, /presentWindow\.focus\?\.\(\)/);
  assert.match(presentOwner, /flashToolHint\('Presentation opened in a new tab\.'/);
  assert.match(presentOwner, /window\.location\.assign\(presentHref\)/);
});
