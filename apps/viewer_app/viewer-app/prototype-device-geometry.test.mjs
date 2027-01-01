import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { renderPlayer } from './react-chrome-test-support.mjs';

import {
  prototypeDevicePresentationGeometry,
} from './prototype-device-geometry.js';
import {
  prototypeDeviceAssetUrl,
  prototypeDevicePresetByIdentifier,
} from './prototype-device-registry.js';
import {
  constrainedChildRecordForParentResize,
} from './constraint-resize-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const cameraControllerSource = await readFile(
  new URL('../interactions/camera-controller.js', import.meta.url),
  'utf8',
);
const viewerMarkup = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

test('Android Large Fit reproduces the live 1920 by 908 Figma aperture geometry', () => {
  const preset = prototypeDevicePresetByIdentifier('GOOGLE_ANDROID_L_GREY');
  const geometry = prototypeDevicePresentationGeometry({
    preset,
    viewport: {
      x: 48,
      y: 60,
      width: 1824,
      height: 788,
    },
    frameRect: {
      x: 100,
      y: 200,
      width: 360,
      height: 2218,
    },
    pageBounds: {
      x: 0,
      y: 0,
    },
    mode: 'fit',
  });

  assert.equal(geometry.scale, 0.949398);
  assert.deepEqual(geometry.deviceRect, {
    x: 773.443373,
    y: 60,
    width: 373.113253,
    height: 788,
  });
  assert.deepEqual(geometry.contentRect, {
    x: 787.684337,
    y: 74.240964,
    width: 341.783133,
    height: 759.518072,
  });
  assert.equal(geometry.panX, 692.744578);
  assert.equal(geometry.panY, -115.638554);
  assert.match(geometry.frameUrl, /frame-grey@3x\.png$/);
});

test('Android Large 100% pins an over-height device to Figma presentation aperture top', () => {
  const preset = prototypeDevicePresetByIdentifier('GOOGLE_ANDROID_L_GREY');
  const geometry = prototypeDevicePresentationGeometry({
    preset,
    viewport: {
      x: 48,
      y: 60,
      width: 1184,
      height: 600,
    },
    frameRect: {
      x: -253,
      y: -1371,
      width: 360,
      height: 2218,
    },
    pageBounds: {
      x: -2513,
      y: -2844,
    },
    mode: 'actual',
  });

  assert.equal(geometry.scale, 1);
  assert.deepEqual(geometry.deviceRect, {
    x: 443.5,
    y: 60,
    width: 393,
    height: 830,
  });
  assert.deepEqual(geometry.contentRect, {
    x: 458.5,
    y: 75,
    width: 360,
    height: 800,
  });
});

test('Prototype device assets stay inside the active player route after bundling', () => {
  assert.equal(
    prototypeDeviceAssetUrl(
      'frame-grey@3x.png',
      'http://127.0.0.1:8123/proto/?manifest=%2Fjobs%2Ffixture%2Fmanifest.json',
    ),
    'http://127.0.0.1:8123/proto/assets/prototype-devices/android-large/frame-grey@3x.png',
  );
  assert.equal(
    prototypeDeviceAssetUrl(
      'thumbnail-silver.png',
      'http://127.0.0.1:8123/design/?manifest=%2Fjobs%2Ffixture%2Fmanifest.json',
    ),
    'http://127.0.0.1:8123/design/assets/prototype-devices/android-large/thumbnail-silver.png',
  );
});

test('Android Large landscape rotates the bezel CCW and exposes an 800 by 360 aperture', () => {
  const preset = prototypeDevicePresetByIdentifier('GOOGLE_ANDROID_L_GREY');
  const geometry = prototypeDevicePresentationGeometry({
    preset,
    rotation: 'CCW_90',
    viewport: {
      x: 48,
      y: 60,
      width: 1824,
      height: 788,
    },
    frameRect: {
      x: 100,
      y: 200,
      width: 360,
      height: 2218,
    },
    pageBounds: {
      x: 0,
      y: 0,
    },
    mode: 'fit',
  });

  assert.equal(geometry.scale, 1);
  assert.equal(geometry.rotation, 'CCW_90');
  assert.equal(geometry.frameTransform, 'rotate(-90deg)');
  assert.deepEqual(geometry.deviceRect, {
    x: 545,
    y: 257.5,
    width: 830,
    height: 393,
  });
  assert.deepEqual(geometry.sourceImageRect, {
    x: 763.5,
    y: 39,
    width: 393,
    height: 830,
  });
  assert.deepEqual(geometry.contentRect, {
    x: 560,
    y: 275.5,
    width: 800,
    height: 360,
  });
  assert.equal(geometry.panX, 460);
  assert.equal(geometry.panY, 75.5);
});

