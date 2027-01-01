import assert from 'node:assert/strict';
import { createPrototypeReactQaFixture, materializePrototypeReactQaRecords,
  PROTOTYPE_QA_NAME, PROTOTYPE_QA_MANIFEST, PROTOTYPE_QA_MARKER, PROTOTYPE_QA_SESSION,
  PROTOTYPE_QA_VIEW_DOCUMENT, installPrototypeReactQaReadonlyServices } from './editor-prototype-react-qa-fixture.mjs';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';

export { PROTOTYPE_QA_NAME, PROTOTYPE_QA_MANIFEST, PROTOTYPE_QA_MARKER, PROTOTYPE_QA_SESSION,
  PROTOTYPE_QA_VIEW_DOCUMENT, installPrototypeReactQaReadonlyServices };
export const DEV_QA_MARKER = 'editor-dev-mode-atomic-qa-v1';
export const DEV_QA_IDS = Object.freeze({ layout: 'dev-layout', text: 'dev-text', react: 'dev-react', swift: 'dev-swift',
  compose: 'dev-compose', plain: 'dev-plain', noColors: 'dev-no-colors', vector: 'dev-vector', image: 'dev-image',
  png: 'dev-png', svg: 'dev-svg', zip: 'dev-zip', local: 'dev-local-rectangle', localText: 'dev-local-text' });
const matrix = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const solid = (color, opacity = 1) => ({ type: 'SOLID', color, opacity, visible: true, qaDevPaint: { retain: ['paint', 7, true] } });
const preset = (format, suffix = '') => ({ format, constraint: '1x', constraintMode: 'scale', constraintValue: 1, suffix,
  colorProfile: 'sRGB', imageResampling: 'Detailed', ignoreOverlappingLayers: true, includeBoundingBox: false,
  privateDevPreset: { retain: [format, false, 8] } });

/** All enrichment is manifest input before the real loader bootstraps. No
 * runtime record/selection/history/permission/ACK is installed by this fixture. */
