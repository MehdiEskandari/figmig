import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  selectionAffineGeometry,
  selectionAffineLocalPoint,
  selectionAffinePointHit,
  selectionAffineRectIntersects,
} from './selection-hit-geometry.js';

const messages = {
  id: '1340:17064',
  name: 'Messages',
  type: 'INSTANCE',
  parentId: '1340:19374',
  pageId: '1002:6668',
  x: 667.43,
  y: 3326.38,
  width: 437.05,
  height: 871.4,
  localWidth: 393,
  localHeight: 852,
  rotation: 3,
  absoluteTransform: {
    m00: 0.99863,
    m01: -0.052336,
    m02: 712.021342,
    m10: 0.052336,
    m11: 0.99863,
    m12: 3326.381968,
  },
};

const nestedAutoLayoutChild = {
  id: '1340:17078',
  name: '_ShareActionRowMenu',
  type: 'INSTANCE',
  parentId: '1340:17077',
  pageId: '1002:6668',
  x: 2093.45,
  y: 1223.32,
  width: 389.53,
  height: 211.62,
  localWidth: 380,
  localHeight: 192,
  rotation: 3,
  layoutMode: 'VERTICAL',
  constraints: { horizontal: 'STRETCH' },
  absoluteTransform: {
    m00: 0.99863,
    m01: -0.052336,
    m02: 2103.493828,
    m10: 0.052336,
    m11: 0.99863,
    m12: 1223.323957,
  },
};

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('iOS decoded Rotation node rejects click and marquee hits in its empty AABB corner', () => {
  const emptyCornerPoint = { x: 672, y: 3332 };
  const emptyCornerMarquee = { x: 667.43, y: 3326.38, width: 20, height: 20 };
  const local = selectionAffineLocalPoint(messages, emptyCornerPoint.x, emptyCornerPoint.y);

  assert.ok(local.x < 0);
  assert.equal(selectionAffinePointHit(messages, emptyCornerPoint.x, emptyCornerPoint.y), false);
  assert.equal(selectionAffineRectIntersects(messages, emptyCornerMarquee), false);
});

test('iOS decoded Rotation node accepts its painted center and overlapping marquee', () => {
  const geometry = selectionAffineGeometry(messages);
  assert.ok(geometry);
  const center = {
    x: geometry.matrix.m02
      + (geometry.matrix.m00 * geometry.width * 0.5)
      + (geometry.matrix.m01 * geometry.height * 0.5),
    y: geometry.matrix.m12
      + (geometry.matrix.m10 * geometry.width * 0.5)
      + (geometry.matrix.m11 * geometry.height * 0.5),
  };

  assert.equal(selectionAffinePointHit(messages, center.x, center.y), true);
  assert.equal(selectionAffineRectIntersects(messages, {
    x: center.x - 10,
    y: center.y - 10,
    width: 20,
    height: 20,
  }), true);
});

test('nested rotated Auto Layout child uses painted geometry without losing its constraints', () => {
  const emptyCornerPoint = {
    x: nestedAutoLayoutChild.x + 1,
    y: nestedAutoLayoutChild.y + 1,
  };

  assert.equal(
    selectionAffinePointHit(nestedAutoLayoutChild, emptyCornerPoint.x, emptyCornerPoint.y),
    false,
  );
  assert.equal(selectionAffineRectIntersects(nestedAutoLayoutChild, {
    x: nestedAutoLayoutChild.x,
    y: nestedAutoLayoutChild.y,
    width: 5,
    height: 5,
  }), false);
  assert.deepEqual(nestedAutoLayoutChild.constraints, { horizontal: 'STRETCH' });
  assert.equal(nestedAutoLayoutChild.layoutMode, 'VERTICAL');
});

test('stale decoded affine metrics fall back instead of changing ordinary hit ownership', () => {
  const stale = {
    ...messages,
    localWidth: 24,
    localHeight: 24,
  };

  assert.equal(selectionAffineGeometry(stale), null);
  assert.equal(selectionAffinePointHit(stale, stale.x, stale.y), null);
  assert.equal(selectionAffineRectIntersects(stale, {
    x: stale.x,
    y: stale.y,
    width: 10,
    height: 10,
  }), null);
});

test('Canvas click and marquee owners both consume the shared precise affine geometry', () => {
  assert.match(
    viewerSource,
    /const affineLocalPoint = selectionAffineLocalPoint\(node, worldX, worldY\)/,
  );
  assert.match(
    viewerSource,
    /const affineHit = selectionAffinePointHit\(node, worldX, worldY\)/,
  );
  assert.match(
    viewerSource,
    /selectionAffineRectIntersects\(entry\.node, rect\) !== false/,
  );
});
