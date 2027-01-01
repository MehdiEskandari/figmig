import assert from 'node:assert/strict';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';

export const PROTOTYPE_QA_NAME = 'Prototype Atomic private fixture';
export const PROTOTYPE_QA_MARKER = 'editor-prototype-atomic-qa-v1';
export const PROTOTYPE_QA_SESSION = 'figmig:editor-prototype-atomic-qa:v1';
export const PROTOTYPE_QA_MANIFEST = '/prototype-atomic-qa-fixture.json';
export const PROTOTYPE_QA_VIEW_DOCUMENT = '00000000-0000-4000-8000-00000000a711';
export const PROTOTYPE_QA_WORKSPACE = '00000000-0000-4000-8000-00000000a712';
const matrix = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });

/** A new manifest, never a mutation of a human document. All native records
 * carry sentinels outside the authored field so complete-record drift is visible. */
export function createPrototypeReactQaFixture() {
  const nodes = [];
  const add = (id, parentId, type, name, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId), ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    nodes.push({ id, parentId, pageId: parent?.pageId || parentId, name, type, kind: type,
      visible: true, locked: false, opacity: 1, blendMode: 'NORMAL', cornerRadius: 0,
      x: ax, y: ay, width, height, localWidth: width, localHeight: height,
      localTransform: matrix(x, y), absoluteTransform: matrix(ax, ay),
      sort_index: nodes.filter(node => node.parentId === parentId).length,
      fills: [{ type: 'SOLID', color: '#426EB0', opacity: 1, visible: true }], strokes: [], effects: [], prototypeInteractions: [],
      qaPrivate: { owner: id, nested: { keep: ['a', 3, true] } }, ...extra });
  };
  add('qa-frame-a', 'qa-page', 'FRAME', 'Alpha frame', 40, 40, 300, 300, {
    clipsContent: true, scrollDirection: 'VERTICAL',
    prototypeStartingPoint: { name: 'Alpha flow', description: 'Original description',
      descriptionHtml: '<p>Original <strong>description</strong></p>', qaFlowPrivate: { keep: 'alpha' } },
    prototypeInteractions: [{ id: 'qa-interaction-a', stateManagementVersion: 1,
      event: { interactionType: 'ON_CLICK' }, qaInteractionPrivate: { keep: 17 },
      actions: [{ connectionType: 'INTERNAL_NODE', navigationType: 'NAVIGATE', destinationId: 'qa-frame-b',
        transitionType: 'INSTANT_TRANSITION', transitionDuration: 0, qaActionPrivate: ['keep', 'exact'] }] }],
  });
  add('qa-direct', 'qa-frame-a', 'RECTANGLE', 'Direct scroll child', 30, 35, 100, 85, { scrollBehavior: 'SCROLLS' });
  add('qa-nested', 'qa-frame-a', 'FRAME', 'Nested scroll frame', 160, 90, 100, 120, { clipsContent: true, scrollDirection: 'NONE', scrollBehavior: 'SCROLLS' });
  add('qa-deep', 'qa-nested', 'RECTANGLE', 'Deep fixed disabled', 10, 10, 90, 190, { scrollBehavior: 'SCROLLS' });
  add('qa-empty-nested', 'qa-frame-a', 'FRAME', 'Nested empty overflow disabled', 20, 230, 80, 40, { scrollBehavior: 'SCROLLS' });
  add('qa-video', 'qa-frame-a', 'RECTANGLE', 'Video controls', 160, 225, 110, 65, {
    fills: [{ type: 'VIDEO', visible: true, opacity: 1 }],
    videoPlayback: { autoplay: true, loop: true, muted: false, showControls: false, startTimeMs: 0, endTimeMs: 0, playbackRate: 1 },
  });
  add('qa-frame-b', 'qa-page', 'FRAME', 'Beta frame', 420, 40, 280, 300, { clipsContent: true, scrollDirection: 'NONE' });
  add('qa-beta-child', 'qa-frame-b', 'RECTANGLE', 'Beta preserved child', 25, 25, 130, 350);
  add('qa-empty', 'qa-page', 'FRAME', 'Empty overflow disabled', 40, 405, 190, 130, { scrollDirection: 'NONE' });
  add('qa-locked', 'qa-page', 'FRAME', 'Locked frame', 280, 405, 170, 130, { locked: true,
    prototypeStartingPoint: { name: 'Locked flow', description: 'Keep locked', qaFlowPrivate: true },
    prototypeInteractions: [{ id: 'qa-locked-interaction', stateManagementVersion: 1, event: { interactionType: 'ON_CLICK' }, actions: [{ connectionType: 'BACK' }] }] });
  add('qa-locked-child', 'qa-locked', 'RECTANGLE', 'Effectively locked child', 20, 20, 80, 50);
  add('qa-components', 'qa-page', 'FRAME', 'Component set branch', 490, 405, 190, 130, { kind: 'COMPONENT_SET' });
  add('qa-variant', 'qa-components', 'SYMBOL', 'State=Default', 20, 20, 100, 70);
  add('qa-other-frame', 'qa-other-page', 'FRAME', 'Other page flow', 35, 35, 230, 190, {
    prototypeStartingPoint: { name: 'Other page flow', description: 'Other page kept' },
  });
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  const pages = [['qa-page', 'Prototype QA'], ['qa-other-page', 'Other page']].map(([id, name], sort_index) => ({
    id, name, sort_index, nodeCount: nodes.filter(node => node.pageId === id).length,
    topLevelIds: nodes.filter(node => node.parentId === id).map(node => node.id),
    bounds: { x: 0, y: 0, w: 780, h: 620 }, backgroundColor: '#E1E6EB', backgroundVisible: true,
    prototypeDeviceValue: 'No device', prototypeBackgroundColor: '#172A3C',
  }));
  return { schemaVersion: 1, sourceFile: PROTOTYPE_QA_NAME,
    meta: { file_name: PROTOTYPE_QA_NAME, migration_fixture: PROTOTYPE_QA_MARKER },
    pages, nodes, tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [] };
}

