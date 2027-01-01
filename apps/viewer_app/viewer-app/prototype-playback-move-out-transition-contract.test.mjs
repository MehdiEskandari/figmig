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

test('Navigate authoring exposes the real Move out family and preserves its decoded direction', () => {
  assert.match(
    viewerSource,
    /option\.value === 'PUSH' \|\| option\.value === 'MOVE_OUT'[\s\S]*?\{ \.\.\.option, disabled: false \}/,
  );
  assert.match(
    viewerSource,
    /if \(normalized\.startsWith\('MOVE_OUT_TO_'\)\) return 'MOVE_OUT';/,
  );
  assert.match(
    viewerSource,
    /normalized === 'MOVE_OUT'[\s\S]*?currentTransitionType\.startsWith\('MOVE_OUT_TO_'\)[\s\S]*?'MOVE_OUT_TO_BOTTOM'/,
  );
  assert.match(
    viewerSource,
    /\['MOVE_OUT_TO_RIGHT', 'Left'\][\s\S]*?\['MOVE_OUT_TO_LEFT', 'Right'\][\s\S]*?\['MOVE_OUT_TO_TOP', 'Down'\][\s\S]*?\['MOVE_OUT_TO_BOTTOM', 'Up'\]/,
  );
  assert.match(
    viewerSource,
    /normalized\.startsWith\('MOVE_OUT_TO_'\)[\s\S]*?navigationType === 'NAVIGATE'/,
  );
  assert.match(
    viewerSource,
    /const PROTOTYPE_OVERLAY_TRANSITION_OPTIONS = \[[\s\S]*?\{ value: 'MOVE_OUT', label: 'Move out', disabled: true \}/,
  );
});

test('Move out shares the bounded duration and easing editor lifecycle', () => {
  assert.match(
    viewerSource,
    /function prototypeAnimatedTransition\([\s\S]*?transitionType\.startsWith\('MOVE_OUT_TO_'\)/,
  );
  assert.match(
    viewerSource,
    /function setPrototypeInteractionEasing\([\s\S]*?prototypeAnimatedTransition\(action\)[\s\S]*?easingType: normalized/,
  );
  assert.match(
    viewerSource,
    /function setPrototypeInteractionDuration\([\s\S]*?prototypeAnimatedTransition\(action\)[\s\S]*?transitionDuration: normalizedMs \/ 1000/,
  );
  assert.match(
    viewerSource,
    /mutatePrototypeInteractionAction\([\s\S]*?'change prototype transition'[\s\S]*?'change prototype easing'[\s\S]*?'change prototype duration'/,
  );
});

test('Present routes Move out through the clipped two-surface owner with the source above the destination', () => {
  assert.match(
    viewerSource,
    /prototypePushTransitionGeometry\(action, screenRect\)[\s\S]*?\|\| prototypeMoveOutTransitionGeometry\(action, screenRect\)/,
  );
  assert.match(
    viewerSource,
    /prototype-playback-frame-transition-surface--source[\s\S]*?prototype-playback-frame-transition-surface--destination/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-frame-transition-clip\[data-prototype-frame-transition\^="MOVE_OUT_TO_"\][\s\S]*?\.prototype-playback-frame-transition-surface--source \{[\s\S]*?z-index: 1;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-frame-transition-clip \{[\s\S]*?overflow: hidden;[\s\S]*?contain: paint;/,
  );
  assert.match(
    viewerSource,
    /--prototype-frame-transition-duration:\$\{Math\.max\(transition\.durationMs, 1\)\}ms[\s\S]*?--prototype-frame-transition-easing:\$\{escapeHtml\(transition\.easing\)\}/,
  );
  const moveOutSourceRule = viewerCss.match(
    /\.prototype-playback-frame-transition-clip\[data-prototype-frame-transition\^="MOVE_OUT_TO_"\][\s\S]*?\.prototype-playback-frame-transition-surface--source \{([\s\S]*?)\}/,
  )?.[1] || '';
  const sourceKeyframes = viewerCss.match(
    /@keyframes prototype-frame-push-source \{([\s\S]*?)\n    \}\n    @keyframes prototype-frame-push-destination/,
  )?.[1] || '';
  assert.match(moveOutSourceRule, /z-index:\s*1/);
  assert.doesNotMatch(moveOutSourceRule, /opacity/);
  assert.match(sourceKeyframes, /transform:\s*translate/);
  assert.doesNotMatch(sourceKeyframes, /opacity/);
});

test('Move out Smart Animates changed matching branches instead of moving them with the frame', () => {
  assert.match(
    viewerSource,
    /function prototypePlaybackFrameMatchingLayerPlan[\s\S]*?prototypeMatchingLayerBranchPairs\(/,
  );
  assert.match(
    viewerSource,
    /prototypePlaybackFrameTransitionSurfaceMarkup\([\s\S]*?includeBranchIds: new Set\(\[String\(pair\.sourceId\)\]\)/,
  );
  assert.match(
    viewerSource,
    /prototypeMatchingLayerTransitionGeometry[\s\S]*?data-prototype-frame-matching-source=[\s\S]*?data-prototype-frame-matching-destination=/,
  );
  assert.match(
    viewerSource,
    /function applyPrototypePlaybackFrameMatchingProgress[\s\S]*?prototypeMatchingLayerTransformAtProgress[\s\S]*?dragTransition\.clip, frame\.progress/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-frame-transition-match\.is-animating[\s\S]*?@keyframes prototype-frame-matching-layer[\s\S]*?--prototype-frame-matching-translate-x[\s\S]*?--prototype-frame-matching-scale-x/,
  );
});

test('history, hard reload, and Restart retain destination state without retaining a transition carrier', () => {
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
    /if \(prototypePlaybackReloadRestored\) \{[\s\S]*?renderPrototypePlaybackChrome\(\)/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\) \{[\s\S]*?clearPrototypePlaybackTimers\(\)[\s\S]*?prototypePlaybackHistory = \[frame\.id\][\s\S]*?navigatePrototypePlaybackToFrame\(frame, \{ pushHistory: false \}\)/,
  );
  assert.match(
    viewerSource,
    /function clearPrototypePlaybackTimers\(\) \{[\s\S]*?clearPrototypePlaybackFrameTransition\(\)/,
  );
  assert.match(
    viewerSource,
    /function startPrototypePlaybackFrameTransition\([\s\S]*?clearPrototypePlaybackFrameTransition\(\);[\s\S]*?layer\.innerHTML = markup/,
  );
  assert.match(
    viewerSource,
    /function clearPrototypePlaybackFrameTransition\(\) \{[\s\S]*?window\.clearTimeout\(prototypePlaybackFrameTransitionTimer\)[\s\S]*?window\.cancelAnimationFrame\(prototypePlaybackFrameTransitionHandoffFrame\)[\s\S]*?innerHTML = ''/,
  );
});
