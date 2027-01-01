import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseViewerClipboardPayloadHtml,
  parseViewerClipboardPayloadText,
  viewerClipboardPayloadHtml,
} from './clipboard-payload.js';

const KEY = '_figma_clipboard';

function validPayload() {
  return {
    [KEY]: '1',
    version: '1',
    operation: 'copy',
    nodes: [
      { id: 'root', type: 'FRAME', parentId: 'external-page' },
      { id: 'child', type: 'RECTANGLE', parentId: 'root' },
    ],
    root_ids: ['root'],
  };
}

test('clipboard payload validation accepts one rooted tree through text and HTML', () => {
  const payload = validPayload();
  assert.deepEqual(parseViewerClipboardPayloadText(JSON.stringify(payload), KEY), payload);
  const html = viewerClipboardPayloadHtml(payload, KEY);
  assert.match(html, /data-figmig-clipboard=/);
  assert.deepEqual(parseViewerClipboardPayloadHtml(html, KEY), payload);
});

test('clipboard payload validation rejects partial, cyclic, duplicate, and unknown-version data', () => {
  const cases = [
    { ...validPayload(), root_ids: ['missing'] },
    {
      ...validPayload(),
      nodes: [
        { id: 'a', type: 'FRAME', parentId: 'b' },
        { id: 'b', type: 'FRAME', parentId: 'a' },
      ],
      root_ids: ['a'],
    },
    {
      ...validPayload(),
      nodes: [{ id: 'same' }, { id: 'same', parentId: 'same' }],
      root_ids: ['same'],
    },
    {
      ...validPayload(),
      nodes: [{ id: 'root' }, { id: 'orphan', parentId: 'missing' }],
      root_ids: ['root'],
    },
    { ...validPayload(), version: '99' },
    { ...validPayload(), operation: 'move' },
    {
      ...validPayload(),
      dependencies: {
        components: [{ id: 'dep', type: 'SYMBOL' }],
        styles: [{ id: 'dep', type: 'ROUNDED_RECTANGLE', styleType: 'FILL' }],
        component_root_ids: ['dep'],
      },
    },
    {
      ...validPayload(),
      dependencies: {
        components: [{ id: 'dep', type: 'SYMBOL' }],
        component_root_ids: ['missing'],
      },
    },
    {
      ...validPayload(),
      dependencies: {
        image_map: { image: 'javascript:alert(1)' },
      },
    },
  ];
  cases.forEach((payload) => {
    assert.equal(parseViewerClipboardPayloadText(JSON.stringify(payload), KEY), null);
  });
  const figmaPrivateHtml = '<span data-metadata="<!--(figmeta)eyJmaWxlS2V5IjoicHVibGljIn0=(/figmeta)-->">Layer</span>';
  assert.equal(parseViewerClipboardPayloadHtml(figmaPrivateHtml, KEY), null);
});
