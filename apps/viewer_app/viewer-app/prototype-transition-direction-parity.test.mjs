import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  prototypeMoveInTransitionGeometry,
} from './prototype-playback-move-in-transition.js';
import {
  prototypeMoveOutTransitionGeometry,
} from './prototype-playback-move-out-transition.js';
import {
  prototypePushTransitionGeometry,
} from './prototype-playback-push-transition.js';
import {
  prototypeSlideInTransitionGeometry,
} from './prototype-playback-slide-in-transition.js';
import {
  prototypeSlideOutTransitionGeometry,
} from './prototype-playback-slide-out-transition.js';

const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

const decodedMoveInDirections = {
  Left: 'MOVE_FROM_RIGHT',
  Right: 'MOVE_FROM_LEFT',
  Down: 'MOVE_FROM_TOP',
  Up: 'MOVE_FROM_BOTTOM',
};

test('real Figma Move-in labels map to the decoded off-screen origin', () => {
  assert.deepEqual(decodedMoveInDirections, {
    Left: 'MOVE_FROM_RIGHT',
    Right: 'MOVE_FROM_LEFT',
    Down: 'MOVE_FROM_TOP',
    Up: 'MOVE_FROM_BOTTOM',
  });
  for (const [transitionType, label] of [
    ['MOVE_FROM_RIGHT', 'Left'],
    ['MOVE_FROM_LEFT', 'Right'],
    ['MOVE_FROM_TOP', 'Down'],
    ['MOVE_FROM_BOTTOM', 'Up'],
  ]) {
    assert.ok(
      viewerSource.includes(`[\`\${family}_${transitionType.slice('MOVE_'.length)}\`, '${label}']`),
      `${label} must author ${transitionType}`,
    );
  }
});

test('incoming Move, Slide, and Push controls share the proven motion-direction mapping', () => {
  assert.match(
    viewerSource,
    /\['SLIDE_FROM_RIGHT', 'Left'\][\s\S]*?\['SLIDE_FROM_LEFT', 'Right'\][\s\S]*?\['SLIDE_FROM_TOP', 'Down'\][\s\S]*?\['SLIDE_FROM_BOTTOM', 'Up'\]/,
  );
  for (const directionRow of [
    "[`${family}_FROM_RIGHT`, 'Left']",
    "[`${family}_FROM_LEFT`, 'Right']",
    "[`${family}_FROM_TOP`, 'Down']",
    "[`${family}_FROM_BOTTOM`, 'Up']",
  ]) {
    assert.ok(viewerSource.includes(directionRow), directionRow);
  }
});

test('outgoing Move and Slide controls retain their proven reverse TO-direction mapping', () => {
  for (const family of ['MOVE_OUT', 'SLIDE_OUT']) {
    for (const [transitionType, label] of [
      [`${family}_TO_RIGHT`, 'Left'],
      [`${family}_TO_LEFT`, 'Right'],
      [`${family}_TO_TOP`, 'Down'],
      [`${family}_TO_BOTTOM`, 'Up'],
    ]) {
      assert.ok(
        viewerSource.includes(`['${transitionType}', '${label}']`),
        `${label} must author ${transitionType}`,
      );
    }
  }
});

test('all incoming geometry owners move in the visible label direction', () => {
  const frameRect = { x: 10, y: 20, width: 320, height: 640 };
  const expectedDestinationDisplacement = {
    Left: { x: -320, y: 0 },
    Right: { x: 320, y: 0 },
    Down: { x: 0, y: 640 },
    Up: { x: 0, y: -640 },
  };

  for (const [label, moveType] of Object.entries(decodedMoveInDirections)) {
    const suffix = moveType.slice('MOVE_'.length);
    const slideType = `SLIDE_${suffix}`;
    const pushType = `PUSH_${suffix}`;
    const expected = expectedDestinationDisplacement[label];
    for (const geometry of [
      prototypeMoveInTransitionGeometry({ transitionType: moveType }, frameRect),
      prototypeSlideInTransitionGeometry({ transitionType: slideType }, frameRect),
      prototypePushTransitionGeometry({ transitionType: pushType }, frameRect),
    ]) {
      assert.deepEqual({
        x: geometry.destination.toX - geometry.destination.fromX,
        y: geometry.destination.toY - geometry.destination.fromY,
      }, expected);
    }
  }
});

test('all outgoing geometry owners cover every TO-direction enum', () => {
  const frameRect = { x: 10, y: 20, width: 320, height: 640 };
  const expectedOffsets = {
    LEFT: { x: -320, y: 0 },
    RIGHT: { x: 320, y: 0 },
    TOP: { x: 0, y: -640 },
    BOTTOM: { x: 0, y: 640 },
  };
  for (const [suffix, expected] of Object.entries(expectedOffsets)) {
    for (const geometry of [
      prototypeMoveOutTransitionGeometry(
        { transitionType: `MOVE_OUT_TO_${suffix}` },
        frameRect,
      ),
      prototypeSlideOutTransitionGeometry(
        { transitionType: `SLIDE_OUT_TO_${suffix}` },
        frameRect,
      ),
    ]) {
      assert.deepEqual({
        x: geometry.source.toX - geometry.source.fromX,
        y: geometry.source.toY - geometry.source.fromY,
      }, expected);
    }
  }
});

test('direction edits reuse history, reload, and Restart transition cleanup', () => {
  assert.match(
    viewerSource,
    /setPrototypeInteractionTransitionDirection\([\s\S]*?'change prototype transition direction'/,
  );
  assert.match(
    viewerSource,
    /function navigatePrototypePlaybackToFrame\([\s\S]*?prototypePresentationAppendHistory\(/,
  );
  assert.match(
    viewerSource,
    /createPrototypePlaybackReloadSnapshot\(\{[\s\S]*?scrollOffsets:/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\) \{[\s\S]*?clearPrototypePlaybackTimers\(\)[\s\S]*?navigatePrototypePlaybackToFrame\(frame, \{ pushHistory: false \}\)/,
  );
});
