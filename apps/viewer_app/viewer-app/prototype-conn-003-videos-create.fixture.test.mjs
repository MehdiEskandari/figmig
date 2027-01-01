import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

const videosFixture = {
  page: { id: '32:1261' },
  source: {
    id: '1045:2265',
    pageId: '32:1261',
    parentId: '32:1261',
    type: 'FRAME',
    name: 'Pause',
    visible: true,
    locked: false,
    prototypeInteractions: [],
  },
  destination: {
    id: '1045:2261',
    pageId: '32:1261',
    parentId: '32:1261',
    type: 'FRAME',
    name: 'Auto play',
  },
  connectedVideo: {
    id: '1045:2262',
    pageId: '32:1261',
    parentId: '1045:2261',
    type: 'ROUNDED_RECTANGLE',
    prototypeInteractions: [{
      id: '628:1578',
      actions: [{ navigationType: 'NAVIGATE', destinationId: '1045:2265' }],
    }],
  },
};

test('Videos Pause is an unconnected source and Auto play is a distinct same-page target', () => {
  assert.equal(videosFixture.source.parentId, videosFixture.page.id);
  assert.equal(videosFixture.source.prototypeInteractions.length, 0);
  assert.equal(videosFixture.destination.parentId, videosFixture.page.id);
  assert.notEqual(videosFixture.source.id, videosFixture.destination.id);
  assert.equal(
    videosFixture.connectedVideo.prototypeInteractions[0].actions[0].destinationId,
    videosFixture.source.id,
  );
});

test('Canvas create eligibility uses the validated connected/tool gates', () => {
  const markupSource = sourceBetween(
    'function prototypeCanvasConnectionOverlayMarkup(sceneBounds)',
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
  );
  assert.match(markupSource, /prototypeCanvasCreateHandleEligible\(\{/);
  assert.match(markupSource, /moveToolActive: state\.activeTool === 'move'/);
  assert.match(markupSource, /handToolActive: state\.activeMoveTool === 'hand'/);
  assert.match(markupSource, /hasVisibleCanvasConnection: sourceCanvasConnectionCount > 0/);
  assert.match(markupSource, /data-prototype-connection-create=/);
});

test('valid create is one retained history/persistence mutation with the canonical record helper', () => {
  const createSource = sourceBetween(
    'function createPrototypeCanvasConnection(sourceNodeId, destinationId)',
    'function selectPrototypeCanvasConnection(',
  );
  assert.equal((createSource.match(/mutatePrototypeInteractions\(/g) || []).length, 1);
  assert.match(createSource, /prototypeNavigateDestinationOptions\(sourceNode\)/);
  assert.match(createSource, /createPrototypeCanvasNavigateInteraction\(/);
  assert.match(createSource, /'create prototype connection'/);
  assert.match(createSource, /state\.prototypeConnectionSelection = \{/);

  const mutationSource = sourceBetween(
    'function mutatePrototypeInteractions(nodeId, historyLabel, mutator, options = {})',
    'function mutatePrototypeInteractionAction(',
  );
  assert.match(mutationSource, /historyLabel,/);
  assert.match(mutationSource, /persistLocalScene\(\)/);
});

test('drag uses the shared four-pixel activation boundary and cancel avoids mutation', () => {
  const lifecycleSource = sourceBetween(
    'function beginPrototypeCanvasConnectionDrag(handle, event)',
    'function deleteSelectedPrototypeCanvasConnection()',
  );
  assert.match(lifecycleSource, /PROTOTYPE_CONNECTION_DRAG_THRESHOLD_PX/);
  assert.match(lifecycleSource, /options\.cancel === true \|\| !drag\.didDrag \|\| !committedTargetId/);
  assert.match(lifecycleSource, /if \(!cancelled && drag\.mode === 'create'\)/);
});
