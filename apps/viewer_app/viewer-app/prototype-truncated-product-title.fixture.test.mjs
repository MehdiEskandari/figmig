import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  visibleTruncatedDecodedLineEntries,
} from './text-truncation.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const manifest = JSON.parse(fs.readFileSync(path.join(
  repoRoot,
  'apps/converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
), 'utf8'));
const viewerSource = fs.readFileSync(path.join(repoRoot, 'apps/viewer_app/viewer-app.js'), 'utf8');

function sourceBetween(startNeedle, endNeedle) {
  const start = viewerSource.indexOf(startNeedle);
  const end = viewerSource.indexOf(endNeedle, start + startNeedle.length);
  assert.ok(start >= 0, `missing source start: ${startNeedle}`);
  assert.ok(end > start, `missing source end: ${endNeedle}`);
  return viewerSource.slice(start, end);
}

test('Login product title ending truncation retires the line that crossed the price row', () => {
  const title = manifest.nodes.find((node) => node.id === '94:1503');
  const price = manifest.nodes.find((node) => node.id === '94:1505');
  assert.ok(title);
  assert.ok(price);
  assert.deepEqual({
    textTruncation: title.textTruncation,
    textTruncationStartIndex: title.textTruncationStartIndex,
    textTruncatedHeight: title.textTruncatedHeight,
    height: title.height,
    lineBaselines: title.textLineSegments.map((line) => line.baselineY),
    priceTopRelativeToTitle: price.y - title.y,
  }, {
    textTruncation: 'ENDING',
    textTruncationStartIndex: 35,
    textTruncatedHeight: 34,
    height: 34,
    lineBaselines: [13.59, 30.59, 47.59],
    priceTopRelativeToTitle: 40,
  });

  const decodedLines = title.textLineSegments.map((line) => ({
    ...line,
    text: title.text.slice(line.startCharacter, line.endCharacter).replace(/[\r\n]+$/g, ''),
    rawText: title.text.slice(line.startCharacter, line.endCharacter),
  }));
  const result = visibleTruncatedDecodedLineEntries(title, decodedLines, {
    lineHeight: decodedLines[0].lineHeight,
    maxWidth: title.width,
    measureText: (text) => Array.from(String(text || '')).reduce(
      (width, character) => width + (character === ' ' || character === '\u00a0' ? 3.5 : 7.2),
      0,
    ),
  });

  assert.equal(result.adjusted, true);
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[1].text.endsWith('…'), true);
  assert.ok(title.y + result.lines.at(-1).baselineY < price.y);
  assert.ok(title.y + decodedLines[2].baselineY > price.y);
});

test('SVG raster and GPU atlas share decoded ending-truncation ownership', () => {
  const atlasOwner = sourceBetween(
    'function documentTextAtlasEntry(',
    'function buildSceneGpuTextSnapshotWithState(',
  );
  const svgOwner = sourceBetween(
    'function renderTextSvgNode(',
    'function renderLineSvgNode(',
  );

  for (const owner of [atlasOwner, svgOwner]) {
    assert.match(owner, /sceneTextEffectiveDecodedLineEntries\(/);
    assert.match(owner, /decodedTruncationAdjusted/);
    assert.match(owner, /hasAuthoredStyleRuns \|\| decodedTruncationAdjusted/);
    assert.match(owner, /overflowMode === 'hidden' \|\| textTruncationEnabled\(node\)/);
  }
  assert.match(svgOwner, /line\.truncationAdjusted !== true/);
});
