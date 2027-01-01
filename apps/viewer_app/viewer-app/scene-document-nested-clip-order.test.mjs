import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(here, '..', 'viewer-app.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(
  path.join(
    here,
    '..',
    '..',
    'converter_app',
    'jobs',
    'c31caf952c934ce0b30ef79a06014d9e',
    'manifest.json',
  ),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));

function clippingAncestorIdsRootFirst(nodeId) {
  const ids = [];
  let cursor = nodeById.get(String(nodeId));
  while (cursor?.parentId) {
    cursor = nodeById.get(String(cursor.parentId));
    if (!cursor) break;
    if (
      cursor.clipsContent === true
      && cursor.type !== 'GROUP'
      && cursor.kind !== 'GROUP'
      && Number(cursor.width) > 0
      && Number(cursor.height) > 0
    ) {
      ids.unshift(String(cursor.id));
    }
  }
  return ids;
}

test('iOS TableView materialization keeps the nearest rounded clip last', () => {
  const cell = nodeById.get('1147:11732');
  const tableCells = nodeById.get('1147:11731');
  const tableViewsRoot = nodeById.get('15:2946');

  assert.equal(cell?.name, 'TableView-cell');
  assert.equal(tableCells?.name, 'TableViewCells');
  assert.equal(tableCells?.clipsContent, true);
  assert.equal(tableCells?.cornerRadius, 10);
  assert.equal(tableViewsRoot?.cornerRadius, 20);
  assert.deepEqual(clippingAncestorIdsRootFirst(cell.id), [
    '15:2946',
    '38:2317',
    '1147:11728',
    '1147:11731',
  ]);
});

test('raw ancestor clips use the root-first instance materialization contract', () => {
  const collector = viewerSource.match(
    /function actualAncestorClipRects\(node\) \{[\s\S]*?\n    \}/,
  )?.[0] || '';

  assert.match(collector, /rects\.unshift\(clipRect\)/);
  assert.doesNotMatch(collector, /rects\.push\(clipRect\)/);
  assert.match(viewerSource, /const rootClipRects = inheritedClipRectsForNode\(targetNode\)/);
  assert.match(viewerSource, /const cloneInheritedClipRects = cloneClipRects\(inheritedClipRects\)/);
  assert.match(viewerSource, /let nextClipRects = cloneInheritedClipRects/);
  assert.match(viewerSource, /if \(ownClipRect\) \{\s*nextClipRects = cloneInheritedClipRects\.slice\(\);\s*nextClipRects\.push\(ownClipRect\)/);
});
