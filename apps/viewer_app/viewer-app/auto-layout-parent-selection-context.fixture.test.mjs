import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));

test('selected Auto Layout child keeps its context outline in inherited parent coordinates', () => {
  const child = nodeById.get('919:5837');
  const parent = nodeById.get('919:5836');

  assert.deepEqual(
    {
      child: [child.id, child.name, child.parentId, child.x, child.y, child.width, child.height],
      parent: [parent.id, parent.name, parent.layoutMode, parent.x, parent.y, parent.width, parent.height],
    },
    {
      child: ['919:5837', 'PopUp', '919:5836', 2175, 108, 251.08, 160.3],
      parent: ['919:5836', 'vertical list', 'VERTICAL', 2155, 88, 291.08, 544.9],
    },
  );
  assert.deepEqual([parent.x - child.x, parent.y - child.y], [-20, -20]);

  const selectionFrame = viewerSource.slice(
    viewerSource.indexOf('function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})'),
    viewerSource.indexOf('function renderDocumentSelectionFrameDom(sceneBounds)'),
  );
  assert.match(selectionFrame, /autoLayoutInfo\(autoLayoutParent\)[\s\S]*?selectionChromeRectForNode\(autoLayoutParent\)/);
  assert.doesNotMatch(selectionFrame, /autoLayoutInfo\(autoLayoutParent\)[\s\S]{0,220}?displayRectForNode\(autoLayoutParent\)/);
});
