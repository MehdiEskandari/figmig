import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';
import { sortPagesLikeFigma } from '../data/page-order.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
import { prototypePageWithNormalizedDeviceSettings } from './prototype-device-settings.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function connectDocs(left, right) {
  Y.applyUpdateV2(right, Y.encodeStateAsUpdateV2(left), 'remote-bootstrap');
  Y.applyUpdateV2(left, Y.encodeStateAsUpdateV2(right), 'remote-bootstrap');
}

function iosPagesFixture() {
  // Exact raw page-array order and CANVAS sibling positions from iOS job
  // f6f675a92cb34e6c8e8f40519e638ec6.
  const pages = [
    { id: '0:1', name: '🚧 Kit Components', nodeCount: 45 },
    { id: '0:2', name: 'Internal Only Canvas', nodeCount: 294 },
    { id: '5:54', name: '🧱 Components', nodeCount: 5359 },
    { id: '128:75', name: '🙏 Support This Project', nodeCount: 27 },
    { id: '136:35', name: '---', nodeCount: 0 },
    { id: '1002:6666', name: '📱 Templates', nodeCount: 1880 },
    { id: '1002:6667', name: '🎨 Colors & Typography', nodeCount: 125 },
    { id: '1002:6668', name: '🖼 File Thumbnail', nodeCount: 180 },
    { id: '1002:6669', name: '---', nodeCount: 0 },
    { id: '1321:17904', name: '👋 Demos & Definitions', nodeCount: 303 },
    { id: '1321:17905', name: '---', nodeCount: 0 },
    { id: '1334:18234', name: '💭 FAQ', nodeCount: 41 },
  ];
  const positions = new Map([
    ['0:1', ["~'C", true]],
    ['0:2', ['~', false]],
    ['5:54', ['~ j', true]],
    ['128:75', ['~ C', true]],
    ['136:35', ['~ f', true]],
    ['1002:6666', ['~ k', true]],
    ['1002:6667', ['~ i', true]],
    ['1002:6668', ['~ 1', true]],
    ['1002:6669', ['~%O', true]],
    ['1321:17904', ['~ l', true]],
    ['1321:17905', ['~ kO', true]],
    ['1334:18234', ['~ m', true]],
  ]);
  const nodeById = new Map(pages.map((page) => {
    const [parentPosition, visible] = positions.get(page.id);
    return [page.id, {
      id: page.id,
      parentId: '0:0',
      pageId: page.id,
      type: 'CANVAS',
      name: page.name,
      parentPosition,
      visible,
    }];
  }));
  nodeById.set('1002:7000', {
    id: '1002:7000',
    pageId: '1002:6667',
    parentId: '1002:6667',
    type: 'FRAME',
    name: 'Selected color specimen',
    visible: true,
  });
  return { pages, nodeById };
}

const expectedAllOrder = [
  '0:2',
  '1002:6668',
  '128:75',
  '136:35',
  '1002:6667',
  '5:54',
  '1002:6666',
  '1321:17905',
  '1321:17904',
  '1334:18234',
  '1002:6669',
  '0:1',
];

const expectedVisibleOrder = expectedAllOrder.filter((id) => id !== '0:2');

