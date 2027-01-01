import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import { createClipboardTextController } from './clipboard-text-controller.js';
import { prototypeFlowDeepLink } from './prototype-flow-list.js';
import { prototypeFlowStartingPointMoveRecords } from './prototype-flow-move.js';
import { prototypeFlowPreviewStartup } from './prototype-flow-preview.js';
import { prototypeNodeWithoutFlowStartingPoint } from './prototype-flow-delete.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, prototypeTestUi, renderPrototypeComponent } from './prototype-react-render-test-support.mjs';
import { projectQuickToolbarPresentation } from './quick-toolbar-react-adapter.js';
import { react as toolbarUi } from './quick-toolbar-test-support.mjs';
import {
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const frameInteraction = manifest.nodes.find((node) => node.id === '1045:2265');
const moveDestination = manifest.nodes.find((node) => node.id === '1045:2261');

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

test('FLOW-010 copies an exact Videos flow presentation session without changing editor history', () => {
  const editorHref = (
    'http://127.0.0.1:8123/design/?doc=videos&audit=1'
    + '#page=32-1261&mode=prototype&selection=1045-2265&debug=keep'
  );
  const link = prototypeFlowDeepLink(editorHref, frameInteraction);
  const url = new URL(link);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));

  assert.equal(url.searchParams.get('doc'), 'videos');
  assert.equal(url.searchParams.get('audit'), '1');
  assert.equal(url.searchParams.get('prototype-flow-session'), '1045:2265');
  assert.equal(url.searchParams.get('prototype-flow-session-mode'), 'present');
  assert.equal(hash.get('page'), '32-1261');
  assert.equal(hash.get('selection'), '1045-2265');
  assert.equal(hash.get('flow'), '1045-2265');
  assert.equal(hash.get('debug'), 'keep');
  assert.equal(new URL(editorHref).toString(), editorHref);
});

test('copied link routes and reloads into the exact flow rather than the current selection', () => {
  const link = prototypeFlowDeepLink(
    'http://127.0.0.1:8123/design/?doc=videos#page=32-1261&selection=524-1790',
    frameInteraction,
  );
  const byId = new Map(manifest.nodes.map((node) => [node.id, node]));
  const resolve = () => prototypeFlowPreviewStartup(link, (nodeId) => byId.get(nodeId));

  assert.deepEqual(resolve(), {
    nodeId: '1045:2265',
    pageId: '32:1261',
    mode: 'present',
  });
  assert.deepEqual(resolve(), resolve(), 'reload keeps the same flow start');
});

test('present-frame links survive flow metadata removal while unknown frame identities fail closed', () => {
  const link = prototypeFlowDeepLink(
    'http://127.0.0.1:8123/design/?doc=videos',
    frameInteraction,
  );
  const deleted = prototypeNodeWithoutFlowStartingPoint(frameInteraction);
  const byId = new Map(manifest.nodes.map((node) => [node.id, node]));
  byId.set(deleted.id, deleted);

  assert.deepEqual(prototypeFlowPreviewStartup(link, (nodeId) => byId.get(nodeId)), {
    nodeId: deleted.id,
    pageId: deleted.pageId,
    mode: 'present',
  });
  assert.equal(prototypeFlowDeepLink(link, deleted), '');
  assert.equal(
    prototypeFlowPreviewStartup(
      link.replace('1045%3A2265', 'missing'),
      (nodeId) => byId.get(nodeId),
    ),
    null,
  );
});

