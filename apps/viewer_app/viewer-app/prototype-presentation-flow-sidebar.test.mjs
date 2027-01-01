import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  prototypeFlowPreviewSession,
} from './prototype-flow-preview.js';
import {
  prototypePlaybackFlowSidebarModel,
} from './prototype-flow-shared-frames.js';

const manifest = JSON.parse(fs.readFileSync(new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
)));
const communityManifest = JSON.parse(fs.readFileSync(new URL(
  '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
  import.meta.url,
)));
const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerMarkup = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const viewerCss = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function sourceBetween(startToken, endToken) {
  const start = viewerSource.indexOf(startToken);
  const end = viewerSource.indexOf(endToken, start + startToken.length);
  assert.notEqual(start, -1, `Missing source token: ${startToken}`);
  assert.notEqual(end, -1, `Missing source token: ${endToken}`);
  return viewerSource.slice(start, end);
}

test('Videos Present sidebar lists all Frame interactions flows in authored position order', () => {
  const page = manifest.pages.find((entry) => entry.id === '32:1261');
  const model = prototypePlaybackFlowSidebarModel({
    nodes: manifest.nodes,
    page,
    activeStartFrameId: '524:1790',
  });

  assert.deepEqual(
    model.flows.map(({ nodeId, name, active }) => ({ nodeId, name, active })),
    [
      { nodeId: '1045:2265', name: 'Frame Interaction', active: false },
      { nodeId: '524:1753', name: 'Interactive component', active: false },
      { nodeId: '524:1790', name: 'Start', active: true },
    ],
  );
  assert.equal(model.active.nodeId, '524:1790');
});

test('Prototyping in Figma keeps Navigate visible when the URL starts outside a named flow', () => {
  const page = communityManifest.pages.find((entry) => entry.id === '94:1407');
  const model = prototypePlaybackFlowSidebarModel({
    nodes: communityManifest.nodes,
    page,
    activeStartFrameId: '94:1453',
  });

  assert.deepEqual(
    model.flows.map(({ nodeId, name, active }) => ({ nodeId, name, active })),
    [
      { nodeId: '94:1498', name: 'Flow 2', active: false },
      { nodeId: '94:1954', name: 'Flow 2', active: false },
      { nodeId: '94:1859', name: 'Flow 1', active: false },
    ],
  );
  assert.equal(model.active, null);
  assert.match(
    viewerSource,
    /<nav class="prototype-playback-flow-list"[\s\S]*?<section class="prototype-playback-flow-card"[\s\S]*?<\/nav>/,
  );
});

test('rich description and active identity share one presentation model', () => {
  const page = { id: 'page', topLevelIds: ['start-a', 'start-b'] };
  const nodes = [
    {
      id: 'start-a',
      pageId: 'page',
      parentId: 'page',
      type: 'FRAME',
      prototypeStartingPoint: {
        name: 'Account',
        description: 'Create an account.',
        descriptionHtml: '<p>Create an <strong>account</strong>.</p>',
      },
    },
    {
      id: 'start-b',
      pageId: 'page',
      parentId: 'page',
      type: 'FRAME',
      prototypeStartingPoint: {
        name: 'Checkout',
        description: 'Complete checkout.',
      },
    },
  ];
  const model = prototypePlaybackFlowSidebarModel({
    nodes,
    page,
    activeStartFrameId: 'start-a',
  });

  assert.equal(model.active.name, 'Account');
  assert.equal(model.active.text, 'Create an account.');
  assert.equal(
    model.active.html,
    '<p>Create an <strong>account</strong>.</p>',
  );
  assert.equal(model.flows[1].text, 'Complete checkout.');
});

test('switching flows replaces the share URL without adding browser history', () => {
  const target = manifest.nodes.find((node) => node.id === '1045:2265');
  const previous = (
    'http://127.0.0.1:8123/design/?doc=fixture'
    + '&prototype-flow-session=524%3A1790'
    + '&prototype-flow-session-mode=present'
    + '&hide-ui=1'
    + '#page=32-1261&selection=524-1790&mode=prototype&flow=524-1790'
  );
  const session = prototypeFlowPreviewSession(previous, target);
  const url = new URL(session.presentHref);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));

  assert.equal(url.pathname, '/proto/');
  assert.equal(url.searchParams.get('prototype-flow-session'), '1045:2265');
  assert.equal(url.searchParams.get('prototype-flow-session-mode'), 'present');
  assert.equal(url.searchParams.get('hide-ui'), '1');
  assert.equal(hash.get('page'), '32-1261');
  assert.equal(hash.get('selection'), '1045-2265');
  assert.equal(hash.get('mode'), 'prototype');
  assert.equal(hash.get('flow'), '1045-2265');

  const replaceOwner = sourceBetween(
    'function replacePrototypePlaybackFlowSessionUrl(nodeId)',
    'function focusPrototypePlaybackFlowSidebarEntry(nodeId)',
  );
  assert.match(replaceOwner, /prototypeFlowPreviewSession\(window\.location\.href, node\)/);
  assert.match(
    replaceOwner,
    /window\.history\.replaceState\(window\.history\.state, '', nextUrl\)/,
  );
  assert.doesNotMatch(replaceOwner, /pushState/);
});

