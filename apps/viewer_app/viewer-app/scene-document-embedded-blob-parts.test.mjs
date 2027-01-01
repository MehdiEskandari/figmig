import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildSceneDocumentEmbeddedBlobParts,
  buildSceneDocumentEmbeddedBlobPartsFromTemplate,
  cachedSceneDocumentAssetMarkupHref,
  createSceneDocumentEmbeddedBlobTemplate,
  createSceneDocumentEmbeddedHrefByteCache,
} from './scene-document-embedded-blob-parts.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');

function blobPartsText(parts) {
  return Buffer.concat(parts.map((part) => (
    typeof part === 'string'
      ? Buffer.from(part)
      : Buffer.from(part.buffer, part.byteOffset, part.byteLength)
  ))).toString('utf8');
}

test('scanning a dense SVG does not reconstruct the entire markup through String.replace', () => {
  const markup = '<svg>' + '<path d="M0 0L1 1"/><image href="/a.png"/>'.repeat(10000) + '</svg>';
  const originalReplace = String.prototype.replace;
  let wholeMarkupRewrites = 0;
  String.prototype.replace = function (...args) {
    if (String(this) === markup) wholeMarkupRewrites++;
    return originalReplace.apply(this, args);
  };
  let template;
  try {
    template = createSceneDocumentEmbeddedBlobTemplate(markup);
  } finally {
    String.prototype.replace = originalReplace;
  }
  assert.equal(wholeMarkupRewrites, 0, 'an unused replacement SVG can exceed the renderer heap');
  assert.equal(template.imageEntries.length, 10000);
  assert.equal(template.imageEntries[0].offset, markup.indexOf('<image'));
  assert.equal(template.imageEntries.at(-1).offset, markup.lastIndexOf('<image'));
  assert.equal(blobPartsText(buildSceneDocumentEmbeddedBlobPartsFromTemplate(markup, template, () => null).parts), markup);
  assert.equal(createSceneDocumentEmbeddedBlobTemplate('<svg><image href="/next.png"/></svg>').imageEntries.length, 1,
    'a prior scan must not leave shared RegExp cursor state');
});

test('emits repeated embedded image payloads as reusable encoded parts', () => {
  const markup = '<svg><image href="/a.png"/><image href="/a.png"/></svg>';
  const embeddedHref = 'data:image/png;base64,AAAA';
  let resolveCalls = 0;
  const result = buildSceneDocumentEmbeddedBlobParts(markup, () => {
    resolveCalls += 1;
    return embeddedHref;
  });

  assert.equal(
    blobPartsText(result.parts),
    `<svg><image href="${embeddedHref}"/><image href="${embeddedHref}"/></svg>`,
  );
  assert.equal(result.replacementCount, 2);
  assert.equal(result.uniqueEncodedByteLength, Buffer.byteLength(embeddedHref));
  assert.equal(result.sourceHrefResolveCount, 1);
  assert.equal(result.sourceHrefReuseCount, 1);
  assert.equal(resolveCalls, 1);
  assert.equal(result.expandedMarkupLength, blobPartsText(result.parts).length);
  const encodedParts = result.parts.filter((part) => part instanceof Uint8Array);
  assert.equal(encodedParts.length, 2);
  assert.equal(encodedParts[0], encodedParts[1]);
});

test('matches the existing href and xlink:href rewrite contract', () => {
  const markup = '<svg><image xlink:href="/legacy.png" opacity=".5"/></svg>';
  const embeddedHref = 'data:image/png;base64,BBBB';
  const result = buildSceneDocumentEmbeddedBlobParts(markup, () => embeddedHref);

  assert.equal(
    blobPartsText(result.parts),
    `<svg><image href="${embeddedHref}" xlink:href="${embeddedHref}" opacity=".5"/></svg>`,
  );
  assert.equal(result.replacementCount, 2);
  assert.equal(result.expandedMarkupLength, blobPartsText(result.parts).length);
});

test('leaves unresolved image tags byte-identical', () => {
  const markup = '<svg><image href="#paint"/><rect width="1" height="1"/></svg>';
  const result = buildSceneDocumentEmbeddedBlobParts(markup, () => null);

  assert.equal(blobPartsText(result.parts), markup);
  assert.equal(result.replacementCount, 0);
  assert.equal(result.uniqueEncodedByteLength, 0);
  assert.equal(result.expandedMarkupLength, markup.length);
});

