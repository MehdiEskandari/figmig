import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerAppRoot = path.resolve(here, '..');
import { createInstalledAppearanceHarness } from './inspector-appearance-native-test-support.mjs';
import { createAppearanceTestPresentation, renderAppearanceSnapshot } from '../inspector/inspector-appearance-react-test-support.mjs';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';
const videosManifest = JSON.parse(fs.readFileSync(
  path.join(viewerAppRoot, '../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json'),
  'utf8',
));

function localOpacityFixture() {
  const decoded = videosManifest.nodes.find((node) => node.id === '19:351');
  assert.ok(decoded, 'Videos fixture must retain ANGLE GUIDE');
  assert.deepEqual(
    [decoded.name, decoded.type, decoded.opacity, decoded.x, decoded.y, decoded.width, decoded.height],
    ['ANGLE GUIDE', 'VECTOR', 0.7, 11, 2, 58, 83],
  );
  return Object.freeze({
    id: 'local-opacity:19:351',
    kind: 'pen',
    label: decoded.name,
    x: decoded.x,
    y: decoded.y,
    width: decoded.width,
    height: decoded.height,
    opacity: decoded.opacity,
    locked: false,
    visible: true,
  });
}

test('installed local and mixed opacity use guarded captured records while single document retains its preview owner', () => {
  const original = localOpacityFixture();
  for (const mixed of [false, true]) {
    const local = { ...original, pageId: 'page-a' };
    const entries = [
      ...(mixed ? [{ owner: 'document', sourceId: 'doc', pageId: 'page-a', record: { ...local, id: 'doc', type: 'VECTOR' } }] : []),
      { owner: 'local', sourceId: local.id, pageId: local.pageId, record: local },
    ];
    const h = createInstalledAppearanceHarness({ fixtureEntries: entries });
    const before = structuredClone({ nodes: [...h.documents.values()], locals: h.state.localObjects });
    const op = h.operation(), token = h.owner.begin('opacity', 'input', op);
    assert.ok(token);
    for (const value of [0, 100, 25]) assert.equal(h.owner.preview(token, { kind: 'value', value }, op), true);
    assert.equal(h.state.localObjects[0].opacity, 0.25);
    assert.equal(h.localHistory.undo.length, 1);
    assert.deepEqual(h.localHistory.undo[0].localObjects, before.locals);
    if (mixed) assert.deepEqual(h.localHistory.undo[0].nodes, before.nodes);
    assert.equal(h.owner.finish(token, 'cancel', op), true);
    assert.deepEqual([...h.documents.values()], before.nodes);
    assert.deepEqual(h.state.localObjects, before.locals);
    assert.deepEqual(h.localHistory.undo, []);
    assert.equal(h.events.some(event => event[0] === 'opacity-cache'), false, 'Mixed/local records do not steal the single document raster owner');
  }
  const single = createInstalledAppearanceHarness(), op = single.operation();
  const token = single.owner.begin('opacity', 'input', op);
  assert.equal(single.owner.preview(token, { kind: 'value', value: 30 }, op), true);
  assert.equal(single.events.filter(event => event[0] === 'opacity-cache').length, 1);
  assert.equal(single.owner.finish(token, 'commit', op), true);
});

test('0..100 opacity record transport remains atomic across five surfaces and serialized before/after records', () => {
  const original = localOpacityFixture();
  const presenter = createImmediateLocalPresentation();
  const frames = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      frames.push({
        interactionId: snapshot.interactionId,
        opacity: snapshot.record.opacity,
        phase: snapshot.phase,
        revision: snapshot.revision,
        surface,
      });
      return true;
    });
  }
  let record = original;
  let history = null;
  let persisted = '';
  const publishPercent = (percent, interactionId, phase) => {
    const previousRecord = record;
    if (!history && phase === 'start') {
      history = original;
    }
    record = Object.freeze({
      ...record,
      opacity: Math.max(0, Math.min(100, Number(percent))) / 100,
    });
    persisted = JSON.stringify(record);
    presenter.publish({
      owner: 'local',
      targetId: record.id,
      previousRecord,
      record,
      source: 'inspector-appearance-continuous',
      kind: 'appearance',
      interactionId,
      phase,
    });
  };

  publishPercent(0, 'opacity-local-1', 'start');
  publishPercent(100, 'opacity-local-1', 'update');
  publishPercent(100, 'opacity-local-1', 'commit');
  assert.equal(record.opacity, 1);
  for (const [revision, phase, opacity] of [
    [1, 'start', 0],
    [2, 'update', 1],
    [3, 'commit', 1],
  ]) {
    const frame = frames.filter((entry) => entry.revision === revision);
    assert.deepEqual(frame.map((entry) => entry.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
    assert.ok(frame.every((entry) => entry.phase === phase && entry.opacity === opacity));
  }
  assert.deepEqual(JSON.parse(persisted), record);

  const committed = record;
  record = history;
  assert.equal(record.opacity, 0.7, 'the before payload retains the captured fixture record');
  record = committed;
  assert.equal(record.opacity, 1, 'the after payload retains the committed opacity');

  const cancelOriginal = record;
  publishPercent(25, 'opacity-local-2', 'start');
  const previousRecord = record;
  record = cancelOriginal;
  presenter.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'inspector-appearance-continuous',
    kind: 'appearance',
    interactionId: 'opacity-local-2',
    phase: 'cancel',
  });
  assert.equal(record.opacity, 1);
  assert.notEqual(previousRecord.opacity, record.opacity);
  assert.deepEqual(
    [...new Set(frames
      .filter((entry) => entry.interactionId === 'opacity-local-2')
      .map((entry) => entry.phase))],
    ['start', 'cancel'],
  );
});

test('Appearance opacity keeps percent bounds and mixed typed-only semantics through current projection and React', () => {
  const fixture = localOpacityFixture();
  const entries = [fixture, { ...fixture, id: 'second', opacity: 0.3 }].map(record => ({ record, inspectorNode: record, owner: 'local', sourceId: record.id }));
  const view = createAppearanceTestPresentation().read({ active: true, route: 'mixed',
    node: buildMixedInspectorSelectionAggregate(entries), editable: true }, {});
  const opacity = view.fields.find(field => field.target === 'opacity');
  assert.equal(opacity.min, 0);assert.equal(opacity.max, 100);assert.equal(opacity.step, 1);
  assert.equal(opacity.scrubbable, false);assert.equal(opacity.editable, true);
  assert.equal(opacity.placeholder, 'Mixed');assert.equal(opacity.editorValue, '');
  assert.match(renderAppearanceSnapshot(view), /Mixed/);
});
