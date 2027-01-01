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

const alternateSource = { id: '524:1790', x: 0, y: 0, width: 1280, height: 720 };
const destination = { id: '1045:2265', x: 3040, y: 0, width: 720, height: 480 };

test('alternate Videos source retains deterministic destination geometry', () => {
  const geometry = prototypeConnectionAnchors(alternateSource, destination);
  assert.equal(
    prototypeConnectionPathData(geometry),
    'M 1280 360 C 1400 360 2920 240 3040 240',
  );
  assert.equal(
    prototypeConnectionArrowPathData(geometry.target, 8),
    'M 3032 235.04 L 3040 240 L 3032 244.96',
  );
});

test('source reconnect handle is selected-only and distinct from destination reconnect', () => {
  const markupSource = sourceBetween(
    'function prototypeCanvasConnectionOverlayMarkup(sceneBounds)',
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
  );
  assert.match(markupSource, /data-prototype-connection-endpoint="source"/);
  assert.match(markupSource, /data-prototype-connection-endpoint="destination"/);
  assert.match(markupSource, /aria-label="Drag to reconnect source"/);
  assert.notEqual(
    markupSource.indexOf('data-prototype-connection-endpoint="source"'),
    markupSource.indexOf('data-prototype-connection-endpoint="destination"'),
  );
});

test('source reconnect rejects identity collision and transfers the exact interaction/action selection', () => {
  const candidateSource = sourceBetween(
    'function prototypeCanvasConnectionSourceForPoint(interaction, worldX, worldY)',
    'function prototypeCanvasConnectionAction(sourceNode, interactionId, actionIndex)',
  );
  assert.match(candidateSource, /prototypeInteractionById\(hitNode, interaction\.id\)/);

  const transferSource = sourceBetween(
    'function movePrototypeInteractionSource(',
    'function beginPrototypeCanvasConnectionDrag(handle, event)',
  );
  assert.match(transferSource, /prototypeConnectionTransferredInteractionLists\(/);
  assert.doesNotMatch(transferSource, /nextInteractionId = `local-interaction-/);
  assert.match(transferSource, /actionIndex: normalizedActionIndex/);
  assert.match(transferSource, /pushDocumentNodeChangesHistorySnapshot\('reconnect prototype source'/);
  assert.match(transferSource, /applyMixedAutoLayoutEntries\(\[/);
  assert.match(transferSource, /persistLocalScene\(\)/);
});

test('source reconnect finish forwards the selected action index', () => {
  const lifecycleSource = sourceBetween(
    'function finishPrototypeCanvasConnectionDrag(event, options = {})',
    'function deleteSelectedPrototypeCanvasConnection()',
  );
  assert.match(
    lifecycleSource,
    /movePrototypeInteractionSource\([\s\S]*?drag\.interactionId,[\s\S]*?drag\.actionIndex/,
  );
});