test('reuses parsed image-tag offsets while resolving current asset bytes each revision', () => {
  const markup = '<svg><image href="/a.png"/><rect/><image xlink:href="/b.png"/></svg>';
  const template = createSceneDocumentEmbeddedBlobTemplate(markup);
  const first = buildSceneDocumentEmbeddedBlobPartsFromTemplate(
    markup,
    template,
    (href) => `data:first,${href}`,
  );
  const second = buildSceneDocumentEmbeddedBlobPartsFromTemplate(
    markup,
    template,
    (href) => `data:second,${href}`,
  );

  assert.equal(template.markupLength, markup.length);
  assert.equal(template.imageEntries.length, 2);
  assert.equal(
    blobPartsText(first.parts),
    '<svg><image href="data:first,/a.png"/><rect/><image href="data:first,/b.png" xlink:href="data:first,/b.png"/></svg>',
  );
  assert.equal(
    blobPartsText(second.parts),
    '<svg><image href="data:second,/a.png"/><rect/><image href="data:second,/b.png" xlink:href="data:second,/b.png"/></svg>',
  );
  assert.equal(first.replacementCount, 3);
  assert.equal(second.replacementCount, 3);
});

test('template path keeps unresolved tags in their exact source position', () => {
  const markup = '<svg><image href="#paint"/><rect/><image href="/ready.png"/></svg>';
  const template = createSceneDocumentEmbeddedBlobTemplate(markup);
  const result = buildSceneDocumentEmbeddedBlobPartsFromTemplate(
    markup,
    template,
    (href) => href === '/ready.png' ? 'data:image/png;base64,AAAA' : null,
  );

  assert.equal(
    blobPartsText(result.parts),
    '<svg><image href="#paint"/><rect/><image href="data:image/png;base64,AAAA"/></svg>',
  );
  assert.equal(result.replacementCount, 1);
});

test('reuses exact encoded href bytes across progressive raster revisions', () => {
  const markup = '<svg><image href="/a.png"/><image href="/a.png"/></svg>';
  const embeddedHref = 'data:image/png;base64,AAAA';
  const cache = createSceneDocumentEmbeddedHrefByteCache();
  const first = buildSceneDocumentEmbeddedBlobParts(markup, () => embeddedHref, cache);
  const second = buildSceneDocumentEmbeddedBlobParts(markup, () => embeddedHref, cache);
  const firstEncoded = first.parts.find((part) => part instanceof Uint8Array);
  const secondEncoded = second.parts.find((part) => part instanceof Uint8Array);

  assert.equal(first.encodedCacheHitByteLength, 0);
  assert.equal(first.encodedCacheMissByteLength, Buffer.byteLength(embeddedHref));
  assert.equal(second.encodedCacheHitByteLength, Buffer.byteLength(embeddedHref));
  assert.equal(second.encodedCacheMissByteLength, 0);
  assert.equal(firstEncoded, secondEncoded);
  assert.deepEqual(cache.stats(), {
    entries: 1,
    byteLength: Buffer.byteLength(embeddedHref),
    maxEntries: 512,
    maxBytes: 64 * 1024 * 1024,
  });
});

test('bounds retained encoded bytes by both byte and entry budgets', () => {
  const cache = createSceneDocumentEmbeddedHrefByteCache({ maxBytes: 5, maxEntries: 2 });
  const first = new Uint8Array([1, 2, 3]);
  const second = new Uint8Array([4, 5, 6]);

  assert.equal(cache.set('first', first), true);
  assert.equal(cache.set('second', second), true);
  assert.equal(cache.get('first'), null);
  assert.equal(cache.get('second'), second);
  assert.equal(cache.set('oversized', new Uint8Array(6)), false);
  assert.deepEqual(cache.stats(), {
    entries: 1,
    byteLength: 3,
    maxEntries: 2,
    maxBytes: 5,
  });
});

test('caches safe asset hrefs and re-escapes only when exact content changes', () => {
  const record = {
    embeddedHref: 'data:image/png;base64,AAAA',
    embeddedMarkupHref: '',
    embeddedMarkupHrefSource: '',
  };

  assert.equal(
    cachedSceneDocumentAssetMarkupHref(record, 'fallback'),
    'data:image/png;base64,AAAA',
  );
  assert.equal(record.embeddedMarkupHrefSource, record.embeddedHref);
  record.embeddedHref = 'data:image/svg+xml,<svg a="&quot;">&</svg>';
  assert.equal(
    cachedSceneDocumentAssetMarkupHref(record, 'fallback'),
    'data:image/svg+xml,&lt;svg a=&quot;&amp;quot;&quot;&gt;&amp;&lt;/svg&gt;',
  );
  assert.equal(record.embeddedMarkupHrefSource, record.embeddedHref);
  record.embeddedHref = '';
  assert.equal(cachedSceneDocumentAssetMarkupHref(record, 'fallback'), 'fallback');
});

