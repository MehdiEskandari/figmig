import assert from 'node:assert/strict';
import { materializePrototypeReactQaRecords } from './editor-prototype-react-qa-fixture.mjs';

export const PLAYER_QA_NAME = 'Player Atomic private fixture';
export const PLAYER_QA_MARKER = 'editor-player-atomic-qa-v1';
export const PLAYER_QA_SESSION = 'figmig:editor-player-atomic-qa:v1';
export const PLAYER_QA_MANIFEST = '/player-atomic-qa-fixture.json';
export const PLAYER_QA_DOCUMENT = '00000000-0000-4000-8000-00000000b711';
export const PLAYER_QA_WORKSPACE = '00000000-0000-4000-8000-00000000b712';
export const PLAYER_QA_ACTOR = 'player-atomic-private-viewer';
export const PLAYER_QA_EXTERNAL = 'https://player-qa.example.test/target';
export const PLAYER_QA_A11Y_STORAGE = 'figmig:prototype-accessibility:v1';

const matrix = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const navigate = destinationId => ({ connectionType: 'INTERNAL_NODE', navigationType: 'NAVIGATE', destinationId,
  transitionType: 'INSTANT_TRANSITION', transitionDuration: 0, qaActionUnknown: { retained: ['native', 19, false] } });
const interaction = (id, action, event = { interactionType: 'ON_CLICK' }) => ({ id, stateManagementVersion: 1,
  event, actions: [action], qaInteractionUnknown: { retained: [id, 7, true] } });

/** Authored once before the actual loader/bootstrap, never installed through a
 * debug setter. Native runtime consumes complete ordinary manifest records. */
