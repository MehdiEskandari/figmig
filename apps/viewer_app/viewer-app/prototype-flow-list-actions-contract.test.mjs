import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, prototypeTestUi, renderPrototypeComponent } from './prototype-react-render-test-support.mjs';

import {
  orderedPrototypeFlowStartingPoints,
  prototypeFlowDeepLink,
} from './prototype-flow-list.js';
import {
  createPrototypeFlowPreviewBootstrapController,
} from './prototype-flow-preview-load.js';
import {
  prototypeFlowPreviewStartup,
} from './prototype-flow-preview.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

function elements(root) {
  const pending = [root], result = [];
  while (pending.length) {
    const element = pending.pop();
    if (Array.isArray(element)) { pending.push(...element);continue; }
    if (!element || typeof element !== 'object' || !element.props) continue;
    result.push(element);pending.push(element.props.children);
  }
  return result;
}

test('Videos Frame interactions page supplies three real flow-list rows', () => {
  const flows = orderedPrototypeFlowStartingPoints(
    manifest.nodes.filter(
      (node) => node.pageId === '32:1261' && node.prototypeStartingPoint,
    ),
  )
    .map((node) => ({
      id: node.id,
      name: node.prototypeStartingPoint.name,
      parentId: node.parentId,
      position: node.prototypeStartingPoint.position,
    }));

  assert.deepEqual(flows, [
    {
      id: '1045:2265',
      name: 'Frame Interaction',
      parentId: '32:1261',
      position: '!',
    },
    {
      id: '524:1753',
      name: 'Interactive component',
      parentId: '32:1261',
      position: '"',
    },
    {
      id: '524:1790',
      name: 'Start',
      parentId: '32:1261',
      position: '#',
    },
  ]);
});

test('the actual native viewer consumer publishes position-ordered starting points to the Atomic flow list', () => {
  const page = manifest.pages.find(entry => entry.id === '32:1261');
  const nodes = manifest.nodes.filter(node => node.pageId === page.id);
  const records = new Map(nodes.map(node => [node.id, node]));
  const read = Function('orderedPrototypeFlowStartingPoints', 'pageNodeIds', 'nodeById',
    `${viewerFunctionSource(viewerSource, 'prototypeStartingPointsForPage')}; return prototypeStartingPointsForPage;`)(
    orderedPrototypeFlowStartingPoints, new Map([[page.id, nodes.map(node => node.id)]]), records);
  const flows = read(page);
  assert.deepEqual(flows.map(flow => flow.id), ['1045:2265', '524:1753', '524:1790']);
  const snapshot = projectPrototypeFixture({ page, nodes });
  assert.deepEqual(snapshot.flows, flows.map(flow => ({ nodeId: flow.id, name: flow.prototypeStartingPoint.name })));
  assert.deepEqual(read({ id: 'missing-page' }), []);
});

