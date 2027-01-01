import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  materializeCanvasResizeFixedSizing,
} from './auto-layout-child-utils.js';
import {
  computeAutoLayoutReflow,
} from './auto-layout-reflow-utils.js';
import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const helper = nodeById.get('1116:6998');
const wallet = nodeById.get(helper?.parentId);
const helperChildren = manifest.nodes.filter((node) => node.parentId === helper?.id);

function reflowHelper(rootDraft) {
  const records = new Map([
    [helper.id, rootDraft],
    ...helperChildren.map((node) => [node.id, node]),
  ]);
  return new Map(computeAutoLayoutReflow({
    rootKey: helper.id,
    rootDraft,
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === helper.id
      ? helperChildren.map((node) => node.id)
      : [],
    resolveLayout: (record) => record,
  }).drafts).get(helper.id);
}

test('iOS Wallet Helper canvas height resize becomes Fixed before reflow and reload', () => {
  assert.equal(helper?.name, 'Helper(s)');
  assert.equal(helper?.layoutMode, 'HORIZONTAL');
  assert.equal(helper?.counterAxisSizingMode, 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE');
  assert.equal(wallet?.layoutMode, 'VERTICAL');
  assert.deepEqual(
    helperChildren.map((node) => [node.id, node.width, node.height]),
    [
      ['1107:6253', 544, 856],
      ['1108:6410', 499, 304],
    ],
  );

  const rawResize = { ...helper, height: 900 };
  assert.equal(reflowHelper(rawResize).height, 856);

  const committed = materializeCanvasResizeFixedSizing(helper, rawResize, wallet);
  assert.equal(committed.height, 900);
  assert.equal(committed.counterAxisSizingMode, 'FIXED');
  assert.equal(committed.layoutSizingVertical, 'FIXED');
  assert.equal(reflowHelper(committed).height, 900);

  const reloaded = JSON.parse(JSON.stringify(committed));
  assert.equal(reflowHelper(reloaded).height, 900);
  assert.equal(reloaded.layoutSizingVertical, 'FIXED');
});

test('iOS Wallet Helper width-only resize does not disturb its Hug height', () => {
  const committed = materializeCanvasResizeFixedSizing(
    helper,
    { ...helper, width: helper.width + 48 },
    wallet,
  );

  assert.equal(committed.width, 1155);
  assert.equal(committed.layoutSizingHorizontal, 'FIXED');
  assert.equal(committed.primaryAxisSizingMode, 'FIXED');
  assert.equal(committed.counterAxisSizingMode, 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE');
  assert.equal(committed.layoutSizingVertical, undefined);
});

test('iOS Wallet Helper resize publishes the fixed sizing record atomically through history', () => {
  const updateSource = viewerSource.slice(
    viewerSource.indexOf('function updateNodeResize(event)'),
    viewerSource.indexOf('function finishNodeResize(event)'),
  );
  assert.match(
    updateSource,
    /nextResizeNode = materializeCanvasResizeFixedSizing\(\s*state\.nodeResize\.snapshot,\s*nextResizeNode,/,
  );

  const committed = materializeCanvasResizeFixedSizing(
    helper,
    { ...helper, height: 900 },
    wallet,
  );
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push([
        snapshot.phase,
        snapshot.record.height,
        snapshot.record.counterAxisSizingMode,
      ]);
      return true;
    });
  });
  const interactionId = 'canvas-native-resize:1116:6998:1';
  for (const entry of [
    { previousRecord: helper, record: helper, phase: 'start' },
    { previousRecord: helper, record: committed, phase: 'update' },
    { previousRecord: helper, record: committed, phase: 'commit' },
    { previousRecord: committed, record: helper, phase: 'undo' },
    { previousRecord: helper, record: committed, phase: 'redo' },
  ]) {
    const result = presentation.publish({
      owner: 'document',
      targetId: helper.id,
      source: 'canvas-native-resize',
      kind: 'geometry',
      interactionId,
      ...entry,
    });
    assert.equal(result.atomic, true);
  }
  const expected = [
    ['start', 856, 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'],
    ['update', 900, 'FIXED'],
    ['commit', 900, 'FIXED'],
    ['undo', 856, 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'],
    ['redo', 900, 'FIXED'],
  ];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), expected);
  }
});