function injectedRealtimePagesRuntime({
  data,
  nodeById,
  rt,
  state,
  childrenById,
  pageNodeIds,
}) {
  const cloneSource = sourceBetween(
    'function clonePageForRealtime(page, sortIndex)',
    'function mirrorPageMutationToRealtime(pageId, nextPage, sortIndex)',
  );
  const mirrorSource = sourceBetween(
    'function mirrorAllPagesToRealtime(options = {})',
    'function applyRealtimePagesSnapshot(pagesMap)',
  );
  const snapshotSource = sourceBetween(
    'function applyRealtimePagesSnapshot(pagesMap)',
    'function applyRealtimePageEntry(pageId, value)',
  );
  const applySource = sourceBetween(
    'function applyRealtimePageEntry(pageId, value)',
    'function reconcileActivePageAfterRealtimeVisibility(previousPageId = state.pageId)',
  );
  const reconcileSource = sourceBetween(
    'function reconcileActivePageAfterRealtimeVisibility(previousPageId = state.pageId)',
    'function sortPagesBySortIndex()',
  );
  const sortSource = sourceBetween(
    'function sortPagesBySortIndex()',
    '// ── /M14.7 (task 209)',
  );
  const pageById = new Map(data.pages.map((page) => [page.id, page]));
  const initialPageById = new Map(data.pages.map((page) => [
    page.id,
    structuredClone(page),
  ]));
  const initialPageIds = data.pages.map((page) => page.id);
  const { isUserVisiblePage, userVisiblePages } = createVisibilityLockUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
    getPages: () => data.pages,
    sortPagesLikeFigma,
  });
  const selectionCommits = [];
  const selectionController = {
    commit(snapshot) {
      selectionCommits.push(structuredClone(snapshot));
    },
  };

  return Function(
    'data',
    'nodeById',
    'pageById',
    'childrenById',
    'pageNodeIds',
    'initialPageById',
    'initialPageIds',
    'state',
    'selectionController',
    'rt',
    'window',
    'sortPagesLikeFigma',
    'isUserVisiblePage',
    'userVisiblePages',
    'prototypePageWithNormalizedDeviceSettings',
    `"use strict";
      let applyingRealtimeUpdate = false;
      function realtimePagesMap() { return rt.pages; }
      ${cloneSource}
      ${mirrorSource}
      ${snapshotSource}
      ${applySource}
      ${reconcileSource}
      ${sortSource}
      return {
        mirrorAllPagesToRealtime,
        applyRealtimePagesSnapshot,
        pageById,
        userVisiblePages,
        applyingRealtimeUpdate: () => applyingRealtimeUpdate,
      };`,
  )(
    data,
    nodeById,
    pageById,
    childrenById,
    pageNodeIds,
    initialPageById,
    initialPageIds,
    state,
    selectionController,
    rt,
    { FigmaViewerRealtime: rt },
    sortPagesLikeFigma,
    isUserVisiblePage,
    userVisiblePages,
    prototypePageWithNormalizedDeviceSettings,
  );
}

function receiverSnapshot(runtime, state, counters) {
  return {
    pages: runtime.userVisiblePages().map((page) => ({
      id: page.id,
      name: page.name,
      divider: page.name === '---',
    })),
    pageId: state.pageId,
    selectedId: state.selectedId,
    selectedLayerTreeId: state.selectedLayerTreeId,
    selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
    viewport: { ...state.viewport },
    url: `#page=${state.pageId}&selection=${state.selectedId}`,
    status: canvasSelectionAccessibilitySemantics({
      targetKind: 'doc',
      selectionEntries: [{ owner: 'document', sourceId: state.selectedId }],
      zoomPercent: Math.round(state.viewport.scale * 100),
    }).statusMessage,
    history: structuredClone(counters.history),
    persistenceWrites: counters.persistenceWrites,
    outboxWrites: counters.outboxWrites,
  };
}