test('sidebar switch retains the open sidebar and restores focus only for keyboard activation', () => {
  const switchOwner = sourceBetween(
    "el.prototypePlaybackFlowSidebarContent?.addEventListener('click'",
    'function refitPrototypePlaybackAfterCommentsLayout()',
  );
  assert.match(
    switchOwner,
    /startPrototypePlayback\('present', \{ startFrameId: flowStartId \}\)/,
  );
  assert.match(switchOwner, /replacePrototypePlaybackFlowSessionUrl\(flowStartId\)/);
  assert.match(
    switchOwner,
    /state\.prototypePlaybackFlowSidebarOpen = keepSidebarOpen/,
  );
  assert.match(switchOwner, /const keyboardActivation = Number\(event\.detail\) === 0/);
  assert.match(
    switchOwner,
    /if \(keyboardActivation\) \{\s*focusPrototypePlaybackFlowSidebarEntry\(flowStartId\)/,
  );

  const focusOwner = sourceBetween(
    'function focusPrototypePlaybackFlowSidebarEntry(nodeId)',
    'function renderPrototypePlaybackOptionsMenu()',
  );
  assert.match(focusOwner, /window\.requestAnimationFrame/);
  assert.match(focusOwner, /data-prototype-playback-flow-start/);
  assert.match(focusOwner, /entry\?\.focus\?\.\(\{ preventScroll: true \}\)/);
});

test('viewport capture leaves every nested Flows control to its target handler', () => {
  const viewportClick = sourceBetween(
    "el.viewport?.addEventListener('click'",
    "window.addEventListener('keydown'",
  );
  assert.match(
    viewportClick,
    /#prototype-playback-flow-sidebar-toggle,[\s\S]*?\[data-prototype-playback-flow-close\],[\s\S]*?\[data-prototype-playback-flow-start\]/,
  );
  assert.match(
    viewportClick,
    /The flows controls own their target-level activation and focus/,
  );
  assert.match(
    viewerSource,
    /prototypePlaybackEventTargetsChrome\(event\)[\s\S]*?native pointer[\s\S]*?presentation controls/,
  );
});

test('Present owns the accessible sidebar while Preview and hidden UI exclude it', () => {
  assert.match(
    viewerMarkup,
    /id="prototype-playback-exit"[\s\S]*?<svg class="svg" xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="12" height="18" viewBox="0 0 12 18"[\s\S]*?d="M6 9c0-1\.657 1\.343-3 3-3 1\.657 0 3 1\.343 3 3 0 1\.657-1\.343 3-3 3-1\.657 0-3-1\.343-3-3"/,
  );
  assert.match(
    viewerMarkup,
    /id="prototype-playback-flow-sidebar-toggle"[\s\S]*?aria-label="Open flows list"[\s\S]*?aria-controls="prototype-playback-flow-sidebar"/,
  );
  assert.match(
    viewerMarkup,
    /id="prototype-playback-flow-sidebar-toggle"[\s\S]*?d="M19 6a2 2 0 0 1 2 2v8l-\.01\.204a2 2 0 0 1-1\.786 1\.785L19 18H5/,
  );
  assert.match(
    viewerMarkup,
    /class="prototype-playback-flow-sidebar" id="prototype-playback-flow-sidebar"[^>]*role="region"[^>]*aria-label="Prototype flows"[^>]*hidden/,
  );
  const renderOwner = sourceBetween(
    'function renderPrototypePlaybackFlowSidebar()',
    'function togglePrototypePlaybackFlowSidebar()',
  );
  assert.match(renderOwner, /state\.prototypeViewMode === 'present'/);
  assert.match(renderOwner, /state\.prototypePlaybackUiHidden !== true/);
  assert.match(
    renderOwner,
    /prototypePresentationFlowSidebarOpenFromUrl\(\s*window\.location\.href/,
  );
  assert.match(renderOwner, /&& \(model\.flows\.length \|\| deepLinkRequested\)/);
  assert.match(renderOwner, /innerHTML = available\s*\? `/);
  assert.match(renderOwner, /prototype-playback-flow-description-empty">No description/);
  assert.match(
    renderOwner,
    /const anonymousDeepLink = deepLinkRequested && !model\.flows\.length/,
  );
  assert.match(
    renderOwner,
    /!available \|\| open \|\| anonymousDeepLink/,
  );
  assert.match(renderOwner, /aria-current="\$\{flow\.active \? 'page' : 'false'\}"/);
  assert.match(renderOwner, /sanitizePrototypeFlowDescriptionMarkup\(activeFlow\?\.html \|\| ''\)/);
  assert.match(renderOwner, /prototypePlaybackChrome\?\.classList\.toggle\('has-flow-sidebar', open\)/);
  assert.match(renderOwner, /class="prototype-playback-flow-check"/);
  assert.match(renderOwner, /data-prototype-playback-flow-close/);
  assert.match(viewerCss, /\.prototype-playback-flow-sidebar \{[\s\S]*?top: 48px;[\s\S]*?width: 240px;/);
  assert.match(viewerCss, /\.prototype-playback-flow-check \{[\s\S]*?width: 8px;[\s\S]*?height: 7px;/);
  assert.match(
    viewerCss,
    /#prototype-playback-flow-sidebar-toggle\[hidden\]\s*\{\s*display:\s*none;/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-share \{[\s\S]*?padding: 0 12px;[\s\S]*?font: 450 11px\/16px Inter,[\s\S]*?letter-spacing: 0\.005em;/,
  );
});

test('an open Flows panel pins only the Presentation header', () => {
  assert.match(
    viewerCss,
    /\.prototype-playback-chrome\.has-flow-sidebar \.prototype-playback-header[\s\S]*?opacity: 1;[\s\S]*?pointer-events: auto;/,
  );
  assert.doesNotMatch(
    viewerCss,
    /\.prototype-playback-chrome\.has-flow-sidebar \.prototype-playback-footer/,
  );
});