test('a moved flow converges while existing present links keep their original frame identity', () => {
  const source = structuredClone(frameInteraction);
  const destination = structuredClone(moveDestination);
  const moved = prototypeFlowStartingPointMoveRecords(source, destination);
  const doc = new Y.Doc();
  const nodeMap = doc.getMap('nodes');
  writeSharedRecord(nodeMap, source.id, source);
  writeSharedRecord(nodeMap, destination.id, destination);
  doc.transact(() => {
    writeSharedRecord(nodeMap, source.id, moved.sourceAfter);
    writeSharedRecord(nodeMap, destination.id, moved.destinationAfter);
  }, 'viewer-node');

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(doc), 'reload');
  const reloadedSource = sharedRecordToPlain(reload.getMap('nodes').get(source.id));
  const reloadedDestination = sharedRecordToPlain(reload.getMap('nodes').get(destination.id));
  const previousLink = prototypeFlowDeepLink(
    'http://127.0.0.1:8123/design/?doc=videos',
    source,
  );
  const reloadedById = new Map([
    [reloadedSource.id, reloadedSource],
    [reloadedDestination.id, reloadedDestination],
  ]);

  assert.deepEqual(
    prototypeFlowPreviewStartup(previousLink, (nodeId) => reloadedById.get(nodeId)),
    {
      nodeId: reloadedSource.id,
      pageId: reloadedSource.pageId,
      mode: 'present',
    },
  );
  const movedLink = prototypeFlowDeepLink(
    'http://127.0.0.1:8123/design/?doc=videos',
    reloadedDestination,
  );
  assert.deepEqual(
    prototypeFlowPreviewStartup(movedLink, (nodeId) => reloadedById.get(nodeId)),
    {
      nodeId: destination.id,
      pageId: destination.pageId,
      mode: 'present',
    },
  );
});

test('flow copy exposes Figma-matched accessible names and success or failure feedback', async () => {
  const page = manifest.pages.find(entry => entry.id === frameInteraction.pageId);
  const snapshot = projectPrototypeFixture({ page, node: frameInteraction, nodes: [frameInteraction], editable: false });
  const commands = [];
  const command = value => commands.push(value);
  const listMarkup = renderPrototypeComponent('InspectorPrototypeFlows', { flows: snapshot.flows, command });
  assert.match(listMarkup, /aria-label="Frame Interaction, copy flow link"/);
  const listCopy = elements(prototypeTestUi.InspectorPrototypeFlows({ flows: snapshot.flows, command }))
    .find(element => element.props['data-prototype-flow-copy'] === frameInteraction.id);
  assert.ok(listCopy);
  assert.equal(listCopy.props['data-design-readonly-allowed'], 'true');
  assert.notEqual(listCopy.props.disabled, true);
  listCopy.props.onClick();
  const startProps = {
    start: snapshot.startingPoint, editable: false, titleEditing: false, titleDraft: '',
    descriptionEditing: false, menu: null, menuRef: null, open() {}, choose() {}, keydown() {}, command,
    beginTitle() {}, updateTitle() {}, finishTitle() {}, beginDescription() {},
  };
  const startCopy = elements(prototypeTestUi.InspectorPrototypeStartingPoint(startProps))
    .find(element => element.props['data-prototype-flow-starting-point-copy'] !== undefined);
  assert.ok(startCopy);
  assert.equal(startCopy.props['aria-label'], 'Copy flow link');
  assert.equal(startCopy.props['data-design-readonly-allowed'], 'true');
  assert.notEqual(startCopy.props.disabled, true);
  startCopy.props.onClick();
  assert.deepEqual(commands, [
    { kind: 'flow-copy', nodeId: frameInteraction.id },
    { kind: 'flow-copy', nodeId: frameInteraction.id },
  ]);

  const copyOwner = viewerFunctionSource(viewerSource, 'copyPrototypeFlowLink');
  assert.match(viewerFunctionSource(viewerSource, 'createNativeInspectorPrototype'), /case 'flow-copy':[\s\S]*?copyPrototypeFlowLink\(command\.nodeId, operation\)/);
  assert.doesNotMatch(copyOwner, /navigateSelection|pushLocalHistorySnapshot|persistLocalScene/);
  assert.match(viewerFunctionSource(viewerSource, 'flashToolHint'), /state\.toolHintMessage = message;\s*renderQuickToolbar\(\)/);

  let copiedValue = '';
  const success = createClipboardTextController({
    navigatorApi: {
      clipboard: {
        writeText: async (value) => {
          copiedValue = value;
        },
      },
    },
    ownerDocument: null,
  });
  assert.equal(await success.copyTextToClipboard('flow-link'), true);
  assert.equal(copiedValue, 'flow-link');

  const failure = createClipboardTextController({
    navigatorApi: {},
    ownerDocument: {
      createElement: () => null,
    },
  });
  assert.equal(await failure.copyTextToClipboard('flow-link'), false);

  const hints = [], clipboardScopes = [];
  const href = 'http://127.0.0.1:8123/design/?doc=videos#page=32-1261&selection=524-1790';
  const nativeCopy = clipboard => Function('nodeById', 'window', 'prototypeFlowDeepLink', 'copyTextToClipboard', 'flashToolHint', `
    ${viewerFunctionSource(viewerSource, 'prototypeFlowLink')}
    ${copyOwner}
    return copyPrototypeFlowLink;
  `)(new Map([[frameInteraction.id, frameInteraction]]), { location: { href } }, prototypeFlowDeepLink,
    (value, options) => { clipboardScopes.push(options);return clipboard.copyTextToClipboard(value, options); },
    (...args) => hints.push(args));
  let current = true;
  const operation = { isCurrent: () => current };
  assert.equal(await nativeCopy(success)(frameInteraction.id, operation), true);
  assert.equal(copiedValue, prototypeFlowDeepLink(href, frameInteraction));
  assert.equal(clipboardScopes[0].isCurrent(), true, 'clipboard permission follows the captured native operation');
  assert.deepEqual(hints, [['Copied to clipboard', 1600]]);
  assert.equal(await nativeCopy(failure)(frameInteraction.id, operation), false);
  assert.deepEqual(hints[1], ['Copy failed in this browser context.', 1600]);
  current = false;
  assert.equal(clipboardScopes[0].isCurrent(), false);
  assert.equal(await nativeCopy(success)(frameInteraction.id, operation), false);
  assert.equal(clipboardScopes.length, 2, 'an already retired scope never enters clipboard');
  assert.equal(hints.length, 2);

  const store = toolbarUi.quickToolbarStore, initialSnapshot = store.getInitialState;
  store.getState().disconnect();
  store.getInitialState = store.getState;
  try {
    const context = { available: true, scopeKey: 'actor:videos', pageId: page.id, ownerKey: 'flow-copy-feedback' };
    let hint = hints[0][0];
    store.getState().connect({ context: () => context,
      read: () => projectQuickToolbarPresentation({ meta: { label: 'Move', status: 'Saved', hint } }) });
    for (const [message] of hints) {
      hint = message;store.getState().publish();
      const markup = toolbarUi.renderToStaticMarkup(toolbarUi.createElement(toolbarUi.QuickToolbar));
      const liveRegion = markup.match(/<div\b[^>]*id="quick-toolbar-meta"[^>]*>/)?.[0];
      assert.ok(liveRegion, 'the actual React QuickToolbar owns feedback');
      assert.match(liveRegion, /aria-live="polite"/);
      assert.ok(liveRegion.includes(message));
      assert.ok(markup.includes(`<span class="quick-tool-hint" id="quick-tool-hint">${message}</span>`));
    }
  } finally {
    store.getState().disconnect();store.getInitialState = initialSnapshot;
  }
});

