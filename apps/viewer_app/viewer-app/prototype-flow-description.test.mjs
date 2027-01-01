import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  prototypeFlowDescriptionModel,
  prototypeStartingPointWithDescription,
} from './prototype-flow-description.js';
import { prototypeFlowDeepLink } from './prototype-flow-list.js';
import { prototypeFlowStartingPointBadgeModel } from './prototype-canvas-chrome.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, prototypeTestUi, renderPrototypeComponent } from './prototype-react-render-test-support.mjs';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const stateSource = fs.readFileSync(new URL('../state/create-state.js', import.meta.url), 'utf8');
const htmlSource = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const cssSource = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const portalSource = fs.readFileSync(new URL('../src/components/organisms/InspectorPrototypePortals.tsx', import.meta.url), 'utf8');
const videosManifest = JSON.parse(fs.readFileSync(new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
)));
const fixtureNode = videosManifest.nodes.find((node) => node.id === '1045:2265');

test('Videos flow fixture accepts a structured rich description without losing decoded fields', () => {
  assert.equal(fixtureNode.prototypeStartingPoint.name, 'Frame Interaction');
  const prototypeStartingPoint = prototypeStartingPointWithDescription(
    fixtureNode.prototypeStartingPoint,
    {
      text: 'Pause, then continue to docs.',
      html: '<p><strong>Pause</strong>, then continue to <a href="https://example.com">docs</a>.</p><ul><li>Observe state</li></ul>',
    },
  );
  assert.equal(prototypeStartingPoint.name, 'Frame Interaction');
  assert.equal(prototypeStartingPoint.position, '!');
  assert.equal(prototypeStartingPoint.description, 'Pause, then continue to docs.');
  assert.match(prototypeStartingPoint.descriptionHtml, /<strong>Pause<\/strong>/);
  assert.match(prototypeStartingPoint.descriptionHtml, /<ul><li>Observe state<\/li><\/ul>/);
});

test('clearing a flow description removes both plain and rich companions', () => {
  const cleared = prototypeStartingPointWithDescription({
    name: 'Frame Interaction',
    description: 'Old',
    descriptionHtml: '<strong>Old</strong>',
  });
  assert.deepEqual(cleared, { name: 'Frame Interaction' });
});

test('rich description record survives redo and JSON reload while undo restores the prior snapshot', () => {
  const before = structuredClone(fixtureNode.prototypeStartingPoint);
  const after = prototypeStartingPointWithDescription(before, {
    text: 'Test the paused state.',
    html: '<p>Test the <strong>paused</strong> state.</p>',
  });
  const undo = structuredClone(before);
  const redo = structuredClone(after);
  const reloaded = JSON.parse(JSON.stringify(redo));
  assert.equal(undo.description, undefined);
  assert.equal(redo.descriptionHtml, '<p>Test the <strong>paused</strong> state.</p>');
  assert.deepEqual(reloaded, after);
});

test('presentation model keeps the stable flow id for deep links and preview', () => {
  const node = {
    ...fixtureNode,
    prototypeStartingPoint: prototypeStartingPointWithDescription(
      fixtureNode.prototypeStartingPoint,
      { text: 'Prompt', html: '<p><strong>Prompt</strong></p>' },
    ),
  };
  assert.deepEqual(prototypeFlowDescriptionModel(node), {
    nodeId: '1045:2265',
    name: 'Frame Interaction',
    text: 'Prompt',
    html: '<p><strong>Prompt</strong></p>',
  });
  assert.match(
    prototypeFlowDeepLink('http://127.0.0.1:8123/design/?doc=fixture#page=32-1260', node),
    /flow=1045-2265/,
  );
});

test('canvas badge remains name-only while Present owns the description', () => {
  const badge = prototypeFlowStartingPointBadgeModel({
    ...fixtureNode,
    prototypeStartingPoint: {
      ...fixtureNode.prototypeStartingPoint,
      description: 'Do not paint this on canvas',
      descriptionHtml: '<strong>Do not paint this on canvas</strong>',
    },
  }, {
    nodeRect: { x: 0, y: 0, width: 100, height: 100 },
    viewportWorldRect: { x: -100, y: -100, width: 500, height: 500 },
  });
  assert.equal(badge.name, 'Frame Interaction');
  assert.equal(Object.hasOwn(badge, 'description'), false);
});