export function prototypeReactQaUrl(href, { viewer = false } = {}) {
  const url = new URL(href);
  assert.equal(url.protocol, 'http:'); assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.notEqual(url.port, '8123', 'Never attach to the human converter/browser');
  assert.equal(url.pathname, '/design/'); assert.deepEqual(url.searchParams.getAll('manifest'), [PROTOTYPE_QA_MANIFEST]);
  assert.deepEqual(url.searchParams.getAll('audit'), ['1']);
  assert.deepEqual(url.searchParams.getAll('doc'), viewer ? [PROTOTYPE_QA_VIEW_DOCUMENT] : []);
  for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit', ...(viewer ? ['doc'] : [])].includes(key), `Unexpected private QA parameter ${key}`);
  return url;
}

// Independent persisted-Page schema expectation. Native persistence deliberately
// stores this schema, not every decoder/Page private field. No write oracle used.
export function prototypeQaPersistedPage(page) {
  return JSON.parse(JSON.stringify(Object.fromEntries([
    'id', 'name', 'insertAfterPageId', 'sort_index', 'bounds', 'backgroundColor', 'background',
    'backgroundVisible', 'variableModeBySet', 'prototypeBackgroundColor', 'prototypeDevice',
    'prototypeDeviceValue', 'prototypeDeviceOrientation', 'prototypeDeviceWidth', 'prototypeDeviceHeight', 'exportSettings',
  ].map(key => [key, page[key]]))));
}

export function materializePrototypeReactQaRecords(fixture, scene) {
  const documents = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
  assert.equal(scene?.documentState?.addedNodes?.length || 0, 0, 'Prototype cannot invent document records');
  assert.equal(scene?.documentState?.removedNodeIds?.length || 0, 0, 'Prototype cannot delete document records');
  for (const delta of scene?.documentState?.updatedNodes || []) {
    assert.ok(documents.has(delta.id), `Foreign record ${delta.id}`);
    documents.set(delta.id, expandPersistedNodeRecord(delta, documents.get(delta.id)));
  }
  const pages = scene?.pageState?.pages || fixture.pages.map(prototypeQaPersistedPage);
  assert.deepEqual(pages.map(page => page.id).sort(), fixture.pages.map(page => page.id).sort(), 'No Page membership changes');
  assert.deepEqual(scene?.pageState?.removedPageIds || [], []);
  return { documents: [...documents.values()].sort((a, b) => a.id.localeCompare(b.id)),
    pages: structuredClone(pages).sort((a, b) => a.id.localeCompare(b.id)), locals: structuredClone(scene?.localObjects || []) };
}