test('Present uses one device geometry for camera, clipping mask, and bezel paint', () => {
  for (const source of [viewerSource, cameraControllerSource]) {
    assert.match(
      source,
      /function canvasChromeInsets\(\) \{\s*(?:\/\/[^\n]*\n\s*)*(?:\/\/[^\n]*\n\s*)*(?:\/\/[^\n]*\n\s*)*if \(state\.prototypePlaybackActive\) \{\s*return \{ left: 0, top: 0, right: 0, bottom: 0 \};/,
    );
  }
  assert.match(
    viewerSource,
    /prototypeDevicePresentationGeometry\(\{[\s\S]*?preset:\s*deviceSettings\.preset,[\s\S]*?viewport,[\s\S]*?frameRect,[\s\S]*?pageBounds:\s*pageBoundsValue,/,
  );
  assert.match(
    viewerSource,
    /prototypePlaybackDeviceGeometry\?\.contentRect/,
  );
  assert.match(
    viewerSource,
    /function renderPrototypePlaybackDeviceFrame\(\)[\s\S]*?geometry\.deviceRect[\s\S]*?geometry\.frameUrl/,
  );
  assert.match(
    viewerMarkup,
    /id="prototype-playback-device-frame"/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-device-frame\s*\{[\s\S]*?z-index:\s*97/,
  );
  assert.match(
    viewerSource,
    /function layoutGuideEntriesForPage\(page = currentPage\(\)\) \{\s*if \(state\.prototypePlaybackActive\) \{\s*return \[\];/,
  );
  assert.match(
    viewerSource,
    /prototypePlaybackDeviceViewport:\s*true,[\s\S]*?prototypePlaybackDevicePresetIdentifier:\s*deviceGeometry\.presetIdentifier/,
  );
  assert.match(
    viewerSource,
    /const deviceViewport = prototypePlaybackResponsiveFrameNode\?\.prototypePlaybackDeviceViewport === true;/,
  );
  assert.match(
    viewerSource,
    /const viewportAperture = \([\s\S]*?container\.prototypePlaybackDeviceViewport === true[\s\S]*?\|\| container\.prototypePlaybackViewportAperture === true[\s\S]*?\);[\s\S]*?const extentContainerRect = viewportAperture\s*\? containerRect/,
  );
  assert.match(
    viewerSource,
    /else if \(viewportAperture\) \{[\s\S]*?normalizedPrototypeScrollBehavior\(childBefore\)[\s\S]*?!== 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME'[\s\S]*?constrainedChildNodeForParentResize\(\s*childBefore,\s*rootBefore,\s*rootAfter,[\s\S]*?reflowBranch\(childBefore, childAfter\);/,
  );
});

test('Android Large viewport pins a fixed bottom branch without resizing scrolling content', () => {
  const sourceFrame = {
    id: 'frame',
    x: 100,
    y: 200,
    width: 360,
    height: 2218,
    localWidth: 360,
    localHeight: 2218,
    absoluteTransform: {
      m00: 1,
      m01: 0,
      m02: 100,
      m10: 0,
      m11: 1,
      m12: 200,
    },
  };
  const deviceViewport = {
    ...sourceFrame,
    height: 800,
    localHeight: 800,
  };
  const fixedNavbar = {
    id: 'navbar',
    parentId: 'frame',
    x: 100,
    y: 2354,
    width: 360,
    height: 64,
    localWidth: 360,
    localHeight: 64,
    constraints: {
      horizontal: 'STRETCH',
      vertical: 'MAX',
    },
    localTransform: {
      m00: 1,
      m01: 0,
      m02: 0,
      m10: 0,
      m11: 1,
      m12: 2154,
    },
    absoluteTransform: {
      m00: 1,
      m01: 0,
      m02: 100,
      m10: 0,
      m11: 1,
      m12: 2354,
    },
  };

  const pinned = constrainedChildRecordForParentResize(
    fixedNavbar,
    sourceFrame,
    deviceViewport,
  );

  assert.equal(pinned.y, 936);
  assert.equal(pinned.height, 64);
  assert.equal(pinned.localTransform.m12, 736);
  assert.equal(pinned.absoluteTransform.m12, 936);
});

test('Present exposes the live device footer menu and frame visibility lifecycle', () => {
  const menu = { menu: 'device', advanced: 'device' };
  const rendered = renderPlayer({}, menu);
  for (const token of [
    'prototype-playback-device-trigger',
    'prototype-playback-device-menu',
    'Android Large 360×800',
    'Fit device on screen',
    'Zoom device to fill screen',
    'Show device at 100%',
    'prototype-playback-device-advanced-menu',
    'Show device frame',
  ]) {
    assert.match(rendered, new RegExp(token));
  }
  assert.match(
    viewerCss,
    /\.prototype-playback-device-menu\s*\{[\s\S]*?left:\s*calc\(50% \+ var\(--prototype-playback-footer-center-offset, 0px\) - 42px\);[\s\S]*?width:\s*185px/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-device-advanced-menu\s*\{[\s\S]*?left:\s*calc\(50% \+ var\(--prototype-playback-footer-center-offset, 0px\) \+ 147px\);[\s\S]*?width:\s*147px/,
  );
  const hidden = renderPlayer({ options: { uiHidden: true } }, menu);
  const noDevice = renderPlayer({ device: { available: false } }, menu);
  const hiddenStepper = /class="prototype-playback-stepper"[^>]*hidden=""/;
  assert.doesNotMatch(rendered, hiddenStepper);
  assert.match(hidden, hiddenStepper);
  assert.doesNotMatch(noDevice, hiddenStepper);
  for (const id of ['device-toolbar', 'device-trigger', 'device-menu', 'device-advanced-menu']) {
    const hiddenControl = new RegExp('id="prototype-playback-' + id + '"[^>]*hidden=""');
    assert.doesNotMatch(rendered, hiddenControl);
    assert.match(hidden, hiddenControl);
    assert.match(noDevice, hiddenControl);
  }
  assert.match(renderPlayer({ visible: false }), /id="prototype-playback-chrome" hidden=""/);
  assert.match(
    viewerSource,
    /function togglePrototypePlaybackDeviceFrame\(\)[\s\S]*?prototypePlaybackShowDeviceFrame[\s\S]*?renderPrototypePlaybackDeviceFrame\(\)[\s\S]*?persistPrototypePlaybackReloadSession\(\)/,
  );
  assert.match(
    viewerSource,
    /state\.prototypePlaybackShowDeviceFrame === false[\s\S]*?!geometry\?\.deviceRect/,
  );
});
