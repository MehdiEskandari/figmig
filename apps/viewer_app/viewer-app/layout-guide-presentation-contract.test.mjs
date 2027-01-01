import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  LAYOUT_GUIDE_TYPE_OPTIONS,
  LAYOUT_GUIDE_STRIPE_TYPE_OPTIONS,
} from './inspector-options-data.js';
import {
  layoutGuideAlignmentOptionsForType,
  layoutGuideSpacingLabelForAlignment,
} from '../data/layout-guide-catalog.js';
import { renderGuideSnapshot } from './inspector-guides-react-test-support.mjs';

const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('layout guide type labels match Figma plural semantics', () => {
  assert.deepEqual(LAYOUT_GUIDE_TYPE_OPTIONS, [
    { label: 'Grid', value: 'GRID' },
    { label: 'Columns', value: 'COLUMNS' },
    { label: 'Rows', value: 'ROWS' },
  ]);
});

test('canvas publishes only the selected document/local cohort on the current page and suppresses playback', () => {
  const source = sourceBetween(
    'function layoutGuideEntriesForPage(page = currentPage())',
    'function layoutGuideEntriesForNode(node)',
  );

  assert.doesNotMatch(source, /Array\.from\(nodeById\.values\(\)\)/);
  const document = { id: 'frame', pageId: 'page', width: 100 }, local = { id: 'local:frame', pageId: 'page' };
  const localRecord = { x: 205, y: 70, width: 180, height: 150 }, state = { prototypePlaybackActive: false };
  const cohort = [{ owner: 'document', inspectorNode: document }, { owner: 'local', inspectorNode: local, record: localRecord },
    { owner: 'document', inspectorNode: { id: 'other-page', pageId: 'other' } }];
  const entries = new Function('state', 'currentPage', 'selectedInspectorSelectionModel', 'layoutGuideEntriesForNode',
    'layoutGuideEntriesForNodeWithWorldRect', 'worldRectForItem', `${source}\nreturn layoutGuideEntriesForPage;`)(state,
    () => ({ id: 'page' }), () => ({ entries: cohort }), node => [{ nodeId: node.id, worldRect: node }],
    (node, worldRect) => [{ nodeId: node.id, worldRect }], record => record);
  assert.deepEqual(entries(), [{ nodeId: document.id, worldRect: document }, { nodeId: local.id, worldRect: localRecord }]);
  assert.deepEqual(entries({ id: 'unselected-page' }), []);
  state.prototypePlaybackActive = true;assert.deepEqual(entries(), []);
});

test('canvas guide entries honor the global Layout guides toggle', () => {
  const source = sourceBetween(
    'function layoutGuideEntriesForNode(node)',
    'function autoLayoutPaddingBandRect(',
  );
  const fastSource = sourceBetween(
    'function layoutGuideEntriesForNodeWithWorldRect(node, worldRect)',
    'function updateLayoutGuidesFast(',
  );

  assert.match(source, /!state\.showLayoutGuides/);
  assert.match(fastSource, /!state\.showLayoutGuides/);
});

test('fixed row guides use Figma top and bottom alignment labels', () => {
  assert.deepEqual(
    layoutGuideAlignmentOptionsForType('ROWS', LAYOUT_GUIDE_STRIPE_TYPE_OPTIONS),
    [
      { label: 'Stretch', value: 'STRETCH' },
      { label: 'Top', value: 'MIN' },
      { label: 'Center', value: 'CENTER' },
      { label: 'Bottom', value: 'MAX' },
    ],
  );
  assert.deepEqual(
    layoutGuideAlignmentOptionsForType('COLUMNS', LAYOUT_GUIDE_STRIPE_TYPE_OPTIONS),
    LAYOUT_GUIDE_STRIPE_TYPE_OPTIONS,
  );
});

test('fixed guides present offset while stretch guides present margin', () => {
  assert.equal(layoutGuideSpacingLabelForAlignment('MIN'), 'Offset');
  assert.equal(layoutGuideSpacingLabelForAlignment('CENTER'), 'Offset');
  assert.equal(layoutGuideSpacingLabelForAlignment('MAX'), 'Offset');
  assert.equal(layoutGuideSpacingLabelForAlignment('STRETCH'), 'Margin');
});

test('inspector presents layout guides newest-first without losing source indices', () => {
  const rows = ['COLUMNS', 'ROWS', 'GRID'].map(type => ({ type, visible: true, fields: {}, label: type }));
  const markup = renderGuideSnapshot({ visible: true, editable: true, rows, styleName: '', variables: [], styles: [] });
  assert.match(markup, /data-inspector-guides="react"/);
  assert.deepEqual([...markup.matchAll(/data-design-layout-guide-row="(\d+)"/g)].map(match => Number(match[1])), [2, 1, 0]);
});
