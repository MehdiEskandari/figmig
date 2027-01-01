import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';
import { sortPagesLikeFigma } from '../data/page-order.js';
import { createSelectionController } from '../state/selection-controller.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
import { prototypePageWithNormalizedDeviceSettings } from './prototype-device-settings.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosFixtureManifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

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

function injectedRealtimePageObserver({
  data,
  pageById,
  childrenById,
  pageNodeIds,
  nodeById,
  state,
  selectionController,
  rt,
  renderSidebar,
  render,
  isUserVisiblePage = () => true,
  userVisiblePages = () => [],
}) {
  const inspectorCancellations = [];
  const applyPageSource = sourceBetween(
    'function applyRealtimePageEntry(pageId, value)',
    'function sortPagesBySortIndex()',
  );
  const sortPagesSource = sourceBetween(
    'function sortPagesBySortIndex()',
    '// ── /M14.7 (task 209)',
  );
  const reconcileStartMarker = 'function reconcileActivePageAfterRealtimeVisibility()';
  const reconcileStart = viewerSource.indexOf(reconcileStartMarker);
  const reconcileSource = reconcileStart === -1
    ? ''
    : viewerSource.slice(
      reconcileStart,
      viewerSource.indexOf('function sortPagesBySortIndex()', reconcileStart),
    );
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const observerStart = realtimeBinding.indexOf('rt.pages.observeDeep((events) => {');
  const observerEndMarker = '\n        });';
  const observerEnd = realtimeBinding.indexOf(observerEndMarker, observerStart);
  assert.notEqual(observerStart, -1, 'missing realtime page observer');
  assert.notEqual(observerEnd, -1, 'missing realtime page observer end');
  const pageObserverSource = realtimeBinding.slice(
    observerStart,
    observerEnd + observerEndMarker.length,
  );
  const renderAfterSource = sourceBetween(
    'function renderAfterRealtimePageMutation(previousPageId)',
    'function applyRealtimeNodeSnapshot(nodesMap)',
  );

  return Function(
    'data',
    'pageById',
    'childrenById',
    'pageNodeIds',
    'nodeById',
    'state',
    'selectionController',
    'rt',
    'initialPageById',
    'initialPageIds',
    'clonePageForRealtime',
    'renderSidebar',
    'render',
    'isUserVisiblePage',
    'userVisiblePages',
    'prototypePageWithNormalizedDeviceSettings',
    'window',
    `"use strict";
      let applyingRealtimeUpdate = false;
      ${applyPageSource}
      ${reconcileSource}
      ${sortPagesSource}
      ${renderAfterSource}
      ${pageObserverSource}
      return {
        applyingRealtimeUpdate: () => applyingRealtimeUpdate,
        inspectorCancellations: () => [...window.inspectorCancellations],
      };`,
  )(
    data,
    pageById,
    childrenById,
    pageNodeIds,
    nodeById,
    state,
    selectionController,
    rt,
    new Map(),
    [],
    (page, sortIndex) => ({
      ...structuredClone(page),
      ...(Number.isFinite(sortIndex) ? { sort_index: sortIndex } : {}),
    }),
    renderSidebar,
    render,
    isUserVisiblePage,
    userVisiblePages,
    prototypePageWithNormalizedDeviceSettings,
    {
      inspectorCancellations,
      FigmigEditorUI: {
        cancelInspectorFrameInteractions() { inspectorCancellations.push(state.pageId); },
      },
    },
  );
}

function injectedCurrentPage({
  state,
  pageById,
  data,
  isUserVisiblePage,
  userVisiblePages,
}) {
  const currentPageSource = sourceBetween(
    'function currentPage()',
    'function selectedNode()',
  );
  return Function(
    'state',
    'pageById',
    'data',
    'isUserVisiblePage',
    'userVisiblePages',
    `"use strict"; ${currentPageSource}; return currentPage;`,
  )(
    state,
    pageById,
    data,
    isUserVisiblePage,
    userVisiblePages,
  );
}

function selectedStatusMessage() {
  return canvasSelectionAccessibilitySemantics({
    targetKind: 'doc',
    selectionEntries: [{ owner: 'document', sourceId: 'active-node' }],
    zoomPercent: 125,
  }).statusMessage;
}

