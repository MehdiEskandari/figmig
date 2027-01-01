import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, copyFile, writeFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

import {
  NATIVE_LINE_BRUSH_GROUPS,
  nativeLineBrushIsScatter,
  nativeLineBrushPreset,
  nativeLineBrushPresetNodeFields,
  nativeLineBrushPreviewUrl,
} from './native-line-brush-presets.js';

test('Brush groups retain Figma ordering and exact labels', () => {
  assert.equal(NATIVE_LINE_BRUSH_GROUPS[0][0], 'Stretch brushes');
  assert.equal(NATIVE_LINE_BRUSH_GROUPS[1][0], 'Scatter brushes');
  assert.ok(NATIVE_LINE_BRUSH_GROUPS[0][1].includes('V\u00e9rit\u00e9'));
  assert.deepEqual(NATIVE_LINE_BRUSH_GROUPS[1][1].slice(0, 3), ['Bubblegum', 'Witch house', 'Shoegaze']);
});

test('every installed Brush preview resolves to a real bundled PNG resource', () => {
  const root = new URL('../assets/toolbar-draw/brushes/', import.meta.url);
  for (const name of NATIVE_LINE_BRUSH_GROUPS.flatMap(([, names]) => names)) {
    const url = new URL(nativeLineBrushPreviewUrl(name));assert.equal(url.protocol, 'file:');
    assert.ok(url.pathname.startsWith(root.pathname));
    const bytes = readFileSync(url);assert.ok(bytes.length > 32, name);
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], name);
    assert.ok(bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0, `${name} has authored PNG dimensions`);
  }
});

test('the real production ESM bundle resolves Brush assets under its own application route', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'figmig-stroke-preview-'));
  try {
    for (const route of ['design', 'proto']) {
      const directory = path.join(root, route), assets = path.join(directory, 'assets/toolbar-draw/brushes');
      await mkdir(assets, { recursive: true });
      await copyFile(new URL('../assets/toolbar-draw/brushes/heist.png', import.meta.url), path.join(assets, 'heist.png'));
      const modulePath = path.join(directory, 'viewer-app.release.mjs');
      const result = await build({ entryPoints: [new URL('./native-line-brush-presets.js', import.meta.url).pathname],
        bundle: true, platform: 'browser', format: 'esm', minify: true, write: false, outfile: modulePath });
      await writeFile(modulePath, result.outputFiles[0].contents);
      const shipped = await import(pathToFileURL(modulePath).href);
      const preview = new URL(shipped.nativeLineBrushPreviewUrl('Heist'));
      assert.equal(await realpath(preview), await realpath(path.join(assets, 'heist.png')));
      assert.deepEqual(readFileSync(preview), readFileSync(new URL(nativeLineBrushPreviewUrl('Heist'))));
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('Scatter presets expose the values measured from Figma', () => {
  assert.equal(nativeLineBrushIsScatter('Heist'), false);
  assert.equal(nativeLineBrushIsScatter('Witch house'), true);
  assert.deepEqual(nativeLineBrushPreset('Witch house'), {
    brush: 'Witch house',
    scatter: true,
    gap: 39,
    wiggle: 0,
    sizeJitter: 0,
    angularJitter: 61,
    rotation: 179,
  });
  assert.deepEqual(
    ['Bubblegum', 'Screamo', 'Oi!'].map((brush) => [brush, nativeLineBrushPreset(brush).rotation]),
    [['Bubblegum', 45], ['Screamo', 179], ['Oi!', 45]],
  );
  assert.deepEqual(nativeLineBrushPresetNodeFields('Drone'), {
    strokeBrushGap: 51,
    strokeBrushWiggle: 6,
    strokeBrushSizeJitter: 65,
    strokeBrushAngularJitter: 180,
    strokeBrushRotation: 0,
  });
});
