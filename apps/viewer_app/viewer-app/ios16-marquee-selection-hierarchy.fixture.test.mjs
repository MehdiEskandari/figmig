import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  marqueeCandidatesAtSelectionDepth,
  marqueeSelectionModifierIntent,
} from './marquee-selection-utils.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}`);
  assert.notEqual(start, -1, `${name} must exist`);
  const end = viewerSource.indexOf(`function ${nextName}`, start);
  assert.notEqual(end, -1, `${nextName} must exist after ${name}`);
  return viewerSource.slice(start, end);
}

const iosMessagesFixture = [
  {
    kind: 'document',
    id: '1340:19374',
    name: 'Messages section root',
    pageId: '1002:6668',
    topLevel: true,
  },
  {
    kind: 'document',
    id: '1340:17064',
    name: 'Messages',
    parentId: '1340:19374',
    pageId: '1002:6668',
    rotation: 3,
    topLevel: false,
  },
  {
    kind: 'document',
    id: '1340:17078',
    name: '_ShareActionRowMenu',
    parentId: '1340:17077',
    pageId: '1002:6668',
    rotation: 3,
    layoutMode: 'VERTICAL',
    topLevel: false,
  },
  {
    kind: 'local',
    id: 'local-ios-note',
    pageId: '1002:6668',
    topLevel: true,
  },
  {
    kind: 'local',
    id: 'local-ios-note-child',
    parentId: 'local-ios-note',
    pageId: '1002:6668',
    topLevel: false,
  },
];

test('ordinary iOS marquee keeps document and local roots in paint order', () => {
  assert.deepEqual(
    marqueeCandidatesAtSelectionDepth(iosMessagesFixture).map((entry) => entry.id),
    ['1340:19374', 'local-ios-note'],
  );
});

test('primary-modifier marquee exposes the real rotated and nested iOS descendants', () => {
  const intent = marqueeSelectionModifierIntent({ primaryModifier: true });
  assert.equal(intent.deepSelect, true);
  assert.deepEqual(
    marqueeCandidatesAtSelectionDepth(iosMessagesFixture, intent).map((entry) => entry.id),
    iosMessagesFixture.map((entry) => entry.id),
  );
});

test('Shift toggles marquee membership while primary modifier only changes selection depth', () => {
  assert.deepEqual(
    marqueeSelectionModifierIntent({ shiftKey: true }),
    { deepSelect: false, toggleSelection: true },
  );
  assert.deepEqual(
    marqueeSelectionModifierIntent({ primaryModifier: true }),
    { deepSelect: true, toggleSelection: false },
  );
  assert.deepEqual(
    marqueeSelectionModifierIntent({ shiftKey: true, primaryModifier: true }),
    { deepSelect: true, toggleSelection: true },
  );
});

test('Canvas owner derives document and local hierarchy before one mixed selection commit', () => {
  const collect = functionSource('selectionCandidatesForMarquee', 'bestSelectionCandidateForMarquee');
  const commit = functionSource('commitMixedMarqueeSelection', 'applyMoveMarqueeSelection');
  assert.match(collect, /topLevel: !resolvedLocalObjectLayerParentId\(item, page, localLookup\)/);
  assert.match(collect, /topLevel: topLevelRootId\(node\.id, page\.id\) === node\.id/);
  assert.match(collect, /marqueeCandidatesAtSelectionDepth\(/);
  assert.match(collect, /localObjectSelectableForMove\(item, localLookup\)/);
  assert.match(collect, /documentNodeSelectableForMove\(node, page\)/);
  assert.match(commit, /modifierIntent\.toggleSelection[\s\S]*toggleMixedSceneCommandSelection/);
  assert.match(commit, /setMixedSceneCommandSelection\(candidateTreeIds/);
});

test('pointer cancellation discards only the marquee preview and republishes Canvas', () => {
  const cancel = functionSource('cancelMoveMarquee', 'vectorLassoPointEntries');
  assert.match(cancel, /state\.moveMarquee = null/);
  assert.match(cancel, /releasePointerCaptureSafe\(el\.viewport, pointerId\)/);
  assert.match(cancel, /renderCanvas\(false\)/);
  assert.doesNotMatch(cancel, /applyMoveMarqueeSelection|setMixedSceneCommandSelection|toggleMixedSceneCommandSelection/);
});

test('marquee selection remains one synchronous mixed-surface publication without history mutation', () => {
  const commit = functionSource('commitMixedMarqueeSelection', 'applyMoveMarqueeSelection');
  const mixedSelectionSource = fs.readFileSync(
    new URL('./selection-state-utils.js', import.meta.url),
    'utf8',
  );
  const setStart = mixedSelectionSource.indexOf('function setMixedSceneCommandSelection');
  const setEnd = mixedSelectionSource.indexOf('function toggleMixedSceneCommandSelection', setStart);
  const setMixed = mixedSelectionSource.slice(setStart, setEnd);

  assert.match(commit, /scroll: false/);
  assert.match(setMixed, /selectionController\.commit\(selection\)/);
  assert.match(setMixed, /syncSelectionSurfaces\(/);
  assert.doesNotMatch(commit, /pushLocalHistorySnapshot|persistLocalScene/);
  assert.doesNotMatch(setMixed, /pushLocalHistorySnapshot|persistLocalScene/);
});