test('active iOS page background peer edits publish the Canvas owner synchronously and recover authoritatively', () => {
  const fixturePage = iosFixtureManifest.pages.find((page) => page.id === '5:54');
  const fixtureSelection = iosFixtureManifest.nodes.find((node) => node.id === '9:1606');
  assert.deepEqual(
    {
      id: fixturePage?.id,
      name: fixturePage?.name,
      backgroundColor: fixturePage?.backgroundColor,
      backgroundVisible: fixturePage?.backgroundVisible,
    },
    {
      id: '5:54',
      name: '🧱 Components',
      backgroundColor: 'rgba(245, 245, 245, 1)',
      backgroundVisible: true,
    },
  );
  assert.deepEqual(
    {
      id: fixtureSelection?.id,
      name: fixtureSelection?.name,
      type: fixtureSelection?.type,
      pageId: fixtureSelection?.pageId,
    },
    {
      id: '9:1606',
      name: 'Content',
      type: 'FRAME',
      pageId: '5:54',
    },
  );

  const baselinePage = {
    ...structuredClone(fixturePage),
    sort_index: 0,
  };
  const author = new Y.Doc();
  const receiver = new Y.Doc();
  const authorPages = author.getMap('pages');
  const receiverPages = receiver.getMap('pages');
  author.transact(() => {
    authorPages.set(baselinePage.id, structuredClone(baselinePage));
  }, 'baseline');
  connectDocs(author, receiver);
  const undoManager = new Y.UndoManager(authorPages, {
    trackedOrigins: new Set(['author-page']),
    captureTimeout: 0,
  });

  const data = { pages: [structuredClone(baselinePage)] };
  const pageById = new Map([[baselinePage.id, data.pages[0]]]);
  const nodeById = new Map([
    [baselinePage.id, {
      id: baselinePage.id,
      type: 'CANVAS',
      name: baselinePage.name,
      visible: true,
      parentPosition: 'a',
    }],
    [fixtureSelection.id, structuredClone(fixtureSelection)],
  ]);
  const childrenById = new Map([[baselinePage.id, [fixtureSelection.id]]]);
  const pageNodeIds = new Map([[baselinePage.id, [fixtureSelection.id]]]);
  const state = {
    pageId: baselinePage.id,
    selectedId: fixtureSelection.id,
    selectedLayerTreeId: fixtureSelection.id,
    selectedLayerTreeIds: [fixtureSelection.id],
    viewport: {
      scale: 1.25,
      panX: 320,
      panY: -180,
    },
  };
  const stateBefore = structuredClone(state);
  const localOwners = {
    history: [{ label: 'baseline' }],
    persistenceWrites: 0,
    outboxWrites: 0,
  };
  const publications = [];
  const { isUserVisiblePage, userVisiblePages } = createVisibilityLockUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
    getPages: () => data.pages,
    sortPagesLikeFigma,
  });
  injectedRealtimePageObserver({
    data,
    pageById,
    childrenById,
    pageNodeIds,
    nodeById,
    state,
    selectionController: {
      commit() {
        throw new Error('an active page paint edit must not replace selection');
      },
    },
    rt: { pages: receiverPages },
    renderSidebar() {
      publications.push({
        surface: 'pages',
        labels: userVisiblePages().map((page) => page.name),
      });
    },
    render(forceFit, options) {
      const page = pageById.get(state.pageId);
      publications.push({
        surface: 'canvas-inspector',
        forceFit,
        options,
        backgroundColor: page?.backgroundColor,
        backgroundVisible: page?.backgroundVisible,
        selectedId: state.selectedId,
        viewport: { ...state.viewport },
        url: '#page=5:54&selection=9:1606',
        status: selectedStatusMessage(),
      });
    },
    isUserVisiblePage,
    userVisiblePages,
  });

  function publishAuthorDelta(action) {
    const receiverVector = Y.encodeStateVector(receiver);
    action();
    Y.applyUpdateV2(
      receiver,
      Y.encodeStateAsUpdateV2(author, receiverVector),
      'remote-peer',
    );
  }

  const dark = 'rgba(28, 29, 32, 1)';
  publishAuthorDelta(() => {
    author.transact(() => {
      authorPages.set(baselinePage.id, {
        ...structuredClone(authorPages.get(baselinePage.id)),
        backgroundColor: dark,
        backgroundVisible: true,
      });
    }, 'author-page');
  });
  assert.equal(pageById.get(baselinePage.id)?.backgroundColor, dark);

  publishAuthorDelta(() => undoManager.undo());
  assert.equal(
    pageById.get(baselinePage.id)?.backgroundColor,
    baselinePage.backgroundColor,
  );

  publishAuthorDelta(() => undoManager.redo());
  assert.equal(pageById.get(baselinePage.id)?.backgroundColor, dark);

  // Simulate an older local-scene restore on the receiver. The next
  // authoritative peer record must replace it in the same observer turn.
  pageById.get(baselinePage.id).backgroundColor = 'rgba(255, 0, 255, 1)';
  data.pages[0].backgroundColor = 'rgba(255, 0, 255, 1)';
  const recovered = 'rgba(12, 96, 180, 1)';
  publishAuthorDelta(() => {
    author.transact(() => {
      authorPages.set(baselinePage.id, {
        ...structuredClone(authorPages.get(baselinePage.id)),
        backgroundColor: recovered,
      });
    }, 'author-page');
  });
  assert.equal(pageById.get(baselinePage.id)?.backgroundColor, recovered);

  const canvasPublications = publications.filter(
    (publication) => publication.surface === 'canvas-inspector',
  );
  assert.deepEqual(
    canvasPublications.map((publication) => publication.backgroundColor),
    [dark, baselinePage.backgroundColor, dark, recovered],
  );
  canvasPublications.forEach((publication) => {
    assert.equal(publication.forceFit, false);
    assert.deepEqual(publication.options, {
      preserveViewportCamera: true,
      preserveCurrentCanvasOnPendingRaster: true,
    });
    assert.equal(publication.selectedId, fixtureSelection.id);
    assert.deepEqual(publication.viewport, stateBefore.viewport);
    assert.equal(publication.url, '#page=5:54&selection=9:1606');
    assert.equal(publication.status, '1 item selected. Zoom 125%.');
  });
  assert.deepEqual(state, stateBefore);
  assert.deepEqual(localOwners, {
    history: [{ label: 'baseline' }],
    persistenceWrites: 0,
    outboxWrites: 0,
  });

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(author), 'reload');
  assert.equal(
    reload.getMap('pages').get(baselinePage.id)?.backgroundColor,
    recovered,
  );
  assert.equal(
    reload.getMap('pages').get(baselinePage.id)?.backgroundVisible,
    true,
  );

  undoManager.destroy();
  author.destroy();
  receiver.destroy();
  reload.destroy();
});