export function createEditorPlayerReactQaFixture() {
  const nodes = [];
  const add = (id, parentId, type, name, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId), ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    nodes.push({ id, parentId, pageId: parent?.pageId || parentId, type, kind: type, name,
      x: ax, y: ay, width, height, localWidth: width, localHeight: height,
      localTransform: matrix(x, y), absoluteTransform: matrix(ax, ay),
      visible: true, locked: false, opacity: 1, blendMode: 'NORMAL', cornerRadius: 0,
      sort_index: nodes.filter(node => node.parentId === parentId).length,
      fills: [{ type: 'SOLID', color: '#426EB0', opacity: 1, visible: true }], strokes: [], effects: [],
      prototypeInteractions: [], qaPrivate: { owner: id, deep: { retained: ['exact', 31, true] } }, ...extra });
  };
  const text = (id, parentId, name, x, y, width, characters, extra = {}) => add(id, parentId, 'TEXT', name, x, y, width, 24,
    { characters, text: characters, fontFamily: 'Arial', fontSize: 16, fontWeight: 400,
      lineHeight: 24, lineHeightUnit: 'PIXELS', textAlignHorizontal: 'LEFT', textAutoResize: 'NONE',
      fills: [{ type: 'SOLID', color: '#FFFFFF', opacity: 1, visible: true }], ...extra });
  add('player-a', 'player-page', 'FRAME', 'Alpha frame', 40, 40, 360, 800, { clipsContent: true, scrollDirection: 'VERTICAL',
    prototypeStartingPoint: { name: 'Alpha flow', description: 'Rich Alpha description',
      descriptionHtml: '<p>Alpha <strong>strong</strong> and <b>bold</b><br>line</p><div>Section</div><ul><li>First</li><li>Second</li></ul><ol><li>Ordered</li></ol><p><a href="https://player-qa.example.test/target">Safe link</a> <a href="javascript:alert(1)">Unsafe URL removed</a></p>',
      qaFlowPrivate: { keep: ['alpha', 2] } },
    prototypeInteractions: [interaction('key-alpha', navigate('player-b'), { interactionType: 'ON_KEY_DOWN',
      keyTrigger: { keyCodes: [75], triggerDevice: 'KEYBOARD' } })] });
  text('player-heading', 'player-a', 'Heading', 24, 20, 310, 'Alpha accessible content');
  add('player-click', 'player-a', 'RECTANGLE', 'Navigate to Beta', 24, 80, 145, 72,
    { accessibleName: 'Navigate to Beta', prototypeInteractions: [interaction('click-alpha', navigate('player-b'))] });
  add('player-press', 'player-a', 'RECTANGLE', 'Press opens Beta', 190, 80, 145, 72,
    { prototypeInteractions: [interaction('press-alpha', navigate('player-b'), { interactionType: 'MOUSE_DOWN' })] });
  add('player-drag', 'player-a', 'RECTANGLE', 'Drag opens Gamma', 24, 182, 145, 72,
    { prototypeInteractions: [interaction('drag-alpha', navigate('player-c'), { interactionType: 'DRAG' })] });
  add('player-overlay-trigger', 'player-a', 'RECTANGLE', 'Open overlay', 190, 182, 145, 72,
    { prototypeInteractions: [interaction('overlay-alpha', { connectionType: 'INTERNAL_NODE', navigationType: 'OVERLAY',
      destinationId: 'player-overlay', overlayPositionType: 'CENTER', transitionType: 'INSTANT_TRANSITION', transitionDuration: 0 })] });
  text('player-external-link', 'player-a', 'External link', 24, 294, 300, 'Open private link target',
    { hyperlinks: [{ url: PLAYER_QA_EXTERNAL }], prototypeInteractions: [interaction('external-alpha',
      { connectionType: 'URL', url: PLAYER_QA_EXTERNAL, openInNewTab: true })] });
  text('player-internal-link', 'player-a', 'Internal link', 24, 338, 300, 'Internal Beta link',
    { hyperlinks: [{ targetId: 'player-b' }] });
  add('player-scroll-content', 'player-a', 'RECTANGLE', 'Overflow content', 24, 730, 300, 400, { scrollBehavior: 'SCROLLS' });
  add('player-hidden', 'player-a', 'RECTANGLE', 'Hidden not semantic', 24, 440, 80, 60, { visible: false,
    prototypeInteractions: [interaction('hidden-alpha', navigate('player-c'))] });
  add('player-b', 'player-page', 'FRAME', 'Beta frame', 470, 40, 360, 800, { clipsContent: true, scrollDirection: 'NONE',
    fills: [{ type: 'SOLID', color: '#825BB7', opacity: 1, visible: true }],
    prototypeStartingPoint: { name: 'Beta flow', description: '', descriptionHtml: '', qaFlowPrivate: { keep: 'beta' } } });
  text('player-beta-heading', 'player-b', 'Beta heading', 24, 20, 310, 'Beta accessible content');
  add('player-back', 'player-b', 'RECTANGLE', 'Go back', 24, 80, 150, 72,
    { prototypeInteractions: [interaction('back-beta', { connectionType: 'BACK' })] });
  add('player-c', 'player-page', 'FRAME', 'Gamma frame', 900, 40, 360, 800, { clipsContent: true, scrollDirection: 'NONE',
    fills: [{ type: 'SOLID', color: '#5B8A5C', opacity: 1, visible: true }] });
  text('player-gamma-heading', 'player-c', 'Gamma heading', 24, 20, 310, 'Gamma without a named Flow');
  add('player-overlay', 'player-page', 'FRAME', 'Overlay frame', 1330, 40, 240, 180, { clipsContent: true,
    destinationIsOverlay: true, overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE',
    overlayBackgroundEnabled: true, overlayBackgroundColor: '#000000', overlayBackgroundOpacity: .4,
    prototypeInteractions: [interaction('close-overlay', { connectionType: 'CLOSE' })] });
  text('player-overlay-heading', 'player-overlay', 'Overlay heading', 12, 16, 200, 'Close overlay');
  add('player-other', 'player-other-page', 'FRAME', 'Other Page frame', 40, 40, 500, 360,
    { prototypeStartingPoint: { name: 'Other Page flow', description: 'Page scope retained', qaFlowPrivate: true } });
  text('player-other-heading', 'player-other', 'Other Page heading', 24, 20, 440, 'No preset on this Page');
  add('player-anonymous', 'player-anonymous-page', 'FRAME', 'Anonymous frame', 40, 40, 500, 360);
  text('player-anonymous-heading', 'player-anonymous', 'Anonymous heading', 24, 20, 440, 'No named Flow on this Page');
  add('player-custom', 'player-custom-page', 'FRAME', 'Custom device frame', 40, 40, 600, 400,
    { prototypeStartingPoint: { name: 'Custom device Flow', description: 'Custom viewport retained', qaFlowPrivate: true } });
  text('player-custom-heading', 'player-custom', 'Custom heading', 24, 20, 540, 'Custom viewport');
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  const pages = [['player-page', 'Player QA'], ['player-other-page', 'Other Page'], ['player-anonymous-page', 'Anonymous Page'], ['player-custom-page', 'Custom Page']].map(([id, name], sort_index) => ({
    id, name, sort_index, nodeCount: nodes.filter(node => node.pageId === id).length,
    topLevelIds: nodes.filter(node => node.parentId === id).map(node => node.id),
    bounds: { x: 0, y: 0, w: id === 'player-page' ? 1630 : id === 'player-custom-page' ? 700 : 600, h: 1200 },
    backgroundColor: '#E1E6EB', backgroundVisible: true, prototypeBackgroundColor: '#172A3C',
    ...(id === 'player-page' ? { prototypeDeviceValue: 'Android Large', prototypeDevice: {
      type: 'PRESET', size: { x: 360, y: 800 }, presetIdentifier: 'GOOGLE_ANDROID_L_GREY', rotation: 'NONE' },
      prototypeDeviceWidth: 360, prototypeDeviceHeight: 800, prototypeDeviceOrientation: 'PORTRAIT' }
      : id === 'player-custom-page' ? { prototypeDeviceValue: 'Custom', prototypeDevice: { type: 'CUSTOM', size: { x: 600, y: 400 }, rotation: 'NONE' },
        prototypeDeviceWidth: 600, prototypeDeviceHeight: 400, prototypeDeviceOrientation: 'PORTRAIT' }
      : { prototypeDeviceValue: 'No device' }), qaPagePrivate: { owner: id, retained: true },
  }));
  return { schemaVersion: 1, sourceFile: PLAYER_QA_NAME, meta: { file_name: PLAYER_QA_NAME, migration_fixture: PLAYER_QA_MARKER },
    pages, nodes, tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [],
    figmigEditorState: { version: 4, fileName: PLAYER_QA_NAME, pageId: 'player-page', activeTool: 'move', activeShape: 'rectangle',
      activeToolbarMode: 'design', localObjects: [], documentState: { updatedNodes: [], removedNodeIds: [], addedNodes: [] },
      historyState: { undo: [], redo: [] }, comments: [], pendingRealtimeMutations: [], pendingRealtimeNodeIds: [], rulerGuides: [], commentCardOffsets: [],
      viewport: { scale: .65, panX: 16, panY: 30 }, updatedAt: 1 } };
}

