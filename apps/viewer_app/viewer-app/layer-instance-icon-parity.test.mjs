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

test('Layers instance icon keeps the live Figma diamond center unpainted', () => {
  const iconMarkup = functionSource('layerIconMarkup');
  const instanceStart = iconMarkup.indexOf("case 'instance':");
  const instanceEnd = iconMarkup.indexOf("case 'text':", instanceStart);
  assert.notEqual(instanceStart, -1, 'instance icon branch must exist');
  assert.notEqual(instanceEnd, -1, 'instance icon branch must have a stable boundary');

  const instanceMarkup = iconMarkup.slice(instanceStart, instanceEnd);
  assert.match(
    instanceMarkup,
    /<path fill="none" d="m3 8 5-5 5 5-5 5z"><\/path>/,
    'the background diamond must not fill the outlined instance glyph',
  );
  assert.match(
    instanceMarkup,
    /<path fill="currentColor" fill-rule="evenodd" d="M7\.293 2\.293[\s\S]*clip-rule="evenodd"><\/path>/,
    'the visible even-odd instance outline must remain intact',
  );
  assert.doesNotMatch(
    instanceMarkup,
    /<path fill="currentColor" d="m3 8 5-5 5 5-5 5z"><\/path>/,
    'the instance center must not regress to the solid local glyph',
  );
});