test('active page background ingress reaches its direct Canvas clear owner before tile work', () => {
  const renderCanvas = sourceBetween(
    'function renderCanvas(forceFit = false, options = {})',
    'function render(forceFit = false, canvasOptions = {})',
  );
  const realtimePageObserver = sourceBetween(
    '// Page-map observer',
    'function applyRealtimeNodeSnapshot(nodesMap)',
  );

  assert.match(
    renderCanvas,
    /const page = currentPage\(\);[\s\S]*syncCanvasColorVariable\(page\);[\s\S]*sceneDocumentTileBackdropRasterFallbackActive/,
  );
  assert.match(
    realtimePageObserver,
    /applyRealtimePageEntry\(key, next\)[\s\S]*renderAfterRealtimePageMutation\(previousPageId\)/,
  );
  assert.doesNotMatch(
    realtimePageObserver,
    /requestAnimationFrame|queueMicrotask|setTimeout|pushLocalHistorySnapshot|persistLocalScene/,
  );
});

test('inactive peer page metadata updates Pages without navigating or recording history', () => {
  const baselinePages = [
    { id: 'page-active', name: 'Active', sort_index: 0 },
    { id: 'page-target', name: 'Target before', sort_index: 1 },
    { id: 'page-third', name: 'Third', sort_index: 2 },
  ];
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftPages = left.getMap('pages');
  const rightPages = right.getMap('pages');
  left.transact(() => {
    baselinePages.forEach((page) => leftPages.set(page.id, structuredClone(page)));
  }, 'baseline');
  connectDocs(left, right);

  const data = { pages: structuredClone(baselinePages) };
  const pageById = new Map(data.pages.map((page) => [page.id, page]));
  const nodeById = new Map([
    ['page-active', {
      id: 'page-active',
      type: 'CANVAS',
      name: 'Active',
      visible: true,
      parentPosition: 'a',
    }],
    ['page-target', {
      id: 'page-target',
      type: 'CANVAS',
      name: 'Target before',
      visible: true,
      parentPosition: 'b',
    }],
    ['page-third', {
      id: 'page-third',
      type: 'CANVAS',
      name: 'Third',
      visible: true,
      parentPosition: 'c',
    }],
    ['active-node', {
      id: 'active-node',
      pageId: 'page-active',
      parentId: 'page-active',
      type: 'RECTANGLE',
    }],
  ]);
  const childrenById = new Map([
    ['page-active', ['active-node']],
    ['page-target', []],
    ['page-third', []],
  ]);
  const pageNodeIds = new Map([
    ['page-active', ['active-node']],
    ['page-target', []],
    ['page-third', []],
  ]);
  const state = {
    pageId: 'page-active',
    selectedId: 'active-node',
    selectedLayerTreeId: 'active-node',
    selectedLayerTreeIds: ['active-node'],
    viewport: {
      scale: 1.25,
      panX: 320,
      panY: -180,
    },
  };
  const selectionBefore = structuredClone(state);
  const urlBefore = '#page=page-active&selection=active-node';
  const statusBefore = selectedStatusMessage();
  const localHistory = {
    entries: [{ label: 'baseline' }],
    index: 0,
  };
  const publications = [];
  const { isUserVisiblePage, userVisiblePages } = createVisibilityLockUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
    getPages: () => data.pages,
    sortPagesLikeFigma,
  });
  const harness = injectedRealtimePageObserver({
    data,
    pageById,
    childrenById,
    pageNodeIds,
    nodeById,
    state,
    selectionController: {
      commit() {
        throw new Error('an inactive page metadata update must not change selection');
      },
    },
    rt: { pages: leftPages },
    renderSidebar() {
      publications.push({
        surface: 'pages',
        pages: userVisiblePages().map((page) => ({
          id: page.id,
          name: page.name,
        })),
      });
    },
    render(forceFit, options) {
      publications.push({
        surface: 'canvas',
        forceFit,
        options,
        pageId: state.pageId,
        selection: {
          selectedId: state.selectedId,
          selectedLayerTreeId: state.selectedLayerTreeId,
          selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
        },
        viewport: { ...state.viewport },
        url: urlBefore,
        status: selectedStatusMessage(),
      });
    },
    isUserVisiblePage,
    userVisiblePages,
  });

  const leftVector = Y.encodeStateVector(left);
  right.transact(() => {
    rightPages.set('page-active', {
      id: 'page-active',
      name: 'Active',
      sort_index: 0,
    });
    rightPages.set('page-third', {
      id: 'page-third',
      name: 'Third',
      sort_index: 1,
    });
    rightPages.set('page-target', {
      id: 'page-target',
      name: 'Target renamed by peer',
      visible: false,
      sort_index: 2,
    });
  }, 'peer-page');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, leftVector),
    'remote-peer',
  );

  assert.deepEqual(data.pages.map((page) => page.id), [
    'page-active',
    'page-third',
    'page-target',
  ]);
  assert.deepEqual(pageById.get('page-target'), {
    id: 'page-target',
    name: 'Target renamed by peer',
    visible: false,
    sort_index: 2,
    nodeCount: 0,
    topLevelIds: [],
  });
  assert.deepEqual(publications, [
    {
      surface: 'pages',
      pages: [
        { id: 'page-active', name: 'Active' },
        { id: 'page-third', name: 'Third' },
      ],
    },
  ]);
  assert.equal(harness.applyingRealtimeUpdate(), false);
  assert.deepEqual(state, selectionBefore);
  assert.equal(urlBefore, '#page=page-active&selection=active-node');
  assert.equal(statusBefore, '1 item selected. Zoom 125%.');
  assert.deepEqual(localHistory, {
    entries: [{ label: 'baseline' }],
    index: 0,
  });

  left.destroy();
  right.destroy();
});

