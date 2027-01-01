#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const baseUrl = String(process.env.FIGMIG_BASE_URL || 'http://127.0.0.1:8123').replace(/\/$/, '');
const manifestPath = String(
  process.env.FIGMIG_RULER_MANIFEST
  || '/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
).trim();
const pageId = '5:54';
const gradientNodeId = '76:3896';
const layoutGuideNodeId = '8:890';
const rulerInset = 20;
const expectedRenderedShift = 0;
const deviceScaleFactor = Number(process.env.FIGMIG_DEVICE_SCALE_FACTOR || 1);
const evidenceSuffix = deviceScaleFactor === 1
  ? ''
  : `-dpr-${String(deviceScaleFactor).replace(/[^0-9]+/g, '-')}`;
const evidenceDir = new URL(
  `../trash/figma-live-inspection/beta-ruler-chrome-projection-2026-08-10${evidenceSuffix}/`,
  import.meta.url,
);

assert.ok(
  manifestPath.startsWith('/jobs/') && manifestPath.endsWith('/manifest.json'),
  'FIGMIG_RULER_MANIFEST must be a served converter job manifest',
);
assert.ok(
  Number.isFinite(deviceScaleFactor) && deviceScaleFactor >= 1 && deviceScaleFactor <= 3,
  'FIGMIG_DEVICE_SCALE_FACTOR must be between 1 and 3',
);