export function createEditorDevModeReactQaFixture() {
  const fixture = createPrototypeReactQaFixture();
  fixture.meta.dev_migration_fixture = DEV_QA_MARKER;
  for (const id of ['qa-frame-a', 'qa-frame-b', 'qa-locked']) fixture.nodes.find(node => node.id === id).devModeReady = true;
  fixture.nodes.find(node => node.id === 'qa-frame-b').devModeCompleted = true;
  const add = (id, name, type, x, y, width, height, extra = {}) => {
    fixture.nodes.push({ id, parentId: 'qa-frame-a', pageId: 'qa-page', name, type, kind: type,
      visible: true, locked: false, opacity: 1, blendMode: 'NORMAL', cornerRadius: 0,
      x: x + 40, y: y + 40, width, height, localWidth: width, localHeight: height,
      localTransform: matrix(x, y), absoluteTransform: matrix(x + 40, y + 40),
      sort_index: fixture.nodes.length, fills: [solid('#426EB0')], strokes: [], effects: [], prototypeInteractions: [],
      qaPrivate: { owner: id, nested: { keep: ['dev', 13, false] } }, ...extra });
  };
  add(DEV_QA_IDS.layout, 'Primary <Button> & "layout"', 'FRAME', 18.125, 28.375, 160.555, 48.125, {
    layoutMode: 'HORIZONTAL', itemSpacing: 8.126, paddingTop: 12.125, paddingRight: 16.25,
    paddingBottom: 10.625, paddingLeft: 14.75, primaryAxisAlignItems: 'CENTER', counterAxisAlignItems: 'CENTER',
    cornerRadius: 8.25, opacity: .75, rotation: 0, strokeWeight: 1.125,
    fills: [solid('#FF0000', .5), { ...solid('#DEAD00'), visible: false }, solid('#FF0000', .5),
      { type: 'GRADIENT_LINEAR', visible: true, opacity: .8, gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
        stops: [{ position: 0, color: '#0000FF', qaDevStop: true }, { position: 1, color: '#00FF0080' }], qaDevPaint: { retain: 'gradient' } }],
    strokes: [solid('#FFFFFF', .25), { ...solid('#DEADFF'), visible: false }],
    effects: [{ type: 'DROP_SHADOW', color: '#11223388', radius: 4.25, spread: 1.5, offset: { x: 2.5, y: 3.75 }, visible: true,
      qaDevEffect: { retain: ['effect', 2] } }, { type: 'DROP_SHADOW', color: '#FF00FF', visible: false }],
  });
  add(DEV_QA_IDS.text, 'Typography "title" & <copy>', 'TEXT', 20, 95, 180, 30, {
    text: 'Exact <text> & "quotes"', fontFamily: 'Arial', fontStyle: 'Italic', fontWeight: 400, fontSize: 18,
    lineHeight: 26, lineHeightUnit: 'PIXELS', letterSpacing: 1.25, textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP',
    textAutoResize: 'NONE', fills: [solid('#426EB0')] });
  add(DEV_QA_IDS.react, 'Mapped React', 'RECTANGLE', 20, 140, 96, 48, {
    componentProperties: { Label: { value: 'A <label> & "quote"' }, Disabled: { value: false }, Count: { value: 3 } },
    codeConnect: { componentName: 'Button', language: 'React', filePath: 'src/Button.tsx', sourceUrl: 'https://example.test/Button', importPath: '@product/ui',
      props: { Label: { codeName: 'label' }, Disabled: { codeName: 'disabled', defaultValue: true }, Count: { codeName: 'count' } }, qaDevMapping: { retain: true } } });
  add(DEV_QA_IDS.swift, 'Mapped Swift', 'RECTANGLE', 126, 140, 96, 48, { componentProperties: { Label: { value: 'Continue' } },
    mainComponent: { name: 'Native Button', code_connect: { componentName: 'NativeButton', language: 'SwiftUI', source_url: 'https://example.test/NativeButton',
      props: { Label: { codeName: 'title' } }, qaDevMapping: { retain: true } } } });
  add(DEV_QA_IDS.compose, 'Mapped Compose', 'RECTANGLE', 20, 195, 96, 48, {
    component: { codeComponent: { name: 'ActionButton', platform: 'android', package: 'com.example.ui',
      propMappings: [{ designName: 'Missing', parameter: 'enabled', defaultValue: false }], qaDevMapping: { retain: 'alias' } } } });
  add(DEV_QA_IDS.plain, 'Unmapped', 'RECTANGLE', 126, 195, 96, 48);
  add(DEV_QA_IDS.noColors, 'No colors', 'RECTANGLE', 20, 250, 64, 32, { fills: [], strokes: [], effects: [] });
  add(DEV_QA_IDS.vector, 'Vector fallback', 'VECTOR', 92, 250, 64, 32, {
    vectorPaths: [{ data: 'M0 0H64V32H0Z', windingRule: 'NONZERO', qaDevPath: { keep: true } }] });
  // Same-origin self-contained SVG image; the real renderer decodes these bytes.
  const image = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="8" height="8"%3E%3Cpath fill="%23426eb0" d="M0 0h8v8H0z"/%3E%3C/svg%3E';
  fixture.imageMap['dev-private-image'] = image;
  add(DEV_QA_IDS.image, 'Image asset', 'RECTANGLE', 164, 250, 64, 32, {
    fills: [{ type: 'IMAGE', visible: true, opacity: 1, name: 'Private image', imageRef: 'dev-private-image', imageUrl: image,
      scaleMode: 'FILL', qaDevPaint: { retain: 'image' } }] });
  add(DEV_QA_IDS.png, 'Dev PNG', 'RECTANGLE', 20, 245, 80, 48, { exportSettings: [preset('PNG')] });
  add(DEV_QA_IDS.svg, 'Dev SVG', 'RECTANGLE', 110, 245, 80, 48, { exportSettings: [preset('SVG')] });
  add(DEV_QA_IDS.zip, 'Dev Bundle', 'RECTANGLE', 20, 190, 80, 48, { exportSettings: [preset('SVG', '@vector'), preset('PNG', '@bitmap')] });
  for (const node of fixture.nodes) node.childCount = fixture.nodes.filter(child => child.parentId === node.id).length;
  for (const page of fixture.pages) page.nodeCount = fixture.nodes.filter(node => node.pageId === page.id).length;
  const locals = [{ id: DEV_QA_IDS.local, pageId: 'qa-page', parentId: 'qa-frame-b', kind: 'rectangle', type: 'RECTANGLE',
    label: 'Local Dev rectangle', x: 465, y: 85, width: 80, height: 48, fill: '#426EB0', fills: [solid('#426EB0')],
    exportSettings: [preset('SVG')], qaDevLocal: { retain: ['local', true] } },
  { id: DEV_QA_IDS.localText, pageId: 'qa-page', parentId: 'qa-frame-b', kind: 'text', type: 'TEXT', label: 'Local Dev text',
    text: 'Local <text> & copy', x: 465, y: 150, width: 180, height: 30, fontFamily: 'Arial', fontStyle: 'Regular', fontWeight: 400,
    fontSize: 18, lineHeight: 26, lineHeightPx: 26, lineHeightUnit: 'PIXELS', letterSpacing: 0, letterSpacingUnit: 'PIXELS',
    textAutoResize: 'NONE', textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP', fill: '#426EB0', fills: [solid('#426EB0')],
    qaDevLocal: { retain: ['text', false] } }];
  const tools = createLocalObjectRecordUtils({ state: { localObjects: locals }, pageById: new Map(fixture.pages.map(page => [page.id, page])),
    currentPage: () => fixture.pages[0], sanitizeLocalObjectParentId: value => value, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#E1E6EB', rgbaParts: () => ({ r: 225, g: 230, b: 235, a: 1 }) });
  fixture.figmigEditorState = { version: 4, updatedAt: 1, fileName: PROTOTYPE_QA_NAME, comments: [], rulerGuides: [],
    documentState: null, pageState: null, historyState: { undo: [], redo: [] }, pendingRealtimeMutations: [], pendingRealtimeNodeIds: [],
    localObjects: tools.normalizeLocalObjectsCollection(locals) };
  return JSON.parse(JSON.stringify(fixture));
}

/** Preserve the shared canonical delta expansion. Only the initial null scene
 * uses manifest locals; any persisted scene owns its complete local collection. */
export function materializeEditorDevModeReactQaRecords(fixture, scene) {
  assert.equal(fixture.meta.dev_migration_fixture, DEV_QA_MARKER);
  const records = materializePrototypeReactQaRecords(fixture, scene);
  if (scene === null) records.locals = structuredClone(fixture.figmigEditorState.localObjects);
  return records;
}

/** Declared service failure only: the ordinary native exporter falls back to
 * its real browser renderer/codec. No export job success or download is faked.
 * Install after the shared readonly loader transport in one init-script. */
export function installDevModeReadonlyExportFailureTransport() {
  const url = new URL(location.href), id = '00000000-0000-4000-8000-00000000a711';
  if (!window.__prototypeAtomicQaReadonlyTransport || url.port === '8123'
    || url.searchParams.getAll('doc').join() !== id || url.searchParams.getAll('manifest').join() !== '/prototype-atomic-qa-fixture.json') return false;
  const nativeFetch = window.fetch.bind(window);
  const evidence = window.__devQaReadonlyExportTransport = { calls: [], unexpected: [] };
  window.fetch = (input, init = {}) => {
    const request = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    const method = String(init.method || input?.method || 'GET').toUpperCase();
    if (request.origin !== url.origin || request.pathname !== `/v1/documents/${id}/jobs` || method !== 'POST') return nativeFetch(input, init);
    let body;try { body = JSON.parse(init.body); } catch { /* Reject unknown body below. */ }
    const entry = { path: request.pathname, method, body };evidence.calls.push(entry);
    if (request.search === '' && body?.kind === 'export' && body.payload?.page_id === 'qa-page'
      && body.payload.format === 'png' && body.payload.scale === 1 && JSON.stringify(body.payload.node_ids) === '["dev-png"]') {
      return Promise.resolve(new Response(JSON.stringify({ message: 'Declared private viewer export service unavailable; use browser fallback' }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }));
    }
    evidence.unexpected.push(entry);
    return Promise.resolve(new Response(JSON.stringify({ message: 'Unknown Dev viewer export fixture request' }), { status: 501, headers: { 'Content-Type': 'application/json' } }));
  };
  return true;
}
