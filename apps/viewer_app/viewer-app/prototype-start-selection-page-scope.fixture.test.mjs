import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  choosePrototypeStartingFrame,
} from './prototype-playback-utils.js';

const prototypingFixture = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const videosFixture = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function chooseFixtureStart(fixture, {
  pageId,
  selectedId = pageId,
} = {}) {
  const nodeById = new Map(
    fixture.nodes.map((node) => [String(node.id), node]),
  );
  return choosePrototypeStartingFrame({
    nodes: fixture.nodes,
    pages: fixture.pages,
    selectedId,
    pageId,
    getNodeById: (nodeId) => nodeById.get(String(nodeId)) || null,
  });
}

test('Present stays on the Not Prototyped page when that page has no flow start', () => {
  const frame = chooseFixtureStart(prototypingFixture, {
    pageId: '0:1',
  });

  assert.deepEqual(
    [frame?.id, frame?.name, frame?.type, frame?.pageId, frame?.parentId],
    ['96:3512', 'Cart-button', 'FRAME', '0:1', '0:1'],
  );
});

test('Present ignores a stale foreign-page selection while Cover is current', () => {
  const frame = chooseFixtureStart(prototypingFixture, {
    pageId: '90:1407',
    selectedId: '94:1498',
  });

  assert.deepEqual(
    [frame?.id, frame?.name, frame?.type, frame?.pageId, frame?.parentId],
    ['96:3486', 'Thumbnail', 'FRAME', '90:1407', '90:1407'],
  );
});

test('Present ignores nested component start metadata on the Videos fixture', () => {
  const pageFallback = chooseFixtureStart(videosFixture, {
    pageId: '32:1264',
  });
  const nestedStartSelection = chooseFixtureStart(videosFixture, {
    pageId: '32:1264',
    selectedId: '446:2035',
  });

  assert.deepEqual(
    [
      pageFallback?.id,
      pageFallback?.name,
      pageFallback?.type,
      pageFallback?.pageId,
      pageFallback?.parentId,
    ],
    ['524:1819', 'Example: Expand video', 'FRAME', '32:1264', '32:1264'],
  );
  assert.equal(nestedStartSelection?.id, pageFallback?.id);
});
