import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('iOS fixture locks a real nested selection for camera-only Hand pan', () => {
  const page = manifest.pages.find((entry) => entry.id === '0:1');
  const frame = manifest.nodes.find((node) => node.id === '1:20243');
  const nested = manifest.nodes.find((node) => node.id === '1:20245');

  assert.equal(page?.name, 'Page 1');
  assert.equal(frame?.name, 'Frame 188');
  assert.equal(frame?.pageId, page.id);
  assert.equal(nested?.parentId, frame.id);
});

test('Space, persistent Hand, and middle pointer share one mutation-free pan owner', () => {
  const panOwner = sourceBetween(
    'function startViewportPan(event)',
    'function startMoveMarquee(event)',
  );
  const viewportPointer = sourceBetween(
    "el.viewport.addEventListener('pointerdown', (event) => {",
    "el.viewport.addEventListener('click', (event) => {",
  );
  const viewportMove = sourceBetween(
    "el.viewport.addEventListener('pointermove', (event) => {",
    'function endDrag(event)',
  );

  assert.match(panOwner, /pointerId: event\.pointerId/);
  assert.match(panOwner, /panX: state\.viewport\.panX/);
  assert.match(panOwner, /panY: state\.viewport\.panY/);
  assert.match(panOwner, /state\.spacePanActive/);
  assert.match(panOwner, /state\.activeMoveTool === 'hand'/);
  assert.match(panOwner, /event\.button === 1/);
  assert.match(viewportPointer, /canPanViewportWithEvent\(event\)[\s\S]*startViewportPan\(event\)/);
  assert.match(viewportMove, /state\.viewport\.panX = state\.dragging\.panX \+ \(event\.clientX - state\.dragging\.x\)/);
  assert.match(viewportMove, /state\.viewport\.panY = state\.dragging\.panY \+ \(event\.clientY - state\.dragging\.y\)/);
  assert.match(viewportMove, /interactivePan: true/);
  assert.doesNotMatch(panOwner + viewportPointer + viewportMove, /pushLocalHistorySnapshot|persistLocalScene|syncNodeRecord|writeSharedRecord/);
});

test('temporary Hand release and focus-loss cancel cannot strand cursor or pointer capture', () => {
  const cancelOwner = sourceBetween(
    'function cancelViewportPanForFocusLoss()',
    'function canPanViewportWithEvent(event)',
  );
  const keyupHandler = sourceBetween(
    "document.addEventListener('keyup', (event) => {",
    "el.viewport.addEventListener('wheel', (event) => {",
  );

  assert.match(cancelOwner, /releasePointerCaptureSafe\(el\.viewport, drag\.pointerId\)/);
  assert.match(cancelOwner, /state\.dragging = null/);
  assert.match(cancelOwner, /classList\.remove\('is-dragging'\)/);
  assert.match(cancelOwner, /state\.spacePanActive = false/);
  assert.match(cancelOwner, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(
    viewerSource,
    /window\.addEventListener\('blur', \(\) => \{[\s\S]*?cancelViewportPanForFocusLoss\(\)/,
  );
  assert.ok(
    keyupHandler.indexOf("event.code === 'Space' && state.spacePanActive")
      < keyupHandler.indexOf('viewerShortcutEditableTarget(event.target)'),
    'Space keyup must release the held Hand owner before editable/modal focus gates',
  );
  assert.doesNotMatch(cancelOwner + keyupHandler, /pushLocalHistorySnapshot|persistLocalScene|syncNodeRecord|writeSharedRecord/);
});
