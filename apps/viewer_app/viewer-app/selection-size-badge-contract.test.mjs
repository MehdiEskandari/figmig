import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('DOM canvas size badges preserve fractional document and local dimensions', () => {
  const frameBadge = sourceBetween(
    'function localFrameSizePillMarkup(',
    'function selectedRotatedNodeUsesDomSelectionChrome(',
  );
  assert.match(frameBadge, /const widthLabel = formatLineMeasure\(width\)/);
  assert.match(frameBadge, /const heightLabel = formatLineMeasure\(height\)/);
  assert.doesNotMatch(frameBadge, /Math\.round/);

  const selectionRefresh = sourceBetween(
    'function syncDocumentSelectionFrameDomForNode(',
    'function localDraftFrameHandlesMarkup(',
  );
  assert.match(
    selectionRefresh,
    /sizePill\.textContent = `\$\{formatLineMeasure\(width\)\} × \$\{formatLineMeasure\(height\)\}`/,
  );
  assert.doesNotMatch(selectionRefresh, /sizePill\.textContent\s*=\s*[^;\n]*Math\.round/);

  const localBadge = sourceBetween(
    'function localSelectionSizePillMarkup(width, height)',
    'function localLineGuideMarkup(',
  );
  assert.match(localBadge, /formatLineMeasure\(width\)/);
  assert.match(localBadge, /formatLineMeasure\(height\)/);
  assert.doesNotMatch(localBadge, /Math\.round/);
});

test('affine size badge orientation is shared by initial markup and live resize', () => {
  const frameBadge = sourceBetween('function localFrameSizePillMarkup(', 'function selectedRotatedNodeUsesDomSelectionChrome(');
  const selectionRefresh = sourceBetween('function syncDocumentSelectionFrameDomForNode(', 'function localDraftFrameHandlesMarkup(');
  assert.match(frameBadge, /selectionSizePillTransformStyle\(options\.affineMatrix\)/);
  assert.match(selectionRefresh, /selectionSizePillTransformStyle\(affinePlacement \? chromeNode\.absoluteTransform : null\)/);
  assert.match(viewerSource, /affineMatrix: affinePlacement \? chromeNode\.absoluteTransform : null/);
});