test('iOS decoded page order survives realtime baseline seed, peer hydration, reorder, and reload', () => {
  const fixture = iosPagesFixture();
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftPages = left.getMap('pages');
  const rightPages = right.getMap('pages');
  const leftData = { pages: structuredClone(fixture.pages) };
  const leftState = {
    pageId: '1002:6667',
    selectedId: '1002:7000',
    selectedLayerTreeId: '1002:7000',
    selectedLayerTreeIds: ['1002:7000'],
    viewport: { scale: 1.25, panX: -720, panY: 180 },
  };
  const leftRuntime = injectedRealtimePagesRuntime({
    data: leftData,
    nodeById: fixture.nodeById,
    rt: {
      pages: leftPages,
      transact(fn, origin) {
        left.transact(fn, origin);
      },
    },
    state: leftState,
    childrenById: new Map(fixture.pages.map((page) => [page.id, []])),
    pageNodeIds: new Map(fixture.pages.map((page) => [page.id, []])),
  });
  const seedOrigins = [];
  left.on('updateV2', (_update, origin) => seedOrigins.push(origin));
  leftRuntime.mirrorAllPagesToRealtime({
    history: false,
    decodedBaseline: true,
  });

  const seededOrder = Array.from(leftPages.values())
    .filter(Boolean)
    .sort((a, b) => a.sort_index - b.sort_index)
    .map((page) => page.id);
  assert.deepEqual(
    seededOrder,
    expectedAllOrder,
    'the empty-map baseline must seed decoded CANVAS sibling order, not raw data.pages order',
  );
  assert.deepEqual(seedOrigins, ['viewer-page-baseline']);
  assert.equal(leftPages.get('0:2').sort_index, 0);
  assert.equal(leftPages.get('0:2').nodeCount, undefined);
  assert.equal(leftPages.get('1002:6669').name, '---');
  connectDocs(left, right);

  const receiverData = { pages: structuredClone(fixture.pages) };
  const receiverState = structuredClone(leftState);
  const counters = {
    history: { entries: [{ label: 'baseline' }], index: 0 },
    persistenceWrites: 0,
    outboxWrites: 0,
  };
  const receiverRuntime = injectedRealtimePagesRuntime({
    data: receiverData,
    nodeById: fixture.nodeById,
    rt: {
      pages: rightPages,
      transact(fn, origin) {
        right.transact(fn, origin);
      },
    },
    state: receiverState,
    childrenById: new Map([
      ...fixture.pages.map((page) => [page.id, []]),
      ['1002:6667', ['1002:7000']],
    ]),
    pageNodeIds: new Map([
      ...fixture.pages.map((page) => [page.id, []]),
      ['1002:6667', ['1002:7000']],
    ]),
  });
  const localUndo = new Y.UndoManager([rightPages], {
    trackedOrigins: new Set(['viewer-page']),
  });
  right.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-page') {
      counters.outboxWrites += 1;
    }
  });
  assert.equal(receiverRuntime.applyRealtimePagesSnapshot(rightPages), true);
  const hydrated = receiverSnapshot(receiverRuntime, receiverState, counters);
  assert.deepEqual(hydrated.pages.map((page) => page.id), expectedVisibleOrder);
  assert.deepEqual(
    hydrated.pages.filter((page) => page.divider).map((page) => page.id),
    ['136:35', '1321:17905', '1002:6669'],
  );
  assert.deepEqual(hydrated, {
    pages: expectedVisibleOrder.map((id) => ({
      id,
      name: receiverRuntime.pageById.get(id).name,
      divider: receiverRuntime.pageById.get(id).name === '---',
    })),
    pageId: '1002:6667',
    selectedId: '1002:7000',
    selectedLayerTreeId: '1002:7000',
    selectedLayerTreeIds: ['1002:7000'],
    viewport: { scale: 1.25, panX: -720, panY: 180 },
    url: '#page=1002:6667&selection=1002:7000',
    status: '1 item selected. Zoom 125%.',
    history: { entries: [{ label: 'baseline' }], index: 0 },
    persistenceWrites: 0,
    outboxWrites: 0,
  });

  // A real peer reorder remains authoritative after the decoded baseline:
  // FAQ moves immediately before Demos and every other record keeps a complete
  // `sort_index`. Hidden Internal Only Canvas remains hidden but ordered.
  const leftVector = Y.encodeStateVector(right);
  left.transact(() => {
    const reordered = [
      '0:2',
      '1002:6668',
      '128:75',
      '136:35',
      '1002:6667',
      '5:54',
      '1002:6666',
      '1321:17905',
      '1334:18234',
      '1321:17904',
      '1002:6669',
      '0:1',
    ];
    reordered.forEach((id, sortIndex) => {
      leftPages.set(id, {
        ...structuredClone(leftPages.get(id)),
        sort_index: sortIndex,
      });
    });
  }, 'remote-peer-page-reorder');
  Y.applyUpdateV2(
    right,
    Y.encodeStateAsUpdateV2(left, leftVector),
    'remote-peer',
  );
  assert.equal(receiverRuntime.applyRealtimePagesSnapshot(rightPages), true);
  const reorderedSnapshot = receiverSnapshot(receiverRuntime, receiverState, counters);
  assert.deepEqual(reorderedSnapshot.pages.map((page) => page.id), [
    '1002:6668',
    '128:75',
    '136:35',
    '1002:6667',
    '5:54',
    '1002:6666',
    '1321:17905',
    '1334:18234',
    '1321:17904',
    '1002:6669',
    '0:1',
  ]);
  assert.deepEqual(
    { ...reorderedSnapshot, pages: hydrated.pages },
    hydrated,
    'remote order publication must not mutate Layers selection, canvas, camera, URL, status, or local owners',
  );
  assert.equal(localUndo.undoStack.length, 0);
  assert.equal(localUndo.redoStack.length, 0);

  // Reload-shaped receiver starts from the raw manifest again and replays only
  // the authoritative Yjs page map.
  const reloadData = { pages: structuredClone(fixture.pages) };
  const reloadState = structuredClone(leftState);
  const reloadRuntime = injectedRealtimePagesRuntime({
    data: reloadData,
    nodeById: fixture.nodeById,
    rt: {
      pages: rightPages,
      transact(fn, origin) {
        right.transact(fn, origin);
      },
    },
    state: reloadState,
    childrenById: new Map([
      ...fixture.pages.map((page) => [page.id, []]),
      ['1002:6667', ['1002:7000']],
    ]),
    pageNodeIds: new Map([
      ...fixture.pages.map((page) => [page.id, []]),
      ['1002:6667', ['1002:7000']],
    ]),
  });
  assert.equal(reloadRuntime.applyRealtimePagesSnapshot(rightPages), true);
  assert.deepEqual(
    receiverSnapshot(reloadRuntime, reloadState, counters),
    reorderedSnapshot,
  );
  assert.equal(reloadRuntime.applyingRealtimeUpdate(), false);

  localUndo.destroy();
  left.destroy();
  right.destroy();
});

