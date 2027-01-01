#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const repoRoot = path.resolve(import.meta.dirname, '..');
const evidenceDir = path.resolve(
  process.env.FIGMIG_PROTOTYPE_EVIDENCE_DIR
    || path.join(
      repoRoot,
      'trash/figma-live-inspection/prototype-authoring-2026-07-28/handle-wire-e2e',
    ),
);
const manifestUrl = (
  'http://127.0.0.1:8123/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json'
);
const initialUrl = process.env.FIGMIG_PROTOTYPE_URL || (
  `http://127.0.0.1:8123/design/?manifest=${manifestUrl}`
  + '&cb=prototype-authoring-143'
  + '&audit=prototype-authoring'
  + '#page=32-1261&selection=1045-2262'
);

const fixture = {
  pageId: '32:1261',
  sourceNodeId: '1045:2262',
  originalDestinationId: '1045:2265',
  createDestinationId: '524:1753',
  reconnectDestinationId: '524:1790',
  sourceAnchor: { x: 3927.02, y: 240.18 },
  targets: {
    '524:1753': { x: 2160, y: 360 },
    '524:1790': { x: 640, y: 360 },
  },
  sceneOrigin: { x: -1024, y: -1024 },
  reconnectSourcePoint: { x: 3060, y: 460 },
  invalidTargetPoint: { x: -800, y: -800 },
};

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
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
});
await context.addInitScript(() => {
  // The E2E loads an already-local static manifest and does not call the
  // protected document API. Seed only the browser-shell gate in this
  // disposable context so auth-gate.js does not redirect to /login/.
  window.localStorage.setItem('figma.auth', JSON.stringify({
    access_token: 'prototype-authoring-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
});
const page = await context.newPage();
page.setDefaultTimeout(15_000);

const evidence = {
  initialUrl,
  fixture,
  checkpoints: [],
  consoleErrors: [],
};
page.on('console', (message) => {
  if (message.type() === 'error') {
    evidence.consoleErrors.push(message.text());
  }
});
page.on('pageerror', (error) => {
  evidence.consoleErrors.push(error.message);
});

async function waitForViewer() {
  await page.waitForFunction(
    () => document.body.classList.contains('viewer-ready'),
    null,
    { timeout: 120_000 },
  );
  await page.locator('#scene-stage-content #scene-root').waitFor({
    state: 'attached',
    timeout: 120_000,
  });
}

async function openPrototypeMode() {
  const tab = page.locator('[data-inspector-tab="prototype"]');
  assert.equal(await tab.count(), 1, 'Prototype inspector tab must be unique');
  await tab.click();
  await page.locator('[data-prototype-canvas-connections="true"]').waitFor({
    state: 'attached',
  });
  await page.keyboard.press('Shift+1');
  await page.waitForTimeout(250);
}

async function connectionSnapshot(label) {
  const snapshot = await page.evaluate(() => {
    const root = document.querySelector('#scene-root');
    const rootRect = root?.getBoundingClientRect?.();
    const connections = Array.from(document.querySelectorAll('.prototype-canvas-connection'))
      .map((connection) => {
        const wire = connection.querySelector('.prototype-canvas-connection-wire');
        const source = connection.querySelector('.prototype-canvas-connection-source');
        const arrow = connection.querySelector('.prototype-canvas-connection-arrow');
        return {
          sourceNodeId: connection.getAttribute('data-prototype-connection-source') || '',
          interactionId: connection.getAttribute('data-prototype-connection-interaction') || '',
          actionIndex: Number(connection.getAttribute('data-prototype-connection-action-index') || 0),
          destinationId: connection.getAttribute('data-prototype-connection-destination') || '',
          wirePath: wire?.getAttribute('d') || '',
          source: {
            x: Number(source?.getAttribute('cx')),
            y: Number(source?.getAttribute('cy')),
          },
          arrowPath: arrow?.getAttribute('d') || '',
        };
      });
    const createHandle = document.querySelector('[data-prototype-connection-create]');
    const overlay = document.querySelector('[data-prototype-canvas-connections="true"]');
    return {
      root: rootRect
        ? {
            left: rootRect.left,
            top: rootRect.top,
            width: rootRect.width,
            height: rootRect.height,
            sceneWidth: Number.parseFloat(root.style.width) || 0,
            sceneHeight: Number.parseFloat(root.style.height) || 0,
          }
        : null,
      connections,
      createHandleSourceId: createHandle?.getAttribute('data-prototype-connection-create') || '',
      overlay: overlay
        ? {
            width: Number(overlay.getAttribute('width')),
            height: Number(overlay.getAttribute('height')),
            color: getComputedStyle(overlay).color,
            zIndex: getComputedStyle(overlay).zIndex,
          }
        : null,
      interactionDialogVisible: !!document.querySelector('.prototype-interaction-editor'),
    };
  });
  evidence.checkpoints.push({ label, snapshot });
  return snapshot;
}

async function playbackSnapshot(label) {
  const snapshot = await page.evaluate(() => {
    const appRoot = document.querySelector('.app');
    const chrome = document.querySelector('#prototype-playback-chrome');
    const options = document.querySelector('#prototype-playback-options-menu');
    const advanced = document.querySelector('#prototype-playback-advanced-menu');
    const accessibility = document.querySelector('#prototype-playback-accessibility-dialog');
    return {
      active: appRoot?.classList.contains('prototype-playback-active') || false,
      chromeHidden: chrome?.hidden ?? true,
      frameId: chrome?.getAttribute('data-prototype-playback-frame-id') || '',
      frameIndex: Number(chrome?.getAttribute('data-prototype-playback-frame-index') || 0),
      frameCount: Number(chrome?.getAttribute('data-prototype-playback-frame-count') || 0),
      counter: document.querySelector('#prototype-playback-frame-counter')?.textContent?.trim() || '',
      canvasConnectionCount: document.querySelectorAll(
        '[data-prototype-canvas-connections="true"]',
      ).length,
      selectionFrameCount: document.querySelectorAll('#document-selection-frame').length,
      optionsOpen: options ? !options.hidden : false,
      advancedOpen: advanced ? !advanced.hidden : false,
      accessibilityOpen: accessibility ? !accessibility.hidden : false,
      clickSourceId: chrome?.getAttribute('data-prototype-playback-click-source-id') || '',
      clickHandled: chrome?.getAttribute('data-prototype-playback-click-handled') || '',
    };
  });
  evidence.checkpoints.push({ label, snapshot });
  return snapshot;
}

async function interactionEditorSnapshot(label) {
  const snapshot = await page.evaluate(() => {
    const editor = document.querySelector('.prototype-interaction-editor');
    const rect = editor?.getBoundingClientRect?.();
    const openMenu = editor?.querySelector('.prototype-interaction-option-menu');
    return {
      visible: !!editor,
      rect: rect
        ? {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          }
        : null,
      controls: Array.from(editor?.querySelectorAll(
        '[data-prototype-interaction-menu]',
      ) || []).map((control) => ({
        kind: control.getAttribute('data-prototype-interaction-menu') || '',
        label: control.getAttribute('aria-label') || '',
        expanded: control.getAttribute('aria-expanded') || '',
        text: control.textContent?.trim() || '',
      })),
      openMenu: openMenu
        ? {
            className: openMenu.getAttribute('class') || '',
            label: openMenu.getAttribute('aria-label') || '',
            options: Array.from(openMenu.querySelectorAll(
              '[data-prototype-interaction-option]',
            )).map((option) => ({
              kind: option.getAttribute('data-prototype-interaction-option') || '',
              value: option.getAttribute('data-prototype-interaction-value') || '',
              selected: option.getAttribute('aria-selected') || '',
              disabled: option.getAttribute('aria-disabled') || '',
              text: option.textContent?.trim() || '',
            })),
          }
        : null,
    };
  });
  evidence.checkpoints.push({ label, snapshot });
  return snapshot;
}

async function worldToClient(worldPoint) {
  return page.evaluate(({ worldPoint: point, sceneOrigin }) => {
    const root = document.querySelector('#scene-root');
    if (!root) return null;
    const rect = root.getBoundingClientRect();
    const sceneWidth = Number.parseFloat(root.style.width) || 1;
    const sceneHeight = Number.parseFloat(root.style.height) || 1;
    return {
      x: rect.left + ((point.x - sceneOrigin.x) * (rect.width / sceneWidth)),
      y: rect.top + ((point.y - sceneOrigin.y) * (rect.height / sceneHeight)),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  }, { worldPoint, sceneOrigin: fixture.sceneOrigin });
}

async function dragLocatorToWorld(locator, worldPoint, options = {}) {
  assert.equal(await locator.count(), 1, 'drag handle must be unique');
  const box = await locator.boundingBox();
  assert.ok(box, 'drag handle must have a painted box');
  const target = await worldToClient(worldPoint);
  assert.ok(target, 'world target must resolve into the current scene');
  assert.ok(
    target.x >= 0
      && target.y >= 0
      && target.x <= target.viewportWidth
      && target.y <= target.viewportHeight,
    `target must be visible: ${JSON.stringify(target)}`,
  );
  const start = { x: box.x + (box.width / 2), y: box.y + (box.height / 2) };
  if (options.auditHit === true) {
    const hitAudit = await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      return {
        point: { x, y },
        tag: hit?.tagName || '',
        className: hit?.getAttribute?.('class') || '',
        text: String(hit?.textContent || '').trim().slice(0, 80),
        endpoint: hit?.getAttribute?.('data-prototype-connection-endpoint') || '',
        sourceNodeId: hit?.getAttribute?.('data-prototype-connection-source') || '',
        destinationId: hit?.getAttribute?.('data-prototype-connection-destination') || '',
      };
    }, start);
    evidence.checkpoints.push({
      label: options.auditLabel || 'drag-hit-audit',
      snapshot: { ...hitAudit, locatorBox: box },
    });
  }
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(
    start.x + ((target.x - start.x) * 0.5),
    start.y + ((target.y - start.y) * 0.5),
    { steps: 3 },
  );
  await page.mouse.move(target.x, target.y, { steps: 5 });
  if (typeof options.beforeUp === 'function') {
    await options.beforeUp();
  }
  await page.mouse.up();
  await page.waitForTimeout(250);
}

async function screenshot(name) {
  const file = path.join(evidenceDir, name);
  await page.screenshot({ path: file });
  return file;
}

let reloadSequence = 0;

async function reloadWithSelection(nodeId) {
  const nextUrl = new URL(page.url());
  nextUrl.searchParams.set('e2eReload', String(++reloadSequence));
  nextUrl.hash = `page=${fixture.pageId.replace(':', '-')}&selection=${nodeId.replace(':', '-')}`;
  await page.goto(nextUrl.href, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await waitForViewer();
  await openPrototypeMode();
}

try {
  await page.goto(initialUrl, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await waitForViewer();
  await openPrototypeMode();

  const initial = await connectionSnapshot('initial-authored-wire');
  assert.ok(initial.overlay, 'Prototype overlay must be mounted');
  assert.equal(initial.overlay.zIndex, '3');
  assert.equal(initial.createHandleSourceId, fixture.sourceNodeId);
  assert.equal(initial.connections.length, 1);
  assert.equal(initial.connections[0].sourceNodeId, fixture.sourceNodeId);
  assert.equal(initial.connections[0].destinationId, fixture.originalDestinationId);
  // The DOM scene adds a 1024-world-unit safety gutter around this page.
  // Preserve the authored 167.02-unit horizontal edge after that translation.
  assert.equal(initial.connections[0].wirePath, 'M 4951.02 1264.18 L 4784 1264');
  await screenshot('01-initial-authored-wire.png');

  const initialWire = page.locator(
    `.prototype-canvas-connection-wire-hit[data-prototype-connection-destination="${fixture.originalDestinationId}"]`,
  );
  const initialWireBox = await initialWire.boundingBox();
  assert.ok(initialWireBox);
  const initialWirePoint = {
    x: initialWireBox.x + (initialWireBox.width / 2),
    y: initialWireBox.y + (initialWireBox.height / 2),
  };
  const initialWireHitAudit = await page.evaluate(({ x, y }) => {
    const hit = document.elementFromPoint(x, y);
    return {
      x,
      y,
      tag: hit?.tagName || '',
      className: hit?.getAttribute?.('class') || '',
      connectionSelect: hit?.getAttribute?.('data-prototype-connection-select') || '',
      sourceNodeId: hit?.getAttribute?.('data-prototype-connection-source') || '',
      interactionId: hit?.getAttribute?.('data-prototype-connection-interaction') || '',
      actionIndex: hit?.getAttribute?.('data-prototype-connection-action-index') || '',
      destinationId: hit?.getAttribute?.('data-prototype-connection-destination') || '',
    };
  }, initialWirePoint);
  evidence.checkpoints.push({
    label: 'interaction-editor-wire-hit-audit',
    snapshot: initialWireHitAudit,
  });
  await page.mouse.move(initialWirePoint.x, initialWirePoint.y);
  await page.mouse.down();
  await page.waitForTimeout(100);
  evidence.checkpoints.push({
    label: 'interaction-editor-after-pointerdown-audit',
    snapshot: {
      editorCount: await page.locator('.prototype-interaction-editor').count(),
      prototypeSelected: await page.locator('[data-inspector-tab="prototype"]')
        .getAttribute('aria-selected'),
    },
  });
  await page.mouse.up();
  await page.locator('.prototype-interaction-editor').waitFor({ state: 'visible' });
  const interactionEditor = await interactionEditorSnapshot('interaction-editor-opened');
  assert.equal(interactionEditor.visible, true);
  assert.equal(interactionEditor.rect?.width, 242);
  for (const kind of ['trigger', 'action', 'destination', 'transition', 'easing']) {
    const control = page.locator(`[data-prototype-interaction-menu="${kind}"]`);
    assert.equal(await control.count(), 1, `${kind} menu trigger must be unique`);
    await control.click();
    const menu = page.locator(`.prototype-interaction-option-menu--${kind}`);
    await menu.waitFor({ state: 'visible' });
    const menuSnapshot = await interactionEditorSnapshot(
      `interaction-editor-${kind}-menu-opened`,
    );
    assert.equal(menuSnapshot.openMenu?.label.length > 0, true);
    assert.equal((menuSnapshot.openMenu?.options.length || 0) > 1, true);
    assert.equal(
      menuSnapshot.controls.find((entry) => entry.kind === kind)?.expanded,
      'true',
    );
    if (kind === 'destination') {
      await screenshot('01b-interaction-destination-menu-opened.png');
    }
    await control.click();
    await menu.waitFor({ state: 'detached' });
  }
  await page.keyboard.press('Escape');
  await page.locator('.prototype-interaction-editor').waitFor({ state: 'detached' });
  assert.equal(
    await page.locator('[data-inspector-tab="prototype"]').evaluate((tab) => (
      tab.classList.contains('is-active')
    )),
    true,
  );

  const createHandle = page.locator(
    `[data-prototype-connection-create="${fixture.sourceNodeId}"]`,
  );
  await dragLocatorToWorld(createHandle, fixture.targets[fixture.createDestinationId]);
  const created = await connectionSnapshot('created-connection');
  assert.equal(created.connections.length, 2);
  assert.ok(created.connections.some(({ destinationId }) => (
    destinationId === fixture.createDestinationId
  )));
  assert.equal(created.interactionDialogVisible, true);
  await screenshot('02-created-connection.png');

  await reloadWithSelection(fixture.sourceNodeId);
  const createdReloaded = await connectionSnapshot('created-connection-reloaded');
  assert.equal(createdReloaded.connections.length, 2);
  assert.ok(createdReloaded.connections.some(({ destinationId }) => (
    destinationId === fixture.createDestinationId
  )));

  const destinationEndpoint = page.locator(
    `.prototype-canvas-connection-endpoint-hit[data-prototype-connection-destination="${fixture.createDestinationId}"]`,
  );
  await dragLocatorToWorld(
    destinationEndpoint,
    fixture.targets[fixture.reconnectDestinationId],
  );
  const reconnectedDestination = await connectionSnapshot('destination-reconnected');
  assert.ok(reconnectedDestination.connections.some(({ destinationId }) => (
    destinationId === fixture.reconnectDestinationId
  )));
  assert.ok(!reconnectedDestination.connections.some(({ destinationId }) => (
    destinationId === fixture.createDestinationId
  )));
  await screenshot('03-destination-reconnected.png');
  await page.keyboard.press('Escape');
  await page.locator('.prototype-interaction-editor').waitFor({ state: 'detached' });

  const sourceEndpoint = page.locator(
    `.prototype-canvas-connection-source[data-prototype-connection-destination="${fixture.reconnectDestinationId}"]`,
  );
  // Use an empty, unlocked point inside the Pause top-level frame so source
  // reconnection proves a frame/layer owner rather than a locked child.
  await dragLocatorToWorld(sourceEndpoint, fixture.reconnectSourcePoint, {
    auditHit: true,
    auditLabel: 'source-reconnect-hit-audit',
    beforeUp: async () => {
      const dragAudit = await page.locator('[data-prototype-canvas-connections="true"]')
        .evaluate((overlay) => ({
          mode: overlay.getAttribute('data-prototype-connection-drag-mode') || '',
          targetNodeId: overlay.getAttribute('data-prototype-connection-drag-target') || '',
          candidateSourceNodeId: overlay.getAttribute('data-prototype-connection-drag-source-candidate') || '',
          probedNodeId: overlay.getAttribute('data-prototype-connection-drag-probed-node') || '',
          moved: overlay.getAttribute('data-prototype-connection-drag-moved') || '',
          beginResult: overlay.getAttribute('data-prototype-connection-begin-result') || '',
          beginSourceNodeId: overlay.getAttribute('data-prototype-connection-begin-source') || '',
          beginInteractionId: overlay.getAttribute('data-prototype-connection-begin-interaction') || '',
        }));
      evidence.checkpoints.push({ label: 'source-reconnect-drag-audit', snapshot: dragAudit });
    },
  });
  const sourceReconnected = await connectionSnapshot('source-reconnected');
  const movedConnection = sourceReconnected.connections.find(({ destinationId }) => (
    destinationId === fixture.reconnectDestinationId
  ));
  assert.ok(movedConnection, 'source-reconnected wire must still target the retained destination');
  assert.notEqual(movedConnection.sourceNodeId, fixture.sourceNodeId);
  const movedSourceNodeId = movedConnection.sourceNodeId;
  await screenshot('04-source-reconnected.png');

  await reloadWithSelection(movedSourceNodeId);
  const sourceReloaded = await connectionSnapshot('source-reconnected-reloaded');
  assert.ok(sourceReloaded.connections.some(({ destinationId }) => (
    destinationId === fixture.reconnectDestinationId
  )));

  const beforeCancel = sourceReloaded.connections.length;
  const cancelHandle = page.locator(
    `[data-prototype-connection-create="${movedSourceNodeId}"]`,
  );
  assert.equal(await cancelHandle.count(), 1);

  let invalidTargetAudit = null;
  await dragLocatorToWorld(cancelHandle, fixture.invalidTargetPoint, {
    beforeUp: async () => {
      invalidTargetAudit = await page.locator('[data-prototype-canvas-connections="true"]')
        .evaluate((overlay) => ({
          mode: overlay.getAttribute('data-prototype-connection-drag-mode') || '',
          targetNodeId: overlay.getAttribute('data-prototype-connection-drag-target') || '',
          moved: overlay.getAttribute('data-prototype-connection-drag-moved') || '',
          draftPath: overlay.querySelector('.prototype-canvas-connection-wire--draft')
            ?.getAttribute('d') || '',
          targetHighlightCount: overlay.querySelectorAll(
            '.prototype-canvas-connection-target',
          ).length,
        }));
    },
  });
  assert.equal(invalidTargetAudit?.mode, 'create');
  assert.equal(invalidTargetAudit?.targetNodeId, '');
  assert.equal(invalidTargetAudit?.moved, 'true');
  assert.ok(invalidTargetAudit?.draftPath);
  assert.equal(invalidTargetAudit?.targetHighlightCount, 0);
  evidence.checkpoints.push({
    label: 'invalid-target-rejected-drag-audit',
    snapshot: invalidTargetAudit,
  });
  const invalidTargetRejected = await connectionSnapshot('invalid-target-rejected');
  assert.equal(invalidTargetRejected.connections.length, beforeCancel);
  assert.equal(invalidTargetRejected.interactionDialogVisible, false);

  const cancelBox = await cancelHandle.boundingBox();
  assert.ok(cancelBox);
  await page.mouse.move(
    cancelBox.x + (cancelBox.width / 2),
    cancelBox.y + (cancelBox.height / 2),
  );
  await page.mouse.down();
  await page.mouse.move(cancelBox.x + 60, cancelBox.y + 60, { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(150);
  const cancelled = await connectionSnapshot('create-cancelled');
  assert.equal(cancelled.connections.length, beforeCancel);

  const pointerCancelBox = await cancelHandle.boundingBox();
  assert.ok(pointerCancelBox);
  const pointerCancelPoint = {
    x: pointerCancelBox.x + (pointerCancelBox.width / 2),
    y: pointerCancelBox.y + (pointerCancelBox.height / 2),
  };
  await page.mouse.move(pointerCancelPoint.x, pointerCancelPoint.y);
  await page.mouse.down();
  await page.mouse.move(pointerCancelPoint.x + 48, pointerCancelPoint.y + 48, { steps: 4 });
  const pointerCancelBefore = await page.locator('[data-prototype-canvas-connections="true"]')
    .getAttribute('data-prototype-connection-drag-mode');
  assert.equal(pointerCancelBefore, 'create');
  await page.evaluate(({ x, y }) => {
    document.dispatchEvent(new PointerEvent('pointercancel', {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 0,
      clientX: x,
      clientY: y,
    }));
  }, pointerCancelPoint);
  await page.mouse.up();
  await page.waitForTimeout(150);
  const pointerCancelled = await connectionSnapshot('create-pointercancelled');
  assert.equal(pointerCancelled.connections.length, beforeCancel);
  assert.equal(
    await page.locator('#viewport').evaluate((viewport) => (
      viewport.classList.contains('is-prototype-connection-dragging')
    )),
    false,
  );

  const movedWire = page.locator(
    `.prototype-canvas-connection-wire-hit[data-prototype-connection-destination="${fixture.reconnectDestinationId}"]`,
  );
  assert.equal(await movedWire.count(), 1);
  await movedWire.click();
  await page.keyboard.press('Delete');
  await page.waitForTimeout(250);
  const deleted = await connectionSnapshot('connection-deleted');
  assert.ok(!deleted.connections.some(({ destinationId }) => (
    destinationId === fixture.reconnectDestinationId
  )));
  await screenshot('05-connection-deleted.png');

  await page.keyboard.press('Meta+z');
  await page.waitForTimeout(250);
  const deletionUndone = await connectionSnapshot('connection-deletion-undone');
  assert.ok(deletionUndone.connections.some(({ destinationId }) => (
    destinationId === fixture.reconnectDestinationId
  )));
  await screenshot('06-connection-deletion-undone.png');

  await page.keyboard.press('Meta+Shift+z');
  await page.waitForTimeout(250);
  const deletionRedone = await connectionSnapshot('connection-deletion-redone');
  assert.ok(!deletionRedone.connections.some(({ destinationId }) => (
    destinationId === fixture.reconnectDestinationId
  )));
  await screenshot('07-connection-deletion-redone.png');

  await reloadWithSelection(movedSourceNodeId);
  const deletedReloaded = await connectionSnapshot('connection-deleted-reloaded');
  assert.ok(!deletedReloaded.connections.some(({ destinationId }) => (
    destinationId === fixture.reconnectDestinationId
  )));

  await reloadWithSelection(fixture.sourceNodeId);
  await page.locator('#inspector-present-primary').click();
  await page.locator('.app.prototype-playback-active').waitFor({ state: 'attached' });
  await page.waitForTimeout(400);
  const playbackStarted = await playbackSnapshot('playback-started');
  assert.equal(playbackStarted.active, true);
  assert.equal(playbackStarted.chromeHidden, false);
  assert.ok(playbackStarted.frameId);
  assert.ok(playbackStarted.frameCount > 0);
  assert.equal(playbackStarted.canvasConnectionCount, 0);
  assert.equal(playbackStarted.selectionFrameCount, 0);
  await screenshot('08-playback-started.png');

  await page.mouse.move(960, 40);
  await page.locator('#prototype-playback-options').click();
  const playbackOptions = await playbackSnapshot('playback-options-opened');
  assert.equal(playbackOptions.optionsOpen, true);
  await page.locator('[data-prototype-playback-options-action="advanced"]').click();
  const playbackAdvanced = await playbackSnapshot('playback-advanced-opened');
  assert.equal(playbackAdvanced.optionsOpen, true);
  assert.equal(playbackAdvanced.advancedOpen, true);
  await page.locator('[data-prototype-playback-advanced-option="accessibility"]').click();
  const playbackAccessibility = await playbackSnapshot('playback-accessibility-opened');
  assert.equal(playbackAccessibility.accessibilityOpen, true);
  await screenshot('09-playback-accessibility-opened.png');
  await page.keyboard.press('Escape');
  await page.locator('#prototype-playback-accessibility-dialog').waitFor({ state: 'hidden' });
  const playbackAccessibilityClosed = await playbackSnapshot(
    'playback-accessibility-escape-closed',
  );
  assert.equal(playbackAccessibilityClosed.active, true);
  assert.equal(playbackAccessibilityClosed.accessibilityOpen, false);

  const playbackSourcePoint = await worldToClient({
    x: fixture.sourceAnchor.x + (578.97 / 2),
    y: fixture.sourceAnchor.y,
  });
  assert.ok(playbackSourcePoint);
  await page.mouse.click(playbackSourcePoint.x, playbackSourcePoint.y);
  await page.waitForTimeout(500);
  const playbackNavigated = await playbackSnapshot('playback-interaction-navigated');
  assert.equal(playbackNavigated.clickSourceId, fixture.sourceNodeId);
  assert.equal(playbackNavigated.clickHandled, 'true');
  assert.equal(playbackNavigated.frameId, fixture.originalDestinationId);
  await screenshot('10-playback-interaction-navigated.png');

  await page.mouse.move(24, 24);
  await page.locator('#prototype-playback-exit').click();
  await page.locator('.app.prototype-playback-active').waitFor({ state: 'detached' });
  await page.waitForTimeout(250);
  const playbackExited = await connectionSnapshot('playback-exited-to-authoring');
  assert.equal(playbackExited.createHandleSourceId, fixture.sourceNodeId);
  assert.ok(playbackExited.connections.some(({ destinationId }) => (
    destinationId === fixture.originalDestinationId
  )));
  await screenshot('11-playback-exited-to-authoring.png');

  evidence.result = 'passed';
  evidence.movedSourceNodeId = movedSourceNodeId;
} catch (error) {
  evidence.result = 'failed';
  evidence.error = error?.stack || String(error);
  try {
    await screenshot('failure.png');
  } catch {
    // The page may have closed before failure evidence was available.
  }
  throw error;
} finally {
  await fs.writeFile(
    path.join(evidenceDir, 'result.json'),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  await context.close();
  await browser.close();
}

console.log(JSON.stringify({
  ok: true,
  evidenceDir,
  checkpoints: evidence.checkpoints.map(({ label }) => label),
  movedSourceNodeId: evidence.movedSourceNodeId,
}, null, 2));
