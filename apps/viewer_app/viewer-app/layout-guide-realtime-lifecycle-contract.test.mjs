import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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

test('positive iOS fixture exposes a decoded columns guide for realtime mutation', { skip: !hasFixture(new URL('../../converter_app/jobs/b68a9dce45fd43458f39613e73678b1e/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(readFileSync(
    new URL('../../converter_app/jobs/b68a9dce45fd43458f39613e73678b1e/manifest.json', import.meta.url),
    'utf8',
  ));
  const node = manifest.nodes.find((entry) => entry.id === '254:4340');
  assert.deepEqual(
    {
      id: node?.id,
      name: node?.name,
      type: node?.type,
      pageId: node?.pageId,
      guide: node?.layoutGrids?.[0],
    },
    {
      id: '254:4340',
      name: 'Web Grid',
      type: 'FRAME',
      pageId: '0:2',
      guide: {
        pattern: 'COLUMNS',
        type: 'COLUMNS',
        alignment: 'STRETCH',
        visible: true,
        count: 12,
        sectionCount: 12,
        sectionSize: 28,
        gutterSize: 30,
        margin: 120,
        offset: 120,
        color: 'rgba(255, 0, 0, 0.1)',
      },
    },
  );
});

test('guide chrome consumes the same immediate presentation snapshot as inspector and layers', () => {
  const subscriber = sourceBetween(
    "immediateLocalPresentation.subscribe('canvas'",
    "immediateLocalPresentation.subscribe('selection'",
  );
  assert.match(subscriber, /snapshot\.kind === 'layout-guides'/);
  assert.match(subscriber, /snapshot\.record/);
  assert.match(subscriber, /snapshot\.derived\.worldRect/);
  assert.match(subscriber, /drawSceneChromeLayer\(\)/);

  const fastUpdate = sourceBetween(
    'function updateLayoutGuidesFast(mutator, options = {})',
    'function layoutGuideInteractionOptions(interaction, source)',
  );
  assert.match(fastUpdate, /syncSelectedNodeFast/);
  assert.match(fastUpdate, /source: options\.source/);
  assert.match(fastUpdate, /kind: 'layout-guides'/);
  assert.match(fastUpdate, /interactionId: options\.interactionId/);
  assert.match(fastUpdate, /phase: options\.phase/);
  assert.doesNotMatch(fastUpdate, /syncNodeRecord|drawSceneChromeLayer/);
});

test('native guide color previews retain one immediate lifecycle and history owner', () => {
  const lifecycle = sourceBetween(
    'function layoutGuideInteractionOptions(interaction, source)',
    'function updateLayoutGuide(index, mutator)',
  );
  assert.match(lifecycle, /history: interaction\?\.historyCaptured !== true/);
  assert.match(lifecycle, /phase: interaction\?\.changed === true \? 'update' : 'start'/);
  assert.match(lifecycle, /interaction\.historyCaptured = true/);
  assert.match(lifecycle, /phase: 'commit'/);
  assert.match(lifecycle, /phase: 'cancel'/);
  assert.match(lifecycle, /restoreLocalHistoryCursor\(interaction\.historyCursor\)/);
  assert.match(lifecycle, /persistLocalScene\(\)/);
});

test('layout guide color drags share terminal persistence and cancel restoration', () => {
  const listeners = sourceBetween(
    "el.designFlyoutRoot?.addEventListener('pointerdown', (event) => {\n      const control",
    "window.addEventListener('resize', () => {",
  );
  assert.match(listeners, /'inspector-layout-guide-color'/);
  assert.match(listeners, /initialNode: selected \? cloneNodeRecord\(selected\) : null/);
  assert.match(listeners, /finishLayoutGuideInteraction\(completedDrag, 'commit'\)/);
  assert.match(listeners, /finishLayoutGuideInteraction\(cancelledColorDrag, 'cancel'\)/);
});