export const materializeEditorPlayerReactQaRecords = materializePrototypeReactQaRecords;

export function editorPlayerReactQaHref(origin, { surface = 'proto', start = 'player-a', mode = 'present', doc = false, scaling, contentScaling, extra = {} } = {}) {
  const url = new URL(`/${surface}/`, origin);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));assert.notEqual(url.port, '8123');
  url.searchParams.set('manifest', PLAYER_QA_MANIFEST);url.searchParams.set('audit', '1');
  if (doc) url.searchParams.set('doc', PLAYER_QA_DOCUMENT);
  if (start) { url.searchParams.set('prototype-flow-session', start);url.searchParams.set('prototype-flow-session-mode', mode); }
  if (scaling) url.searchParams.set('scaling', scaling);
  if (contentScaling) url.searchParams.set('content-scaling', contentScaling);
  for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, String(value));
  url.hash = new URLSearchParams({ page: { 'player-other': 'player-other-page', 'player-anonymous': 'player-anonymous-page', 'player-custom': 'player-custom-page' }[start] || 'player-page', ...(start ? { selection: start, mode: 'prototype', flow: start } : {}) }).toString();
  return url.href;
}

/** Explicit transport fixtures, not native command acknowledgements. There is
 * no document authoring API: only loader reads, declared session failure and
 * viewed/auth no-content bookkeeping. Unknown requests fail closed. */
export function playerQaApiResponse(pathname, search, method, origin, control = {}) {
  const base = `/v1/documents/${PLAYER_QA_DOCUMENT}`, workspace = `/v1/workspaces/${PLAYER_QA_WORKSPACE}`;
  const response = (status, body) => ({ status, body });
  if (!search && method === 'GET') {
    if (pathname === '/v1/me') return response(200, { id: PLAYER_QA_ACTOR, display_name: 'Private Player viewer', email: 'player@example.test' });
    if (pathname === '/v1/me/feature-flags') return response(200, { flags: { public_share: false } });
    if (pathname === '/v1/me/notification-prefs') return response(200, { preferences: {} });
    if (pathname === base) return control.documentStatus ? response(control.documentStatus, { message: 'Declared private document access revocation' })
      : response(200, { id: PLAYER_QA_DOCUMENT, workspace_id: PLAYER_QA_WORKSPACE, name: PLAYER_QA_NAME,
        owner_user_id: 'private-other-owner', your_role: control.role || 'viewer', kind: 'design', schema_version: 1,
        document_revision: 1, manifest_url: new URL(PLAYER_QA_MANIFEST, origin).href });
    if (pathname === workspace) return response(200, { id: PLAYER_QA_WORKSPACE, name: 'Private Player workspace', your_role: control.role || 'viewer' });
    if (pathname === `${base}/edit-requests/mine`) return response(200, { request: null });
    const list = new Map(['viewers', 'versions', 'branches', 'comments', 'share', 'edit-requests']
      .map(key => [`${base}/${key}`, key === 'share' ? 'shares' : key === 'edit-requests' ? 'requests' : key]));
    for (const key of ['members', 'projects']) list.set(`${workspace}/${key}`, key);
    if (list.has(pathname)) return response(200, { [list.get(pathname)]: [] });
  }
  if (method === 'GET' && pathname === `${workspace}/members` && search === '?limit=200') return response(200, { members: [] });
  if (!search && method === 'POST' && pathname === `${base}/session`) return response(503, { message: 'Private Player fixture has no realtime provider' });
  if (!search && method === 'POST' && [ `${base}/viewed`, '/v1/auth/job-assets/session' ].includes(pathname)) return response(204, null);
  return null;
}
