import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  captureImagePaintEditSession,
  imageCropTransformForSourceOffset,
  imagePaintAfterQuarterTurn,
  imagePaintForCropReset,
  imagePaintForScaleMode,
  imagePaintForTileScalePercent,
  imagePaintRestorationForSession,
  imagePaintTransformAfterQuarterTurns,
  imagePaintTransformIsIdentity,
  imagePaintTransformIsSimpleCrop,
  imagePaintViewportMatrix,
} from './image-paint-editor-lifecycle.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function imageFill(nodeId) {
  return nodeById.get(nodeId)?.fills?.find((paint) => paint?.type === 'IMAGE');
}

function sourceBetween(startToken, endToken) {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0, `missing start token: ${startToken}`);
  assert.ok(end > start, `missing end token: ${endToken}`);
  return source.slice(start, end);
}

test('iOS image fixtures retain FILL, FIT, TILE, and transformed STRETCH source values', () => {
  assert.equal(imageFill('23:3035')?.imageScaleMode, 'FILL');
  assert.equal(imageFill('1151:9564')?.imageScaleMode, 'FIT');
  assert.equal(imageFill('70:4470')?.imageScaleMode, 'TILE');
  assert.equal(imageFill('70:4470')?.scale, 2);
  assert.deepEqual(imageFill('1107:7000')?.transform, {
    m00: 0.998169,
    m01: 0,
    m02: 0.000916,
    m10: 0,
    m11: 0.995556,
    m12: 0,
  });
});

test('FILL, FIT, and TILE mode changes preserve affine crop history instead of deleting it', () => {
  const original = clone(imageFill('1107:7000'));
  for (const mode of ['FILL', 'FIT', 'TILE']) {
    const changed = imagePaintForScaleMode(original, mode);
    assert.equal(changed.scaleMode, mode);
    assert.equal(changed.imageScaleMode, mode);
    assert.equal(changed.scale, original.scale);
    assert.deepEqual(changed.transform, original.transform);
  }

  const crop = imagePaintForScaleMode({ type: 'IMAGE', imageScaleMode: 'FILL' }, 'CROP');
  assert.equal(crop.imageScaleMode, 'CROP');
  assert.equal(imagePaintTransformIsIdentity(crop.transform), true);

  const cropFromRotatedFill = imagePaintForScaleMode({
    type: 'IMAGE',
    imageScaleMode: 'FILL',
    rotation: 90,
    transform: original.transform,
  }, 'CROP');
  assert.deepEqual(
    cropFromRotatedFill.transform,
    imagePaintTransformAfterQuarterTurns(null),
  );
});

test('Tile percentage edits own the decoded scale field with Figma-style bounds', () => {
  const tile = imageFill('70:4470');
  assert.equal(imagePaintForTileScalePercent(tile, 50).scale, 0.5);
  assert.equal(imagePaintForTileScalePercent(tile, 200).scale, 2);
  assert.equal(imagePaintForTileScalePercent(tile, -10).scale, 0.01);
  assert.equal(imagePaintForTileScalePercent(tile, 5000).scale, 10);
  assert.deepEqual(
    imagePaintForTileScalePercent(tile, 125).transform,
    tile.transform,
  );
});

test('Crop Rotate 90º rewrites the six-value affine exactly like live Figma', () => {
  const original = clone(imageFill('1107:7000'));
  const rotated = imagePaintAfterQuarterTurn(original);
  assert.deepEqual(rotated.transform, {
    m00: original.transform.m10,
    m01: original.transform.m11,
    m02: original.transform.m12,
    m10: -original.transform.m00,
    m11: 0,
    m12: 1 - original.transform.m02,
  });
  assert.equal(rotated.rotation, original.rotation);
  assert.equal('imageTransformRotation' in rotated, false);
  assert.deepEqual(
    imagePaintTransformAfterQuarterTurns(original.transform, 4),
    original.transform,
  );
});

test('Fill, Fit, and Tile Rotate 90º own paint rotation and ignore stale crop transforms', () => {
  const cropSource = clone(imageFill('1107:7000'));
  for (const mode of ['FILL', 'FIT', 'TILE']) {
    const original = imagePaintForScaleMode(cropSource, mode);
    const rotated = imagePaintAfterQuarterTurn(original);
    assert.equal(rotated.rotation, 90);
    assert.deepEqual(rotated.transform, original.transform);
    assert.equal('imageTransformRotation' in rotated, false);
    let roundTrip = original;
    for (let index = 0; index < 4; index += 1) {
      roundTrip = imagePaintAfterQuarterTurn(roundTrip);
    }
    assert.equal(roundTrip.rotation, 0);
    assert.deepEqual(roundTrip.transform, original.transform);
  }
});

test('affine viewport projection preserves crop position, rotation, and flips', () => {
  assert.deepEqual(
    imagePaintViewportMatrix({
      m00: -1,
      m01: 0,
      m02: 1,
      m10: 0,
      m11: 1,
      m12: 0,
    }, 120, 80),
    {
      a: -1,
      b: 0,
      c: 0,
      d: 1,
      e: 120,
      f: 0,
    },
  );

  const positioned = imagePaintViewportMatrix({
    m00: 0.8,
    m01: 0,
    m02: 0.1,
    m10: 0,
    m11: 0.5,
    m12: 0.25,
  }, 100, 80);
  assert.deepEqual(positioned, {
    a: 1.25,
    b: 0,
    c: 0,
    d: 2,
    e: -12.5,
    f: -40,
  });

  const rotated = imagePaintTransformAfterQuarterTurns({
    m00: 0.8,
    m01: 0,
    m02: 0.1,
    m10: 0,
    m11: 0.6,
    m12: 0.2,
  });
  const moved = imageCropTransformForSourceOffset(rotated, 0.1, -0.05);
  assert.deepEqual(
    {
      m00: moved.m00,
      m01: moved.m01,
      m10: moved.m10,
      m11: moved.m11,
    },
    {
      m00: rotated.m00,
      m01: rotated.m01,
      m10: rotated.m10,
      m11: rotated.m11,
    },
  );
  assert.equal(imagePaintTransformIsSimpleCrop(rotated), false);
});

