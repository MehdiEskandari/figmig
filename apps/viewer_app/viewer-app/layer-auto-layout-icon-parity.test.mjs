import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('center-aligned horizontal Auto Layout rows use the live centered short bar', () => {
  const iconMarkup = functionSource('layerIconMarkup');
  const centeredStart = iconMarkup.indexOf("case 'auto-layout-horizontal-center':");
  const centeredEnd = iconMarkup.indexOf("case 'auto-layout-horizontal':", centeredStart);
  assert.notEqual(centeredStart, -1, 'center-aligned Auto Layout icon branch must exist');
  assert.notEqual(centeredEnd, -1, 'center-aligned icon branch must have a stable boundary');

  const centeredMarkup = iconMarkup.slice(centeredStart, centeredEnd);
  assert.match(centeredMarkup, /M4 4h2v8H4z/);
  assert.match(centeredMarkup, /m7 2h2v4h-2zM9 6/);
  assert.doesNotMatch(centeredMarkup, /m7 0h2v4h-2zM9 4/);
});

test('top-aligned horizontal Auto Layout rows retain the live top short bar', () => {
  const iconMarkup = functionSource('layerIconMarkup');
  const topStart = iconMarkup.indexOf("case 'auto-layout-horizontal':");
  const topEnd = iconMarkup.indexOf("case 'auto-layout-grid':", topStart);
  assert.notEqual(topStart, -1, 'top-aligned Auto Layout icon branch must exist');
  assert.notEqual(topEnd, -1, 'top-aligned icon branch must have a stable boundary');

  const topMarkup = iconMarkup.slice(topStart, topEnd);
  assert.match(topMarkup, /m7 0h2v4h-2zM9 4/);
  assert.doesNotMatch(topMarkup, /m7 2h2v4h-2zM9 6/);
});
