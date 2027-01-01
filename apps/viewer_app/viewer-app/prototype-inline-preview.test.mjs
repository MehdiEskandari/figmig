import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  prototypeFlowPreviewSession,
  prototypeFlowPreviewStartup,
} from './prototype-flow-preview.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const inlineJsx = await readFile(new URL('../src/components/organisms/PrototypeInlinePreview.tsx', import.meta.url), 'utf8');
const inlineController = await readFile(new URL('../src/features/prototype-player/controller.ts', import.meta.url), 'utf8');
const inlineRuntime = await readFile(new URL('./prototype-inline-preview-runtime.js', import.meta.url), 'utf8');
const selectedFlow = manifest.nodes.find((node) => node.id === '524:1790');

function sourceBetween(startText, endText) {
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

test('Videos Start flow produces an isolated inline URL without presentation hide-ui state', () => {
  const editorHref = (
    'http://127.0.0.1:8123/design/?doc=fixture&hide-ui=1'
    + '#page=32-1261&selection=524-1790&mode=prototype'
  );
  const session = prototypeFlowPreviewSession(editorHref, selectedFlow);
  const preview = new URL(session.previewHref);
  const present = new URL(session.presentHref);

  assert.equal(session.nodeId, '524:1790');
  assert.equal(session.name, 'Start');
  assert.equal(session.editorHref, editorHref);
  assert.equal(preview.searchParams.has('hide-ui'), false);
  assert.equal(preview.searchParams.get('prototype-flow-session-mode'), 'preview');
  assert.equal(preview.pathname, '/design/');
  assert.equal(present.searchParams.get('hide-ui'), '1');
  assert.equal(present.searchParams.get('prototype-flow-session-mode'), 'present');
  assert.equal(present.pathname, '/proto/');
});

test('toolbar Preview opens the floating session owner instead of parent playback', () => {
  const selectionOwner = sourceBetween(
    'function previewPrototypeEditorSelection(returnFocus = document.activeElement)',
    'function beginPrototypeCanvasFlowStartingPointDrag(nodeId, event)',
  );


  assert.match(selectionOwner, /choosePrototypeStartingFrame\(/);
  assert.match(selectionOwner, /prototypeFlowPreviewSession\(window\.location\.href, frame\)/);
  assert.match(selectionOwner, /openPrototypeInlinePreview\(session, returnFocus\)/);
  assert.doesNotMatch(selectionOwner, /navigateSelection|startPrototypePlayback/);

});

test('Shift-Space owns Inline Preview before the ordinary Space pan shortcut', () => {
  const shortcutResolver = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(commandId, event = null)',
  );
  const shortcutRunner = sourceBetween(
    'function runEditorShortcutCommand(commandId, event = null)',
    'function shortcutCommandForKeydown(event)',
  );

  const previewIndex = shortcutResolver.indexOf(
    "if (code === 'Space' && noPrimary && !event.altKey && event.shiftKey) return 'prototype.inline-preview';",
  );
  const panIndex = shortcutResolver.indexOf(
    "if (code === 'Space' && noPrimary && !event.altKey && !event.shiftKey) return 'view.space-pan-start';",
  );
  assert.ok(previewIndex >= 0);
  assert.ok(panIndex > previewIndex);
  assert.match(
    shortcutRunner,
    /case 'prototype\.inline-preview':\s*return previewPrototypeEditorSelection\(document\.activeElement\);/,
  );
});

test('Atomic Inline owner preserves Figma-sized bounds, focus lifecycle and separate native presentation launch', () => {
  assert.match(viewerHtml, /id="editor-prototype-inline-preview-root"/);
  assert.doesNotMatch(viewerHtml, /<section[^>]*id="prototype-inline-preview"/);
  assert.match(inlineJsx, /id="prototype-inline-preview" role="dialog"/);
  assert.match(inlineJsx, /id="prototype-inline-preview-frame" title="Inline Preview"/);
  assert.match(viewerCss, /\.prototype-inline-preview\s*\{[\s\S]*?width:\s*min\(691px,[\s\S]*?height:\s*min\(502px,/);
  assert.match(viewerCss, /resize:\s*both;/);
  assert.match(inlineController, /focus\('inline', fence => ref\('inline', 'prototype-inline-preview-frame', fence\)\)/);
  assert.match(inlineController, /inlineReturnFocusTarget/);
  assert.match(inlineController, /closeFocus === 'canvas'/);
  assert.match(inlineJsx, /aria-disabled=\{disabled\|\|!s\.controls\.previous\|\|!s\.navigation\.previousEnabled\}/);
  assert.match(inlineRuntime, /open\.call\(source\.windowRef, source\.session\.presentHref, '_blank', 'noopener'\)/);
  assert.match(viewerSource, /function handlePrototypeInlinePreviewReactFrameEvent/);
  assert.match(viewerSource, /frameDocument\.addEventListener\('keydown', handler, true\)/);
  assert.doesNotMatch(viewerSource, /el\.prototypeInlinePreview(?:Previous|Next|Restart|Present|Close)\?\.addEventListener\('click'/);
});

test('reload, Restart, stale-flow rejection, and parent presentation persistence remain isolated', () => {
  const byId = new Map(manifest.nodes.map((node) => [node.id, node]));
  const session = prototypeFlowPreviewSession(
    'http://127.0.0.1:8123/design/?doc=fixture#page=32-1261',
    selectedFlow,
  );
  const deletedFlow = {
    ...selectedFlow,
    prototypeStartingPoint: undefined,
  };
  const deletedById = new Map(byId);
  deletedById.set(deletedFlow.id, deletedFlow);

  assert.deepEqual(
    prototypeFlowPreviewStartup(session.previewHref, (nodeId) => byId.get(nodeId)),
    {
      nodeId: '524:1790',
      pageId: '32:1261',
      mode: 'preview',
    },
  );
  assert.equal(
    prototypeFlowPreviewStartup(session.previewHref, (nodeId) => deletedById.get(nodeId)),
    null,
  );
  assert.match(
    viewerSource,
    /prototypeFlowStartup\?\.mode === 'preview'[\s\S]*?return false;/,
  );
  assert.match(
    viewerSource,
    /event\.data\.command === 'restart'[\s\S]*?restartPrototypePlayback\(\)/,
  );
  assert.match(
    viewerSource,
    /createPrototypeFlowPreviewBootstrapController\(\{[\s\S]*?startPlayback:\s*\(mode, options\) => \{[\s\S]*?startPrototypePlayback\(mode, options\)/,
  );
  assert.match(
    viewerSource,
    /prototypeFlowPreviewBootstrapController\.arm\(prototypeFlowStartup\)/,
  );
});

test('slow child navigation stays loading and device Preview keeps its aperture camera', () => {
  const loadOwner = sourceBetween(
    'function setPrototypeInlinePreviewLoadState(status, message = \'\')',
    'function retryPrototypeInlinePreviewLoad()',
  );
  const responsiveOwner = sourceBetween(
    'function prototypePlaybackResponsiveFocusedNodes(sourceNodes)',
    'function prototypePlaybackRenderableNodes()',
  );
  const fitOwner = sourceBetween(
    'function fitPrototypePlaybackFrameViewport(frame)',
    'function setPrototypePlaybackScaleMode(mode, options = {})',
  );

  assert.match(loadOwner, /prototypeInlinePreviewLoad\.phase !== 'loading'/);
  assert.match(loadOwner, /Still loading prototype…/);
  assert.doesNotMatch(loadOwner, /Prototype took too long to load/);
  assert.match(inlineJsx, /ready=s\.load\.phase==='ready'/);
  assert.match(inlineJsx, /command=\{\{kind:ready\?'restart':'retry'\}\}/);
  assert.match(
    responsiveOwner,
    /responsivePresentation[\s\S]*?!responsivePresentation && !viewportAperture/,
  );
  assert.match(
    responsiveOwner,
    /if \(responsivePresentation\) \{\s*reflowBranch\(rootBefore, rootAfter\);\s*\}/,
  );
  assert.match(
    fitOwner,
    /prototypeFlowStartup\?\.mode === 'preview'[\s\S]*?prototypePlaybackDeviceViewport:\s*true/,
  );
});
