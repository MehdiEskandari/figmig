import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/00c85518e6e3405a9979aad2fa8ade2a/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const wrapFixture = manifest.nodes.find((node) => node.id === '4921:10832');

function sourceBetween(startText, endText) {
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

test('decoded iOS NumericKeyboard locks a reachable Wrap reflow fixture', () => {
  assert.deepEqual({
    id: wrapFixture?.id,
    name: wrapFixture?.name,
    pageId: wrapFixture?.pageId,
    type: wrapFixture?.type,
    layoutMode: wrapFixture?.layoutMode,
    layoutWrap: wrapFixture?.layoutWrap,
    width: wrapFixture?.width,
    height: wrapFixture?.height,
    itemSpacing: wrapFixture?.itemSpacing,
    childCount: wrapFixture?.childCount,
  }, {
    id: '4921:10832',
    name: 'NumericKeyboard',
    pageId: '4917:8493',
    type: 'FRAME',
    layoutMode: 'HORIZONTAL',
    layoutWrap: 'WRAP',
    width: 830,
    height: 376,
    itemSpacing: 10,
    childCount: 2,
  });
});

test('Wrap commit, undo, and redo publish one nonblank revision to all five surfaces', () => {
  const wrapped = Object.freeze({ ...wrapFixture });
  const unwrapped = Object.freeze({ ...wrapped, layoutWrap: 'NO_WRAP' });
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const identities = new Map();
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.record.layoutWrap,
      ]);
      if (!identities.has(snapshot.revision)) {
        identities.set(snapshot.revision, snapshot);
      }
      assert.equal(identities.get(snapshot.revision), snapshot);
      assert.ok(snapshot.record.width > 0 && snapshot.record.height > 0);
      return true;
    });
  });

  for (const [previousRecord, record, phase] of [
    [wrapped, wrapped, 'start'],
    [wrapped, unwrapped, 'commit'],
    [unwrapped, wrapped, 'undo'],
    [wrapped, unwrapped, 'redo'],
  ]) {
    const result = presentation.publish({
      owner: 'document',
      targetId: wrapped.id,
      previousRecord,
      record,
      source: ['undo', 'redo'].includes(phase)
        ? 'history-inspector-auto-layout-wrap'
        : 'inspector-auto-layout-wrap',
      kind: 'layout',
      interactionId: `inspector-auto-layout-wrap:${wrapped.id}:toggle`,
      phase,
    });
    assert.equal(result.atomic, true);
  }

  const expected = [
    [1, 'start', 'WRAP'],
    [2, 'commit', 'NO_WRAP'],
    [3, 'undo', 'WRAP'],
    [4, 'redo', 'NO_WRAP'],
  ];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), expected);
  }
  assert.equal(identities.size, expected.length);

  const reloaded = JSON.parse(JSON.stringify(unwrapped));
  assert.equal(reloaded.layoutMode, 'HORIZONTAL');
  assert.equal(reloaded.layoutWrap, 'NO_WRAP');
  assert.equal(reloaded.width, 830);
  assert.equal(reloaded.height, 376);
});

test('Wrap uses targeted reflow history and refreshes Inspector inside its canonical sink', () => {
  const wrapOptions = sourceBetween(
    'function discreteAutoLayoutWrapPresentationOptions(action)',
    'function nodeWithDiscreteTextChoice',
  );
  const choice = sourceBetween(
    'function setNodeChoice(action, property, value)',
    'function createDefaultLayoutGuide',
  );
  const history = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(snapshot, options = {})',
    'function restoreLocalHistorySnapshot(snapshot)',
  );
  const inspectorSink = sourceBetween(
    "immediateLocalPresentation.subscribe('inspector'",
    "immediateLocalPresentation.subscribe('accessibility'",
  );

  assert.match(wrapOptions, /action !== 'toggle-layout-wrap'/);
  assert.match(wrapOptions, /source: 'inspector-auto-layout-wrap'/);
  assert.match(wrapOptions, /phase: 'start'/);
  assert.match(wrapOptions, /phase: 'commit'/);
  assert.match(wrapOptions, /historySnapshotKind: 'document-node-changes'/);
  assert.match(wrapOptions, /previewKind: 'layout'/);
  assert.match(wrapOptions, /deferDiscreteInspectorRender: true/);
  assert.match(choice, /autoLayoutWrapPresentation[\s\S]*?\.\.\.\(autoLayoutWrapPresentation \|\| \{\}\)/);
  assert.match(history, /snapshot\.presentation\?\.source === 'inspector-auto-layout-wrap'/);
  assert.match(history, /'history-inspector-auto-layout-wrap'/);
  assert.match(inspectorSink, /snapshot\.source === 'inspector-auto-layout-wrap'/);
  assert.match(inspectorSink, /snapshot\.source === 'history-inspector-auto-layout-wrap'/);
  assert.doesNotMatch(wrapOptions, /\bsyncNodeRecord\(|\brenderCanvas\(|\brenderInspector\(/);
});
