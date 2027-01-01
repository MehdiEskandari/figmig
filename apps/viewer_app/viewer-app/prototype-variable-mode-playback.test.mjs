import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { resolvePrototypePlaybackVariableModes } from './prototype-variable-mode-playback.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(here, '..', 'viewer-app.js'), 'utf8');

function fixture() {
  const page = {
    id: 'page',
    variableModeBySet: [
      { setId: 'theme', modeId: 'light' },
      { setId: 'density', modeId: 'comfortable' },
    ],
  };
  const nodes = [
    { id: 'auto', pageId: 'page' },
    {
      id: 'explicit',
      pageId: 'page',
      variableModeBySet: [{ setId: 'theme', modeId: 'light' }],
    },
    {
      id: 'explicit-parent',
      pageId: 'page',
      variableModeBySet: [{ setId: 'theme', modeId: 'light' }],
    },
    { id: 'inherited-child', parentId: 'explicit-parent', pageId: 'page' },
  ];
  return {
    nodeById: new Map(nodes.map((node) => [node.id, node])),
    pageById: new Map([[page.id, page]]),
    playbackModesByPage: new Map([
      ['page', new Map([['theme', 'dark']])],
    ]),
  };
}

test('Set variable mode changes the page baseline for objects using Auto', () => {
  const context = fixture();
  assert.deepEqual(
    Object.fromEntries(resolvePrototypePlaybackVariableModes(
      context.nodeById.get('auto'),
      context,
    )),
    {
      theme: 'dark',
      density: 'comfortable',
    },
  );
});

test('Set variable mode does not override an explicitly assigned object mode', () => {
  const context = fixture();
  assert.deepEqual(
    Object.fromEntries(resolvePrototypePlaybackVariableModes(
      context.nodeById.get('explicit'),
      context,
    )),
    {
      theme: 'light',
      density: 'comfortable',
    },
  );
});

test('Set variable mode does not override an inherited explicit ancestor mode', () => {
  const context = fixture();
  assert.deepEqual(
    Object.fromEntries(resolvePrototypePlaybackVariableModes(
      context.nodeById.get('inherited-child'),
      context,
    )),
    {
      theme: 'light',
      density: 'comfortable',
    },
  );
});

test('Set variable mode remains isolated to its owning page', () => {
  const context = fixture();
  const otherPage = {
    id: 'other-page',
    variableModeBySet: [{ setId: 'theme', modeId: 'light' }],
  };
  const otherNode = { id: 'other-node', pageId: 'other-page' };
  context.nodeById.set(otherNode.id, otherNode);
  context.pageById.set(otherPage.id, otherPage);

  assert.deepEqual(
    Object.fromEntries(resolvePrototypePlaybackVariableModes(otherNode, context)),
    { theme: 'light' },
  );
});

test('viewer routes active prototype mode resolution through the page-baseline owner', () => {
  assert.match(
    viewerSource,
    /state\.prototypePlaybackActive\s*\?\s*resolvePrototypePlaybackVariableModes\(node,/,
  );
  assert.match(viewerSource, /playbackModesByPage: state\.prototypePlaybackVariableModes/);
  assert.doesNotMatch(
    viewerSource,
    /for \(const \[collectionId, modeId\] of pageModes[\s\S]{0,200}modes\.set\(collectionId, modeId\)/,
  );
});
