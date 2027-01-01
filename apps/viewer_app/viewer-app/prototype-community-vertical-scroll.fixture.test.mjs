import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { prototypeScrollRangeFromRects } from './prototype-playback-utils.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('Prototyping in Figma device playback keeps the full authored vertical extent', () => {
  const frame = manifest.nodes.find((node) => node.id === '94:1453');
  assert.deepEqual(
    [frame?.name, frame?.width, frame?.height, frame?.clipsContent],
    ['Login', 360, 2218, true],
  );

  const aperture = {
    ...frame,
    height: 800,
  };
  assert.deepEqual(
    prototypeScrollRangeFromRects(aperture, [frame]),
    { minX: 0, minY: -1418 },
  );

  const start = viewerSource.indexOf('function prototypePlaybackScrollRange(');
  const end = viewerSource.indexOf('function scrollPrototypePlaybackAtClientPoint(', start);
  assert.ok(start >= 0 && end > start);
  const scrollRangeSource = viewerSource.slice(start, end);
  assert.match(scrollRangeSource, /const viewportAperture =/);
  assert.match(scrollRangeSource, /const authoredContainer = nodeById\.get\(String\(container\.id \|\| ''\)\)/);
  assert.match(scrollRangeSource, /extentRects\.push\(authoredContainerRect\)/);
});
