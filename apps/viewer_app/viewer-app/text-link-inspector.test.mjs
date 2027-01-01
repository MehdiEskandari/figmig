import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  textNodeHasLink,
  textNodeWithExternalLinkUrl,
} from './text-link-inspector.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const viewerCss = fs.readFileSync(path.resolve(here, '..', 'viewer.css'), 'utf8');
const iosManifest = JSON.parse(fs.readFileSync(
  path.resolve(
    here,
    '..',
    '..',
    'converter_app',
    'jobs',
    'f5c80a10fdcd499e89d2ffc532415f60',
    'manifest.json',
  ),
  'utf8',
));
const videosManifest = JSON.parse(fs.readFileSync(
  path.resolve(
    here,
    '..',
    '..',
    'converter_app',
    'jobs',
    '0a7d67ecef3f434ca5aa52f5534e88c8',
    'manifest.json',
  ),
  'utf8',
));

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf('\n    function ', start + 24);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${name} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('iOS whole-node external link edit keeps its decoded range carrier coherent', () => {
  const source = iosManifest.nodes.find((node) => node.id === '128:124');
  assert.deepEqual(
    {
      name: source?.name,
      type: source?.type,
      pageId: source?.pageId,
      parentId: source?.parentId,
      url: source?.hyperlinkUrl,
      boxCount: source?.hyperlinkBoxes?.length,
    },
    {
      name: 'developer.apple.com/sf-symbols',
      type: 'TEXT',
      pageId: '5:54',
      parentId: '128:122',
      url: 'https://developer.apple.com/sf-symbols/',
      boxCount: 1,
    },
  );

  const originalBounds = { ...source.hyperlinkBoxes[0].bounds };
  const next = textNodeWithExternalLinkUrl(source, ' https://example.com/symbols ');

  assert.equal(next.hyperlinkUrl, 'https://example.com/symbols');
  assert.equal(next.hyperlinkBoxes[0].url, 'https://example.com/symbols');
  assert.deepEqual(next.hyperlinkBoxes[0].bounds, originalBounds);
  assert.equal(source.hyperlinkUrl, 'https://developer.apple.com/sf-symbols/');
  assert.equal(source.hyperlinkBoxes[0].url, 'https://developer.apple.com/sf-symbols/');
});

test('Videos whole-node external link removal clears every matching playback carrier', () => {
  const source = videosManifest.nodes.find((node) => node.id === '707:2241');
  assert.equal(source?.name, 'Read the article');
  assert.equal(source?.pageId, '0:2');
  assert.equal(
    source?.hyperlinkBoxes?.[0]?.url,
    'https://help.figma.com/hc/en-us/articles/5579474826519',
  );

  const next = textNodeWithExternalLinkUrl(source, '');
  assert.equal(Object.hasOwn(next, 'hyperlinkUrl'), false);
  assert.deepEqual(next.hyperlinkBoxes, []);
});

test('internal and mixed-range links are not overwritten by the external URL editor', () => {
  const internal = iosManifest.nodes.find((node) => node.id === '1150:8098');
  const unchangedInternal = textNodeWithExternalLinkUrl(internal, '');

  assert.equal(textNodeHasLink(internal), true);
  assert.equal(unchangedInternal.hyperlinkTargetId, '1321:17906');
  assert.deepEqual(unchangedInternal.hyperlinkBoxes, internal.hyperlinkBoxes);

  const mixed = {
    id: 'mixed-text',
    type: 'TEXT',
    hyperlinkUrl: 'https://example.com/a',
    hyperlinkBoxes: [
      { url: 'https://example.com/a', bounds: { x: 0, y: 0, width: 10, height: 10 } },
      { url: 'https://example.com/b', bounds: { x: 10, y: 0, width: 10, height: 10 } },
      { targetId: '1:2', bounds: { x: 20, y: 0, width: 10, height: 10 } },
    ],
  };
  const nextMixed = textNodeWithExternalLinkUrl(mixed, 'https://example.com/c');

  assert.equal(nextMixed.hyperlinkUrl, 'https://example.com/c');
  assert.equal(nextMixed.hyperlinkBoxes[0].url, 'https://example.com/c');
  assert.equal(nextMixed.hyperlinkBoxes[1].url, 'https://example.com/b');
  assert.equal(nextMixed.hyperlinkBoxes[2].targetId, '1:2');
});

