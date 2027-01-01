import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function sliceBetween(start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Missing production owner: ${start}`);
  return source.slice(from, to);
}
const pixelOwner = sliceBetween('function sceneDocumentRasterPixelSize(', 'function sceneDocumentRasterScale(');
const svgOwner = sliceBetween('function scaledSceneDocumentSvgMarkup(', 'function sceneDocumentAssetRecord(');
const context = vm.createContext({ roundMetric: value => Math.round(value * 100) / 100 });
vm.runInContext(pixelOwner + svgOwner, context);
const pixels = (width, height, budget = 64_000_000) => JSON.parse(JSON.stringify(context.sceneDocumentRasterPixelSize(width, height, budget)));

test('the dense page SVG and its bitmap share integer intrinsic dimensions', () => {
  assert.deepEqual(pixels(34891 * .38, 12420 * .38), { width: 13259, height: 4720 });
});

test('whole-pixel allocation preserves ordinary DPR values and rounds fractional backing sizes', () => {
  for (const dpr of [1, 1.5, 2]) {
    assert.deepEqual(pixels(1920 * dpr, 1080 * dpr), { width: 1920 * dpr, height: 1080 * dpr });
  }
  assert.deepEqual(pixels(21, 21.95), { width: 21, height: 22 });
  assert.deepEqual(pixels(.4, .8), { width: 1, height: 1 });
});

test('rounding and one-pixel minima cannot escape the raster memory ceiling', () => {
  for (const [width, height, budget] of [
    [8000.51, 8000.51, 64_000_000],
    [100_000_000, .01, 64_000_000],
    [.01, 100_000_000, 64_000_000],
    [34891, 12420, 64_000_000],
    [100, 100, 97.8],
  ]) {
    const result = pixels(width, height, budget);
    assert.ok(Number.isInteger(result.width) && Number.isInteger(result.height));
    assert.ok(result.width >= 1 && result.height >= 1);
    assert.ok(result.width * result.height <= Math.floor(budget));
  }
});

test('full-page allocation preserves the exact document viewBox and authored geometry', () => {
  // Execute the actual allocation and SVG assembly ingress, not a second test
  // implementation of either operation.
  const allocation = sliceBetween('const bounds = sceneDocumentSnapshot.bounds;\n      const rasterScale = sceneDocumentRasterScale(bounds);', 'const rasterIdentity = {');
  const assembly = sliceBetween('const scaledWidth = rasterPixels.width;', 'if (ensureAudit) {\n        ensureAudit.scaleMarkupMs');
  const rawMarkup = '<svg width="34891" height="12420" viewBox="0 0 34891 12420"><rect x="12.37" y="4.29" width="21" height="21.95"/></svg>';
  const testContext = vm.createContext({
    sceneDocumentSnapshot: { bounds: { w: 34891, h: 12420 } },
    sceneDocumentRasterScale: () => .38,
    sceneDocumentRasterPixelBudget: 64_000_000,
    roundMetric: value => Math.round(value * 100) / 100,
    rawMarkup,
  });
  const output = vm.runInContext(pixelOwner + svgOwner + allocation + assembly + ';scaledRawMarkup;', testContext);
  assert.match(output, /<svg\b[^>]*width="13259"[^>]*height="4720"/);
  assert.match(output, /viewBox="0 0 34891 12420"/);
  assert.equal(output.slice(output.indexOf('><rect') + 1), '<rect x="12.37" y="4.29" width="21" height="21.95"/></svg>');
});
