import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function harness() {
  const assets = new Map([['background', { embeddedHref: '' }], ['icon', { embeddedHref: 'data:image/png;base64,icon' }]]);
  const c = {
    sceneDocumentSnapshot: { pageId: 'page', identityKey: 'current', contentRevision: 5 },
    sceneDocumentRasterState: { pageId: 'page', identityKey: 'current', contentRevision: 5, fontRevision: 2, assetRevision: 3 },
    sceneDocumentFontState: { revision: 2 }, sceneDocumentAssetRevisionForPage: () => 3,
    isMediaAssetPaint: p => p.type === 'IMAGE' || p.type === 'VIDEO',
    imageHasAdjustments: p => !!p.adjusted,
    sceneDocumentImageHref: p => p.href,
    sceneDocumentAssetRecord: href => assets.get(href),
  };
  vm.createContext(c);
  for (const name of ['sceneDocumentRasterIdentityMatchesSnapshot', 'sceneDocumentEntryNeedsSupplementalImage', 'sceneDocumentSupplementalImageEntriesForRaster']) {
    const a = source.indexOf(`    function ${name}(`), b = source.indexOf('\n    function ', a + 10);
    assert.ok(a >= 0 && b > a, name); vm.runInContext(source.slice(a, b), c);
  }
  const background = { node: { id: 'background' }, fills: [{ type: 'IMAGE', href: 'background' }] };
  const icon = { node: { id: 'icon' }, fills: [{ type: 'IMAGE', href: 'icon' }] };
  return { c, assets, background, icon };
}

test('a stale snapshot list cannot repaint an embedded background over later SVG layers', () => {
  const { c, assets, background } = harness();
  const snapshotEntries = [background];
  assert.equal(c.sceneDocumentSupplementalImageEntriesForRaster(snapshotEntries).length, 1);
  assets.get('background').embeddedHref = 'data:image/png;base64,ready';
  assert.equal(c.sceneDocumentSupplementalImageEntriesForRaster(snapshotEntries).length, 0);
  assert.equal(snapshotEntries[0], background);
});

test('pending page, content, font, asset and ownership revisions retain the previous-image bridge', () => {
  for (const changes of [{ pageId: 'old' }, { contentRevision: 4 }, { fontRevision: 1 }, { assetRevision: 2 }, { identityKey: 'preview' }]) {
    const { c, icon } = harness(); Object.assign(c.sceneDocumentRasterState, changes);
    const entries = [icon];
    assert.equal(c.sceneDocumentSupplementalImageEntriesForRaster(entries), entries);
  }
});

test('unembedded media stays drawable while images already owned by SVG are removed', () => {
  const { c, background, icon } = harness();
  const entries = c.sceneDocumentSupplementalImageEntriesForRaster([background, icon]);
  assert.deepEqual(Array.from(entries), [background]);
});

test('adjusted paints retain their dedicated owner and missing source URLs are not invented', () => {
  const { c } = harness();
  const entries = [
    { fills: [{ type: 'IMAGE', href: 'background', adjusted: true }] },
    { fills: [{ type: 'IMAGE' }] },
    { fills: [{ type: 'SOLID', color: '#000000' }] },
  ];
  assert.equal(c.sceneDocumentSupplementalImageEntriesForRaster(entries).length, 0);
});

test('mixed pending media and unknown assets keep the fallback instead of losing an image', () => {
  const { c, icon } = harness();
  const mixed = { fills: [...icon.fills, { type: 'VIDEO', href: 'not-ready' }] };
  assert.deepEqual(Array.from(c.sceneDocumentSupplementalImageEntriesForRaster([mixed])), [mixed]);
});