test('Inspector active-link identity includes decoded internal targets without inventing a URL', () => {
  const internal = iosManifest.nodes.find((node) => node.id === '1150:8098');
  const target = iosManifest.nodes.find((node) => node.id === internal?.hyperlinkTargetId);

  assert.deepEqual({
    nodeId: internal?.id,
    name: internal?.name,
    pageId: internal?.pageId,
    targetId: internal?.hyperlinkTargetId,
    targetName: target?.name,
    targetPageId: target?.pageId,
    hasLink: textNodeHasLink(internal),
    externalUrl: internal?.hyperlinkUrl || '',
  }, {
    nodeId: '1150:8098',
    name: 'Learn more about helper components',
    pageId: '0:1',
    targetId: '1321:17906',
    targetName: 'About / Helpers',
    targetPageId: '1321:17904',
    hasLink: true,
    externalUrl: '',
  });

  assert.equal(textNodeHasLink({ hyperlinkBoxes: [{ targetId: '1:2' }] }), true);
  assert.equal(textNodeHasLink({ hyperlinkBoxes: [{ url: 'https://example.com' }] }), true);
  assert.equal(textNodeHasLink({ hyperlinkBoxes: [] }), false);

  const inspector = functionSource('designTextSectionMarkup');
  assert.match(inspector, /const textHasLink = textNodeHasLink\(node\)/);
  assert.match(inspector, /aria-checked="\$\{textHasLink \? 'true' : 'false'\}"/);
  assert.match(
    viewerCss,
    /\.design-text-header-link\.is-open,\s*\.design-text-header-link\[aria-checked="true"\]\s*\{\s*color:/,
  );
});

test('legacy external URL aliases cannot resurrect a removed Inspector link', () => {
  const next = textNodeWithExternalLinkUrl({
    id: 'legacy-text',
    type: 'TEXT',
    linkUrl: 'https://example.com/legacy',
    hyperlink: {
      url: 'https://example.com/legacy',
      guid: '1:2',
    },
    hyperlinkBoxes: [
      { url: 'https://example.com/legacy', bounds: { x: 0, y: 0, width: 10, height: 10 } },
    ],
  }, '');

  assert.equal(Object.hasOwn(next, 'hyperlinkUrl'), false);
  assert.equal(Object.hasOwn(next, 'linkUrl'), false);
  assert.deepEqual(next.hyperlink, { guid: '1:2' });
  assert.deepEqual(next.hyperlinkBoxes, []);
});

test('Inspector commit uses the coherent carrier mutation and existing durable lifecycle', () => {
  const commit = functionSource('commitTextLinkEditor');
  const playback = functionSource('prototypePlaybackHyperlinkEntries');
  const metadataMutation = functionSource('commitSelectedNodeMetadataMutation');
  const historyRestore = functionSource('restoreLocalHistorySnapshot');
  const persistenceRestore = functionSource('applyPersistedDocumentState');
  const realtimeWrite = functionSource('mirrorNodeMutationBatchToRealtime');

  assert.match(commit, /textNodeWithExternalLinkUrl\(node, url\)/);
  assert.match(commit, /historyLabel: url \? 'create text link' : 'remove text link'/);
  assert.match(commit, /metadataOnly: !selectedLocal/);
  assert.match(commit, /previewRealtime: false/);
  assert.match(commit, /setActiveDesignMenu\(null\)/);
  assert.doesNotMatch(commit, /data-design-menu-trigger="text-link"[\s\S]*focus/);
  assert.match(playback, /url: String\(box\.url \|\| nodeUrl \|\| ''\)\.trim\(\)/);
  assert.match(metadataMutation, /pushLocalHistorySnapshot/);
  assert.match(metadataMutation, /applyMixedAutoLayoutEntries/);
  assert.match(metadataMutation, /persistLocalScene\(\)/);
  assert.match(historyRestore, /mirrorNodeMutationBatchToRealtime/);
  assert.match(persistenceRestore, /updatedNodes\.get\(node\.id\)/);
  assert.match(realtimeWrite, /cloneNodeForRealtime\(entry\.node\)/);
});

test('link editing enters the canvas text owner and Escape clears expanded state before restoring focus', () => {
  const menu = functionSource('setActiveDesignMenu');
  const inspectorOwnership = functionSource('mixedDocumentTextEditorOwnsInspectorTarget');

  assert.match(
    menu,
    /willOpen[\s\S]*menuId === 'text-link'[\s\S]*openDocumentTextEditor\(selected\.id, \{[\s\S]*selectAllOnOpen: true,[\s\S]*flash: false[\s\S]*suspendAutoFocus = true/,
  );
  assert.match(
    menu,
    /previousMenuId === 'text-link'[\s\S]*state\.activeDesignMenu = null[\s\S]*suspendAutoFocus = false[\s\S]*renderDesignFlyouts\(\)[\s\S]*classList\.remove\('is-open'\)[\s\S]*setAttribute\('aria-expanded', 'false'\)/,
  );
  assert.match(
    menu,
    /querySelector\('\[data-document-text-editor="true"\]'\)[\s\S]*textEditor\.focus\(\{ preventScroll: true \}\)[\s\S]*focusCanvasApplicationTarget\(\)/,
  );
  assert.match(inspectorOwnership, /\[data-design-menu-trigger="text-link"\]/);
  assert.match(inspectorOwnership, /\[data-design-menu-popover="text-link"\]/);
});
