import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(currentDir, '..', 'viewer-app.js'), 'utf8');
const fixtureManifest = JSON.parse(fs.readFileSync(
  path.join(
    currentDir,
    '..',
    '..',
    'converter_app',
    'jobs',
    'c31caf952c934ce0b30ef79a06014da0',
    'manifest.json',
  ),
  'utf8',
));
const nodeById = new Map(fixtureManifest.nodes.map((node) => [node.id, node]));

function sourceBetween(startText, endText) {
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

function unionBounds(nodes) {
  const minX = Math.min(...nodes.map((node) => node.x));
  const minY = Math.min(...nodes.map((node) => node.y));
  const maxX = Math.max(...nodes.map((node) => node.x + node.width));
  const maxY = Math.max(...nodes.map((node) => node.y + node.height));
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

test('iOS Apple Pay Logo alignment changes its Group bounds', () => {
  const group = nodeById.get('126:5469');
  const pay = nodeById.get('126:5470');
  const symbol = nodeById.get('126:5471');

  assert.deepEqual({
    pageId: group?.pageId,
    groupName: group?.name,
    groupBounds: {
      x: group?.x,
      y: group?.y,
      width: group?.width,
      height: group?.height,
    },
    payName: pay?.name,
    symbolName: symbol?.name,
  }, {
    pageId: '1002:6666',
    groupName: 'Apple Pay Logo',
    groupBounds: { x: 16171, y: 533, width: 58, height: 28 },
    payName: 'Pay',
    symbolName: 'SF Symbol / play.fill',
  });
  assert.deepEqual(unionBounds([pay, symbol]), {
    x: 16171,
    y: 533,
    width: 58,
    height: 28,
  });

  const alignedPay = { ...pay, x: symbol.x };
  assert.deepEqual(unionBounds([alignedPay, symbol]), {
    x: 16171,
    y: 533,
    width: 38,
    height: 28,
  });
});

test('alignment/distribution batches refit unselected Group ancestors before publication', () => {
  const commit = sourceBetween(
    'function commitInspectorSelectionTranslations(selection, translations, options = {})',
    'function commitInspectorSelectionMutation(selection, mutator, target = null, options = {})',
  );

  assert.match(
    commit,
    /groupAncestorFitEntriesForDraft\(source, draft, documentRecords\)/,
  );
  assert.match(commit, /documentRecords\.set\(entry\.nodeId, entry\.node\)/);
  assert.ok(
    commit.indexOf('groupAncestorFitEntriesForDraft(source, draft, documentRecords)')
      < commit.indexOf('const previousPageBounds = pageBounds(page)'),
  );
  assert.match(commit, /mirrorNodeMutationBatchToRealtime/);
  assert.match(commit, /renderSidebarPanel\(\)/);
  assert.match(commit, /renderInspector\(\)/);
  assert.match(commit, /renderCanvas\(false,/);
});
