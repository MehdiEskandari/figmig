import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { fillReorderDestinationSourceIndex } from '../inspector/fill-section.js';
import { fillStackKeyboardReorderIntent } from './fill-stack-keyboard-utils.js';

const iosManifest = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const iosNodes = Array.isArray(iosManifest.nodes)
  ? iosManifest.nodes
  : Object.values(iosManifest.nodes || {});
const iosNodeById = new Map(iosNodes.map((node) => [String(node.id), node]));

function moveEntry(entries, fromIndex, toIndex) {
  const next = entries.slice();
  const [entry] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, entry);
  return next;
}

function keyboardReorder(entries, fromIndex, key) {
  const displaySourceIndices = entries.map((_, index) => index).reverse();
  const intent = fillStackKeyboardReorderIntent(
    displaySourceIndices,
    fromIndex,
    key,
  );
  const toIndex = intent
    ? fillReorderDestinationSourceIndex(
      displaySourceIndices,
      fromIndex,
      intent.targetSourceIndex,
      intent.placement,
    )
    : null;
  return {
    toIndex,
    entries: Number.isInteger(toIndex)
      ? moveEntry(entries, fromIndex, toIndex)
      : entries,
  };
}

test('iOS Clock component owns a blend-sensitive two-solid-fill stack', () => {
  const node = iosNodeById.get('1324:18024');

  assert.deepEqual(
    {
      id: node?.id,
      pageId: node?.pageId,
      name: node?.name,
      type: node?.type,
      width: node?.width,
      height: node?.height,
    },
    {
      id: '1324:18024',
      pageId: '1002:6666',
      name: 'Type=Clock',
      type: 'SYMBOL',
      width: 56,
      height: 56,
    },
  );
  assert.deepEqual(
    node.fills.map(({ type, opacity, blendMode }) => ({ type, opacity, blendMode })),
    [
      { type: 'SOLID', opacity: 0.2, blendMode: 'OVERLAY' },
      { type: 'SOLID', opacity: 0.35, blendMode: 'SOFT_LIGHT' },
    ],
  );
});

test('Arrow and boundary keys reorder the top-first Inspector stack in source order', () => {
  const fills = iosNodeById.get('1324:18024').fills;
  const moveBottomUp = keyboardReorder(fills, 0, 'ArrowUp');
  const moveTopDown = keyboardReorder(fills, 1, 'ArrowDown');

  assert.equal(moveBottomUp.toIndex, 1);
  assert.equal(moveBottomUp.entries[1].blendMode, 'OVERLAY');
  assert.equal(moveBottomUp.entries[0].blendMode, 'SOFT_LIGHT');
  assert.equal(moveTopDown.toIndex, 0);
  assert.equal(moveTopDown.entries[0].blendMode, 'SOFT_LIGHT');
  assert.equal(keyboardReorder(fills, 1, 'ArrowUp').toIndex, null);
  assert.equal(keyboardReorder(fills, 0, 'ArrowDown').toIndex, null);
  assert.equal(keyboardReorder(fills, 0, 'Home').toIndex, 1);
  assert.equal(keyboardReorder(fills, 1, 'End').toIndex, 0);
});
