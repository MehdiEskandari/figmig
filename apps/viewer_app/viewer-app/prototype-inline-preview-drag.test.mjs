import { renderInline } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeInlinePreviewBoundPosition,
  prototypeInlinePreviewDragBounds,
  prototypeInlinePreviewDragCancel,
  prototypeInlinePreviewDragEnd,
  prototypeInlinePreviewDragStart,
  prototypeInlinePreviewDragUpdate,
} from './prototype-inline-preview-drag.js';

const controller = await readFile(new URL('../src/features/prototype-player/controller.ts', import.meta.url), 'utf8');
const viewerHtml = renderInline();
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

const dimensions = {
  viewportWidth: 1280,
  viewportHeight: 720,
  width: 375,
};

test('Inline Preview drag starts only for the primary left pointer', () => {
  assert.equal(prototypeInlinePreviewDragStart({
    pointerId: 7,
    button: 2,
  }), null);
  assert.equal(prototypeInlinePreviewDragStart({
    pointerId: 7,
    button: 0,
    isPrimary: false,
  }), null);
  assert.deepEqual(prototypeInlinePreviewDragStart({
    pointerId: 7,
    button: 0,
    isPrimary: true,
    clientX: 470,
    clientY: 36,
    left: 306,
    top: 16,
  }), {
    pointerId: 7,
    startClientX: 470,
    startClientY: 36,
    startLeft: 306,
    startTop: 16,
    left: 306,
    top: 16,
    moved: false,
  });
});

test('Inline Preview drag updates by the exact pointer delta after its threshold', () => {
  const start = prototypeInlinePreviewDragStart({
    pointerId: 7,
    clientX: 470,
    clientY: 36,
    left: 306,
    top: 16,
  });
  const belowThreshold = prototypeInlinePreviewDragUpdate(start, {
    pointerId: 7,
    clientX: 472,
    clientY: 36,
  }, dimensions);
  const moved = prototypeInlinePreviewDragUpdate(start, {
    pointerId: 7,
    clientX: 630,
    clientY: 136,
  }, dimensions);

  assert.equal(belowThreshold.moved, false);
  assert.equal(belowThreshold.changed, false);
  assert.deepEqual(moved.position, { left: 466, top: 116 });
  assert.equal(moved.session.moved, true);
});

test('Inline Preview drag ignores another pointer and commits on matching end', () => {
  const start = prototypeInlinePreviewDragStart({
    pointerId: 7,
    clientX: 470,
    clientY: 36,
    left: 306,
    top: 16,
  });
  const ignored = prototypeInlinePreviewDragUpdate(start, {
    pointerId: 8,
    clientX: 630,
    clientY: 136,
  }, dimensions);
  const moved = prototypeInlinePreviewDragUpdate(start, {
    pointerId: 7,
    clientX: 630,
    clientY: 136,
  }, dimensions);

  assert.equal(ignored.handled, false);
  assert.equal(prototypeInlinePreviewDragEnd(moved.session, 8).handled, false);
  assert.deepEqual(
    prototypeInlinePreviewDragEnd(moved.session, 7),
    {
      handled: true,
      moved: true,
      position: { left: 466, top: 116 },
    },
  );
});

test('Inline Preview drag cancel restores its pre-drag position', () => {
  const start = prototypeInlinePreviewDragStart({
    pointerId: 7,
    clientX: 470,
    clientY: 36,
    left: 306,
    top: 16,
  });
  const moved = prototypeInlinePreviewDragUpdate(start, {
    pointerId: 7,
    clientX: 630,
    clientY: 136,
  }, dimensions);

  assert.deepEqual(
    prototypeInlinePreviewDragCancel(moved.session, 7),
    {
      handled: true,
      moved: true,
      position: { left: 306, top: 16 },
    },
  );
});

test('Inline Preview keeps its header usable at every viewport edge', () => {
  assert.deepEqual(prototypeInlinePreviewDragBounds(dimensions), {
    minLeft: -335,
    maxLeft: 1240,
    minTop: 0,
    maxTop: 663,
  });
  assert.deepEqual(prototypeInlinePreviewBoundPosition({
    left: -500,
    top: -500,
  }, dimensions), {
    left: -335,
    top: 0,
  });
  assert.deepEqual(prototypeInlinePreviewBoundPosition({
    left: 1600,
    top: 900,
  }, dimensions), {
    left: 1240,
    top: 663,
  });
});

test('Inline Preview drag controller owns only the header and excludes Close', () => {
  assert.match(
    viewerHtml,
    /id="prototype-inline-preview-toolbar"[^>]*data-prototype-inline-preview-drag-handle="true"/,
  );
  assert.match(
    viewerHtml,
    /id="prototype-inline-preview-close"[^>]*data-prototype-inline-preview-drag-exclude="true"/,
  );
  assert.match(
    viewerCss,
    /\.prototype-inline-preview__toolbar\s*\{[\s\S]*?cursor:\s*default;[\s\S]*?touch-action:\s*none;[\s\S]*?user-select:\s*none;/,
  );
  assert.match(controller, /function beginGeometry\([\s\S]*?target\.closest<HTMLElement>\('#prototype-inline-preview-toolbar'\)/);
  assert.match(controller, /if \(!header \|\| target\.closest\('\[data-prototype-inline-preview-drag-exclude="true"\]'\)\) return false/);
  assert.match(controller, /if \(inline\?\.contains\(target\)\) beginGeometry\(event\)/);
});