test('reset canonicalizes the first STRETCH edit while Cancel restores exact mode and transform', () => {
  const initial = clone(imageFill('1107:7000'));
  const session = captureImagePaintEditSession({
    nodeId: '1107:7000',
    collection: 'fills',
    index: 0,
    paint: initial,
    historyCursor: {
      undoLength: 3,
      redo: [{ label: 'redo-before-image-edit' }],
    },
  });
  const reset = imagePaintForCropReset(initial);
  assert.equal(reset.imageScaleMode, 'CROP');
  assert.equal(reset.scaleMode, 'CROP');
  assert.equal(imagePaintTransformIsIdentity(reset.transform), true);

  const restored = imagePaintRestorationForSession(session, reset);
  assert.deepEqual(restored, initial);
  assert.deepEqual(session.historyCursor, {
    undoLength: 3,
    redo: [{ label: 'redo-before-image-edit' }],
  });
});

test('preview, commit, reload, and realtime peers converge on one transformed Tile paint', () => {
  const initial = clone(imageFill('23:3035'));
  const history = [];
  const realtime = [];
  let current = clone(initial);
  history.push(clone(current));
  current = imagePaintForScaleMode(current, 'TILE');
  realtime.push(clone(current));
  current = imagePaintForTileScalePercent(current, 175);
  realtime.push(clone(current));
  current = imagePaintAfterQuarterTurn(current);
  realtime.push(clone(current));

  const persisted = JSON.stringify(current);
  const reloaded = JSON.parse(persisted);
  assert.deepEqual(reloaded, current);
  assert.deepEqual(realtime.at(-1), current);
  assert.equal(history.length, 1);
  assert.equal(current.imageScaleMode, 'TILE');
  assert.equal(current.scale, 1.75);
  assert.equal(current.rotation, 90);
  assert.deepEqual(current.transform, initial.transform);
});

test('viewer routes image controls and render owners through affine paint helpers', () => {
  const editorOpen = sourceBetween(
    'function setActiveColorEditor(collection, index)',
    'function addPaintLayer(collection)',
  );
  const imageControls = sourceBetween(
    "const mediaScale = event.target.closest('[data-color-picker-media-scale]');",
    "const mediaMakeImage = event.target.closest('[data-color-picker-make-image]');",
  );
  const tileInput = sourceBetween(
    "el.designFlyoutRoot?.addEventListener('input', (event) => {",
    "el.designFlyoutRoot?.addEventListener('pointercancel', (event) => {",
  );
  const tileCommit = sourceBetween(
    "el.designFlyoutRoot?.addEventListener('change', (event) => {",
    "el.designFlyoutRoot?.addEventListener('focusout', (event) => {",
  );
  const imageRenderer = sourceBetween(
    'function stretchImagePaintRect(paint, width, height)',
    'function isMediaAssetPaint(paint)',
  );
  const cropMove = sourceBetween(
    'function cropMoveTransformForPoint',
    'function updateImageToolbarCropDrag',
  );
  const cropToolbarCommand = sourceBetween(
    'async function executeQuickToolbarCommand(',
    '\n    const toolbarUi =',
  );

  assert.match(editorOpen, /imageScaleMode === 'FIT'[\s\S]*imageScaleMode === 'TILE'/);
  assert.match(imageControls, /imagePaintForScaleMode\(paint, nextMode\)/);
  assert.match(imageControls, /imagePaintAfterQuarterTurn\(paint, step \/ 90\)/);
  assert.doesNotMatch(imageControls, /closeImageToolbarMode\(\{ restore: false \}\)/);
  assert.match(source, /aria-label="Tile scale" data-color-picker-media-tile-scale="true"/);
  assert.match(tileInput, /updateMediaTileScaleFromInput\(mediaTileScaleInput\)/);
  assert.match(tileCommit, /updateMediaTileScaleFromInput\(mediaTileScale, \{ commit: true \}\)/);
  assert.match(imageRenderer, /imagePaintViewportMatrix\(paint\.transform, width, height\)/);
  assert.match(imageRenderer, /paint\?\.rotation \?\? paint\?\.imageTransformRotation/);
  assert.match(imageRenderer, /cropMode && !cropUsesRect/);
  assert.match(source, /applyImagePaintCanvasTransform\(ctx, paint, width, height\)/);
  assert.match(source, /!imagePaintTransformIsSimpleCrop\(fill\.transform\)/);
  assert.match(cropMove, /imageCropTransformForSourceOffset\(/);
  assert.match(cropToolbarCommand, /case 'image-secondary':[\s\S]*command\.action === 'fit'[\s\S]*resetSelectedImageCropTransform\(\{ historyLabel: 'image crop', skipFlyoutRender: true \}\)/);
});
