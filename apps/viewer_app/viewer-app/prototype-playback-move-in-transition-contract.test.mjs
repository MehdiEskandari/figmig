import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const viewerCss = fs.readFileSync(
  new URL('../viewer.css', import.meta.url),
  'utf8',
);

test('Navigate and overlay authoring expose Move in while Change keeps it unavailable', () => {
  assert.match(
    viewerSource,
    /option\.value === 'SLIDE_OUT' \|\| option\.value === 'MOVE_FROM_LEFT'[\s\S]*?\{ \.\.\.option, disabled: false \}/,
  );
  assert.match(
    viewerSource,
    /const PROTOTYPE_OVERLAY_TRANSITION_OPTIONS = \[[\s\S]*?\{ value: 'MOVE_FROM_LEFT', label: 'Move in' \}/,
  );
  assert.match(
    viewerSource,
    /const PROTOTYPE_CHANGE_TRANSITION_OPTIONS = \[[\s\S]*?\{ value: 'MOVE_FROM_LEFT', label: 'Move in', disabled: true \}[\s\S]*?const PROTOTYPE_NAVIGATE_TRANSITION_OPTIONS/,
  );
});

test('Overlay Move in remains on the isolated overlay carrier in all four directions', () => {
  assert.match(
    viewerSource,
    /function prototypeOverlayAnimatedTransition\(action\)[\s\S]*?\(actionType === 'OVERLAY' \|\| actionType === 'SWAP_OVERLAY'\)[\s\S]*?transitionType\.startsWith\('MOVE_FROM_'\)/,
  );
  assert.match(
    viewerSource,
    /function prototypePlaybackOverlayTransitionClass\(action\)[\s\S]*?MOVE_FROM_LEFT[\s\S]*?is-moving-from-left[\s\S]*?MOVE_FROM_RIGHT[\s\S]*?is-moving-from-right[\s\S]*?MOVE_FROM_TOP[\s\S]*?is-moving-from-top[\s\S]*?MOVE_FROM_BOTTOM[\s\S]*?is-moving-from-bottom/,
  );
  assert.match(
    viewerSource,
    /function prototypePlaybackOverlayTransitionMarkup\(entry\)[\s\S]*?prototypeOverlayBranchContainsNode\([\s\S]*?destinationBranchIds[\s\S]*?nodeIsDescendantOf[\s\S]*?nodeById\.get/,
  );
  assert.match(
    viewerSource,
    /function navigatePrototypePlaybackToFrame\([\s\S]*?clearPrototypePlaybackOverlayTransition\(\);[\s\S]*?state\.prototypePlaybackOverlays = \[\];/,
  );
});

test('Move-in authoring preserves the decoded family, direction, timing, and easing', () => {
  assert.match(
    viewerSource,
    /if \(normalized\.startsWith\('MOVE_FROM_'\)\) return 'MOVE_FROM_LEFT';/,
  );
  assert.match(
    viewerSource,
    /normalized === 'MOVE_FROM_LEFT'[\s\S]*?currentTransitionType\.startsWith\('MOVE_FROM_'\)[\s\S]*?actionType === 'NAVIGATE'[\s\S]*?'MOVE_FROM_BOTTOM'/,
  );
  for (const directionRow of [
    "[`${family}_FROM_RIGHT`, 'Left']",
    "[`${family}_FROM_LEFT`, 'Right']",
    "[`${family}_FROM_TOP`, 'Down']",
    "[`${family}_FROM_BOTTOM`, 'Up']",
  ]) {
    assert.ok(viewerSource.includes(directionRow), directionRow);
  }
  assert.match(
    viewerSource,
    /function prototypeAnimatedTransition\([\s\S]*?actionType === 'NAVIGATE' && transitionType\.startsWith\('MOVE_FROM_'\)/,
  );
  assert.match(
    viewerSource,
    /function setPrototypeInteractionEasing\([\s\S]*?prototypeAnimatedTransition\(action\)[\s\S]*?easingType: normalized/,
  );
  assert.match(
    viewerSource,
    /function setPrototypeInteractionDuration\([\s\S]*?prototypeAnimatedTransition\(action\)[\s\S]*?transitionDuration: normalizedMs \/ 1000/,
  );
});

test('Present moves the destination above a stationary source without the Slide-in dissolve', () => {
  assert.match(
    viewerSource,
    /prototypePushTransitionGeometry\(action, screenRect\)[\s\S]*?\|\| prototypeMoveInTransitionGeometry\(action, screenRect\)/,
  );
  assert.match(
    viewerSource,
    /--prototype-frame-source-from-x:\$\{metric\(geometry\.source\.fromX\)\}[\s\S]*?--prototype-frame-destination-to-y:\$\{metric\(geometry\.destination\.toY\)\}/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-frame-transition-surface--destination \{[\s\S]*?animation: prototype-frame-push-destination/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-frame-transition-clip \{[\s\S]*?overflow: hidden;[\s\S]*?contain: paint;/,
  );
  assert.doesNotMatch(
    viewerCss,
    /data-prototype-frame-transition\^="MOVE_FROM_"[\s\S]{0,240}opacity/,
  );
});

test('Move in reuses transition completion, history, reload, and Restart cleanup', () => {
  assert.match(
    viewerSource,
    /function startPrototypePlaybackFrameTransition\([\s\S]*?clearPrototypePlaybackFrameTransition\(\);[\s\S]*?layer\.innerHTML = markup/,
  );
  assert.match(
    viewerSource,
    /const frameTransitionStarted = navigationFrame[\s\S]*?preserveFrameTransition: frameTransitionStarted/,
  );
  assert.match(
    viewerSource,
    /function navigatePrototypePlaybackToFrame\([\s\S]*?prototypePresentationAppendHistory\([\s\S]*?state\.prototypePlaybackFrameId = frame\.id/,
  );
  assert.match(
    viewerSource,
    /createPrototypePlaybackReloadSnapshot\(\{[\s\S]*?state,[\s\S]*?scrollOffsets:/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\) \{[\s\S]*?clearPrototypePlaybackTimers\(\)[\s\S]*?prototypePlaybackHistory = \[frame\.id\][\s\S]*?navigatePrototypePlaybackToFrame\(frame, \{ pushHistory: false \}\)/,
  );
  assert.match(
    viewerSource,
    /function clearPrototypePlaybackTimers\(\) \{[\s\S]*?clearPrototypePlaybackFrameTransition\(\)/,
  );
});