test('ordinary local page bulk mirrors retain current data.pages order', () => {
  const doc = new Y.Doc();
  const pagesMap = doc.getMap('pages');
  const fixture = iosPagesFixture();
  const data = {
    pages: [
      structuredClone(fixture.pages.find((page) => page.id === '0:1')),
      structuredClone(fixture.pages.find((page) => page.id === '1002:6668')),
      structuredClone(fixture.pages.find((page) => page.id === '128:75')),
    ],
  };
  const runtime = injectedRealtimePagesRuntime({
    data,
    nodeById: fixture.nodeById,
    rt: {
      pages: pagesMap,
      transact(fn, origin) {
        doc.transact(fn, origin);
      },
    },
    state: { pageId: '0:1' },
    childrenById: new Map(data.pages.map((page) => [page.id, []])),
    pageNodeIds: new Map(data.pages.map((page) => [page.id, []])),
  });

  runtime.mirrorAllPagesToRealtime();
  assert.deepEqual(
    Array.from(pagesMap.values())
      .sort((a, b) => a.sort_index - b.sort_index)
      .map((page) => page.id),
    ['0:1', '1002:6668', '128:75'],
    'local add/delete/duplicate/history mirrors must keep their existing array order',
  );

  doc.destroy();
});

test('realtime baseline owner distinguishes decoded seed order from local page order', () => {
  const mirrorSource = sourceBetween(
    'function mirrorAllPagesToRealtime(options = {})',
    'function applyRealtimePagesSnapshot(pagesMap)',
  );
  const bootstrapSource = sourceBetween(
    '// Page-map bootstrap. Two cases:',
    '// 2) Subscribe to peer ops.',
  );

  assert.match(
    mirrorSource,
    /options\.decodedBaseline === true[\s\S]*sortPagesLikeFigma\([\s\S]*nodeById\.get\(page\?\.id\)\?\.parentPosition/,
  );
  assert.match(
    bootstrapSource,
    /mirrorAllPagesToRealtime\(\{\s*history: false,\s*decodedBaseline: true,\s*\}\)/,
  );
});
