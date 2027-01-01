import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = source.indexOf(`function ${name}`);
  const end = source.indexOf(`function ${nextName}`, start + name.length);
  assert.ok(start >= 0, `${name} must exist`);
  assert.ok(end > start, `${nextName} must follow ${name}`);
  return source.slice(start, end);
}

test('terminal resource failures remain auditable without blocking document reveal', () => {
  const resourceState = functionSource(
    'sceneDocumentPageResourceState',
    'sceneDocumentPageResourcesReady',
  );
  const reveal = functionSource('documentRevealState', 'documentRevealReady');

  assert.match(resourceState, /const settled = !!\(\s*fontReady\s*&& pendingBitmaps === 0\s*&& pendingNodeImages === 0\s*&& pendingAssets === 0\s*\)/);
  assert.match(resourceState, /ready: settled && failedResources === 0/);
  assert.match(resourceState, /settled,/);
  assert.match(resourceState, /failedResources,/);
  assert.match(reveal, /ready: !!\(resourceState\.settled && visualReady\)/);
  assert.match(reveal, /resourceReady: resourceState\.ready/);
  assert.match(reveal, /resourceSettled: resourceState\.settled/);
  assert.match(reveal, /failedResources: resourceState\.failedResources/);
});

test('first paint and page-switch covers use terminal resource settlement', () => {
  const firstPaint = functionSource(
    'markFirstDocumentCanvasPainted',
    'firstDocumentCanvasPaintReady',
  );
  const release = functionSource(
    'releasePageSwitchOverlayWhenCanvasReady',
    'beginPageSwitchSettle',
  );
  const committed = functionSource(
    'markSceneDocumentCanvasDrawCommitted',
    'captureStructuralEraserForBranch',
  );

  assert.match(firstPaint, /sceneDocumentPageResourcesSettled\(state\.pageId\)/);
  assert.match(release, /resourcesReady: sceneDocumentPageResourcesSettled\(pageId\)/);
  assert.match(committed, /sceneDocumentPageResourcesSettled\(pageId\)/);
});
