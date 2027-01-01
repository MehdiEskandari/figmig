import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  prototypeConnectionAnchors,
  prototypeConnectionArrowPathData,
  prototypeConnectionPathData,
} from './prototype-connection-geometry.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

const sourceNode = { id: '1045:2262', x: 3927.02, y: 67.72, width: 578.97, height: 344.92 };
const alternateDestination = { id: '524:1790', x: 0, y: 0, width: 1280, height: 720 };

test('alternate Videos destination preserves deterministic facing-edge geometry', () => {
  const geometry = prototypeConnectionAnchors(sourceNode, alternateDestination);
  assert.equal(
    prototypeConnectionPathData(geometry),
    'M 3927.02 240.18 C 3807.02 240.18 1400 360 1280 360',
  );
  assert.equal(
    prototypeConnectionArrowPathData(geometry.target, 8),
    'M 1288 364.96 L 1280 360 L 1288 355.04',
  );
});

test('destination reconnect is exposed only by the selected retained connection', () => {
  const markupSource = sourceBetween(
    'function prototypeCanvasConnectionOverlayMarkup(sceneBounds)',
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
  );
  assert.match(markupSource, /const selected = !!\(/);
  assert.match(markupSource, /\$\{selected \? `[\s\S]*?data-prototype-connection-endpoint="destination"/);
  assert.match(markupSource, /aria-label="Drag to reconnect destination"/);
});

test('destination reconnect commits through the existing action mutation and keeps action index', () => {
  const lifecycleSource = sourceBetween(
    'function finishPrototypeCanvasConnectionDrag(event, options = {})',
    'function deleteSelectedPrototypeCanvasConnection()',
  );
  assert.match(lifecycleSource, /drag\.mode === 'reconnect-destination'/);
  assert.match(lifecycleSource, /setPrototypeInteractionDestination\([\s\S]*?drag\.actionIndex/);
  assert.match(lifecycleSource, /selectPrototypeCanvasConnection\([\s\S]*?drag\.actionIndex/);
});
