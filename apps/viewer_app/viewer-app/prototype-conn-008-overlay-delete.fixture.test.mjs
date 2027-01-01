import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  prototypeInteractionsAfterConnectionDelete,
} from './prototype-connection-authoring.js';
import {
  prototypeConnectionActionPaintsOnCanvas,
} from './prototype-connection-geometry.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixtureNodes = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest-nodes/00000.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function fixtureNode(nodeId) {
  const node = fixtureNodes.find((candidate) => candidate.id === nodeId) || null;
  assert.ok(node, `missing fixture node ${nodeId}`);
  return node;
}

test('Community overlay wire 94:1456 -> 94:1750 is a selectable Canvas connection', () => {
  const source = fixtureNode('94:1456');
  const destination = fixtureNode('94:1750');
  const interaction = source.prototypeInteractions.find(
    (candidate) => candidate.id === '82:1505',
  );
  const action = interaction?.actions?.[0] || null;

  assert.equal(source.type, 'INSTANCE');
  assert.equal(source.pageId, '94:1407');
  assert.equal(destination.type, 'FRAME');
  assert.equal(destination.pageId, source.pageId);
  assert.equal(interaction?.event?.interactionType, 'ON_CLICK');
  assert.equal(action?.navigationType, 'OVERLAY');
  assert.equal(action?.connectionType, 'INTERNAL_NODE');
  assert.equal(action?.destinationId, destination.id);
  assert.deepEqual(action?.overlayRelativePosition, {
    x: -15.999893,
    y: -145.999954,
  });
  assert.equal(prototypeConnectionActionPaintsOnCanvas(source, action), true);

  const canvasEntriesSource = sourceBetween(
    'function prototypeCanvasConnectionActions(node)',
    'function prototypeCanvasConnectionSourceNodes(rootNode)',
  );
  assert.match(canvasEntriesSource, /PROTOTYPE_CANVAS_CONNECTION_ACTION_TYPES\.has\(navigationType\)/);
  assert.match(canvasEntriesSource, /interactionId: String\(interaction\?\.id \|\| ''\)/);
  assert.match(canvasEntriesSource, /actionIndex,/);

  const canvasMarkupSource = sourceBetween(
    'function prototypeCanvasConnectionOverlayMarkup(sceneBounds)',
    'function renderComponentSetCanvasAddVariantMarkup(sceneBounds)',
  );
  assert.match(canvasMarkupSource, /data-prototype-connection-select="true"/);
  assert.match(canvasMarkupSource, /data-prototype-connection-source=/);
  assert.match(canvasMarkupSource, /data-prototype-connection-interaction=/);
  assert.match(canvasMarkupSource, /data-prototype-connection-action-index=/);
});

test('deleting the selected overlay wire removes only 82:1505 and preserves instance-state actions', () => {
  const source = fixtureNode('94:1456');
  const before = structuredClone(source.prototypeInteractions);
  const next = prototypeInteractionsAfterConnectionDelete(before, '82:1505', 0);

  assert.deepEqual(
    before.map((interaction) => interaction.id),
    ['82:1496', '82:1498', '82:1505'],
  );
  assert.deepEqual(
    next.map((interaction) => interaction.id),
    ['82:1496', '82:1498'],
  );
  assert.deepEqual(
    next.map((interaction) => interaction.actions[0].navigationType),
    ['SWAP_STATE', 'SWAP_STATE'],
  );
  assert.equal(
    next.some((interaction) => interaction.actions.some(
      (action) => action.destinationId === '94:1750',
    )),
    false,
  );
  assert.deepEqual(source.prototypeInteractions, before);
});

test('overlay wire Delete/Backspace uses the shared history, persistence, and reconciliation lifecycle', () => {
  const deleteSource = sourceBetween(
    'function deleteSelectedPrototypeCanvasConnection()',
    'function setPrototypeInlinePreviewNavigationEnabled(button, enabled)',
  );
  assert.match(deleteSource, /prototypeInteractionsAfterConnectionDelete\(/);
  assert.match(deleteSource, /'delete prototype connection'/);
  assert.equal((deleteSource.match(/mutatePrototypeInteractions\(/g) || []).length, 1);
  assert.match(deleteSource, /state\.prototypeConnectionSelection = null/);
  assert.match(deleteSource, /focusCanvasApplicationTarget\(\)/);

  const mutateSource = sourceBetween(
    'function mutatePrototypeInteractions(nodeId, historyLabel, mutator, options = {})',
    'function mutatePrototypeInteractionAction(',
  );
  assert.match(mutateSource, /prototypeInteractionMutationTargets\(node\.id, sourceInteractionId\)/);
  assert.match(mutateSource, /updateNodeById\(targetNode\.id,/);
  assert.match(mutateSource, /historyLabel,/);
  assert.match(mutateSource, /persistLocalScene\(\)/);
  assert.match(mutateSource, /renderInspector\(\)/);
  assert.match(mutateSource, /renderDesignFlyouts\(\)/);

  const keyboardSource = sourceBetween(
    "document.addEventListener('keydown', (event) => {",
    "el.sceneStageContent?.addEventListener('mousedown', (event) => {",
  );
  assert.match(keyboardSource, /event\.key === 'Delete' \|\| event\.key === 'Backspace'/);
  assert.match(keyboardSource, /deleteSelectedPrototypeCanvasConnection\(\)/);

  assert.match(viewerSource, /reconcilePrototypeInteractionStateAfterHistoryRestore\(\)/);
  assert.match(
    viewerSource,
    /rt\.nodes\.observeDeep\([\s\S]*?reconcilePrototypeInteractionStateAfterHistoryRestore\(\);[\s\S]*?renderCanvas\(false,/,
  );
});
