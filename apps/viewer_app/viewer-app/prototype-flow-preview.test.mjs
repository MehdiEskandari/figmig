import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeEditorHref,
  prototypeFlowPreviewSession,
  prototypeFlowPreviewStartup,
  prototypePresentFrameHref,
} from './prototype-flow-preview.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

const frameInteraction = manifest.nodes.find((node) => node.id === '1045:2265');
const anonymousPresentFrame = {
  id: '94:1453',
  pageId: '94:1407',
  type: 'FRAME',
  name: 'Login',
};

test('Videos Frame Interaction produces isolated preview and presentation session URLs', () => {
  const editorHref = (
    'http://127.0.0.1:8123/design/?manifest=%2Fjobs%2Ffixture%2Fmanifest.json'
    + '#page=32-1261&mode=prototype&debug=keep'
  );
  const session = prototypeFlowPreviewSession(editorHref, frameInteraction);

  assert.equal(session.nodeId, '1045:2265');
  assert.equal(session.pageId, '32:1261');
  assert.equal(session.name, 'Frame Interaction');
  assert.equal(session.editorHref, editorHref);

  const preview = new URL(session.previewHref);
  const previewHash = new URLSearchParams(preview.hash.replace(/^#/, ''));
  assert.equal(preview.searchParams.get('prototype-flow-session'), '1045:2265');
  assert.equal(preview.searchParams.get('prototype-flow-session-mode'), 'preview');
  assert.equal(previewHash.get('page'), '32-1261');
  assert.equal(previewHash.get('selection'), '1045-2265');
  assert.equal(previewHash.get('flow'), '1045-2265');
  assert.equal(previewHash.get('debug'), 'keep');
  assert.equal(preview.pathname, '/design/');

  const present = new URL(session.presentHref);
  assert.equal(present.searchParams.get('prototype-flow-session-mode'), 'present');
  assert.equal(present.pathname, '/proto/');
  const returnedEditor = new URL(prototypeEditorHref(present.toString()));
  assert.equal(returnedEditor.pathname, '/design/');
  assert.equal(returnedEditor.searchParams.has('prototype-flow-session'), false);
  assert.equal(returnedEditor.searchParams.has('prototype-flow-session-mode'), false);
});

test('preview startup survives iframe reload and rejects stale or non-flow identities', () => {
  const session = prototypeFlowPreviewSession(
    'http://127.0.0.1:8123/design/?doc=fixture#page=32-1261',
    frameInteraction,
  );
  const byId = new Map(manifest.nodes.map((node) => [node.id, node]));

  assert.deepEqual(
    prototypeFlowPreviewStartup(session.previewHref, (id) => byId.get(id)),
    {
      nodeId: '1045:2265',
      pageId: '32:1261',
      mode: 'preview',
    },
  );
  assert.equal(
    prototypeFlowPreviewStartup(
      session.previewHref.replace('1045%3A2265', 'missing'),
      (id) => byId.get(id),
    ),
    null,
  );
  assert.equal(prototypeFlowPreviewSession(session.editorHref, {
    id: '1045:2265',
    pageId: '32:1261',
  }), null);
});

test('Present accepts an explicit top-level frame without inventing a named Flow', () => {
  const presentUrl = (
    'http://127.0.0.1:8123/design/?doc=fixture'
    + '&prototype-flow-session=94%3A1453'
    + '&prototype-flow-session-mode=present'
  );
  const previewUrl = presentUrl.replace('mode=present', 'mode=preview');
  const getNodeById = (nodeId) => (
    nodeId === anonymousPresentFrame.id ? anonymousPresentFrame : null
  );

  assert.deepEqual(prototypeFlowPreviewStartup(presentUrl, getNodeById), {
    nodeId: '94:1453',
    pageId: '94:1407',
    mode: 'present',
  });
  assert.equal(prototypeFlowPreviewStartup(previewUrl, getNodeById), null);
  assert.equal(prototypeFlowPreviewSession(presentUrl, anonymousPresentFrame), null);
  assert.equal(
    new URL(prototypePresentFrameHref(presentUrl, anonymousPresentFrame)).pathname,
    '/proto/',
  );
  assert.match(
    viewerSource,
    /const explicitPresentFrame = !!\([\s\S]*?mode === 'present'[\s\S]*?explicitStart\.type[\s\S]*?explicitStartPage\?\.topLevelIds[\s\S]*?\|\| explicitPresentFrame[\s\S]*?\? explicitStart/,
  );
});

test('preview dispatch preserves the parent selection and opens the inline session owner', () => {
  const previewOwner = viewerSource.slice(
    viewerSource.indexOf('function previewPrototypeCanvasFlowStartingPoint(nodeId)'),
    viewerSource.indexOf('function beginPrototypeCanvasFlowStartingPointDrag(nodeId, event)'),
  );

  assert.match(previewOwner, /prototypeFlowPreviewSession\(window\.location\.href, node\)/);
  assert.match(previewOwner, /openPrototypeInlinePreview\(session\)/);
  assert.doesNotMatch(previewOwner, /navigateSelection|startPrototypePlayback/);
  assert.match(viewerHtml, /id="prototype-inline-preview"[\s\S]*?title="Inline Preview"/);
  assert.match(viewerCss, /\.prototype-inline-preview\s*\{[\s\S]*?position:\s*fixed;/);
});

test('preview child uses the exact flow start and keeps inline reload out of full playback persistence', () => {
  assert.match(
    viewerSource,
    /prototypeFlowStartup = prototypeFlowPreviewStartup\(\s*window\.location\.href,/,
  );
  assert.match(
    viewerSource,
    /createPrototypeFlowPreviewBootstrapController\(\{[\s\S]*?startPlayback:\s*\(mode, options\) => \{[\s\S]*?const started = startPrototypePlayback\(mode, options\);[\s\S]*?return started;/,
  );
  assert.match(
    viewerSource,
    /prototypeFlowPreviewBootstrapController\.arm\(prototypeFlowStartup\)/,
  );
  assert.match(
    viewerSource,
    /function persistPrototypePlaybackReloadSession\(\)[\s\S]*?prototypeFlowStartup\?\.mode === 'preview'[\s\S]*?return false;/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\)[\s\S]*?state\.prototypePlaybackStartFrameId/,
  );
});