test('partial peer sort indexes insert visible and hidden pages into stable positions', () => {
  const baselinePages = [
    { id: 'page-active', name: 'Active' },
    { id: 'page-second', name: 'Second' },
    { id: 'page-third', name: 'Third' },
  ];
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftPages = left.getMap('pages');
  const rightPages = right.getMap('pages');
  left.transact(() => {
    baselinePages.forEach((page) => leftPages.set(page.id, structuredClone(page)));
  }, 'baseline');
  connectDocs(left, right);

  const data = { pages: structuredClone(baselinePages) };
  const pageById = new Map(data.pages.map((page) => [page.id, page]));
  const nodeById = new Map([
    ['page-active', {
      id: 'page-active',
      type: 'CANVAS',
      visible: true,
      parentPosition: 'a',
    }],
    ['page-second', {
      id: 'page-second',
      type: 'CANVAS',
      visible: true,
      parentPosition: 'b',
    }],
    ['page-third', {
      id: 'page-third',
      type: 'CANVAS',
      visible: true,
      parentPosition: 'c',
    }],
    ['active-node', {
      id: 'active-node',
      pageId: 'page-active',
      parentId: 'page-active',
      type: 'RECTANGLE',
    }],
  ]);
  const childrenById = new Map([
    ['page-active', ['active-node']],
    ['page-second', []],
    ['page-third', []],
  ]);
  const pageNodeIds = new Map([
    ['page-active', ['active-node']],
    ['page-second', []],
    ['page-third', []],
  ]);
  const state = {
    pageId: 'page-active',
    selectedId: 'active-node',
    selectedLayerTreeId: 'active-node',
    selectedLayerTreeIds: ['active-node'],
    viewport: {
      scale: 1.25,
      panX: 320,
      panY: -180,
    },
  };
  const stateBefore = structuredClone(state);
  const localHistory = {
    entries: [{ label: 'baseline' }],
    index: 0,
  };
  const publications = [];
  const { isUserVisiblePage, userVisiblePages } = createVisibilityLockUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
    getPages: () => data.pages,
    sortPagesLikeFigma,
  });
  const harness = injectedRealtimePageObserver({
    data,
    pageById,
    childrenById,
    pageNodeIds,
    nodeById,
    state,
    selectionController: {
      commit() {
        throw new Error('inserting an inactive page must not change selection');
      },
    },
    rt: { pages: leftPages },
    renderSidebar() {
      publications.push({
        surface: 'pages',
        pages: userVisiblePages().map((page) => ({
          id: page.id,
          name: page.name,
        })),
      });
    },
    render(forceFit, options) {
      publications.push({
        surface: 'canvas',
        forceFit,
        options,
        pageId: state.pageId,
        selection: {
          selectedId: state.selectedId,
          selectedLayerTreeId: state.selectedLayerTreeId,
          selectedLayerTreeIds: state.selectedLayerTreeIds.slice(),
        },
        viewport: { ...state.viewport },
        url: '#page=page-active&selection=active-node',
        status: selectedStatusMessage(),
      });
    },
    isUserVisiblePage,
    userVisiblePages,
  });

  const leftVector = Y.encodeStateVector(left);
  right.transact(() => {
    rightPages.set('page-visible-insert', {
      id: 'page-visible-insert',
      name: 'Visible peer page',
      sort_index: 1,
    });
    rightPages.set('page-hidden-insert', {
      id: 'page-hidden-insert',
      name: 'Hidden peer page',
      visible: false,
      sort_index: 3,
    });
  }, 'peer-page');
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, leftVector),
    'remote-peer',
  );

  assert.deepEqual(data.pages.map((page) => page.id), [
    'page-active',
    'page-visible-insert',
    'page-second',
    'page-hidden-insert',
    'page-third',
  ]);
  assert.deepEqual(pageById.get('page-visible-insert'), {
    id: 'page-visible-insert',
    name: 'Visible peer page',
    sort_index: 1,
  });
  assert.deepEqual(pageById.get('page-hidden-insert'), {
    id: 'page-hidden-insert',
    name: 'Hidden peer page',
    visible: false,
    sort_index: 3,
  });
  assert.deepEqual(publications, [
    {
      surface: 'pages',
      pages: [
        { id: 'page-active', name: 'Active' },
        { id: 'page-visible-insert', name: 'Visible peer page' },
        { id: 'page-second', name: 'Second' },
        { id: 'page-third', name: 'Third' },
      ],
    },
  ]);
  assert.equal(harness.applyingRealtimeUpdate(), false);
  assert.deepEqual(state, stateBefore);
  assert.deepEqual(localHistory, {
    entries: [{ label: 'baseline' }],
    index: 0,
  });

  left.destroy();
  right.destroy();
});

