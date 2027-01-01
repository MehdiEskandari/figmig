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

test('Navigate authoring enables Slide out while Change and overlay keep it unavailable', () => {
  assert.match(
    viewerSource,
    /option\.value === 'PUSH' \|\| option\.value === 'MOVE_OUT' \|\| option\.value === 'SLIDE_IN' \|\| option\.value === 'SLIDE_OUT'[\s\S]*?\{ \.\.\.option, disabled: false \}/,
  );
  assert.match(
    viewerSource,
    /const PROTOTYPE_CHANGE_TRANSITION_OPTIONS = \[[\s\S]*?\{ value: 'SLIDE_OUT', label: 'Slide out', disabled: true \}[\s\S]*?const PROTOTYPE_NAVIGATE_TRANSITION_OPTIONS/,
  );
  assert.match(
    viewerSource,
    /const PROTOTYPE_OVERLAY_TRANSITION_OPTIONS = \[[\s\S]*?\{ value: 'SLIDE_OUT', label: 'Slide out', disabled: true \}/,
  );
});

test('Slide-out authoring preserves the decoded family, direction, timing, and easing', () => {
  assert.match(
    viewerSource,
    /if \(normalized\.startsWith\('SLIDE_OUT_TO_'\)\) return 'SLIDE_OUT';/,
  );
  assert.match(
    viewerSource,
    /normalized === 'SLIDE_OUT'[\s\S]*?currentTransitionType\.startsWith\('SLIDE_OUT_TO_'\)[\s\S]*?'SLIDE_OUT_TO_BOTTOM'/,
  );
  assert.match(
    viewerSource,
    /\['SLIDE_OUT_TO_RIGHT', 'Left'\][\s\S]*?\['SLIDE_OUT_TO_LEFT', 'Right'\][\s\S]*?\['SLIDE_OUT_TO_TOP', 'Down'\][\s\S]*?\['SLIDE_OUT_TO_BOTTOM', 'Up'\]/,
  );
  assert.match(
    viewerSource,
    /function prototypeAnimatedTransition\([\s\S]*?transitionType\.startsWith\('SLIDE_OUT_TO_'\)/,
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

test('Present moves and dissolves the outgoing source while the destination remains stationary', () => {
  assert.match(
    viewerSource,
    /prototypeSlideInTransitionGeometry\(action, screenRect\)[\s\S]*?\|\| prototypeSlideOutTransitionGeometry\(action, screenRect\)/,
  );
  assert.match(
    viewerSource,
    /destinationFrame\.pageId !== sourceFrame\.pageId[\s\S]*?Math\.abs\(sourceBounds\.w - destinationBounds\.w\) > 0\.01[\s\S]*?Math\.abs\(sourceBounds\.h - destinationBounds\.h\) > 0\.01/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-frame-transition-clip \{[\s\S]*?overflow: hidden;[\s\S]*?contain: paint;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-frame-transition-clip\[data-prototype-frame-transition\^="SLIDE_OUT_TO_"\][\s\S]*?\.prototype-playback-frame-transition-surface--source \{[\s\S]*?z-index: 1;[\s\S]*?animation: prototype-frame-slide-out-source/,
  );
  assert.match(
    viewerCss,
    /@keyframes prototype-frame-slide-out-source \{[\s\S]*?transform: translate\([\s\S]*?opacity: 1;[\s\S]*?transform: translate\([\s\S]*?opacity: 0;/,
  );
  assert.match(
    viewerSource,
    /--prototype-frame-destination-from-x:\$\{metric\(geometry\.destination\.fromX\)\}[\s\S]*?--prototype-frame-destination-to-y:\$\{metric\(geometry\.destination\.toY\)\}/,
  );
});

test('Slide out reuses transition completion, history, reload, and Restart cleanup', () => {
  assert.match(
    viewerSource,
    /function startPrototypePlaybackFrameTransition\([\s\S]*?clearPrototypePlaybackFrameTransition\(\);[\s\S]*?layer\.innerHTML = markup;/,
  );
  assert.match(
    viewerSource,
    /const frameTransitionStarted = navigationFrame[\s\S]*?preserveFrameTransition: frameTransitionStarted/,
  );
  assert.match(
    viewerSource,
    /function navigatePrototypePlaybackToFrame\([\s\S]*?clearPrototypePlaybackOverlayTransition\(\);[\s\S]*?state\.prototypePlaybackOverlays = \[\];/,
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
