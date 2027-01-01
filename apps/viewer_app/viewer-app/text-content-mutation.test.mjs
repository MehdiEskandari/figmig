import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { textContentMutationPatch } from './text-content-mutation.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(here, '..', 'viewer-app.js'), 'utf8');
const manifestPath = path.join(
  here,
  '..',
  '..',
  'converter_app',
  'jobs',
  'c31caf952c934ce0b30ef79a06014d9e',
  'manifest.json',
);

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('iOS fixture provides an auto-named imported text layer for the Inspector edit contract', { skip: !hasFixture(new URL('../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const node = manifest.nodes.find((candidate) => candidate?.id === '5:296');
  assert.ok(node);
  assert.equal(node.type, 'TEXT');
  assert.equal(node.parentId, '5:295');
  assert.equal(node.name, 'Letters / Uppercase');
  assert.equal(node.text, node.name);
  assert.equal(
    manifest.pages.find((page) => page?.id === '5:54')?.name,
    '🧱 Components',
  );
});

test('content mutation follows Figma auto-names without overwriting a custom Layers name', () => {
  assert.deepEqual(
    textContentMutationPatch(
      { name: 'Letters / Uppercase', text: 'Letters / Uppercase' },
      'Letters / Lowercase',
    ),
    {
      name: 'Letters / Lowercase',
      text: 'Letters / Lowercase',
      characters: 'Letters / Lowercase',
    },
  );
  assert.deepEqual(
    textContentMutationPatch(
      { name: 'Marketing eyebrow', text: 'Letters / Uppercase' },
      'Letters / Lowercase',
    ),
    {
      text: 'Letters / Lowercase',
      characters: 'Letters / Lowercase',
    },
  );
  assert.equal(
    textContentMutationPatch({ name: 'Old', text: 'Old' }, '').name,
    'Text',
  );
});

test('Inspector text commit publishes the new record and Layers label in the same turn', () => {
  const owner = viewerFunctionSource(viewerSource, 'commitInspectorTextContentDraft');
  assert.match(owner, /textContentMutationPatch\(node, nextText, textContentForNode\(node\)\)/);
  assert.match(owner, /const nextNode = commitSelectedNodeMutation/);
  assert.match(owner, /syncSidebarLayerNodeName\(nextNode\)/);
  assert.match(owner, /renderQuickToolbar\(\)/);
  assert.match(owner, /return nextNode/);
  assert.ok(
    owner.indexOf('syncSidebarLayerNodeName(nextNode)')
      < owner.indexOf('renderQuickToolbar()'),
  );
  assert.ok(
    owner.indexOf('renderQuickToolbar()')
      < owner.indexOf('return nextNode'),
  );
  assert.match(owner, /historyLabel: 'edit text'/);
  assert.match(owner, /preserveCurrentCanvasOnPendingRaster: true/);
});