/** Loader transport fixture only. Native loader consumes viewer role normally;
 * no runtime permission setters, command overrides or fake mutation successes. */
export function installPrototypeReactQaReadonlyServices(options) {
  const url = new URL(location.href), id = '00000000-0000-4000-8000-00000000a711', workspace = '00000000-0000-4000-8000-00000000a712';
  // The Canvas fixture can explicitly include its native inline-preview child.
  // Existing callers keep the original three-parameter whitelist. This opt-in
  // accepts only the exact private Alpha Flow and preview mode, never a new
  // document, provider, mutation result or runtime permission override.
  const inlinePreview = options?.inlinePreviewNodeId === 'qa-frame-a'
    && url.searchParams.getAll('prototype-flow-session').join() === 'qa-frame-a'
    && url.searchParams.getAll('prototype-flow-session-mode').join() === 'preview';
  const allowedKeys = ['manifest', 'audit', 'doc', ...(inlinePreview ? ['prototype-flow-session', 'prototype-flow-session-mode'] : [])];
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.port === '8123'
    || url.pathname !== '/design/' || url.searchParams.getAll('doc').join() !== id
    || url.searchParams.getAll('manifest').join() !== '/prototype-atomic-qa-fixture.json'
    || url.searchParams.getAll('audit').join() !== '1'
    || [...url.searchParams.keys()].some(key => !allowedKeys.includes(key))
    || sessionStorage.getItem('figmig:editor-prototype-atomic-qa:v1') !== 'editor-prototype-atomic-qa-v1') return false;
  const nativeFetch = window.fetch.bind(window), base = `/v1/documents/${id}`;
  const evidence = window.__prototypeAtomicQaReadonlyTransport = { calls: [], unexpected: [] };
  const response = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  window.FIGMA_API_BASE = url.origin;
  window.fetch = (input, init = {}) => {
    const request = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    if (request.origin !== url.origin || !request.pathname.startsWith('/v1/')) return nativeFetch(input, init);
    const path = request.pathname, method = String(init.method || input?.method || 'GET').toUpperCase();
    evidence.calls.push({ path, method });
    if (method === 'GET' && path === `/v1/workspaces/${workspace}/members` && request.search === '?limit=200') return Promise.resolve(response(200, { members: [] }));
    if (!request.search) {
      if (method === 'GET' && path === '/v1/me') return Promise.resolve(response(200, { id: 'prototype-atomic-qa-viewer', display_name: 'Private viewer', email: 'viewer@example.test' }));
      if (method === 'GET' && path === '/v1/me/feature-flags') return Promise.resolve(response(200, { flags: { public_share: false } }));
      if (method === 'GET' && path === '/v1/me/notification-prefs') return Promise.resolve(response(200, { preferences: {} }));
      if (method === 'POST' && path === '/v1/auth/job-assets/session') return Promise.resolve(response(204));
      if (method === 'GET' && path === base) return Promise.resolve(response(200, { id, workspace_id: workspace,
        name: 'Prototype Atomic private fixture', owner_user_id: 'different-owner', your_role: 'viewer', kind: 'design',
        schema_version: 1, document_revision: 1, manifest_url: new URL('/prototype-atomic-qa-fixture.json', url).href }));
      if (method === 'POST' && path === `${base}/session`) return Promise.resolve(response(503, { message: 'Private readonly fixture has no realtime provider' }));
      if (method === 'POST' && path === `${base}/viewed`) return Promise.resolve(response(204));
      if (method === 'GET' && path === `/v1/workspaces/${workspace}`) return Promise.resolve(response(200, { id: workspace, name: 'Private viewer workspace', your_role: 'viewer' }));
      const lists = new Map(['viewers', 'versions', 'branches', 'comments', 'share', 'edit-requests'].map(key => [`${base}/${key}`, key === 'share' ? 'shares' : key === 'edit-requests' ? 'requests' : key]));
      for (const key of ['members', 'projects']) lists.set(`/v1/workspaces/${workspace}/${key}`, key);
      if (method === 'GET' && lists.has(path)) return Promise.resolve(response(200, { [lists.get(path)]: [] }));
      if (method === 'GET' && path === `${base}/edit-requests/mine`) return Promise.resolve(response(200, { request: null }));
    }
    evidence.unexpected.push({ path, method }); return Promise.resolve(response(501, { message: 'Unknown readonly fixture API' }));
  };
  return true;
}
