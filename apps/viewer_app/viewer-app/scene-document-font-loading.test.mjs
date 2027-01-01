import assert from 'node:assert/strict';
import test from 'node:test';

import {
  boundedSceneDocumentFontLoad,
  buildSceneDocumentPageFontFamilyIndex,
  sceneDocumentFontDescriptorMatchesFamilies,
  sceneDocumentPageFontFamilies,
} from './scene-document-font-loading.js';

const normalizeFamily = (value) => String(value || '').trim().toLowerCase();

test('font dependencies stay scoped to the active page and include rich runs', () => {
  const index = buildSceneDocumentPageFontFamilyIndex([
    { id: 'a', pageId: 'page-a', type: 'TEXT', fontFamily: 'Inter' },
    {
      id: 'b',
      pageId: 'page-a',
      type: 'TEXT',
      fontFamily: 'SF Pro Text',
      textStyleRuns: [{ fontFamily: 'Varela' }],
      textStyledLineSegments: [{ fontFamily: 'Montserrat' }],
    },
    { id: 'c', pageId: 'page-b', type: 'TEXT', fontFamily: 'Apercu' },
    { id: 'shape', pageId: 'page-a', type: 'RECTANGLE', fontFamily: 'Ignored' },
  ], { normalizeFamily });

  assert.deepEqual(
    [...sceneDocumentPageFontFamilies(index, 'page-a')].sort(),
    ['inter', 'montserrat', 'sf pro text', 'varela'],
  );
  assert.deepEqual([...sceneDocumentPageFontFamilies(index, 'page-b')], ['apercu']);
  assert.equal(
    sceneDocumentFontDescriptorMatchesFamilies(
      { family: 'Inter' },
      sceneDocumentPageFontFamilies(index, 'page-a'),
      { normalizeFamily },
    ),
    true,
  );
  assert.equal(
    sceneDocumentFontDescriptorMatchesFamilies(
      { family: 'Apercu' },
      sceneDocumentPageFontFamilies(index, 'page-a'),
      { normalizeFamily },
    ),
    false,
  );
});

test('font gate settles immediately when exact faces load', async () => {
  const { blockingPromise, exactPromise } = boundedSceneDocumentFontLoad(
    Promise.resolve(),
    { timeoutMs: 100 },
  );
  assert.equal((await blockingPromise).outcome, 'settled');
  assert.equal((await exactPromise).outcome, 'settled');
});

test('font gate times out without cancelling the eventual exact load', async () => {
  let resolveExact;
  const exactLoad = new Promise((resolve) => {
    resolveExact = resolve;
  });
  const { blockingPromise, exactPromise } = boundedSceneDocumentFontLoad(
    exactLoad,
    { timeoutMs: 5 },
  );
  assert.equal((await blockingPromise).outcome, 'timeout');
  resolveExact();
  assert.equal((await exactPromise).outcome, 'settled');
});