test('hiding the active page falls back atomically to the first visible page', () => {
  const baselinePages = [
    { id: 'page-active', name: 'Active', sort_index: 0 },
    { id: 'page-fallback', name: 'Fallback', sort_index: 1 },
  ];
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftPages = left.getMap('pages');
  const rightPages = right.getMap('pages');
  left.transact(() => {
    baselinePages.forEach((page) => leftPages.set(page.id, structuredClone(page)));
  }, 'baseline');
  connectDocs(left, right);

  const data = { pages: structuredClone(baselinePages) };
  const pageById = new Map(data.pages.map((page) => [page.id, page]));
  const nodeById = new Map([
    ['page-active', { id: 'page-active', type: 'CANVAS', visible: true }],
    ['page-fallback', { id: 'page-fallback', type: 'CANVAS', visible: true }],
    ['active-node', {
      id: 'active-node',
      pageId: 'page-active',
      parentId: 'page-active',
      type: 'RECTANGLE',
    }],
  ]);
  const childrenById = new Map([
    ['page-active', ['active-node']],
    ['page-fallback', []],
  ]);
  const pageNodeIds = new Map([
    ['page-active', ['active-node']],
    ['page-fallback', []],
  ]);
  const state = {
    pageId: 'page-active',
    selectedId: 'active-node',
    activeLocalObjectId: null,
    selectedLayerTreeId: 'active-node',
    selectedLayerTreeIds: ['active-node'],
    layerSelectionAnchorId: 'active-node',
    layerKeyboardNavigationActive: true,
    pendingScrollNodeId: null,
    pendingCenterNodeId: null,
    hoveredId: null,
    activeCommentId: null,
    viewport: {
      scale: 1.25,
      panX: 320,
      panY: -180,
    },
  };
  let url = '#page=page-active&selection=active-node';
  let status = selectedStatusMessage();
  const selectionPublications = [];
  const selectionController = createSelectionController(state, {
    onCommit(result) {
      selectionPublications.push(result.after);
      url = `#page=${state.pageId}`;
      status = canvasSelectionAccessibilitySemantics({
        targetKind: result.after.targetKind,
        zoomPercent: 125,
      }).statusMessage;
    },
  });
  const localHistory = {
    entries: [{ label: 'baseline' }],
    index: 0,
  };
  const publications = [];
  const { isUserVisiblePage, userVisiblePages } = createVisibilityLockUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
    getPages: () => data.pages,
    sortPagesLikeFigma,
  });
  const harness = injectedRealtimePageObserver({
    data,
    pageById,
    childrenById,
    pageNodeIds,
    nodeById,
    state,
    selectionController,
    rt: { pages: leftPages },
    renderSidebar() {
      publications.push({
        surface: 'pages',
        pages: userVisiblePages().map((page) => page.id),
      });
    },
    render(forceFit, options) {
      publications.push({
        surface: 'canvas',
        forceFit,
        options,
        pageId: state.pageId,
        selectedId: state.selectedId,
        viewportBeforeFit: { ...state.viewport },
        url,
        status,
      });
    },
    isUserVisiblePage,
    userVisiblePages,
  });

  const leftVector = Y.encodeStateVector(left);
  rightPages.set('page-active', {
    id: 'page-active',
    name: 'Active',
    visible: false,
    sort_index: 0,
  });
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, leftVector),
    'remote-peer',
  );

  assert.deepEqual(selectionPublications, [{
    targetKind: 'page',
    selectedId: 'page-fallback',
    activeLocalObjectId: null,
    selectedLayerTreeId: null,
    selectedLayerTreeIds: [],
    layerSelectionAnchorId: null,
    layerKeyboardNavigationActive: false,
    pendingScrollNodeId: null,
    pendingCenterNodeId: null,
    hoveredId: null,
    activeCommentId: null,
  }]);
  assert.deepEqual(harness.inspectorCancellations(), ['page-active']);
  assert.deepEqual(publications, [
    {
      surface: 'pages',
      pages: ['page-fallback'],
    },
    {
      surface: 'canvas',
      forceFit: true,
      options: undefined,
      pageId: 'page-fallback',
      selectedId: 'page-fallback',
      viewportBeforeFit: {
        scale: 1.25,
        panX: 320,
        panY: -180,
      },
      url: '#page=page-fallback',
      status: 'Page selected. Zoom 125%.',
    },
  ]);
  assert.equal(harness.applyingRealtimeUpdate(), false);
  assert.deepEqual(localHistory, {
    entries: [{ label: 'baseline' }],
    index: 0,
  });

  left.destroy();
  right.destroy();
});

