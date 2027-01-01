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
const viewerHtml = fs.readFileSync(
  new URL('../index.html', import.meta.url),
  'utf8',
);

test('Present owns a clipped two-surface frame carrier for decoded pushes', () => {
  assert.match(viewerHtml, /id="prototype-playback-frame-transition-layer"/);
  assert.match(
    viewerSource,
    /function prototypePlaybackFrameTransitionMarkup\([\s\S]*?prototypePushTransitionGeometry\(action, screenRect\)/,
  );
  assert.match(
    viewerSource,
    /prototype-playback-frame-transition-surface--source[\s\S]*?prototype-playback-frame-transition-surface--destination/,
  );
  assert.match(
    viewerCss,
    /@keyframes prototype-frame-push-source[\s\S]*?--prototype-frame-source-to-y/,
  );
  assert.match(
    viewerCss,
    /@keyframes prototype-frame-push-destination[\s\S]*?--prototype-frame-destination-from-y/,
  );
});

test('push timing uses the authored duration and easing and suppresses the generic fade', () => {
  assert.match(
    viewerSource,
    /--prototype-frame-transition-duration:\$\{Math\.max\(transition\.durationMs, 1\)\}ms/,
  );
  assert.match(
    viewerSource,
    /--prototype-frame-transition-easing:\$\{escapeHtml\(transition\.easing\)\}/,
  );
  assert.match(
    viewerSource,
    /const frameTransitionStarted = navigationFrame[\s\S]*?animateViewport: navigationType === 'NAVIGATE' && !frameTransitionStarted/,
  );
  assert.match(
    viewerSource,
    /preserveFrameTransition: frameTransitionStarted/,
  );
});

test('completed pushes hold the destination surface until its live scene is ready and clean up fully', () => {
  assert.match(
    viewerSource,
    /prototypePlaybackFrameTransitionTimer = window\.setTimeout\([\s\S]*?transition\.durationMs \+ 34/,
  );
  assert.match(
    viewerSource,
    /releasePrototypePlaybackFrameTransitionWhenReady\(destinationFrame\.id\)/,
  );
  assert.match(
    viewerSource,
    /function prototypePlaybackFrameTransitionSceneReady\([\s\S]*?sceneDocumentGpuPresentedFrameOwnsVisual\(\)[\s\S]*?sceneDocumentRasterDrawnMatchesSnapshot\(\)/,
  );
  assert.match(
    viewerSource,
    /function clearPrototypePlaybackFrameTransition\([\s\S]*?clearTimeout\(prototypePlaybackFrameTransitionTimer\)[\s\S]*?cancelAnimationFrame\(prototypePlaybackFrameTransitionHandoffFrame\)[\s\S]*?innerHTML = ''/,
  );
});
