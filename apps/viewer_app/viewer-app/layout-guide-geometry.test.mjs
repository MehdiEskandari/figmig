import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { layoutGuideAxisBands } from './layout-guide-geometry.js';

const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const safeAreaFrame = iosManifest.nodes.find((node) => node.id === '1342:22333');

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('iOS Safe Area fixed column and row grids honor decoded alignment and section size', () => {
  assert.equal(safeAreaFrame.name, 'iOS Safe Area');
  assert.equal(safeAreaFrame.type, 'FRAME');
  assert.equal(safeAreaFrame.pageId, '0:2');
  assert.deepEqual(
    safeAreaFrame.layoutGrids.map((guide) => (
      layoutGuideAxisBands(
        guide,
        guide.type === 'COLUMNS' ? safeAreaFrame.width : safeAreaFrame.height,
      )
    )),
    [
      [{ start: 0, size: 100 }],
      [{ start: 84, size: 16 }],
      [{ start: 0, size: 16 }],
      [{ start: 0, size: 47 }],
      [{ start: 17, size: 83 }],
    ],
  );
});

test('axis grids preserve gutter and offset rules for stretch, fixed, and centered layouts', () => {
  assert.deepEqual(
    layoutGuideAxisBands({
      alignment: 'STRETCH',
      count: 3,
      gutterSize: 10,
      offset: 20,
    }, 300),
    [
      { start: 20, size: 80 },
      { start: 110, size: 80 },
      { start: 200, size: 80 },
    ],
  );
  assert.deepEqual(
    layoutGuideAxisBands({
      alignment: 'MIN',
      count: 2,
      sectionSize: 30,
      gutterSize: 10,
      offset: 15,
    }, 200),
    [
      { start: 15, size: 30 },
      { start: 55, size: 30 },
    ],
  );
  assert.deepEqual(
    layoutGuideAxisBands({
      alignment: 'MAX',
      count: 2,
      sectionSize: 30,
      gutterSize: 10,
      offset: 15,
    }, 200),
    [
      { start: 115, size: 30 },
      { start: 155, size: 30 },
    ],
  );
  assert.deepEqual(
    layoutGuideAxisBands({
      alignment: 'CENTER',
      count: 2,
      sectionSize: 30,
      gutterSize: 10,
      offset: 999,
    }, 200),
    [
      { start: 65, size: 30 },
      { start: 105, size: 30 },
    ],
  );
});

test('axis grid bands scale decoded metrics and clip paint to the frame', () => {
  assert.deepEqual(
    layoutGuideAxisBands({
      alignment: 'MAX',
      count: 2,
      sectionSize: 40,
      gutterSize: 10,
      offset: 5,
    }, 100, 2),
    [
      { start: 10, size: 80 },
    ],
  );
});

test('selected visible layout grids use the shared fixed-axis canvas geometry', () => {
  const entrySource = sourceBetween(
    'function layoutGuideEntriesForNode(node)',
    'function autoLayoutPaddingBandRect(',
  );
  const paintSource = sourceBetween(
    'function drawSceneLayoutGuides(',
    'function drawScenePixelGrid(',
  );

  assert.match(entrySource, /\.filter\(\(guide\) => guide\.visible !== false\)/);
  assert.equal(
    paintSource.match(/layoutGuideAxisBands\(/g)?.length,
    2,
    'columns and rows must share fixed-axis geometry',
  );
  assert.doesNotMatch(paintSource, /availableWidth|availableHeight/);
});
