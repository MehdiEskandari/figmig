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

test('Navigate authoring keeps Slide in available alongside the isolated Slide-out family', () => {
  assert.match(
    viewerSource,
    /option\.value === 'PUSH' \|\| option\.value === 'MOVE_OUT' \|\| option\.value === 'SLIDE_IN' \|\| option\.value === 'SLIDE_OUT'[\s\S]*?\{ \.\.\.option, disabled: false \}/,
  );
  assert.match(
    viewerSource,
    /\{ value: 'SLIDE_IN', label: 'Slide in', disabled: true \}[\s\S]*?\{ value: 'SLIDE_OUT', label: 'Slide out', disabled: true \}/,
  );
  assert.match(viewerSource, /prototypeSlideInTransitionGeometry/);
});

test('Slide-in authoring preserves the decoded family, direction, timing, and easing', () => {
  assert.match(
    viewerSource,
    /if \(normalized\.startsWith\('SLIDE_FROM_'\)\) return 'SLIDE_IN';/,
  );
  assert.match(
    viewerSource,
    /normalized === 'SLIDE_IN'[\s\S]*?currentTransitionType\.startsWith\('SLIDE_FROM_'\)[\s\S]*?'SLIDE_FROM_BOTTOM'/,
  );
  assert.match(
    viewerSource,
    /\['SLIDE_FROM_RIGHT', 'Left'\][\s\S]*?\['SLIDE_FROM_LEFT', 'Right'\][\s\S]*?\['SLIDE_FROM_TOP', 'Down'\][\s\S]*?\['SLIDE_FROM_BOTTOM', 'Up'\]/,
  );
  assert.match(
    viewerSource,
    /function prototypeAnimatedTransition\([\s\S]*?transitionType\.startsWith\('SLIDE_FROM_'\)/,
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

test('Present moves the destination while the stationary source dissolves', () => {
  assert.match(
    viewerSource,
    /prototypeMoveOutTransitionGeometry\(action, screenRect\)[\s\S]*?\|\| prototypeSlideInTransitionGeometry\(action, screenRect\)/,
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
    /\.prototype-playback-frame-transition-clip\[data-prototype-frame-transition\^="SLIDE_FROM_"\][\s\S]*?\.prototype-playback-frame-transition-surface--source \{[\s\S]*?z-index: 1;[\s\S]*?animation: prototype-frame-slide-in-source/,
  );
  assert.match(
    viewerCss,
    /@keyframes prototype-frame-slide-in-source \{[\s\S]*?opacity: 1;[\s\S]*?opacity: 0;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-frame-transition-surface--destination \{[\s\S]*?animation: prototype-frame-push-destination/,
  );
  assert.match(
    viewerSource,
    /--prototype-frame-destination-from-x:\$\{metric\(geometry\.destination\.fromX\)\}[\s\S]*?--prototype-frame-destination-to-y:\$\{metric\(geometry\.destination\.toY\)\}/,
  );
});

test('Slide in reuses frame-transition completion, history, reload, and Restart cleanup', () => {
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
