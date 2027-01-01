import { renderPlayer } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  PROTOTYPE_PRESENT_DEFAULT_SCALE_MODE,
  normalizePrototypePresentContentScaling,
  normalizePrototypePresentScaleMode,
  prototypePresentContentScalingFromUrl,
  prototypePresentContentScalingUrl,
  prototypePresentDefaultScaleMode,
  prototypePresentDeviceFrameUrl,
  prototypePresentDeviceFrameVisibleFromUrl,
  prototypePresentNextDeviceScaleMode,
  prototypePresentNextScaleMode,
  prototypePresentScaleGeometry,
  prototypePresentScaleModeFromUrl,
  prototypePresentScaleModeLabel,
  prototypePresentScaleModeUrl,
} from './prototype-present-scaling.js';

const frame = { x: 100, y: 50, width: 720, height: 480 };
const pageBounds = { x: 0, y: 0, width: 1600, height: 1000 };
const viewport = { width: 1200, height: 800 };
const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerMarkup = renderPlayer();
const presentationSource = readFileSync(new URL('./prototype-player-presentation.js', import.meta.url), 'utf8');
const viewerCss = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const stateSource = readFileSync(new URL('../state/create-state.js', import.meta.url), 'utf8');
const reloadSource = readFileSync(
  new URL('./prototype-playback-reload-state.js', import.meta.url),
  'utf8',
);

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing start marker: ${startMarker}`);
  assert.ok(end > start, `missing end marker: ${endMarker}`);
  return source.slice(start, end);
}

test('Presentation and 16:9 prototypes default to Fill screen', () => {
  assert.equal(PROTOTYPE_PRESENT_DEFAULT_SCALE_MODE, 'fill');
  assert.equal(
    prototypePresentDefaultScaleMode({
      page: { prototypeDeviceValue: 'Presentation' },
      frames: [frame],
    }),
    'fill',
  );
  assert.equal(
    prototypePresentDefaultScaleMode({
      page: { prototypeDeviceValue: 'No device' },
      frames: [{ width: 1600, height: 900 }, { width: 1280, height: 720 }],
    }),
    'fill',
  );
});

test('Custom Size defaults to Fit width and height and ordinary frames use Actual size', () => {
  assert.equal(
    prototypePresentDefaultScaleMode({
      page: { prototypeDeviceValue: 'Custom Size' },
      frames: [frame],
    }),
    'fit',
  );
  assert.equal(
    prototypePresentDefaultScaleMode({
      page: { prototypeDeviceValue: 'No device' },
      frames: [frame],
    }),
    'actual',
  );
});

test('preset device playback defaults to Figma Actual size', () => {
  assert.equal(
    prototypePresentDefaultScaleMode({
      page: {
        prototypeDeviceValue: 'Android Large',
        prototypeDevicePresetIdentifier: 'ANDROID_LARGE',
      },
      frames: [frame],
    }),
    'actual',
  );
});

test('scale mode normalization fails closed to the documented Fill default', () => {
  for (const mode of ['fill', 'actual', 'fit', 'width', 'responsive']) {
    assert.equal(normalizePrototypePresentScaleMode(mode), mode);
  }
  assert.equal(normalizePrototypePresentScaleMode('unknown'), 'fill');
  assert.equal(normalizePrototypePresentScaleMode(''), 'fill');
});

test('Figma Present keeps device scale and content sizing as independent URL state', () => {
  const base = (
    'http://127.0.0.1:8123/design/?doc=fixture&audit=1'
    + '#page=1313-2614&selection=1335-2563&mode=prototype'
  );
  const expected = {
    fill: 'contain',
    actual: 'min-zoom',
    fit: 'scale-down',
    width: 'scale-down-width',
  };
  for (const [mode, scaling] of Object.entries(expected)) {
    const next = prototypePresentScaleModeUrl(
      prototypePresentContentScalingUrl(base, 'responsive'),
      mode,
    );
    const url = new URL(next);
    assert.equal(url.searchParams.get('scaling'), scaling);
    assert.equal(url.searchParams.get('content-scaling'), 'responsive');
    assert.equal(url.searchParams.get('doc'), 'fixture');
    assert.equal(url.searchParams.get('audit'), '1');
    assert.equal(
      url.hash,
      '#page=1313-2614&selection=1335-2563&mode=prototype',
    );
    assert.equal(prototypePresentScaleModeFromUrl(next), mode);
    assert.equal(prototypePresentContentScalingFromUrl(next), 'responsive');
  }
  assert.equal(normalizePrototypePresentContentScaling('fixed'), 'fixed');
  assert.equal(normalizePrototypePresentContentScaling('responsive'), 'responsive');
  assert.equal(normalizePrototypePresentContentScaling('unknown'), 'fixed');
  assert.equal(prototypePresentScaleModeFromUrl(base), '');
  assert.equal(prototypePresentContentScalingFromUrl(base), '');
  assert.equal(
    prototypePresentScaleModeFromUrl(`${base}&scaling=unknown`),
    '',
  );
  assert.equal(prototypePresentScaleModeUrl('not a URL', 'actual'), 'not a URL');
  assert.equal(prototypePresentContentScalingUrl('not a URL', 'fixed'), 'not a URL');
  const hiddenDeviceFrameUrl = prototypePresentDeviceFrameUrl(base, false);
  assert.equal(new URL(hiddenDeviceFrameUrl).searchParams.get('device-frame'), '0');
  assert.equal(prototypePresentDeviceFrameVisibleFromUrl(hiddenDeviceFrameUrl), false);
  const visibleDeviceFrameUrl = prototypePresentDeviceFrameUrl(hiddenDeviceFrameUrl, true);
  assert.equal(new URL(visibleDeviceFrameUrl).searchParams.has('device-frame'), false);
  assert.equal(prototypePresentDeviceFrameVisibleFromUrl(visibleDeviceFrameUrl), true);
});

test('Z advances the live Figma scale cycle and exposes its feedback label', () => {
  const cycle = ['fill', 'actual', 'fit', 'width', 'responsive'];
  const labels = [
    'Fill screen',
    'Actual size (100%)',
    'Fit width and height',
    'Fit width',
    'Responsive',
  ];
  cycle.forEach((mode, index) => {
    assert.equal(
      prototypePresentNextScaleMode(mode),
      cycle[(index + 1) % cycle.length],
    );
    assert.equal(prototypePresentScaleModeLabel(mode), labels[index]);
  });
  assert.deepEqual(
    ['fit', 'fill', 'actual'].map(prototypePresentNextDeviceScaleMode),
    ['fill', 'actual', 'fit'],
  );
});

test('Options mirrors Figma content sizing while the device menu owns scale', () => {
  assert.match(viewerMarkup, /data-prototype-playback-content-scaling="fixed"/);
  assert.match(viewerMarkup, /data-prototype-playback-content-scaling="responsive"/);
  assert.match(viewerMarkup, /Fixed size<\/span>/);
  assert.match(viewerMarkup, /Responsive<\/span>\s*<span class="prototype-playback-options-trail">Z<\/span>/);
  for (const mode of ['fit', 'fill', 'actual']) {
    assert.match(
      viewerMarkup,
      new RegExp(`data-prototype-playback-device-scale-shortcut="${mode}"`),
    );
  }
  assert.match(
    viewerMarkup,
    /Advanced settings<\/span>[\s\S]*?<svg width="24" height="24" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M11\.146 9\.146/,
  );
  assert.match(
    viewerMarkup,
    /data-prototype-playback-options-action="hide-ui"[^>]*>\s*<span class="prototype-playback-options-check"/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-options-menu \{[\s\S]*?width: 170\.625px;[\s\S]*?letter-spacing: 0\.005em;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-options-item \{[\s\S]*?padding: 0 8px;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-options-item--separated \{\s*margin-top: 8px;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-advanced-menu \{[\s\S]*?top: 138px;[\s\S]*?right: 222\.83px;[\s\S]*?width: 172\.17px;[\s\S]*?letter-spacing: 0\.005em;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-offline-status \{[\s\S]*?top: 56px;[\s\S]*?right: 205\.47px;[\s\S]*?width: 320\.53px;[\s\S]*?height: 72px;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-offline-status__close:focus-visible \{\s*outline: 1px solid #0c8ce9;\s*background: transparent;/,
  );
  assert.match(
    viewerSource,
    /togglePrototypePlaybackOptionsMenu\(\{ focusMenu: event\.detail === 0 \}\)/,
  );
  assert.match(
    viewerSource,
    /togglePrototypePlaybackAdvancedOptionsMenu\(\{\s*focusMenu: event\.detail === 0,/,
  );
  assert.match(
    viewerSource,
    /togglePrototypePlaybackDeviceMenu\(\{ focusMenu: event\.detail === 0 \}\)/,
  );
  assert.match(
    viewerSource,
    /togglePrototypePlaybackDeviceAdvancedMenu\(\{\s*focusMenu: event\.detail === 0,/,
  );
  assert.match(
    presentationSource,
    /contentScaling: normalizePrototypePresentContentScaling\(state\.prototypePlaybackContentScaling\)/,
  );
  assert.match(presentationSource, /nextScaleMode: prototypePresentNextDeviceScaleMode\(state\.prototypePlaybackScaleMode/);
  assert.match(
    viewerSource,
    /function togglePrototypePlaybackDeviceFrame\(\)[\s\S]*?prototypePresentDeviceFrameUrl\([\s\S]*?window\.history\.replaceState\(window\.history\.state, '', nextUrl\)/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-device-menu \{[\s\S]*?width: 185px;[\s\S]*?padding: 8px 0;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-device-menu \.prototype-playback-options-group \{[^}]*?margin-bottom: 7px;[^}]*?padding: 0 0 7px;[^}]*?border-bottom: 1px solid var\(--ui-border,\s*#383838\);/,
  );
});

test('Actual size keeps a 100% camera and centers the authored frame', () => {
  const geometry = prototypePresentScaleGeometry({
    mode: 'actual',
    frameRect: frame,
    pageBounds,
    viewport,
  });
  assert.deepEqual(geometry, {
    mode: 'actual',
    scale: 1,
    panX: 140,
    panY: 110,
    renderedWidth: 720,
    renderedHeight: 480,
    responsiveFrameWidth: null,
    responsiveFrameHeight: null,
  });
});

test('Fit width scales to the full width and may overflow vertically', () => {
  const geometry = prototypePresentScaleGeometry({
    mode: 'width',
    frameRect: { ...frame, height: 900 },
    pageBounds,
    viewport,
  });
  assert.equal(geometry.scale, 1.666667);
  assert.equal(geometry.renderedWidth, 1200);
  assert.equal(geometry.renderedHeight, 1500);
  assert.ok(Math.abs(
    geometry.panY + ((frame.y - pageBounds.y) * geometry.scale),
  ) < 0.001, 'the overflowing frame starts at the viewport top');
});

test('Fit width and height shrinks but never enlarges the prototype', () => {
  assert.equal(
    prototypePresentScaleGeometry({
      mode: 'fit',
      frameRect: frame,
      pageBounds,
      viewport,
    }).scale,
    1,
  );
  assert.equal(
    prototypePresentScaleGeometry({
      mode: 'fit',
      frameRect: { ...frame, width: 2400, height: 1600 },
      pageBounds,
      viewport,
    }).scale,
    0.5,
  );
});

test('Fill screen covers the viewport while preserving aspect ratio', () => {
  const geometry = prototypePresentScaleGeometry({
    mode: 'fill',
    frameRect: frame,
    pageBounds,
    viewport: { width: 1000, height: 1000 },
  });
  assert.equal(geometry.scale, 2.083333);
  assert.ok(geometry.renderedWidth >= 1000);
  assert.equal(geometry.renderedHeight, 1000);
});

test('Fill keeps 100% when a presentation frame fits the outer browser surface', () => {
  const geometry = prototypePresentScaleGeometry({
    mode: 'fill',
    frameRect: { x: 0, y: 0, width: 1280, height: 720 },
    pageBounds: { x: 0, y: 0, width: 2560, height: 720 },
    viewport: { x: 48, y: 60, width: 1184, height: 600 },
  });
  assert.deepEqual(geometry, {
    mode: 'fill',
    scale: 1,
    panX: 0,
    panY: 0,
    renderedWidth: 1280,
    renderedHeight: 720,
    responsiveFrameWidth: null,
    responsiveFrameHeight: null,
  });
});

test('Fill may still shrink an authored frame larger than the outer browser surface', () => {
  const geometry = prototypePresentScaleGeometry({
    mode: 'fill',
    frameRect: { x: 0, y: 0, width: 1920, height: 1080 },
    pageBounds: { x: 0, y: 0, width: 1920, height: 1080 },
    viewport: { x: 48, y: 60, width: 1184, height: 600 },
  });
  assert.equal(geometry.scale, 0.616667);
  assert.equal(geometry.renderedWidth, 1184);
  assert.equal(geometry.renderedHeight, 666);
});

test('Responsive uses the viewer as the frame size at 100% for constraint and Auto Layout reflow', () => {
  const geometry = prototypePresentScaleGeometry({
    mode: 'responsive',
    frameRect: frame,
    pageBounds,
    viewport,
  });
  assert.deepEqual(geometry, {
    mode: 'responsive',
    scale: 1,
    panX: -100,
    panY: -50,
    renderedWidth: 1200,
    renderedHeight: 800,
    responsiveFrameWidth: 1200,
    responsiveFrameHeight: 800,
  });
});

test('viewport resize recomputes every mode from the current dimensions', () => {
  const before = prototypePresentScaleGeometry({
    mode: 'fill',
    frameRect: frame,
    pageBounds,
    viewport,
  });
  const after = prototypePresentScaleGeometry({
    mode: 'fill',
    frameRect: frame,
    pageBounds,
    viewport: { width: 600, height: 1200 },
  });
  assert.notEqual(before.scale, after.scale);
  assert.equal(after.renderedHeight, 1200);
});

test('Fit width owns a scrollable aperture without Responsive-style child reflow', () => {
  const fitPlayback = sourceBetween(
    viewerSource,
    'function fitPrototypePlaybackFrameViewport(frame)',
    'function showPrototypePlaybackScaleStatus(mode)',
  );
  assert.match(fitPlayback, /geometry\.mode === 'width'/);
  assert.match(fitPlayback, /prototypePlaybackViewportAperture: true/);
  assert.match(fitPlayback, /scrollDirection: verticalOverflow[\s\S]*?'VERTICAL'/);

  const focusedNodes = sourceBetween(
    viewerSource,
    'function prototypePlaybackResponsiveFocusedNodes(sourceNodes)',
    'function collectOverlayRenderableNodes(page)',
  );
  assert.match(
    focusedNodes,
    /const viewportAperture = deviceViewport \|\|[\s\S]*?prototypePlaybackViewportAperture/,
  );
  assert.match(focusedNodes, /if \(responsivePresentation\) \{[\s\S]*?reflowBranch/);
  assert.match(
    focusedNodes,
    /else if \(viewportAperture\) \{[\s\S]*?FIXED_WHEN_CHILD_OF_SCROLLING_FRAME/,
  );
});

test('Custom device dimensions define the clipped Present viewport instead of shrinking the document', () => {
  const fitPlayback = sourceBetween(
    viewerSource,
    'function fitPrototypePlaybackFrameViewport(frame)',
    'function showPrototypePlaybackScaleStatus(mode)',
  );
  assert.match(
    fitPlayback,
    /const customViewportRect = \([\s\S]*?deviceSettings\.mode === 'CUSTOM'[\s\S]*?width: Number\(deviceSettings\.width\)[\s\S]*?height: Number\(deviceSettings\.height\)/,
  );
  assert.match(
    fitPlayback,
    /frameRect: customViewportRect \|\| frameRect/,
  );
  assert.match(fitPlayback, /prototypePlaybackCustomViewport: true/);
  assert.match(
    fitPlayback,
    /const verticalOverflow = Number\(frameRect\.height\) > apertureHeight \+ 0\.01/,
  );

  const scrollRange = sourceBetween(
    viewerSource,
    'function prototypePlaybackScrollRange(container, renderableNodes, renderableNodeMap)',
    'function scrollPrototypePlaybackAtClientPoint(clientX, clientY, wheelEvent)',
  );
  assert.match(
    scrollRange,
    /container\.prototypePlaybackDeviceViewport === true[\s\S]*?\|\| container\.prototypePlaybackViewportAperture === true[\s\S]*?\? containerRect/,
  );
});

test('Present scale lifecycle keeps defaults, switching, reload, navigation, resize, and Preview isolated', () => {
  assert.match(stateSource, /prototypePlaybackScaleMode: 'fill'/);
  assert.match(stateSource, /prototypePlaybackContentScaling: 'fixed'/);

  const startPlayback = sourceBetween(
    viewerSource,
    'function startPrototypePlayback(',
    'function exitPrototypePlayback()',
  );
  assert.match(
    startPlayback,
    /state\.prototypePlaybackScaleMode = state\.prototypeViewMode === 'preview'\s*\? 'fit'\s*:\s*\(\s*prototypePresentScaleModeFromUrl\(window\.location\.href\)[\s\S]*?prototypePresentDefaultScaleMode\(/,
  );

  const setScaleMode = sourceBetween(
    viewerSource,
    'function setPrototypePlaybackScaleMode(mode, options = {})',
    'function togglePrototypePlaybackUiHidden()',
  );
  assert.match(setScaleMode, /normalizePrototypePresentScaleMode\(mode\)/);
  assert.match(setScaleMode, /prototypePresentScaleModeUrl\(window\.location\.href, normalized\)/);
  assert.match(setScaleMode, /window\.history\.replaceState\(window\.history\.state, '', nextUrl\)/);
  assert.match(setScaleMode, /fitPrototypePlaybackFrameViewport\(frame\)/);
  assert.match(setScaleMode, /persistPrototypePlaybackReloadSession\(\)/);
  assert.match(
    setScaleMode,
    /function setPrototypePlaybackContentScaling\(mode\)[\s\S]*?prototypePresentContentScalingUrl\([\s\S]*?persistPrototypePlaybackReloadSession\(\)/,
  );

  const restoreReload = sourceBetween(
    viewerSource,
    'function restorePrototypePlaybackReloadSessionBeforeInitialRender()',
    'function setPrototypePlaybackMaskHierarchyNodes(',
  );
  assert.match(
    restoreReload,
    /state\.prototypePlaybackScaleMode = prototypePresentScaleModeFromUrl\(window\.location\.href\)\s*\|\|\s*snapshot\.scaleMode\s*\|\|\s*prototypePresentDefaultScaleMode\(/,
  );
  assert.match(
    reloadSource,
    /scaleMode: normalizePrototypePresentScaleMode\(state\.prototypePlaybackScaleMode\)/,
  );
  assert.match(
    reloadSource,
    /contentScaling: normalizePrototypePresentContentScaling\(\s*state\.prototypePlaybackContentScaling,/,
  );
  assert.match(
    reloadSource,
    /if \(snapshot\.scaleMode\) \{\s*state\.prototypePlaybackScaleMode = normalizePrototypePresentScaleMode\(snapshot\.scaleMode\)/,
  );

  const restartPlayback = sourceBetween(
    viewerSource,
    'function restartPrototypePlayback()',
    'function backPrototypePlayback()',
  );
  const backPlayback = sourceBetween(
    viewerSource,
    'function backPrototypePlayback()',
    'async function togglePrototypePlaybackFullscreen()',
  );
  assert.doesNotMatch(restartPlayback, /prototypePlaybackScaleMode\s*=/);
  assert.doesNotMatch(backPlayback, /prototypePlaybackScaleMode\s*=/);

  const fitViewport = sourceBetween(
    viewerSource,
    'function fitViewport(force = false, options = {})',
    'function currentZoomPercent()',
  );
  assert.match(
    fitViewport,
    /state\.prototypePlaybackActive[\s\S]*?fitPrototypePlaybackFrameViewport\(playbackFrame\)/,
  );

  const playbackFit = sourceBetween(
    viewerSource,
    'function fitPrototypePlaybackFrameViewport(frame)',
    'function showPrototypePlaybackScaleStatus(mode)',
  );
  const previewFitEnd = playbackFit.indexOf(
    'const deviceScaleMode = normalizePrototypePresentScaleMode',
  );
  assert.ok(previewFitEnd > 0);
  const previewFit = playbackFit.slice(0, previewFitEnd);
  assert.match(
    previewFit,
    /if \(!present\) \{[\s\S]*?prototypePlaybackDeviceViewport:\s*true,[\s\S]*?fittedViewportCamera\(/,
  );
  assert.doesNotMatch(previewFit, /prototypePresentScaleGeometry\(/);
  assert.match(
    playbackFit.slice(previewFitEnd),
    /prototypePresentScaleGeometry\(\{[\s\S]*?mode: geometryMode,[\s\S]*?viewport,/,
  );

  const inlinePreview = sourceBetween(
    viewerSource,
    'function renderPrototypeInlinePreview()',
    'function openPrototypeInlinePreview(',
  );
  assert.doesNotMatch(inlinePreview, /prototypePresentScaleGeometry|prototypePlaybackScaleMode/);

  assert.match(
    viewerSource,
    /event\.key\.toLowerCase\(\) === 'z'[\s\S]*?prototypePresentNextDeviceScaleMode\(state\.prototypePlaybackScaleMode\)[\s\S]*?showPrototypePlaybackScaleStatus: true/,
  );
  for (const scaleMode of ['fit', 'fill', 'actual']) {
    const nextScaleMode = prototypePresentNextDeviceScaleMode(scaleMode);
    const html = renderPlayer({ options: {scaleMode}, device: {nextScaleMode} }, {menu: 'device'});
    const visible = [...html.matchAll(/data-prototype-playback-device-scale-shortcut="(\w+)"[^>]*>Z<\/span>/g)]
      .filter(match => !match[0].includes('hidden')).map(match => match[1]);
    assert.deepEqual(visible, [nextScaleMode]);
  }
});
