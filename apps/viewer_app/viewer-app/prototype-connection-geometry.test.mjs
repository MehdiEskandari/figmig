import test from 'node:test';
import assert from 'node:assert/strict';

import {
  prototypeConnectionAnchors,
  prototypeConnectionActionPaintsOnCanvas,
  prototypeConnectionArrowPathData,
  prototypeConnectionBoundaryArrowAnchor,
  prototypeConnectionDraft,
  prototypeConnectionGeometryWithReciprocalLane,
  prototypeIncidentConnectionEntries,
  prototypeConnectionPathData,
} from './prototype-connection-geometry.js';

test('instance variant changes stay in the inspector instead of painting a canvas wire', () => {
  assert.equal(
    prototypeConnectionActionPaintsOnCanvas(
      { type: 'INSTANCE' },
      { navigationType: 'SWAP_STATE' },
    ),
    false,
  );
  assert.equal(
    prototypeConnectionActionPaintsOnCanvas(
      { type: 'INSTANCE' },
      { navigationType: 'NAVIGATE' },
    ),
    true,
  );
  assert.equal(
    prototypeConnectionActionPaintsOnCanvas(
      { type: 'SYMBOL' },
      { navigationType: 'SWAP_STATE' },
    ),
    true,
  );
});

test('fixture connection uses the facing horizontal edges', () => {
  const connection = prototypeConnectionAnchors(
    { x: 3927.02, y: 67.72, width: 578.97, height: 344.92 },
    { x: 3040, y: 0, width: 720, height: 480 },
  );
  assert.equal(connection.axis, 'horizontal');
  assert.deepEqual(connection.source, {
    x: 3927.02,
    y: 240.18,
    side: 'left',
    normalX: -1,
    normalY: 0,
  });
  assert.deepEqual(connection.target, {
    x: 3760,
    y: 240,
    side: 'right',
    normalX: 1,
    normalY: 0,
  });
  assert.equal(
    prototypeConnectionPathData(connection),
    'M 3927.02 240.18 L 3760 240',
  );
  assert.equal(
    prototypeConnectionArrowPathData(connection.target, 8),
    'M 3768 244.96 L 3760 240 L 3768 235.04',
  );
});

test('nested straight connections expose the selected parent boundary crossing', () => {
  const connection = prototypeConnectionAnchors(
    { x: 3927.02, y: 67.72, width: 578.97, height: 344.92 },
    { x: 3040, y: 0, width: 720, height: 480 },
  );
  assert.deepEqual(
    prototypeConnectionBoundaryArrowAnchor(
      connection,
      { x: 3840, y: 0, width: 720, height: 480 },
    ),
    {
      x: 3840,
      y: 240.18,
      side: 'left',
      normalX: 1,
      normalY: 0,
    },
  );
  assert.equal(
    prototypeConnectionArrowPathData(
      prototypeConnectionBoundaryArrowAnchor(
        connection,
        { x: 3840, y: 0, width: 720, height: 480 },
      ),
      8,
    ),
    'M 3848 245.14 L 3840 240.18 L 3848 235.22',
  );
});

test('selected ancestors reverse stable source order so the first source owns overlapping hits', () => {
  const connections = [
    {
      sourceId: 'video',
      interactionId: 'video-to-pause',
      actionIndex: 0,
      destinationId: 'pause',
    },
    {
      sourceId: 'play-button',
      interactionId: 'play-to-auto',
      actionIndex: 0,
      destinationId: 'auto',
    },
    {
      sourceId: 'unrelated',
      interactionId: 'unrelated',
      actionIndex: 0,
      destinationId: 'other-frame',
    },
  ];
  assert.deepEqual(
    prototypeIncidentConnectionEntries(
      connections,
      'auto',
      ['auto', 'video'],
    ).map(({ interactionId, relationship }) => ({ interactionId, relationship })),
    [
      { interactionId: 'play-to-auto', relationship: 'incoming' },
      { interactionId: 'video-to-pause', relationship: 'descendant-source' },
    ],
  );
  assert.deepEqual(
    prototypeIncidentConnectionEntries(
      connections,
      'pause',
      ['pause', 'play-button'],
    ).map(({ interactionId, relationship }) => ({ interactionId, relationship })),
    [
      { interactionId: 'play-to-auto', relationship: 'descendant-source' },
      { interactionId: 'video-to-pause', relationship: 'incoming' },
    ],
  );
});

test('diagonal frames receive a smooth orthogonal-facing curve', () => {
  const connection = prototypeConnectionAnchors(
    { x: 0, y: 0, width: 100, height: 100 },
    { x: 300, y: 160, width: 100, height: 100 },
  );
  assert.equal(connection.axis, 'horizontal');
  assert.equal(connection.source.side, 'right');
  assert.equal(connection.target.side, 'left');
  assert.equal(
    prototypeConnectionPathData(connection),
    'M 100 50 C 200 50 200 210 300 210',
  );
});

test('only reciprocal horizontal variant pairs receive symmetric curved lanes', () => {
  const forward = prototypeConnectionAnchors(
    { x: 0, y: 0, width: 100, height: 100 },
    { x: 220, y: 0, width: 100, height: 100 },
  );
  const reverse = prototypeConnectionAnchors(
    { x: 220, y: 0, width: 100, height: 100 },
    { x: 0, y: 0, width: 100, height: 100 },
  );
  assert.equal(prototypeConnectionPathData(forward), 'M 100 50 L 220 50');
  assert.strictEqual(
    prototypeConnectionGeometryWithReciprocalLane(forward, { reciprocal: false }),
    forward,
  );
  assert.equal(
    prototypeConnectionPathData(
      prototypeConnectionGeometryWithReciprocalLane(
        forward,
        { reciprocal: true, laneOffset: 14 },
      ),
    ),
    'M 100 64 C 160 64 160 50 220 50',
  );
  assert.equal(
    prototypeConnectionPathData(
      prototypeConnectionGeometryWithReciprocalLane(
        reverse,
        { reciprocal: true, laneOffset: 14 },
      ),
    ),
    'M 220 64 C 160 64 160 50 100 50',
  );
});

test('draft routes retain the source edge direction', () => {
  const draft = prototypeConnectionDraft(
    { x: 100, y: 50, side: 'right', normalX: 1, normalY: 0 },
    { x: 260, y: 90 },
  );
  assert.equal(draft.axis, 'horizontal');
  assert.equal(draft.target.side, 'left');
  assert.equal(
    prototypeConnectionPathData(draft),
    'M 100 50 C 180 50 180 90 260 90',
  );
});
