import { renderInline } from './react-chrome-test-support.mjs';
import { readPrototypeInlinePreviewPresentation } from './prototype-inline-preview-presentation.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeInlinePreviewGeometry,
} from './prototype-inline-preview-geometry.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

const frame = {
  id: '524:1790',
  width: 720,
  height: 480,
};

test('Custom size fits a square device viewport and letterboxes the starting frame', () => {
  const geometry = prototypeInlinePreviewGeometry({
    page: {
      prototypeDeviceValue: 'Custom size',
      prototypeDeviceOrientation: 'LANDSCAPE',
      prototypeDeviceWidth: 500,
      prototypeDeviceHeight: 500,
    },
    frame,
    viewportWidth: 1280,
    viewportHeight: 720,
  });

  assert.deepEqual(geometry, {
    mode: 'custom',
    sourceWidth: 500,
    sourceHeight: 500,
    viewportWidth: 375,
    viewportHeight: 375,
    dialogWidth: 375,
    dialogHeight: 415,
    frameRect: {
      x: 0,
      y: 62.5,
      width: 375,
      height: 250,
      scale: 0.521,
    },
  });
});

test('Presentation uses the starting frame natural aspect without letterboxing', () => {
  const geometry = prototypeInlinePreviewGeometry({
    page: {
      prototypeDeviceValue: 'Presentation',
    },
    frame,
    viewportWidth: 1280,
    viewportHeight: 720,
  });

  assert.deepEqual(geometry, {
    mode: 'presentation',
    sourceWidth: 720,
    sourceHeight: 480,
    viewportWidth: 375,
    viewportHeight: 250,
    dialogWidth: 375,
    dialogHeight: 290,
    frameRect: {
      x: 0,
      y: 0,
      width: 375,
      height: 250,
      scale: 0.521,
    },
  });
});

test('unsupported presets and No device retain the existing Inline Preview geometry', () => {
  for (const prototypeDeviceValue of ['No device', 'iPhone 17']) {
    assert.equal(
      prototypeInlinePreviewGeometry({
        page: { prototypeDeviceValue },
        frame,
        viewportWidth: 1280,
        viewportHeight: 720,
      }),
      null,
    );
  }
});

test('Android Large composes the exact Grey bezel around its scaled 360 by 800 aperture', () => {
  const geometry = prototypeInlinePreviewGeometry({
    page: {
      prototypeDevice: {
        type: 'PRESET',
        size: { x: 360, y: 800 },
        presetIdentifier: 'GOOGLE_ANDROID_L_GREY',
        rotation: 'NONE',
      },
    },
    frame: { width: 360, height: 2218 },
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.equal(geometry.mode, 'preset');
  assert.equal(geometry.presetIdentifier, 'GOOGLE_ANDROID_L_GREY');
  assert.equal(geometry.styleName, 'Grey');
  assert.deepEqual(geometry.deviceRect, {
    x: 0,
    y: 0,
    width: 306.824096,
    height: 648,
  });
  assert.deepEqual(geometry.contentRect, {
    x: 11.710843,
    y: 11.710843,
    width: 281.060241,
    height: 624.578313,
  });
  assert.equal(geometry.dialogHeight, 688);
  assert.match(geometry.frameUrl, /frame-grey@3x\.png$/);
});

test('Android Large landscape rotates the Inline bezel around an 800 by 360 aperture', () => {
  const geometry = prototypeInlinePreviewGeometry({
    page: {
      prototypeDevice: {
        type: 'PRESET',
        size: { x: 360, y: 800 },
        presetIdentifier: 'GOOGLE_ANDROID_L_GREY',
        rotation: 'CCW_90',
      },
    },
    frame: { width: 360, height: 2218 },
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.equal(geometry.mode, 'preset');
  assert.equal(geometry.rotation, 'CCW_90');
  assert.equal(geometry.frameTransform, 'rotate(-90deg)');
  assert.deepEqual(geometry.deviceRect, {
    x: 0,
    y: 0,
    width: 375,
    height: 177.560241,
  });
  assert.deepEqual(geometry.sourceImageRect, {
    x: 98.71988,
    y: -98.71988,
    width: 177.560241,
    height: 375,
  });
  assert.deepEqual(geometry.contentRect, {
    x: 6.777108,
    y: 8.13253,
    width: 361.445783,
    height: 162.650602,
  });
  assert.equal(geometry.dialogHeight, 217.56);
});

test('device-aware geometry is wired without replacing loading or frame navigation owners', () => {
  const snapshot = readPrototypeInlinePreviewPresentation({
    available: true, scopeKey: 'demo', openingKey: 'open', childKey: 'iframe',
    session: { nodeId: 'start', previewHref: '/design/?preview=demo' },
    load: { phase: 'loading' }, frame, viewportWidth: 1280, viewportHeight: 720,
    page: { prototypeDevice: { type: 'PRESET', size: { x: 360, y: 800 },
      presetIdentifier: 'GOOGLE_ANDROID_L_GREY', rotation: 'NONE' } },
  });
  assert.ok(snapshot);
  const html = renderInline(snapshot);
  assert.match(html, /data-prototype-device-preview-mode="preset"/);
  assert.match(html, /data-prototype-device-preset="GOOGLE_ANDROID_L_GREY"/);
  assert.match(html, /--prototype-inline-preview-content-width:\d+/);
  assert.match(viewerSource, /geometry: session \? prototypeInlinePreviewGeometry\(\{\s*page: scope.page, frame: frameRecord,[\s\S]*?viewportWidth:\s*window\.innerWidth,\s*viewportHeight:\s*window\.innerHeight/);
  assert.match(
    viewerCss,
    /\.prototype-inline-preview\[data-prototype-device-preview-mode\]\s*\{[\s\S]*?--prototype-inline-preview-device-width[\s\S]*?--prototype-inline-preview-device-height/,
  );
  assert.match(viewerCss, /--prototype-inline-preview-content-width/);
  assert.match(viewerSource, /setPrototypeInlinePreviewLoadState\('loading'\);/);
  assert.match(html, /<iframe[^>]+aria-busy="true"[^>]+src="\/design\/\?preview=demo"/);
  assert.match(
    viewerSource,
    /window\.addEventListener\('resize', \(\) => \{[\s\S]*?prototypeInlinePreviewSession[\s\S]*?applyPrototypeInlinePreviewGeometry\(prototypeInlinePreviewSession\);[\s\S]*?state\.prototypePlaybackActive[\s\S]*?fitPrototypePlaybackFrameViewport\(frame\);/,
  );
});
