#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const repoRoot = path.resolve(import.meta.dirname, '..');
const origin = String(
  process.env.FIGMIG_PROTOTYPE_INLINE_PREVIEW_ORIGIN
    || 'http://127.0.0.1:8123',
).replace(/\/+$/, '');
const evidenceDir = path.resolve(
  process.env.FIGMIG_PROTOTYPE_INLINE_PREVIEW_EVIDENCE_DIR
    || path.join(
      repoRoot,
      'trash/figma-live-inspection/prototype-inline-preview-child-2026-07-31',
    ),
);
const fixture = {
  jobId: '0d3b1a4e4e5140318c71113cd6171a61',
  pageId: '94:1407',
  frameId: '94:1498',
  frameName: 'Login',
  frameWidth: 360,
  frameHeight: 2218,
  deviceWidth: 360,
  deviceHeight: 800,
  devicePreset: 'GOOGLE_ANDROID_L_GREY',
};
const manifestUrl = `${origin}/jobs/${fixture.jobId}/manifest.json`;
const initialUrl = (
  `${origin}/design/?manifest=${encodeURIComponent(manifestUrl)}`
  + '&cb=prototype-inline-preview-e2e-1'
  + '&audit=prototype-inline-preview'
  + '&restore-local-scene=0'
  + `#page=${fixture.pageId.replace(':', '-')}`
  + `&selection=${fixture.frameId.replace(':', '-')}`
  + '&mode=prototype'
);

