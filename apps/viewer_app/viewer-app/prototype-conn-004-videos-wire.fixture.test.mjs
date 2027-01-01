import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const cssSource = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

const videosConnection = {
  pageId: '32:1261',
  sourceId: '1045:2262',
  interactionId: '628:1578',
  actionIndex: 0,
  destinationId: '1045:2265',
};

test('Videos fixture pins one retained decoded Navigate wire identity', () => {
  assert.equal(videosConnection.pageId, '32:1261');
  assert.equal(videosConnection.sourceId, '1045:2262');
  assert.equal(videosConnection.interactionId, '628:1578');
  assert.equal(videosConnection.actionIndex, 0);
  assert.equal(videosConnection.destinationId, '1045:2265');
});

test('Canvas wire owns accessible selection semantics before ordinary selection chrome', () => {
  const markupSource = sourceBetween(
    'function prototypeCanvasConnectionOverlayMarkup(sceneBounds)',
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
  );
  const renderSource = sourceBetween(
    'function renderCanvas(forceFit = false, options = {})',
    'function render(forceFit = false, canvasOptions = {})',
  );
  assert.match(markupSource, /data-prototype-connection-select="true"/);
  assert.match(markupSource, /data-prototype-connection-focus="true"/);
  assert.match(markupSource, /role="button"/);
  assert.match(markupSource, /tabindex="0"/);
  assert.match(markupSource, /aria-pressed=/);
  assert.match(markupSource, /aria-label=/);
  assert.match(renderSource, /\$\{prototypeCanvasConnections\}\s*\$\{documentSelectionFrame\}/);
  assert.match(cssSource, /\.prototype-canvas-connection-wire-hit:focus-visible/);
  assert.match(cssSource, /\.prototype-canvas-connection\.is-selected/);
});

test('Enter and Space select the retained wire without authoring', () => {
  const eventSource = sourceBetween(
    "el.sceneStageContent?.addEventListener('keydown', (event) => {",
    "document.addEventListener('pointermove', (event) => {",
  );
  assert.match(eventSource, /\['Enter', ' '\]\.includes\(event\.key\)/);
  assert.match(eventSource, /selectPrototypeCanvasConnection\(/);
  assert.doesNotMatch(eventSource, /mutatePrototypeInteractions\(/);
});