test('native flow copy suppresses feedback when its operation retires during the clipboard await', async () => {
  const href = 'http://127.0.0.1:8123/design/?doc=videos#page=32-1261&selection=524-1790';
  const records = new Map([[frameInteraction.id, structuredClone(frameInteraction)]]);
  const before = structuredClone([...records]), writes = [], hints = [];
  let current = true, finishClipboard;
  const clipboard = createClipboardTextController({
    navigatorApi: { clipboard: { writeText(value) {
      writes.push(value);
      return new Promise(resolve => { finishClipboard = resolve; });
    } } },
    ownerDocument: null,
  });
  const copy = Function('nodeById', 'window', 'prototypeFlowDeepLink', 'copyTextToClipboard', 'flashToolHint', `
    ${viewerFunctionSource(viewerSource, 'prototypeFlowLink')}
    ${viewerFunctionSource(viewerSource, 'copyPrototypeFlowLink')}
    return copyPrototypeFlowLink;
  `)(records, { location: { href } }, prototypeFlowDeepLink,
    clipboard.copyTextToClipboard, (...args) => hints.push(args));
  const operation = { isCurrent: () => current };
  const pending = copy(frameInteraction.id, operation);
  assert.equal(typeof finishClipboard, 'function', 'the actual native copy is pending in the actual clipboard controller');
  assert.deepEqual(writes, [prototypeFlowDeepLink(href, frameInteraction)]);
  assert.deepEqual(hints, []);
  current = false;
  finishClipboard();
  assert.equal(await pending, false);
  assert.deepEqual(hints, [], 'retirement during the await cannot announce stale success or failure');
  assert.deepEqual([...records], before, 'copy never alters complete native records');
});