await fs.mkdir(evidenceDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN
    || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: [
    '--no-first-run',
    '--no-default-browser-check',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
  ],
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
  serviceWorkers: 'allow',
});
await context.addInitScript(() => {
  // The harness loads a same-origin static manifest and never calls the
  // protected document API. This disposable value opens only the local shell
  // gate and contains no user or service credentials.
  window.localStorage.setItem('figma.auth', JSON.stringify({
    access_token: 'prototype-inline-preview-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
});
const page = await context.newPage();
page.setDefaultTimeout(20_000);

const evidence = {
  initialUrl,
  fixture,
  checkpoints: [],
  runtimeErrors: [],
  resourceErrors: [],
};
page.on('console', (message) => {
  if (message.type() !== 'error') return;
  const text = message.text();
  if (text.startsWith('Failed to load resource:')) {
    evidence.resourceErrors.push(text);
  } else {
    evidence.runtimeErrors.push(text);
  }
});
page.on('pageerror', (error) => {
  evidence.runtimeErrors.push(error.message);
});

function roundedRect(rect) {
  if (!rect) return null;
  return Object.fromEntries(
    ['x', 'y', 'width', 'height'].map((key) => [
      key,
      Math.round(Number(rect[key] || 0) * 1000) / 1000,
    ]),
  );
}

function assertRectDelta(actual, before, dx, dy, message) {
  assert.ok(
    Math.abs((actual?.x || 0) - ((before?.x || 0) + dx)) <= 0.02
      && Math.abs((actual?.y || 0) - ((before?.y || 0) + dy)) <= 0.02
      && Math.abs((actual?.width || 0) - (before?.width || 0)) <= 0.02
      && Math.abs((actual?.height || 0) - (before?.height || 0)) <= 0.02,
    `${message}: ${JSON.stringify({ actual, before, dx, dy })}`,
  );
}

async function dragFromBoxCenter(box, dx, dy) {
  assert.ok(box, 'drag source must have visible geometry');
  const startX = box.x + (box.width / 2);
  const startY = box.y + (box.height / 2);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 8 });
  await page.mouse.up();
}

async function dragInlinePreviewToolbar(dx, dy) {
  const toolbar = await page.locator('#prototype-inline-preview-toolbar').boundingBox();
  assert.ok(toolbar, 'Inline Preview toolbar must have visible geometry');
  // The center lies in the flexible empty header carrier between the two
  // navigation controls and the three right-side actions.
  await dragFromBoxCenter({
    x: toolbar.x + (toolbar.width / 2) - 1,
    y: toolbar.y,
    width: 2,
    height: toolbar.height,
  }, dx, dy);
}

async function waitForViewer(target = page) {
  await target.waitForFunction(
    () => document.body.classList.contains('viewer-ready'),
    null,
    { timeout: 120_000 },
  );
  await target.locator('#scene-stage-content #scene-root').waitFor({
    state: 'attached',
    timeout: 120_000,
  });
}

async function parentSnapshot(label) {
  const snapshot = await page.evaluate(() => {
    const rect = (selector) => {
      const value = document.querySelector(selector)?.getBoundingClientRect?.();
      return value
        ? { x: value.x, y: value.y, width: value.width, height: value.height }
        : null;
    };
    const dialog = document.querySelector('#prototype-inline-preview');
    const frame = document.querySelector('#prototype-inline-preview-frame');
    const status = document.querySelector('#prototype-inline-preview-status');
    const style = dialog ? getComputedStyle(dialog) : null;
    let childHref = '';
    try {
      childHref = frame?.contentWindow?.location?.href || '';
    } catch {
      childHref = 'cross-origin';
    }
    return {
      viewport: { width: innerWidth, height: innerHeight },
      serviceWorker: {
        controlled: !!navigator.serviceWorker?.controller,
        scriptURL: navigator.serviceWorker?.controller?.scriptURL || '',
      },
      dialog: {
        hidden: dialog?.hidden ?? true,
        role: dialog?.getAttribute('role') || '',
        ariaLabel: dialog?.getAttribute('aria-label') || '',
        ariaModal: dialog?.getAttribute('aria-modal') || '',
        loadState: dialog?.getAttribute('data-prototype-preview-load-state') || '',
        frameId: dialog?.getAttribute('data-prototype-frame-id') || '',
        deviceMode: dialog?.getAttribute('data-prototype-device-preview-mode') || '',
        devicePreset: dialog?.getAttribute('data-prototype-device-preset') || '',
        rect: rect('#prototype-inline-preview'),
        computedWidth: style?.width || '',
        computedHeight: style?.height || '',
      },
      iframe: {
        title: frame?.getAttribute('title') || '',
        src: frame?.getAttribute('src') || '',
        childHref,
        ariaBusy: frame?.getAttribute('aria-busy') || '',
        rect: rect('#prototype-inline-preview-frame'),
      },
      deviceFrame: {
        hidden: document.querySelector('#prototype-inline-preview-device-frame')?.hidden ?? true,
        src: document.querySelector('#prototype-inline-preview-device-frame')?.getAttribute('src') || '',
        preset: document.querySelector('#prototype-inline-preview-device-frame')
          ?.getAttribute('data-prototype-device-preset') || '',
        rect: rect('#prototype-inline-preview-device-frame'),
      },
      status: {
        hidden: status?.hidden ?? true,
        ariaBusy: status?.getAttribute('aria-busy') || '',
        message: document.querySelector('#prototype-inline-preview-status-message')
          ?.textContent?.trim() || '',
      },
      controls: Array.from(
        document.querySelectorAll('#prototype-inline-preview-toolbar button'),
      ).map((button) => ({
        id: button.id,
        ariaLabel: button.getAttribute('aria-label') || '',
        disabled: button.disabled || button.getAttribute('aria-disabled') === 'true',
      })),
    };
  });
  snapshot.dialog.rect = roundedRect(snapshot.dialog.rect);
  snapshot.iframe.rect = roundedRect(snapshot.iframe.rect);
  snapshot.deviceFrame.rect = roundedRect(snapshot.deviceFrame.rect);
  evidence.checkpoints.push({ label, snapshot });
  return snapshot;
}

async function childSnapshot(frame, label) {
  const snapshot = await frame.evaluate(() => {
    const rect = (selector) => {
      const value = document.querySelector(selector)?.getBoundingClientRect?.();
      return value
        ? { x: value.x, y: value.y, width: value.width, height: value.height }
        : null;
    };
    const chrome = document.querySelector('#prototype-playback-chrome');
    return {
      href: location.href,
      bodyClasses: Array.from(document.body.classList),
      playbackActive: document.querySelector('.app')?.classList
        ?.contains('prototype-playback-active') || false,
      state: window.__viewerDebug?.getStateSnapshot?.() || null,
      stageRect: rect('#scene-stage'),
      viewportRect: rect('#viewport'),
      chrome: {
        frameId: chrome?.getAttribute('data-prototype-playback-frame-id') || '',
        fitTarget: chrome?.getAttribute('data-prototype-playback-fit-target') || '',
        camera: chrome?.getAttribute('data-prototype-playback-camera') || '',
        stageRect: chrome?.getAttribute('data-prototype-playback-stage-rect') || '',
        frameRect: chrome?.getAttribute('data-prototype-playback-frame-rect') || '',
        fitAttempt: chrome?.getAttribute('data-prototype-playback-fit-attempt') || '',
        genericFitCall: chrome?.getAttribute('data-prototype-playback-fit-call') || '',
        manualScrollContainerId: chrome
          ?.getAttribute('data-prototype-playback-manual-scroll-container-id') || '',
        manualScrollOffset: chrome
          ?.getAttribute('data-prototype-playback-manual-scroll-offset') || '',
        manualScrollRange: chrome
          ?.getAttribute('data-prototype-playback-manual-scroll-range') || '',
      },
      renderers: Array.from(document.querySelectorAll(
        '#scene-gpu-layer, #scene-gpu-overlay-layer',
      )).map((element) => ({
        id: element.id,
        runtime: element.getAttribute('data-engine-runtime') || '',
      })),
      documentCanvas: {
        width: document.querySelector('#scene-document-canvas')?.width || 0,
        height: document.querySelector('#scene-document-canvas')?.height || 0,
        layerHidden: document.querySelector('#scene-document-layer')?.hidden ?? true,
      },
    };
  });
  snapshot.stageRect = roundedRect(snapshot.stageRect);
  snapshot.viewportRect = roundedRect(snapshot.viewportRect);
  evidence.checkpoints.push({ label, snapshot });
  return snapshot;
}

async function childTruncatedTextAudit(frame) {
  return frame.evaluate(async () => {
    const titleId = '94:1503';
    const priceId = '94:1505';
    const title = window.__figmaViewerDebug?.nodeById?.get(titleId) || null;
    const price = window.__figmaViewerDebug?.nodeById?.get(priceId) || null;
    const gpu = window.__figmaViewerDebug?.getGpuSceneSnapshot?.() || {};
    const {
      visibleTruncatedDecodedLineEntries,
    } = await import('./viewer-app/text-truncation.js');
    const canvas = document.createElement('canvas');
    const context2d = canvas.getContext('2d');
    context2d.font = `${Number(title?.fontWeight) || 400} ${Number(title?.fontSize) || 14}px "${title?.fontFamily || 'Inter'}"`;
    const decodedLines = (title?.textLineSegments || []).map((line) => ({
      ...line,
      text: String(title?.text || '')
        .slice(line.startCharacter, line.endCharacter)
        .replace(/[\r\n]+$/g, ''),
      rawText: String(title?.text || '').slice(line.startCharacter, line.endCharacter),
    }));
    const presentation = visibleTruncatedDecodedLineEntries(title, decodedLines, {
      lineHeight: decodedLines[0]?.lineHeight,
      maxWidth: title?.width,
      measureText: (text) => context2d.measureText(String(text || '')).width,
    });
    const domOwners = Array.from(document.querySelectorAll(
      `[data-node-id="${CSS.escape(titleId)}"], [data-node-id="${CSS.escape(priceId)}"]`,
    )).map((element) => ({
      nodeId: element.getAttribute('data-node-id') || '',
      className: element.className?.baseVal ?? element.className ?? '',
    }));
    const gpuOwners = [
      ...(gpu.textGlyphs || []),
      ...(gpu.textQuads || []),
    ].filter((entry) => [titleId, priceId].includes(entry?.sourceNodeId));
    return {
      title: {
        id: title?.id || '',
        textTruncation: title?.textTruncation || '',
        textTruncationStartIndex: title?.textTruncationStartIndex,
        textTruncatedHeight: title?.textTruncatedHeight,
        height: title?.height,
        y: title?.y,
      },
      price: {
        id: price?.id || '',
        y: price?.y,
      },
      sourceLineBaselines: decodedLines.map((line) => line.baselineY),
      adjusted: presentation.adjusted,
      visibleLines: presentation.lines.map((line) => ({
        text: line.text,
        baselineY: line.baselineY,
      })),
      omittedLineWouldCrossPrice: (
        Number(title?.y) + Number(decodedLines[2]?.baselineY)
      ) > Number(price?.y),
      lastVisibleBaselineBeforePrice: (
        Number(title?.y) + Number(presentation.lines.at(-1)?.baselineY)
      ) < Number(price?.y),
      owners: {
        dom: domOwners,
        gpu: gpuOwners.map((entry) => ({
          sourceNodeId: entry.sourceNodeId,
          canvasLayer: entry.canvasLayer || '',
        })),
        documentCanvasVisible: document.querySelector('#scene-document-layer')?.hidden === false,
      },
    };
  });
}

try {
  const navigationStartedAt = Date.now();
  await page.goto(initialUrl, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await waitForViewer();
  await page.evaluate(async () => {
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(
        () => reject(new Error('service worker readiness timed out')),
        20_000,
      )),
    ]);
  });
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 120_000 });
    await waitForViewer();
  }
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
    timeout: 20_000,
  });

  const beforeOpen = await parentSnapshot('before-open');
  assert.equal(beforeOpen.serviceWorker.controlled, true);
  assert.match(
    beforeOpen.serviceWorker.scriptURL,
    /\/design\/offline-service-worker\.js$/,
  );
  const editorState = await page.evaluate(() => (
    window.__viewerDebug?.getStateSnapshot?.() || null
  ));
  assert.equal(editorState?.pageId, fixture.pageId);
  assert.equal(editorState?.selectedId, fixture.frameId);

  const prototypeTab = page.locator('[data-inspector-tab="prototype"]');
  await prototypeTab.click();
  await page.locator('.viewer-canvas-focus-target').focus();
  await page.keyboard.press('Shift+Space');

  await page.locator('#prototype-inline-preview:not([hidden])').waitFor({
    state: 'visible',
  });
  const openedAt = Date.now();
  const loading = await parentSnapshot('loading');
  assert.equal(loading.dialog.loadState, 'loading');
  assert.equal(loading.iframe.ariaBusy, 'true');
  assert.equal(loading.status.hidden, false);
  assert.equal(loading.dialog.deviceMode, 'preset');
  assert.equal(loading.deviceFrame.preset, fixture.devicePreset);
  assert.equal(loading.deviceFrame.hidden, false);
  assert.match(loading.deviceFrame.src, /frame-grey@3x\.png$/);

  await page.waitForFunction(
    () => (
      document.querySelector('#prototype-inline-preview')
        ?.getAttribute('data-prototype-preview-load-state') === 'ready'
    ),
    null,
    { timeout: 120_000 },
  );
  const readyAt = Date.now();
  const loaded = await parentSnapshot('loaded');
  assert.equal(loaded.dialog.loadState, 'ready');
  assert.equal(loaded.iframe.ariaBusy, 'false');
  assert.equal(loaded.status.hidden, true);
  assert.equal(loaded.dialog.role, 'dialog');
  assert.equal(loaded.dialog.ariaModal, 'false');
  assert.equal(loaded.iframe.title, 'Inline Preview');
  assert.match(loaded.iframe.childHref, /prototype-flow-session=94%3A1498/);
  assert.ok(loaded.iframe.rect.width > 250);
  assert.ok(loaded.iframe.rect.height > 550);
  assert.ok(Math.abs(
    (loaded.iframe.rect.width / loaded.iframe.rect.height)
    - (fixture.deviceWidth / fixture.deviceHeight),
  ) < 0.01);

  const previewFrame = page.frames().find((candidate) => (
    candidate.url().includes('prototype-flow-session=94%3A1498')
    && candidate.url().includes('prototype-flow-session-mode=preview')
  ));
  assert.ok(previewFrame, 'Inline Preview child frame must commit its navigation');
  await waitForViewer(previewFrame);
  await previewFrame.waitForFunction(
    () => document.querySelector('.app')?.classList.contains('prototype-playback-active'),
    null,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(500);
  const childLoaded = await childSnapshot(previewFrame, 'child-loaded');
  assert.equal(childLoaded.playbackActive, true);
  assert.ok(childLoaded.bodyClasses.includes('prototype-inline-preview-child'));
  assert.equal(childLoaded.chrome.frameId, fixture.frameId);
  assert.equal(
    childLoaded.chrome.fitTarget,
    `prototype:${fixture.pageId}:${fixture.frameId}:preview-device:${fixture.devicePreset}`,
  );
  const lastGenericFitCall = childLoaded.chrome.genericFitCall
    ? JSON.parse(childLoaded.chrome.genericFitCall)
    : null;
  assert.equal(lastGenericFitCall?.active, false);
  assert.equal(childLoaded.state?.pageId, fixture.pageId);
  assert.equal(childLoaded.state?.selectedId, fixture.frameId);
  const expectedScale = Math.min(
    childLoaded.stageRect.width / fixture.deviceWidth,
    childLoaded.stageRect.height / fixture.deviceHeight,
  );
  assert.ok(
    Math.abs(childLoaded.state.viewport.scale - expectedScale) < 0.002,
    `Preview camera ${childLoaded.state.viewport.scale} must fit the device aperture ${expectedScale}`,
  );
  assert.ok(childLoaded.documentCanvas.width > 0);
  assert.ok(childLoaded.documentCanvas.height > 0);
  assert.ok(childLoaded.renderers.every((renderer) => renderer.runtime === 'wasm'));
  const truncatedTextAudit = await childTruncatedTextAudit(previewFrame);
  evidence.checkpoints.push({
    label: 'child-truncated-text',
    snapshot: truncatedTextAudit,
  });
  assert.equal(truncatedTextAudit.title.textTruncation, 'ENDING');
  assert.deepEqual(truncatedTextAudit.sourceLineBaselines, [13.59, 30.59, 47.59]);
  assert.equal(truncatedTextAudit.adjusted, true);
  assert.equal(truncatedTextAudit.visibleLines.length, 2);
  assert.match(truncatedTextAudit.visibleLines[1].text, /…$/);
  assert.equal(truncatedTextAudit.omittedLineWouldCrossPrice, true);
  assert.equal(truncatedTextAudit.lastVisibleBaselineBeforePrice, true);
  assert.deepEqual(truncatedTextAudit.owners.dom, []);
  assert.deepEqual(truncatedTextAudit.owners.gpu, []);
  assert.equal(truncatedTextAudit.owners.documentCanvasVisible, true);

  const headerDragStart = await parentSnapshot('header-drag-start');
  await dragInlinePreviewToolbar(160, 100);
  const headerDragged = await parentSnapshot('header-dragged');
  assertRectDelta(
    headerDragged.dialog.rect,
    headerDragStart.dialog.rect,
    160,
    100,
    'empty Preview header must move by the exact pointer delta',
  );
  await page.screenshot({
    path: path.join(evidenceDir, 'local-after-fix-header-dragged.png'),
  });
  await dragInlinePreviewToolbar(-160, -100);
  const headerDragRestored = await parentSnapshot('header-drag-restored');
  assertRectDelta(
    headerDragRestored.dialog.rect,
    headerDragStart.dialog.rect,
    0,
    0,
    'inverse header drag must restore the starting position',
  );

  await page.screenshot({
    path: path.join(evidenceDir, 'local-after-fix-loaded.png'),
  });

  const iframeBox = await page.locator('#prototype-inline-preview-frame').boundingBox();
  assert.ok(iframeBox, 'Inline Preview iframe must have visible geometry');
  await page.mouse.move(
    iframeBox.x + (iframeBox.width / 2),
    iframeBox.y + (iframeBox.height / 2),
  );
  await page.mouse.wheel(0, 600);
  await previewFrame.waitForFunction(
    (frameId) => {
      const chrome = document.querySelector('#prototype-playback-chrome');
      const offset = String(
        chrome?.getAttribute('data-prototype-playback-manual-scroll-offset') || '',
      );
      return (
        chrome?.getAttribute('data-prototype-playback-manual-scroll-container-id') === frameId
        && /^0,-[1-9]/.test(offset)
      );
    },
    fixture.frameId,
    { timeout: 20_000 },
  );
  const childScrolled = await childSnapshot(previewFrame, 'child-scrolled');
  assert.equal(childScrolled.chrome.manualScrollContainerId, fixture.frameId);
  assert.match(childScrolled.chrome.manualScrollOffset, /^0,-[1-9]/);
  assert.match(
    childScrolled.chrome.manualScrollRange,
    /^-?\d+(?:\.\d+)?,-[1-9]/,
  );
  await page.screenshot({
    path: path.join(evidenceDir, 'local-after-fix-scrolled.png'),
  });

  const excludedControlDragStart = await parentSnapshot('close-drag-start');
  await dragFromBoxCenter(
    await page.locator('#prototype-inline-preview-close').boundingBox(),
    80,
    40,
  );
  const excludedControlDragged = await parentSnapshot('close-drag-attempted');
  assert.equal(excludedControlDragged.dialog.hidden, false);
  assertRectDelta(
    excludedControlDragged.dialog.rect,
    excludedControlDragStart.dialog.rect,
    0,
    0,
    'Close must remain excluded from the drag owner',
  );

  const restartDragStart = await parentSnapshot('restart-drag-start');
  await dragFromBoxCenter(
    await page.locator('#prototype-inline-preview-restart').boundingBox(),
    80,
    40,
  );
  const restartDragged = await parentSnapshot('restart-dragged');
  assertRectDelta(
    restartDragged.dialog.rect,
    restartDragStart.dialog.rect,
    80,
    40,
    'Restart must drag after pointer movement',
  );
  const childAfterRestartDrag = await childSnapshot(
    previewFrame,
    'child-after-restart-drag',
  );
  assert.equal(
    childAfterRestartDrag.chrome.manualScrollOffset,
    childScrolled.chrome.manualScrollOffset,
    'dragging Restart must suppress its click command',
  );
  await page.screenshot({
    path: path.join(evidenceDir, 'local-after-fix-restart-dragged.png'),
  });
  await dragInlinePreviewToolbar(-80, -40);
  const restartDragRestored = await parentSnapshot('restart-drag-restored');
  assertRectDelta(
    restartDragRestored.dialog.rect,
    restartDragStart.dialog.rect,
    0,
    0,
    'inverse drag after Restart must restore the modal position',
  );

  await page.locator('#prototype-inline-preview-restart').click();
  await previewFrame.waitForFunction(() => {
    const chrome = document.querySelector('#prototype-playback-chrome');
    return !chrome?.hasAttribute('data-prototype-playback-manual-scroll-offset');
  });
  const childRestarted = await childSnapshot(previewFrame, 'child-restarted');
  assert.equal(childRestarted.chrome.frameId, fixture.frameId);
  assert.equal(childRestarted.chrome.manualScrollOffset, '');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(750);
  const resized = await parentSnapshot('resized');
  assert.equal(resized.dialog.loadState, 'ready');
  assert.ok(resized.dialog.rect.width > loaded.dialog.rect.width);
  assert.ok(resized.dialog.rect.height > loaded.dialog.rect.height);
  assert.ok(resized.dialog.rect.x >= 0);
  assert.ok(resized.dialog.rect.y >= 0);
  assert.ok(resized.dialog.rect.x + resized.dialog.rect.width <= 1440.01);
  assert.ok(resized.dialog.rect.y + resized.dialog.rect.height <= 900.01);
  assert.ok(Math.abs(
    (resized.iframe.rect.width / resized.iframe.rect.height)
    - (fixture.deviceWidth / fixture.deviceHeight),
  ) < 0.01);
  await page.screenshot({
    path: path.join(evidenceDir, 'local-after-fix-resized.png'),
  });

  const childResized = await childSnapshot(previewFrame, 'child-resized');
  const expectedResizedScale = Math.min(
    childResized.stageRect.width / fixture.deviceWidth,
    childResized.stageRect.height / fixture.deviceHeight,
  );
  assert.ok(
    Math.abs(childResized.state.viewport.scale - expectedResizedScale) <= 0.005,
    JSON.stringify({
      scale: childResized.state.viewport.scale,
      expectedResizedScale,
      stageRect: childResized.stageRect,
    }),
  );
  const resizedGenericFitCall = childResized.chrome.genericFitCall
    ? JSON.parse(childResized.chrome.genericFitCall)
    : null;
  assert.equal(resizedGenericFitCall?.active, false);

  evidence.timing = {
    parentNavigationMs: openedAt - navigationStartedAt,
    previewReadyMs: readyAt - openedAt,
  };
  evidence.result = {
    serviceWorkerNavigationCommitted: true,
    loadedPaintReady: true,
    deviceApertureFit: true,
    overflowScroll: true,
    restartReset: true,
    resizeReflow: true,
    accessibilityContract: true,
    endingTruncationParity: true,
    headerDragLifecycle: true,
    controlDragExclusions: true,
  };
  assert.deepEqual(evidence.runtimeErrors, []);
  await fs.writeFile(
    path.join(evidenceDir, 'local-after-fix-evidence.json'),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  await context.close();
  await browser.close();
}
