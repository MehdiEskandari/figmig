'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  MAX_REMOTE_SELECTION_NODES,
  normalizeRemoteSelection,
  normalizeSelectionColor,
  projectRemoteSelectionNode,
  resolveRemoteSelectionNode,
} = require('./remote-selection-overlay.js');

test('remote selection payloads are bounded, normalized, and de-duplicated', () => {
  const selection = normalizeRemoteSelection({
    pageId: 'page-1',
    primaryId: 'b',
    nodes: [
      { id: 'a', kind: 'document', x: 10, y: 20, width: -4, height: 8 },
      { id: 'a', kind: 'document', x: 0, y: 0, width: 1, height: 1 },
      { id: 'b', kind: 'local', name: 'Draft rectangle', x: 30, y: 40, w: 5, h: 6 },
      { id: 'invalid', x: Number.NaN, y: 0, width: 1, height: 1 },
    ],
  });
  assert.deepEqual(selection, {
    pageId: 'page-1',
    primaryId: 'b',
    nodes: [
      { id: 'a', kind: 'document', name: '', x: 6, y: 20, width: 4, height: 8 },
      { id: 'b', kind: 'local', name: 'Draft rectangle', x: 30, y: 40, width: 5, height: 6 },
    ],
  });
  assert.equal(normalizeRemoteSelection({ nodes: [] }), null);
});

test('remote selection payloads never exceed the awareness node cap', () => {
  const nodes = Array.from({ length: MAX_REMOTE_SELECTION_NODES + 20 }, (_, index) => ({
    id: `node-${index}`,
    x: index,
    y: index,
    width: 10,
    height: 10,
  }));
  assert.equal(normalizeRemoteSelection({ nodes }).nodes.length, MAX_REMOTE_SELECTION_NODES);
});

test('world-space selections project correctly for each collaborator camera', () => {
  const node = { x: 20, y: 30, width: 40, height: 50 };
  const projected = projectRemoteSelectionNode(
    node,
    (x, y) => ({ clientX: 100 + (x * 2), clientY: 50 + (y * 2) }),
    { left: 25, top: 10 },
  );
  assert.deepEqual(projected, {
    left: 115,
    top: 100,
    width: 80,
    height: 100,
  });
  assert.equal(normalizeSelectionColor('#9F7AEA'), '#9F7AEA');
  assert.equal(normalizeSelectionColor('url(bad)', '#0d99ff'), '#0d99ff');
});

test('authoritative receiver geometry keeps remote bounds attached to Yjs edits', () => {
  const node = { id: 'node-1', kind: 'document', x: 10, y: 20, width: 30, height: 40 };
  assert.deepEqual(
    resolveRemoteSelectionNode(node, () => ({ x: 58, y: 44, width: 30, height: 40 })),
    { ...node, name: '', x: 58, y: 44 },
  );
  assert.equal(resolveRemoteSelectionNode(node, () => null), null);
  assert.equal(resolveRemoteSelectionNode(node, () => undefined), node);
});

test('viewer wiring keeps selections in awareness and repaints them on camera changes', () => {
  const root = __dirname;
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const loader = fs.readFileSync(path.join(root, 'viewer-loader.js'), 'utf8');
  const viewerApp = fs.readFileSync(path.join(root, 'viewer-app.js'), 'utf8');
  const selectionState = fs.readFileSync(
    path.join(root, 'viewer-app', 'selection-state-utils.js'),
    'utf8',
  );
  const serviceWorker = fs.readFileSync(path.join(root, 'offline-service-worker.js'), 'utf8');
  const loaderIndex = index.search(/<script src="\.\/viewer-loader\.js(?:\?[^"]*)?"><\/script>/);
  assert.ok(
    index.indexOf('<script src="./remote-selection-overlay.js"></script>')
      < loaderIndex,
  );
  assert.match(loader, /payload\.selection = normalizedSelection;/);
  assert.match(loader, /remoteSelectionOverlay\?\.paint\?\.\(parsed\)/);
  assert.match(loader, /remoteSelectionOverlay\?\.repaintAll\?\.\(\)/);
  assert.match(loader, /figma:viewer-selection-changed/);
  assert.match(loader, /figma:viewer-camera-changed/);
  assert.match(loader, /figma:viewer-document-geometry-changed/);
  assert.match(viewerApp, /figma:viewer-document-geometry-changed/);
  assert.match(viewerApp, /scheduleCollaborationGeometryChanged\(nodeId\)/);
  assert.match(selectionState, /publishCollaborationSelection\?\.\(\)/);
  assert.match(serviceWorker, /remote-selection-overlay\.js/);
  assert.doesNotMatch(loader, /ymeta\.set\(['"](?:remote_)?selection/i);
  assert.doesNotMatch(loader, /ynodes\.set\(['"](?:remote_)?selection/i);
});