test('hiding the last visible page keeps its current canvas and selection stable', () => {
  const baselinePages = [
    {
      id: 'page-already-hidden',
      name: 'Already hidden',
      visible: false,
      sort_index: 0,
    },
    {
      id: 'page-active',
      name: 'Active',
      sort_index: 1,
    },
  ];
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftPages = left.getMap('pages');
  const rightPages = right.getMap('pages');
  left.transact(() => {
    baselinePages.forEach((page) => leftPages.set(page.id, structuredClone(page)));
  }, 'baseline');
  connectDocs(left, right);

  const data = { pages: structuredClone(baselinePages) };
  const pageById = new Map(data.pages.map((page) => [page.id, page]));
  const nodeById = new Map([
    ['page-already-hidden', {
      id: 'page-already-hidden',
      type: 'CANVAS',
      visible: true,
    }],
    ['page-active', { id: 'page-active', type: 'CANVAS', visible: true }],
    ['active-node', {
      id: 'active-node',
      pageId: 'page-active',
      parentId: 'page-active',
      type: 'RECTANGLE',
    }],
  ]);
  const childrenById = new Map([
    ['page-already-hidden', []],
    ['page-active', ['active-node']],
  ]);
  const pageNodeIds = new Map([
    ['page-already-hidden', []],
    ['page-active', ['active-node']],
  ]);
  const state = {
    pageId: 'page-active',
    selectedId: 'active-node',
    selectedLayerTreeId: 'active-node',
    selectedLayerTreeIds: ['active-node'],
    viewport: {
      scale: 1.25,
      panX: 320,
      panY: -180,
    },
  };
  const stateBefore = structuredClone(state);
  const localHistory = {
    entries: [{ label: 'baseline' }],
    index: 0,
  };
  const publications = [];
  const { isUserVisiblePage, userVisiblePages } = createVisibilityLockUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
    getPages: () => data.pages,
    sortPagesLikeFigma,
  });
  const currentPage = injectedCurrentPage({
    state,
    pageById,
    data,
    isUserVisiblePage,
    userVisiblePages,
  });
  const harness = injectedRealtimePageObserver({
    data,
    pageById,
    childrenById,
    pageNodeIds,
    nodeById,
    state,
    selectionController: {
      commit() {
        throw new Error('no visible fallback must preserve the current selection');
      },
    },
    rt: { pages: leftPages },
    renderSidebar() {
      publications.push({
        surface: 'pages',
        pages: userVisiblePages().map((page) => page.id),
      });
    },
    render(forceFit, options) {
      publications.push({
        surface: 'canvas',
        forceFit,
        options,
        currentPageId: currentPage()?.id || null,
        pageId: state.pageId,
        selectedId: state.selectedId,
        viewport: { ...state.viewport },
        url: '#page=page-active&selection=active-node',
        status: selectedStatusMessage(),
      });
    },
    isUserVisiblePage,
    userVisiblePages,
  });

  const leftVector = Y.encodeStateVector(left);
  rightPages.set('page-active', {
    id: 'page-active',
    name: 'Active',
    visible: false,
    sort_index: 1,
  });
  Y.applyUpdateV2(
    left,
    Y.encodeStateAsUpdateV2(right, leftVector),
    'remote-peer',
  );

  assert.deepEqual(publications, [
    {
      surface: 'pages',
      pages: [],
    },
  ]);
  assert.equal(harness.applyingRealtimeUpdate(), false);
  assert.deepEqual(state, stateBefore);
  assert.deepEqual(localHistory, {
    entries: [{ label: 'baseline' }],
    index: 0,
  });

  left.destroy();
  right.destroy();
});