test('actual Atomic flow rows expose keyboard-focusable select, preview, and copy actions on hover or focus', () => {
  const flows = [{ nodeId: '1045:2265', name: 'Frame Interaction' }];
  const markup = renderPrototypeComponent('InspectorPrototypeFlows', { flows, command() {} });
  for (const action of ['select', 'preview', 'copy']) assert.match(markup, new RegExp(`data-prototype-flow-${action}="1045:2265"`));
  assert.equal((markup.match(/<button\b/g) || []).length, 3);
  assert.equal((markup.match(/type="button"/g) || []).length, 3);
  assert.doesNotMatch(markup, /tabindex="-1"/);
  assert.match(markup, /aria-label="Select Frame Interaction frame"/);
  assert.match(markup, /aria-label="Preview Frame Interaction"/);
  assert.match(markup, /aria-label="Frame Interaction, copy flow link"/);
  assert.equal((markup.match(/data-design-readonly-allowed="true"/g) || []).length, 3);
  assert.equal(renderPrototypeComponent('InspectorPrototypeFlows', { flows: [], command() {} }), '');
  assert.match(viewerCss, /\.prototype-flow-actions\s*\{[\s\S]*?opacity:\s*0;[\s\S]*?pointer-events:\s*none;/);
  assert.match(viewerCss, /\.prototype-flow-row:hover \.prototype-flow-actions,[\s\S]*?\.prototype-flow-row:focus-within \.prototype-flow-actions\s*\{[\s\S]*?opacity:\s*1;[\s\S]*?pointer-events:\s*auto;/);
  assert.match(viewerCss, /\.prototype-flow-actions button\s*\{[\s\S]*?width:\s*24px;[\s\S]*?height:\s*24px;/);
});

test('actual Atomic flow actions emit captured node IDs to the retained selection, preview and copy owners', () => {
  const flows = [{ nodeId: '1045:2265', name: 'Frame Interaction' }, { nodeId: '524:1753', name: 'Interactive component' }], commands = [];
  const tree = prototypeTestUi.InspectorPrototypeFlows({ flows, command: command => commands.push(command) });
  for (const flow of flows) {
    for (const action of ['select', 'preview', 'copy']) {
      const button = elements(tree).find(element => element.props[`data-prototype-flow-${action}`] === flow.nodeId);
      assert.ok(button);button.props.onClick();
    }
  }
  assert.deepEqual(commands, flows.flatMap(flow => ['select', 'preview', 'copy'].map(action => ({ kind: `flow-${action}`, nodeId: flow.nodeId }))));
  const nativeOwner = viewerFunctionSource(viewerSource, 'createNativeInspectorPrototype');
  assert.match(nativeOwner, /case 'flow-select':[\s\S]*?deferInspectorPrototypeCommand\(operation, destination, \(\) => navigateSelection\(destination\.id\)\)/);
  assert.match(nativeOwner, /case 'flow-preview': return previewPrototypeCanvasFlowStartingPoint\(command\.nodeId\)/);
  assert.match(nativeOwner, /case 'flow-copy':[\s\S]*?copyPrototypeFlowLink\(command\.nodeId, operation\)/);
  assert.match(viewerFunctionSource(viewerSource, 'deferInspectorPrototypeCommand'), /operation\.isCurrent\(\)/);
});

test('copied flow links start a flow-specific presentation session through readiness', async () => {
  const node = manifest.nodes.find((entry) => entry.id === '1045:2265');
  const link = prototypeFlowDeepLink(
    'http://127.0.0.1:8123/design/?doc=fixture&audit=1#page=32-1260&selection=557-1819&debug=keep',
    node,
  );
  const url = new URL(link);
  const params = new URLSearchParams(url.hash.replace(/^#/, ''));

  assert.equal(url.searchParams.get('prototype-flow-session'), '1045:2265');
  assert.equal(url.searchParams.get('prototype-flow-session-mode'), 'present');
  assert.equal(params.get('page'), '32-1261');
  assert.equal(params.get('selection'), '1045-2265');
  assert.equal(params.get('mode'), 'prototype');
  assert.equal(params.get('flow'), '1045-2265');
  assert.equal(params.get('debug'), 'keep');
  assert.equal(url.searchParams.get('doc'), 'fixture');
  assert.equal(url.searchParams.get('audit'), '1');

  const startup = prototypeFlowPreviewStartup(
    link,
    (nodeId) => manifest.nodes.find((entry) => entry.id === nodeId) || null,
  );
  assert.deepEqual(startup, {
    nodeId: '1045:2265',
    pageId: '32:1261',
    mode: 'present',
  });

  const playbackCalls = [];
  const queuedMicrotasks = [];
  const controller = createPrototypeFlowPreviewBootstrapController({
    windowLike: {
      queueMicrotask(callback) {
        queuedMicrotasks.push(callback);
      },
    },
    documentLike: {
      body: {
        classList: {
          contains: () => true,
        },
      },
    },
    startPlayback: async (mode, options) => {
      playbackCalls.push({ mode, options });
      return true;
    },
    waitForPaint: async () => true,
    postState: () => {},
  });

  assert.equal(controller.arm(startup), true);
  assert.deepEqual(playbackCalls, []);
  assert.equal(queuedMicrotasks.length, 1);
  queuedMicrotasks.shift()();
  await controller.run();
  assert.deepEqual(playbackCalls, [{
    mode: 'present',
    options: { startFrameId: '1045:2265' },
  }]);

  assert.match(viewerSource, /prototypeFlowStartup = prototypeFlowPreviewStartup\(/);
  assert.match(
    viewerSource,
    /startPlayback:\s*\(mode,\s*options\)\s*=>\s*\{[\s\S]*?startPrototypePlayback\(mode,\s*options\)/,
  );
  assert.match(
    viewerSource,
    /prototypeFlowPreviewBootstrapController\.arm\(prototypeFlowStartup\)/,
  );
});

test('invalid or non-flow records cannot produce a copied flow link', () => {
  assert.equal(prototypeFlowDeepLink('not a URL', {}), '');
  assert.equal(prototypeFlowDeepLink('http://127.0.0.1:8123/design/', {
    id: 'frame',
    pageId: 'page',
  }), '');
});
