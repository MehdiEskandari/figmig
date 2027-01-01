import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

import {
  captureImagePaintEditSession,
  imageCropTransformForZoomValue,
  imageCropPaintForTransform,
  imagePaintRestorationForSession,
  normalizedImageCropTransform,
} from './image-paint-editor-lifecycle.js';
import { imageEditorScaleMode } from './image-toolbar-presets.js';
import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
} from '../state/immediate-local-presentation.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const fixtureNodeById = new Map(manifest.nodes.map((node) => [node.id, node]));

function fixtureImagePaint(nodeId) {
  const paint = fixtureNodeById.get(nodeId)?.fills?.find((entry) => entry?.type === 'IMAGE');
  assert.ok(paint, `missing image fixture ${nodeId}`);
  return { id: nodeId, ...clone(paint) };
}

const IOS_IMAGE_CROP_RECORDS = [
  fixtureImagePaint('126:6408'),
  fixtureImagePaint('126:6410'),
  fixtureImagePaint('1107:7000'),
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function runCropLifecycle(initialPaint, nextTransform, action) {
  const history = { undo: [], redo: [{ label: 'redo-before-open' }] };
  const realtime = [];
  let persisted = clone(initialPaint);
  let current = clone(initialPaint);
  const session = captureImagePaintEditSession({
    nodeId: initialPaint.id,
    index: 0,
    paint: current,
    historyCursor: {
      undoLength: history.undo.length,
      redo: history.redo,
    },
  });

  history.undo.push(clone(current));
  history.redo = [];
  current = imageCropPaintForTransform(current, nextTransform);
  realtime.push(clone(current));

  if (action === 'cancel') {
    const restoration = imagePaintRestorationForSession(session, current);
    if (restoration) {
      current = restoration;
      realtime.push(clone(current));
    }
    history.undo.splice(session.historyCursor.undoLength);
    history.redo = session.historyCursor.redo.slice();
  }

  persisted = clone(current);
  return { current, history, persisted, realtime, session };
}

test('iOS STRETCH records open as Crop without mutating either identity or transformed paint data', () => {
  for (const paint of IOS_IMAGE_CROP_RECORDS) {
    const initial = clone(paint);
    const session = captureImagePaintEditSession({
      nodeId: paint.id,
      index: 0,
      paint,
      historyCursor: { undoLength: 2, redo: [{ label: 'redo' }] },
    });

    assert.equal(imageEditorScaleMode(paint), 'CROP');
    assert.deepEqual(paint, initial);
    assert.deepEqual(session.paint, initial);
    assert.deepEqual(session.historyCursor, {
      undoLength: 2,
      redo: [{ label: 'redo' }],
    });
  }
});

test('first crop preview canonicalizes STRETCH to CROP and reaches the realtime peer in the same frame', () => {
  for (const paint of IOS_IMAGE_CROP_RECORDS) {
    const nextTransform = {
      m00: 0.75,
      m01: 0,
      m02: 0.125,
      m10: 0,
      m11: 0.8,
      m12: 0.1,
    };
    const result = runCropLifecycle(paint, nextTransform, 'commit');

    assert.equal(result.current.imageScaleMode, 'CROP');
    assert.equal(result.current.scaleMode, 'CROP');
    assert.deepEqual(result.current.transform, nextTransform);
    assert.deepEqual(result.realtime, [result.current]);
    assert.equal(result.history.undo.length, 1);
    assert.deepEqual(result.persisted, result.current);
    assert.deepEqual(result.session.paint, paint);
  }
});

test('video crop slider keeps the 440 x 280 source centered across subpixel pointer updates', () => {
  const width = 440;
  const height = 280;
  const trackWidth = 92;
  let previousCenterX = null;
  let maxCenterDrift = 0;
  let maxAdjacentCenterJump = 0;

  for (let eighthPixel = 0; eighthPixel <= trackWidth * 8; eighthPixel += 1) {
    const pointerX = eighthPixel / 8;
    const zoomValue = (pointerX / trackWidth) * 100;
    const transform = normalizedImageCropTransform(
      imageCropTransformForZoomValue(zoomValue),
    );
    const sourceWidth = width / transform.m00;
    const sourceHeight = height / transform.m11;
    const sourceX = -(transform.m02 * width) / transform.m00;
    const sourceY = -(transform.m12 * height) / transform.m11;
    const centerX = sourceX + sourceWidth * 0.5;
    const centerY = sourceY + sourceHeight * 0.5;

    maxCenterDrift = Math.max(
      maxCenterDrift,
      Math.abs(centerX - width * 0.5),
      Math.abs(centerY - height * 0.5),
    );
    if (previousCenterX != null) {
      maxAdjacentCenterJump = Math.max(
        maxAdjacentCenterJump,
        Math.abs(centerX - previousCenterX),
      );
    }
    previousCenterX = centerX;
  }

  assert.ok(maxCenterDrift < 0.001, `crop center drifted ${maxCenterDrift}px`);
  assert.ok(maxAdjacentCenterJump < 0.002, `crop center jumped ${maxAdjacentCenterJump}px`);
});

test('Cancel restores exact STRETCH paint, history, reload storage, and realtime state', () => {
  for (const paint of IOS_IMAGE_CROP_RECORDS) {
    const result = runCropLifecycle(paint, {
      m00: 0.6,
      m01: 0,
      m02: 0.2,
      m10: 0,
      m11: 0.7,
      m12: 0.15,
    }, 'cancel');

    assert.deepEqual(result.current, paint);
    assert.deepEqual(result.persisted, paint);
    assert.deepEqual(result.realtime.at(-1), paint);
    assert.deepEqual(result.history, {
      undo: [],
      redo: [{ label: 'redo-before-open' }],
    });
  }
});

test('Done persists canonical CROP immediately and leaves one undo baseline', () => {
  const paint = IOS_IMAGE_CROP_RECORDS[2];
  const nextTransform = {
    m00: 0.81,
    m01: 0,
    m02: 0.095,
    m10: 0,
    m11: 0.73,
    m12: 0.135,
  };
  const result = runCropLifecycle(paint, nextTransform, 'commit');

  assert.deepEqual(result.persisted, {
    ...paint,
    imageScaleMode: 'CROP',
    scaleMode: 'CROP',
    transform: nextTransform,
  });
  assert.deepEqual(result.history.undo, [paint]);
  assert.deepEqual(result.realtime.at(-1), result.persisted);
});

test('viewer crop owner guards before mutation and finalizes Cancel and Submit through one lifecycle', () => {
  assert.match(
    source,
    /captureImagePaintEditSession\(\{[\s\S]*paint,[\s\S]*historyCursor: captureLocalHistoryCursor\(\)/,
  );
  assert.match(
    source,
    /function restoreImageToolbarPaintSnapshot[\s\S]*imagePaintRestorationForSession\(snapshot, currentPaint\)[\s\S]*phase: 'cancel'[\s\S]*persistCommittedPaintMutation\([\s\S]*restoreLocalHistoryCursor\(snapshot\.historyCursor\)/,
  );
  assert.match(
    source,
    /function updateSelectedImageCropPaint[\s\S]*guardInteraction\([\s\S]*updatePaintCollection\('fills'[\s\S]*renderImageToolbarEditOverlayLayer\(\);[\s\S]*publishImageToolbarCropPresentation/,
  );
  assert.match(
    source,
    /function updateSelectedImageCropPaint[\s\S]*skipInteractivePreview: true,[\s\S]*renderImageToolbarEditOverlayLayer\(\)/,
  );
  assert.match(
    source,
    /function updateReusableImageToolbarCropOverlay[\s\S]*previousNode\.setAttribute\('style',[\s\S]*if \(updateReusableImageToolbarCropOverlay\(board, overlayNodes\)\)/,
  );
  assert.match(
    source,
    /function commitImageToolbarCropSession[\s\S]*pushDocumentNodeChangesHistorySnapshot\('image crop'[\s\S]*phase: 'commit'[\s\S]*persistCommittedPaintMutation/,
  );
  assert.match(
    source,
    /function applyImageToolbarMode\(\) \{[\s\S]*state\.imageToolbarMode === 'crop'[\s\S]*commitImageToolbarCropSession\(\);[\s\S]*resetImageToolbarMode\(\)/,
  );
  assert.match(
    source,
    /function beginImageToolbarCropSliderDrag[\s\S]*'image-crop-slider'[\s\S]*phase: 'start'[\s\S]*interactionId[\s\S]*phase: 'update'/,
  );
  assert.match(
    source,
    /function cancelImageToolbarCropDrag[\s\S]*clonePaint\(drag\.startPaint\)[\s\S]*phase: 'cancel'[\s\S]*restoreLocalHistoryCursor\(drag\.historyCursor\)/,
  );
  assert.match(
    source,
    /function restoreDocumentNodeChangesHistorySnapshot[\s\S]*syncNodeBranchRecordsFast\(nextEntries/,
  );
  assert.match(
    viewerFunctionSource(source, 'syncNodeRecord'),
    /mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/,
  );
});

test('Crop start, update, Cancel, Submit, undo, and redo fan out atomically without blank records', () => {
  const initial = {
    ...fixtureNodeById.get('1107:7000'),
    fills: [fixtureImagePaint('1107:7000')],
  };
  const cropped = {
    ...initial,
    fills: [imageCropPaintForTransform(initial.fills[0], {
      m00: 0.72,
      m01: 0,
      m02: 0.14,
      m10: 0,
      m11: 0.8,
      m12: 0.1,
    })],
  };
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        phase: snapshot.phase,
        revision: snapshot.revision,
        record: snapshot.record,
      });
      return snapshot.record?.fills?.[0]?.type === 'IMAGE';
    });
  });

  const publications = [
    presentation.publish({
      owner: 'document',
      targetId: initial.id,
      previousRecord: initial,
      record: initial,
      source: 'canvas-image-crop',
      kind: 'appearance',
      interactionId: 'crop-cancel',
      phase: 'start',
    }),
    presentation.publish({
      owner: 'document',
      targetId: cropped.id,
      previousRecord: initial,
      record: cropped,
      source: 'canvas-image-crop',
      kind: 'appearance',
      interactionId: 'crop-cancel',
      phase: 'update',
    }),
    presentation.publish({
      owner: 'document',
      targetId: initial.id,
      previousRecord: cropped,
      record: initial,
      source: 'canvas-image-crop',
      kind: 'appearance',
      interactionId: 'crop-cancel',
      phase: 'cancel',
    }),
    presentation.publish({
      owner: 'document',
      targetId: cropped.id,
      previousRecord: initial,
      record: cropped,
      source: 'canvas-image-crop',
      kind: 'appearance',
      interactionId: 'crop-submit',
      phase: 'commit',
    }),
    presentation.publish({
      owner: 'document',
      targetId: initial.id,
      previousRecord: cropped,
      record: initial,
      source: 'history-image-crop',
      kind: 'appearance',
      interactionId: 'crop-undo',
      phase: 'undo',
    }),
    presentation.publish({
      owner: 'document',
      targetId: cropped.id,
      previousRecord: initial,
      record: cropped,
      source: 'history-image-crop',
      kind: 'appearance',
      interactionId: 'crop-redo',
      phase: 'redo',
    }),
  ];

  assert.ok(publications.every((publication) => publication?.atomic === true));
  const expectedRevisions = publications.map((publication) => publication.snapshot.revision);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(
      deliveries.get(surface).map((delivery) => delivery.revision),
      expectedRevisions,
    );
    assert.ok(deliveries.get(surface).every((delivery) => delivery.record.fills.length > 0));
  }
  assert.deepEqual(
    deliveries.get('canvas').map((delivery) => delivery.phase),
    ['start', 'update', 'cancel', 'commit', 'undo', 'redo'],
  );
  assert.deepEqual(deliveries.get('canvas')[2].record, initial);
  assert.deepEqual(deliveries.get('canvas').at(-1).record, cropped);
});