test('Inspector save/cancel and safe rich formatting are wired to one history mutation', () => {
  const sanitizer = viewerFunctionSource(viewerSource, 'sanitizePrototypeFlowDescriptionMarkup');
  const nativeMutation = viewerFunctionSource(viewerSource, 'setPrototypeFlowDescription');
  const adapter = viewerFunctionSource(viewerSource, 'createNativeInspectorPrototype');
  assert.match(sanitizer, /const allowed = new Set\(\['P', 'BR', 'DIV', 'STRONG', 'B', 'UL', 'OL', 'LI', 'A'\]\)/);
  assert.match(sanitizer, /if \(!\/\^\(https\?:\|mailto:\|#\)\/i\.test\(href\)\) element\.removeAttribute\('href'\)/);
  assert.match(nativeMutation, /sanitizePrototypeFlowDescriptionMarkup\(rawHtml\)/);
  assert.match(nativeMutation, /historyLabel: 'edit prototype flow description'/);
  assert.match(nativeMutation, /prototypeInspectorMutationOptions\(mutationMetadata\)/);
  assert.match(adapter, /case 'flow-description': return canonical && setPrototypeFlowDescription\(node\.id, command\.text, command\.html, metadata\)/);
  assert.match(portalSource, /element\.innerHTML === '<br>' \? '' : element\.innerHTML/);
  assert.match(portalSource, /event\.key === 'Escape'[\s\S]*?finish\(false, true\)/);
  assert.match(portalSource, /data-prototype-flow-description-close="" onClick=\{\(\) => finish\(true, true\)\}/);
  const snapshot = projectPrototypeFixture({
    page: videosManifest.pages.find(page => page.id === fixtureNode.pageId), node: fixtureNode, nodes: videosManifest.nodes,
  });
  const markup = renderPrototypeComponent('InspectorPrototypeDescription', {
    start: snapshot.startingPoint, placement: {}, dialogRef: null, contentRef: null,
    current: () => true, update() {}, finish() {}, composition() {},
  });
  assert.match(markup, /role="dialog" aria-label="Description"/);
  assert.match(markup, /contentEditable="true"[^>]*role="textbox" aria-label="Flow description" aria-multiline="true"/i);
  for (const format of ['bold', 'insertUnorderedList', 'insertOrderedList', 'createLink']) {
    assert.match(markup, new RegExp(`data-prototype-flow-description-format="${format}"`));
  }
  const commands = [];
  const store = prototypeTestUi.createInspectorPrototypeStore(error => { throw error; });
  const engine = { capture: () => 'native-description', isCurrent: () => true, read: () => snapshot,
    execute(token, command, operation) { assert.equal(token, 'native-description');assert.equal(operation.isCurrent(), true);commands.push(command);return true; },
    closeTransient: () => true, layout() {}, release() {} };
  try {
    store.getState().connect(engine);
    const receipt = store.getState().token;
    assert.ok(receipt);
    assert.equal(store.getState().beginDescription(receipt), true);
    assert.equal(store.getState().updateDescription(receipt, 'Pause, then continue.', '<p><strong>Pause</strong>, then continue.</p>'), true);
    assert.equal(store.getState().finishDescription(receipt, true), true);
    assert.equal(store.getState().finishDescription(receipt, true), false, 'Close plus blur cannot dispatch the same terminal twice');
    assert.deepEqual(commands, [{ kind: 'flow-description', text: 'Pause, then continue.', html: '<p><strong>Pause</strong>, then continue.</p>' }]);
    assert.equal(store.getState().beginDescription(receipt), true);
    assert.equal(store.getState().updateDescription(receipt, 'Discard this', '<strong>Discard this</strong>'), true);
    assert.equal(store.getState().finishDescription(receipt, false), true);
    assert.equal(commands.length, 1, 'Escape cancellation creates no second native/history command');
    assert.equal(store.getState().descriptionEditing, false);
  } finally { store.getState().disconnect(); }
});

test('Present sidebar has explicit state, accessible toggle, sanitized rendering, and hide-UI ownership', () => {
  assert.match(stateSource, /prototypePlaybackFlowSidebarOpen: false/);
  assert.match(htmlSource, /id="prototype-playback-flow-sidebar-toggle"[\s\S]*?aria-controls="prototype-playback-flow-sidebar"/);
  assert.match(htmlSource, /id="prototype-playback-flow-sidebar"[^>]*aria-label="Prototype flows"/);
  assert.match(viewerSource, /function renderPrototypePlaybackFlowSidebar\(\)/);
  assert.match(viewerSource, /state\.prototypeViewMode === 'present'/);
  assert.match(viewerSource, /sanitizePrototypeFlowDescriptionMarkup\(activeFlow\?\.html \|\| ''\)/);
  assert.match(viewerSource, /state\.prototypePlaybackUiHidden !== true/);
  assert.match(cssSource, /\.prototype-playback-flow-sidebar \{[^}]*?width: 240px/);
});