test('inactive page observer remains synchronous and outside local history owners', () => {
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const pageObserver = realtimeBinding.slice(
    realtimeBinding.indexOf('rt.pages.observeDeep'),
    realtimeBinding.lastIndexOf('      }'),
  );
  const renderAfter = sourceBetween(
    'function renderAfterRealtimePageMutation(previousPageId)',
    'function applyRealtimeNodeSnapshot(nodesMap)',
  );
  const applyPage = sourceBetween(
    'function applyRealtimePageEntry(pageId, value)',
    'function sortPagesBySortIndex()',
  );
  const reconcileVisibility = sourceBetween(
    'function reconcileActivePageAfterRealtimeVisibility(previousPageId = state.pageId)',
    'function sortPagesBySortIndex()',
  );
  const currentPage = sourceBetween(
    'function currentPage()',
    'function selectedNode()',
  );
  const applyLocation = sourceBetween(
    'function applyViewerLocationState(options = {})',
    'function setFileName(',
  );
  const deletePage = sourceBetween(
    'function deletePageCommand(pageId)',
    'function normalizeSiblingOrder(parentId)',
  );

  assert.match(
    pageObserver,
    /applyRealtimePageEntry\(key, next\)[\s\S]*sortPagesBySortIndex\(\);[\s\S]*renderSidebar\(\)[\s\S]*renderAfterRealtimePageMutation\(previousPageId\)/,
  );
  assert.doesNotMatch(
    pageObserver,
    /requestAnimationFrame|queueMicrotask|setTimeout|pushLocalHistorySnapshot|persistLocalScene/,
  );
  assert.match(
    renderAfter,
    /render\(false, \{\s*preserveViewportCamera: true,\s*preserveCurrentCanvasOnPendingRaster: true,\s*\}\)/,
  );
  assert.match(renderAfter, /if \(!activePageCanvasChanged\) \{[\s\S]*renderSidebarPanel[\s\S]*renderInspector[\s\S]*return;/);
  assert.doesNotMatch(
    renderAfter,
    /syncViewerLocation|syncCanvasApplicationAccessibilityTarget|selectionController\.commit|pushLocalHistorySnapshot|persistLocalScene/,
  );
  assert.doesNotMatch(applyPage, /pushLocalHistorySnapshot|persistLocalScene/);
  assert.match(
    reconcileVisibility,
    /const fallbackPage = userVisiblePages\(\)\[0\] \|\| null;[\s\S]*if \(!fallbackPage\?\.id\) \{[\s\S]*return false;[\s\S]*state\.pageId = fallbackPage\.id;[\s\S]*selectionController\.commit/,
  );
  assert.doesNotMatch(
    reconcileVisibility,
    /pushLocalHistorySnapshot|persistLocalScene/,
  );
  assert.match(
    currentPage,
    /userVisiblePages\(\)\[0\] \|\| page \|\| data\.pages\?\.\[0\] \|\| null/,
  );
  assert.match(
    applyLocation,
    /!isUserVisiblePage\(pageById\.get\(nextPageId\)\)/,
  );
  assert.match(
    deletePage,
    /if \(visiblePages\.length <= 1\) \{[\s\S]*At least one user-visible page must remain/,
  );
});