await mkdir(evidenceDir, { recursive: true });
const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle'],
});
const context = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  deviceScaleFactor,
});
await context.addInitScript(() => {
  localStorage.setItem('figma.auth', JSON.stringify({
    access_token: 'ruler-chrome-projection-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
});

const page = await context.newPage();
page.setDefaultTimeout(120_000);
const consoleErrors = [];
page.on('pageerror', (error) => consoleErrors.push(error.message));
page.on('console', (message) => {
  const text = message.text();
  if (message.type() === 'error' && !text.startsWith('Failed to load resource:')) {
    consoleErrors.push(text);
  }
});

function viewerUrl() {
  return (
    `${baseUrl}/design/`
    + `?manifest=${encodeURIComponent(manifestPath)}`
    + `&audit=${encodeURIComponent('ruler-chrome-projection')}`
    + `&cb=${Date.now()}`
    + `#page=${pageId.replace(':', '-')}&selection=${gradientNodeId.replace(':', '-')}`
  );
}

async function waitFrames(count = 3) {
  await page.evaluate((frameCount) => new Promise((resolve) => {
    let remaining = Math.max(Number(frameCount) || 1, 1);
    const next = () => {
      remaining -= 1;
      if (remaining <= 0) {
        resolve();
      } else {
        requestAnimationFrame(next);
      }
    };
    requestAnimationFrame(next);
  }), count);
}

async function waitForViewer() {
  await page.waitForFunction(({ expectedPageId, expectedNodeId }) => {
    const debug = window.__figmaViewerDebug;
    return !!(
      document.body.classList.contains('viewer-ready')
      && debug?.state?.pageId === expectedPageId
      && debug?.nodeById?.has?.(expectedNodeId)
      && document.querySelector('#scene-stage')
    );
  }, {
    expectedPageId: pageId,
    expectedNodeId: gradientNodeId,
  });
  await waitFrames(3);
}

async function setRulers(show) {
  const current = await page.evaluate(() => window.__figmaViewerDebug?.state?.showRulers === true);
  if (current !== show) {
    await page.locator('body').press('Shift+R');
  }
  await page.waitForFunction((expected) => (
    window.__figmaViewerDebug?.state?.showRulers === expected
  ), show);
  await waitFrames(3);
}

async function prepareGradient() {
  await page.evaluate((nodeId) => {
    const debug = window.__figmaViewerDebug;
    debug.selectNode(nodeId, { center: true, scroll: true });
    debug.state.activeColorEditor = {
      collection: 'fills',
      nodeId,
      index: 0,
    };
    debug.renderCanvas(false, { reason: 'ruler-gradient-projection-e2e' });
  }, gradientNodeId);
  await page.waitForFunction(() => (
    !!window.__figmaViewerDebug?.getSceneChromeSnapshot?.()?.selectedGradient
    && !!window.__figmaViewerDebug?.gradientChromeViewportPoints?.()
  ));
  await waitFrames(3);
}

async function readGradientState() {
  return page.evaluate(() => {
    const debug = window.__figmaViewerDebug;
    const stage = document.querySelector('#scene-stage')?.getBoundingClientRect();
    const selection = document.querySelector('#document-selection-frame')?.getBoundingClientRect();
    const localRect = (rect) => rect && stage ? {
      x: rect.x - stage.x,
      y: rect.y - stage.y,
      width: rect.width,
      height: rect.height,
    } : null;
    return {
      showRulers: debug.state.showRulers === true,
      viewport: {
        panX: debug.state.viewport.panX,
        panY: debug.state.viewport.panY,
        scale: debug.state.viewport.scale,
      },
      points: debug.gradientChromeViewportPoints(),
      selectedGradient: debug.getSceneChromeSnapshot()?.selectedGradient || null,
      selectionRect: localRect(selection),
      stageRect: stage ? {
        x: stage.x,
        y: stage.y,
        width: stage.width,
        height: stage.height,
      } : null,
    };
  });
}

async function prepareLayoutGuides() {
  await page.evaluate((nodeId) => {
    const debug = window.__figmaViewerDebug;
    debug.state.activeColorEditor = null;
    debug.state.showLayoutGuides = true;
    debug.selectNode(nodeId, { center: true, scroll: true });
    debug.renderCanvas(false, { reason: 'ruler-layout-guide-projection-e2e' });
  }, layoutGuideNodeId);
  await page.waitForFunction((nodeId) => {
    const snapshot = window.__figmaViewerDebug?.getSceneChromeSnapshot?.();
    return snapshot?.layoutGuides?.some?.((entry) => entry?.nodeId === nodeId);
  }, layoutGuideNodeId);
  await waitFrames(3);
}

async function readLayoutGuideState() {
  return page.evaluate(() => {
    const debug = window.__figmaViewerDebug;
    const canvas = document.querySelector('#scene-gpu-chrome-canvas');
    const stage = document.querySelector('#scene-stage')?.getBoundingClientRect();
    const selection = document.querySelector('#document-selection-frame')?.getBoundingClientRect();
    if (!canvas || !stage) {
      throw new Error('scene chrome canvas is unavailable');
    }
    const context = canvas.getContext('2d');
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const scaleX = canvas.width / Math.max(stage.width, 1);
    const scaleY = canvas.height / Math.max(stage.height, 1);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (let y = 0; y < image.height; y += 1) {
      for (let x = 0; x < image.width; x += 1) {
        const offset = (y * image.width + x) * 4;
        const red = image.data[offset];
        const green = image.data[offset + 1];
        const blue = image.data[offset + 2];
        const alpha = image.data[offset + 3];
        if (alpha >= 8 && red >= 180 && green <= 100 && blue <= 100) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
          count += 1;
        }
      }
    }
    const redPixelBounds = count > 0 ? {
      x: minX / scaleX,
      y: minY / scaleY,
      width: ((maxX + 1) - minX) / scaleX,
      height: ((maxY + 1) - minY) / scaleY,
      count,
    } : null;
    return {
      showRulers: debug.state.showRulers === true,
      viewport: {
        panX: debug.state.viewport.panX,
        panY: debug.state.viewport.panY,
        scale: debug.state.viewport.scale,
      },
      layoutGuides: (debug.getSceneChromeSnapshot()?.layoutGuides || []).map((entry) => ({
        nodeId: entry.nodeId,
        guide: entry.guide,
        worldRect: entry.worldRect,
      })),
      selectionRect: selection ? {
        x: selection.x - stage.x,
        y: selection.y - stage.y,
        width: selection.width,
        height: selection.height,
      } : null,
      redPixelBounds,
      canvas: {
        width: canvas.width,
        height: canvas.height,
        cssWidth: stage.width,
        cssHeight: stage.height,
      },
    };
  });
}

async function auditResizeZoomCenter() {
  const result = await page.evaluate(() => {
    const debug = window.__figmaViewerDebug;
    const zoomIn = document.querySelector('[data-zoom-menu-action="zoom-in"]');
    if (!debug || !zoomIn) {
      throw new Error('viewer zoom audit controls are unavailable');
    }
    const originalSidebarWidth = debug.state.sidebarWidth;
    const worldAtCurrentCenter = () => {
      const rect = document.querySelector('#scene-stage')?.getBoundingClientRect();
      if (!rect) {
        throw new Error('scene stage is unavailable');
      }
      const inset = debug.state.showRulers ? 20 : 0;
      const clientX = rect.left + inset + (Math.max(rect.width - inset, 1) / 2);
      const clientY = rect.top + inset + (Math.max(rect.height - inset, 1) / 2);
      return {
        x: ((clientX - rect.left - inset) - debug.state.viewport.panX) / debug.state.viewport.scale,
        y: ((clientY - rect.top - inset) - debug.state.viewport.panY) / debug.state.viewport.scale,
        clientX,
        clientY,
        stageRect: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        },
        scale: debug.state.viewport.scale,
        panX: debug.state.viewport.panX,
        panY: debug.state.viewport.panY,
      };
    };

    // Prime the short-lived geometry cache, then change the stage geometry and
    // zoom again in the same task. The second zoom must use the new center.
    zoomIn.click();
    debug.state.sidebarWidth = originalSidebarWidth + 80;
    window.dispatchEvent(new Event('resize'));
    const beforeZoom = worldAtCurrentCenter();
    zoomIn.click();
    const afterZoom = worldAtCurrentCenter();
    debug.state.sidebarWidth = originalSidebarWidth;
    window.dispatchEvent(new Event('resize'));

    return {
      beforeZoom,
      afterZoom,
      worldCenterDrift: {
        x: afterZoom.x - beforeZoom.x,
        y: afterZoom.y - beforeZoom.y,
      },
    };
  });
  await waitFrames(3);
  assert.ok(
    Math.abs(result.worldCenterDrift.x) <= 0.001,
    `immediate post-resize zoom must preserve the horizontal world center; received ${result.worldCenterDrift.x}`,
  );
  assert.ok(
    Math.abs(result.worldCenterDrift.y) <= 0.001,
    `immediate post-resize zoom must preserve the vertical world center; received ${result.worldCenterDrift.y}`,
  );
  return result;
}

function assertPointShift(before, after, name) {
  assert.ok(before && after, `${name} must exist in both ruler states`);
  const dx = after.x - before.x;
  const dy = after.y - before.y;
  assert.ok(Math.abs(dx - expectedRenderedShift) <= 0.01, `${name}.x must stay screen-stable; received ${dx}`);
  assert.ok(Math.abs(dy - expectedRenderedShift) <= 0.01, `${name}.y must stay screen-stable; received ${dy}`);
}

function assertRectShift(before, after, name, tolerance = 1.1) {
  assert.ok(before && after, `${name} must exist in both ruler states`);
  assert.ok(Math.abs((after.x - before.x) - expectedRenderedShift) <= tolerance, `${name}.x must stay screen-stable`);
  assert.ok(Math.abs((after.y - before.y) - expectedRenderedShift) <= tolerance, `${name}.y must stay screen-stable`);
  assert.ok(Math.abs(after.width - before.width) <= tolerance, `${name}.width must stay stable`);
  assert.ok(Math.abs(after.height - before.height) <= tolerance, `${name}.height must stay stable`);
}

const evidence = {
  baseUrl,
  manifestPath,
  pageId,
  gradientNodeId,
  layoutGuideNodeId,
  expectedRulerInset: rulerInset,
  expectedRenderedShift,
  deviceScaleFactor,
  checkpoints: {},
  consoleErrors,
};

try {
  await page.goto(viewerUrl(), { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForViewer();

  await setRulers(false);
  await prepareGradient();
  const gradientWithoutRulers = await readGradientState();
  await setRulers(true);
  const gradientWithRulers = await readGradientState();

  assertPointShift(gradientWithoutRulers.points.from, gradientWithRulers.points.from, 'gradient.from');
  assertPointShift(gradientWithoutRulers.points.to, gradientWithRulers.points.to, 'gradient.to');
  assert.equal(
    gradientWithRulers.viewport.panX - gradientWithoutRulers.viewport.panX,
    -rulerInset,
    'ruler toggle must compensate horizontal viewport pan by the gutter width',
  );
  assert.equal(
    gradientWithRulers.viewport.panY - gradientWithoutRulers.viewport.panY,
    -rulerInset,
    'ruler toggle must compensate vertical viewport pan by the gutter width',
  );
  assertRectShift(
    gradientWithoutRulers.selectionRect,
    gradientWithRulers.selectionRect,
    'gradient selection frame',
  );
  assert.equal(gradientWithRulers.showRulers, true);
  await page.screenshot({
    path: new URL('gradient-with-rulers-local-after.png', evidenceDir).pathname,
  });
  const resizeZoomCenter = await auditResizeZoomCenter();

  await setRulers(false);
  await prepareLayoutGuides();
  const layoutWithoutRulers = await readLayoutGuideState();
  assert.ok(layoutWithoutRulers.redPixelBounds?.count > 100, 'layout guide pixels must be painted');
  await setRulers(true);
  const layoutWithRulers = await readLayoutGuideState();
  assert.ok(layoutWithRulers.redPixelBounds?.count > 100, 'layout guide pixels must remain painted with rulers');
  assertRectShift(
    layoutWithoutRulers.selectionRect,
    layoutWithRulers.selectionRect,
    'layout guide selection frame',
  );
  assertRectShift(
    layoutWithoutRulers.redPixelBounds,
    layoutWithRulers.redPixelBounds,
    'layout guide painted pixels',
  );
  assert.equal(
    layoutWithRulers.viewport.panX - layoutWithoutRulers.viewport.panX,
    -rulerInset,
    'layout-guide ruler toggle must compensate horizontal viewport pan',
  );
  assert.equal(
    layoutWithRulers.viewport.panY - layoutWithoutRulers.viewport.panY,
    -rulerInset,
    'layout-guide ruler toggle must compensate vertical viewport pan',
  );
  assert.equal(layoutWithRulers.showRulers, true);
  await page.screenshot({
    path: new URL('layout-guides-with-rulers-local-after.png', evidenceDir).pathname,
  });

  evidence.checkpoints.gradientWithoutRulers = gradientWithoutRulers;
  evidence.checkpoints.gradientWithRulers = gradientWithRulers;
  evidence.checkpoints.resizeZoomCenter = resizeZoomCenter;
  evidence.checkpoints.layoutWithoutRulers = layoutWithoutRulers;
  evidence.checkpoints.layoutWithRulers = layoutWithRulers;

  assert.deepEqual(consoleErrors, []);
  await writeFile(
    new URL('ruler-chrome-projection-local-after.json', evidenceDir),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  console.log(JSON.stringify({
    deviceScaleFactor,
    gradientRenderedShiftPx: {
      x: gradientWithRulers.points.from.x - gradientWithoutRulers.points.from.x,
      y: gradientWithRulers.points.from.y - gradientWithoutRulers.points.from.y,
    },
    gradientViewportPanCompensationPx: {
      x: gradientWithRulers.viewport.panX - gradientWithoutRulers.viewport.panX,
      y: gradientWithRulers.viewport.panY - gradientWithoutRulers.viewport.panY,
    },
    resizeZoomWorldCenterDriftPx: resizeZoomCenter.worldCenterDrift,
    layoutGuideRenderedShiftPx: {
      x: layoutWithRulers.redPixelBounds.x - layoutWithoutRulers.redPixelBounds.x,
      y: layoutWithRulers.redPixelBounds.y - layoutWithoutRulers.redPixelBounds.y,
    },
    selectionFrameShiftPx: {
      x: layoutWithRulers.selectionRect.x - layoutWithoutRulers.selectionRect.x,
      y: layoutWithRulers.selectionRect.y - layoutWithoutRulers.selectionRect.y,
    },
    gradientNodeId,
    layoutGuideNodeId,
    consoleErrors,
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