test('zero byte or entry budgets disable retained href bytes', () => {
  const bytes = new Uint8Array([1]);
  const zeroBytes = createSceneDocumentEmbeddedHrefByteCache({ maxBytes: 0 });
  const zeroEntries = createSceneDocumentEmbeddedHrefByteCache({ maxEntries: 0 });

  assert.equal(zeroBytes.set('value', bytes), false);
  assert.equal(zeroEntries.set('value', bytes), false);
  assert.equal(zeroBytes.stats().maxBytes, 0);
  assert.equal(zeroEntries.stats().maxEntries, 0);
});

test('viewer creates the raster Blob from the chunked embedding plan', () => {
  assert.match(
    viewerSource,
    /const blobPlan = sceneDocumentEmbeddedRasterBlobParts\(scaledRawMarkup, \{\s*rawMarkup,\s*scaledWidth,\s*scaledHeight,\s*\}\);/,
  );
  assert.match(
    viewerSource,
    /new Blob\(blobPlan\.parts, \{ type: 'image\/svg\+xml;charset=utf-8' \}\)/,
  );
  assert.match(
    viewerSource,
    /ensureAudit\.embeddedMarkupLength = blobPlan\.expandedMarkupLength\s*- scaledRawMarkup\.length\s*\+ rawMarkup\.length;/,
  );
  assert.match(
    viewerSource,
    /ensureAudit\.blobExpandedMarkupLength = blobPlan\.expandedMarkupLength;/,
  );
  assert.match(
    viewerSource,
    /buildSceneDocumentEmbeddedBlobPartsFromTemplate\([\s\S]*?sceneDocumentEmbeddedHrefByteCache,/,
  );
  assert.match(
    viewerSource,
    /ensureAudit\.blobEncodedCacheHitByteLength = blobPlan\.encodedCacheHitByteLength;/,
  );
  assert.match(
    viewerSource,
    /sceneDocumentEmbeddedBlobTemplateCache\.rawMarkup === identity\.rawMarkup[\s\S]*?sceneDocumentEmbeddedBlobTemplateCache\.scaledWidth === identity\.scaledWidth[\s\S]*?sceneDocumentEmbeddedBlobTemplateCache\.scaledHeight === identity\.scaledHeight/,
  );
  assert.match(
    viewerSource,
    /ensureAudit\.blobTemplateCacheHit = blobPlan\.templateCacheHit;/,
  );
  assert.match(
    viewerSource,
    /return cachedSceneDocumentAssetMarkupHref\(\s*record,\s*SCENE_DOCUMENT_TRANSPARENT_PIXEL_HREF,?\s*\);/,
  );
  assert.match(
    viewerSource,
    /ensureAudit\.blobSourceHrefResolveCount = blobPlan\.sourceHrefResolveCount;/,
  );
});

test('full-page raster embeds image bytes with object URLs limited to explicit audits', () => {
  assert.match(
    viewerSource,
    /const sceneDocumentRasterAssetTransport = \(\(\) => \{[\s\S]*?performanceAuditBeaconEnabled && value === 'blob' \? 'blob' : 'data'/,
  );
  assert.match(
    viewerSource,
    /record\.rasterObjectUrl = URL\.createObjectURL\(blob\);[\s\S]*?record\.embeddedPending = readSceneDocumentBlobAsDataUrl\(blob\)/,
  );
  assert.match(
    viewerSource,
    /function sceneDocumentAssetRasterMarkupHref\(record\)[\s\S]*?record\.rasterObjectUrl[\s\S]*?return sceneDocumentAssetMarkupHref\(record\);/,
  );
  assert.match(
    viewerSource,
    /function embeddedSceneDocumentMarkup\(markup, options = \{\}\)[\s\S]*?sceneDocumentAssetMarkupHref\(record\);/,
  );
  assert.match(
    viewerSource,
    /const requiresPortableHref = !!\([\s\S]*?useDocumentTiles && !sceneDocumentTileRasterFallbackActive\(\)[\s\S]*?requiresPortableHref\s*\? !record\.embeddedHref\s*:\s*!record\.rasterObjectUrl/,
  );
  assert.match(
    viewerSource,
    /embeddedSceneDocumentMarkup\([\s\S]*?\{ inDocument: true \}/,
  );
  assert.match(
    viewerSource,
    /function sceneDocumentEmbeddedRasterBlobParts[\s\S]*?return sceneDocumentAssetRasterMarkupHref\(record\);/,
  );
  assert.match(
    viewerSource,
    /window\.addEventListener\('pagehide',[\s\S]*?revokeSceneDocumentAssetRasterObjectUrls\(\);/,
  );
});
