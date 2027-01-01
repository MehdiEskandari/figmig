import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { BUILTIN_PROVIDER_FILL_STYLE_CATALOGS } from '../apps/viewer_app/viewer-app/provider-fill-style-catalogs.js';
import { autocorrectColorForContrast, contrastRatio } from '../apps/viewer_app/viewer-app/color-contrast-utils.js';

export const INSPECTOR_FILL_FIXTURE_NAME = 'Inspector Fill migration fixture';
export const INSPECTOR_FILL_FIXTURE_MARKER = 'editor-inspector-fill-v1';
const SESSION = 'figmig:editor-inspector-fill-fixture:v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const solid = (color, opacity = 1, blendMode = 'NORMAL') => ({ type: 'SOLID', color, opacity, visible: true, blendMode });

export const INSPECTOR_FILL_REACT_SELECTORS = Object.freeze({
  section: '[data-design-section="fill"][data-inspector-fill="react"]',
  row: '.design-fill-row[data-inspector-fill-row="fills"]',
  sourceIndex: 'data-inspector-fill-index',
  reorder: '[data-inspector-fill-reorder]',
  add: '[data-inspector-fill-action="add"]',
  openEditor: '[data-inspector-fill-action="open-editor"]',
  hex: '[data-inspector-fill-field="hex"]',
  opacity: '[data-inspector-fill-field="opacity"]',
  picker: '[data-paint-host-surface="main"] [data-paint-editor-root="true"]',
  pickerHex: '[data-paint-editor-field="hex"]',
  pickerOpacity: '[data-paint-editor-field="opacity"]',
  gradientColor: '[data-paint-editor-gradient-field="color"]',
  firstGradientColor: '[data-paint-editor-stop="0"] [data-paint-editor-gradient-field="color"]',
});

export function inspectorFillUsesReact(env = process.env) {
  const react = env.FIGMIG_EDITOR_INSPECTOR_FILL_LEGACY_BASELINE !== '1';
  assert.ok(react || env.FIGMIG_EDITOR_INSPECTOR_FILL_REACT !== '1', 'Fill React and archived legacy baseline modes are mutually exclusive');
  return react;
}

// Read-only public bridge/DOM evidence. This is serialized only after the exact
// fixture guard; repeat its private URL/session boundary before inspecting UI.
export function readInspectorFillOwnerEvidence({ definitions = false } = {}) {
  const url = new URL(location.href);
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.pathname !== '/design/' || url.searchParams.get('audit') !== '1'
    || url.searchParams.getAll('audit').length !== 1 || url.searchParams.getAll('manifest').length !== 1
    || !['/fixture.json', '/inspector-fill-fixture.json'].includes(url.searchParams.get('manifest'))
    || ['doc', 'branch', 'branch-id', 'version', 'version-id', 'share', 'share-token', 'prototype-flow-session',
      'prototype-flow-session-mode', 'node-id', 'user', 'token'].some(key => url.searchParams.has(key))
    || sessionStorage.getItem('figmig:editor-inspector-fill-fixture:v1') !== '1') throw Error('Fill evidence requires its exact private fixture');
  const count = selector => document.querySelectorAll(selector).length;
  const evidence = {
    ready: window.FigmigEditorUI?.isInspectorFillReady?.() === true,
    paintReady: window.FigmigEditorUI?.isPaintEditorReady?.('fills') === true,
    open: window.FigmigEditorUI?.isPaintEditorOpen?.('fills') === true,
    sections: count('#inspector-body [data-design-section="fill"]'),
    reactSections: count('#inspector-body [data-design-section="fill"][data-inspector-fill="react"]'),
    hosts: count('#editor-inspector-fill-root [data-editor-inspector-fill-host="react"]'),
    main: count('[data-paint-host-surface="main"] [data-paint-editor-root="true"]'),
    total: count('[data-paint-editor-root="true"]'),
    legacyPickers: count('[data-color-picker-popover^="fills-"]'),
    legacyRows: count('#inspector-body [data-design-section="fill"] [data-layer-collection="fills"]'),
    legacyActive: window.FigmaViewerRuntime.getStateSnapshot().activeColorEditor?.collection === 'fills',
  };
  if (definitions) {
    const host = '[data-editor-paint-host="react"]';
    const definition = `${host} > [data-paint-host-surface="definition"]`;
    const custom = `${definition} [data-paint-definition-custom-host="true"]`;
    evidence.definitionOwners = {
      hosts: count(host), surfaces: count(definition), forms: count(`${definition} [data-paint-nested-definition="true"]`),
      parent: count(`${host} > [data-paint-host-surface="main"] > [data-paint-editor-root="true"]`),
      parentStop: count(`${host} > [data-paint-host-surface="stop"] > [data-paint-editor-root="true"]`),
      aliases: count(`${definition} [data-paint-nested-alias="true"]`), customHosts: count(custom),
      custom: count(`${custom} > [data-paint-host-surface="main"] > [data-paint-editor-root="true"]`),
      customStop: count(`${custom} > [data-paint-host-surface="stop"] > [data-paint-editor-root="true"]`),
    };
  }
  return evidence;
}

export function assertInspectorFillOwner(evidence, { open = false } = {}) {
  assert.equal(evidence.ready, true, 'Mounted Fill bridge must be ready');
  assert.equal(evidence.paintReady, true, 'Shared picker must register the captured Fill engine');
  assert.equal(evidence.sections, 1, 'Exactly one Fill section owns the Inspector');
  assert.equal(evidence.reactSections, 1, 'The visible Fill section must be React');
  assert.equal(evidence.hosts, 1, 'Fill uses one retained React host');
  assert.equal(evidence.legacyRows, 0, 'Retired native Fill rows remain absent');
  assert.equal(evidence.open, open, 'Canonical Fill paint lease matches the requested open/close state');
  assert.equal(evidence.main, open ? 1 : 0, 'Exactly one main React picker owns the open Fill lease');
  assert.equal(evidence.total, open ? 1 : 0, 'No duplicate or unrelated picker owns this workflow');
  assert.equal(evidence.legacyPickers, 0, 'Retired native Fill picker markup remains absent');
  assert.equal(evidence.legacyActive, false, 'Retired native Fill picker state stays inactive');
}

// A definition owns an independent captured lease after its accepted structural
// edits retire the parent picker. It may also contain one Custom + stop pair.
// Only this additive workflow admits those explicitly counted owners.
export function assertInspectorFillDefinitionOwner(evidence) {
  const owners = evidence.definitionOwners;
  assert.ok(owners, 'Definition capture requires explicit known-owner evidence');
  for (const [name, count] of Object.entries(owners)) {
    assert.ok(Number.isInteger(count) && count >= 0 && count <= 1, `Exactly zero or one ${name} owner`);
  }
  assert.equal(owners.hosts, 1, 'One permanent shared Paint host');
  assert.equal(owners.surfaces, owners.forms, 'Each definition surface contains exactly one form');
  assert.equal(owners.parent, Number(evidence.open), 'Parent DOM agrees with canonical captured Fill lease');
  assert.ok(!owners.parentStop || owners.parent, 'A parent stop requires its parent picker');
  assert.ok(!owners.aliases || owners.forms, 'An alias picker requires its definition form');
  assert.ok(!owners.customHosts || owners.forms, 'Custom belongs to its definition form');
  assert.equal(owners.custom, owners.customHosts, 'A settled Custom host owns exactly one main picker');
  assert.ok(!owners.customStop || owners.custom, 'A Custom stop requires its Custom picker');
  assert.ok(!(owners.aliases && owners.custom), 'Libraries alias and Custom are mutually exclusive');
  assert.equal(evidence.main, owners.parent + owners.custom, 'No unknown or duplicate main picker');
  assert.equal(evidence.total, owners.parent + owners.parentStop + owners.custom + owners.customStop,
    'Every picker is accounted for by its actual owner');
  assertInspectorFillOwner({ ...evidence, main: owners.parent, total: owners.parent }, { open: evidence.open });
  return evidence.open;
}

export function assertInspectorFillTriggerPresentation(evidence, { editorIndex = null, libraryOpen = false } = {}) {
  assert.equal(evidence.libraries.length, 1, 'Exactly one Fill header/style trigger owns library expansion');
  for (const trigger of evidence.libraries) {
    assert.equal(trigger.expanded, String(libraryOpen), 'Library aria-expanded follows its actual captured entrance');
    assert.equal(trigger.active, libraryOpen, 'Library active paint follows its actual captured entrance');
  }
  if (editorIndex !== null) assert.ok(evidence.rows.some(row => row.index === editorIndex), 'Open picker source row must exist');
  for (const row of evidence.rows) {
    const active = row.index === editorIndex;
    assert.equal(row.active, active, `Fill source ${row.index} active paint follows its actual picker`);
    assert.ok(row.triggers.length > 0, `Fill source ${row.index} must expose a picker trigger`);
    for (const expanded of row.triggers) assert.equal(expanded, String(active), `Fill source ${row.index} aria-expanded follows its actual picker`);
  }
}

// These are intentionally not counted as successful browser checks. This first
// baseline exercises Fill records, not every entrance to the shared paint UI.
export const INSPECTOR_FILL_UNCAPTURED = Object.freeze([
  'Pointer stack reorder, input scrubs/modifiers/IME, invalid drafts and stale blur after selection/page/actor/permission ABA',
  'Radial/Angular/Diamond gradients, stop insertion/removal/nested edits, gradient strip and canvas handles',
  'Image/video upload, async retirement, asset reload, crop/adjustments, Pattern and Shader capabilities',
  'Color models, variables/styles/aliases/create/detach, autocomplete and eyedropper; contrast with distinct ancestor/mode backgrounds, bound colors and attached styles',
  'Page, Stroke, Effects, Layout guides, Selection colors, Draw/Pencil and style-variable draft picker entrances',
  'Text ranges, components/instances, vector point editing, read-only/locked/alternate Inspector routes and Show in exports',
  'Mock/WASM comparison, performance and external Figma parity; screenshots require separate source/reference review',
]);

export function createInspectorFillFixture() {
  const nodes = [];
  const add = (id, parentId, type, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId);
    const ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    nodes.push({
      id, parentId, pageId: parent?.pageId || parentId, name: id, type, kind: type,
      x: ax, y: ay, width, height, localWidth: width, localHeight: height,
      localTransform: transform(x, y), absoluteTransform: transform(ax, ay),
      visible: true, opacity: 1, rotation: 0, cornerRadius: 0,
      sort_index: nodes.filter(node => node.parentId === parentId).length,
      fills: [solid('#68A0C8')], strokes: [], ...extra,
    });
  };
  add('fill-frame', 'page-1', 'FRAME', 30, 30, 640, 410, {
    fills: [solid('#353B48')], clipsContent: false,
  });
  add('fill-empty', 'fill-frame', 'RECTANGLE', 24, 30, 130, 95, { fills: [] });
  add('fill-solid', 'fill-frame', 'RECTANGLE', 190, 30, 140, 95);
  add('fill-stack', 'fill-frame', 'RECTANGLE', 370, 30, 160, 95, {
    fills: [solid('#E6A44A'), solid('#51A885', 0.55, 'MULTIPLY'), solid('#AB78C8', 0.35, 'SCREEN')],
  });
  add('fill-gradient', 'fill-frame', 'RECTANGLE', 24, 205, 180, 120, {
    fills: [{
      type: 'GRADIENT_LINEAR', opacity: 0.9, visible: true, blendMode: 'NORMAL',
      transform: transform(0, 0),
      stops: [{ position: 0, color: '#EB9F43' }, { position: 1, color: '#699BE1' }],
    }],
  });
  add('fill-other', 'fill-frame', 'RECTANGLE', 245, 205, 120, 100, {
    fills: [solid('#CF6679', 0.8)],
  });
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  return {
    schemaVersion: 1, sourceFile: INSPECTOR_FILL_FIXTURE_NAME,
    meta: { file_name: INSPECTOR_FILL_FIXTURE_NAME, migration_fixture: INSPECTOR_FILL_FIXTURE_MARKER },
    pages: [{ id: 'page-1', name: 'Fill', sort_index: 0, nodeCount: nodes.length,
      topLevelIds: ['fill-frame'], bounds: { x: 0, y: 0, w: 720, h: 490 } }],
    nodes, tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [],
    // Keep the real provider definitions and thumbnail UI capability while
    // replacing only remote preview bytes in this isolated browser fixture.
    // This verifies local catalog interaction, not remote thumbnail delivery.
    providerFillStyleCatalogs: structuredClone(BUILTIN_PROVIDER_FILL_STYLE_CATALOGS).map(catalog => ({
      ...catalog, styles: catalog.styles.map(style => ({ ...style, ...(style.thumbnailUrl ? {
        thumbnailUrl: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="24" height="24"%3E%3Cpath fill="%23888888" d="M0 0h24v24H0z"/%3E%3C/svg%3E',
      } : {}) })),
    })),
    figmigEditorState: {
      version: 4, updatedAt: 1, fileName: INSPECTOR_FILL_FIXTURE_NAME,
      comments: [], rulerGuides: [], documentState: null, pageState: null,
      pendingRealtimeMutations: [], pendingRealtimeNodeIds: [],
      localObjects: [{
        id: 'fill-local', pageId: 'page-1', parentId: 'fill-frame',
        kind: 'rectangle', type: 'RECTANGLE', label: 'Local Fill rectangle',
        x: 440, y: 255, width: 130, height: 100, rotation: 0, visible: true, opacity: 1,
        fill: '#68A0C8', fills: [solid('#68A0C8')], stroke: 'none', strokes: [],
        strokeWeight: 0, strokeAlign: 'INSIDE', cornerRadius: 0,
        // Author the actual converter's persistent defaults up front so the
        // complete-record assertions measure paint edits, not fixture hydration.
        blendMode: 'NORMAL', strokeCap: 'NONE', strokeStartCap: 'NONE', strokeEndCap: 'NONE',
        strokeJoin: 'MITER', strokeDashCap: 'NONE', strokeStyleMode: 'SOLID', strokeType: 'BASIC',
        strokeDynamicFrequency: 75, strokeDynamicWiggle: 30, strokeDynamicSmoothen: 50,
        strokeBrush: 'Heist', strokeBrushDirection: 'FORWARD', strokeBrushGap: 25,
        strokeBrushWiggle: 0, strokeBrushSizeJitter: 0, strokeBrushAngularJitter: 95,
        strokeBrushRotation: 0, strokeWidthProfile: 'UNIFORM', strokeWidthProfileFlipped: false,
        miterLimit: 4, layoutStrokesIncluded: false, strokesIncludedInLayout: false,
        includeStrokesInLayout: false, itemReverseZIndex: false, layoutAlignTextBaseline: false,
        alignTextBaseline: false, clipsContent: false, mask: false, locked: false,
        effects: [], cornerRadii: {}, dashPattern: [], effectStyleRef: null, effectStyleName: '',
      }],
    },
  };
}

export function inspectorFillFixtureUrl(href) {
  const url = new URL(href);
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Fill fixture must use private loopback');
  assert.equal(url.username, ''); assert.equal(url.password, '');
  assert.equal(url.pathname, '/design/');
  assert.deepEqual(url.searchParams.getAll('audit'), ['1']);
  assert.equal(url.searchParams.getAll('manifest').length, 1);
  assert.ok(['/fixture.json', '/inspector-fill-fixture.json'].includes(url.searchParams.get('manifest')));
  for (const key of ['doc', 'branch', 'branch-id', 'version', 'version-id', 'share', 'share-token',
    'prototype-flow-session', 'prototype-flow-session-mode']) {
    assert.equal(url.searchParams.has(key), false, `Unexpected ${key}`);
  }
  // No alternate asset/session route may inherit permission to replace storage.
  for (const key of url.searchParams.keys()) {
    assert.ok(['manifest', 'audit', 'restore-local-scene'].includes(key), `Unexpected fixture query ${key}`);
  }
  assert.ok(url.hash === '' || url.hash === '#page=page-1', 'Unexpected fixture hash');
  return url;
}

export async function assertInspectorFillFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE === '1'
    || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-fill', 'Enable private Inspector Fill capture explicitly');
  const url = inspectorFillFixtureUrl(page.url());
  const response = await page.request.get(new URL(url.searchParams.get('manifest'), url).href);
  assert.ok(response.ok(), 'Fill fixture manifest must load');
  const fixture = await response.json();
  assert.equal(fixture.sourceFile, INSPECTOR_FILL_FIXTURE_NAME);
  assert.equal(fixture.meta?.migration_fixture, INSPECTOR_FILL_FIXTURE_MARKER);
  assert.deepEqual(fixture, createInspectorFillFixture(), 'Only the exact private Fill manifest authorizes storage replacement');
  return { url, fixture };
}

export function materializeInspectorFillRecords(fixture, scene, { allowEffectStyles = false } = {}) {
  const pages = new Set(fixture.pages.map(page => page.id));
  const isCreatedFillStyle = record => typeof record?.id === 'string'
    && /^local-style-fill-[a-z0-9]+-[a-z0-9]{1,4}$/.test(record.id)
    && record.key === record.id && record.version === 'local:1'
    && record.type === 'ROUNDED_RECTANGLE' && record.styleType === 'FILL'
    && record.pageId === null && record.parentId === null
    && typeof record.name === 'string' && record.name.trim().length > 0
    && record.visible === true && record.locked === false && record.opacity === 1
    && Array.isArray(record.fills) && Array.isArray(record.strokes) && record.strokes.length === 0
    && Array.isArray(record.effects) && record.effects.length === 0;
  const isCreatedEffectStyle = record => allowEffectStyles === true && typeof record?.id === 'string'
    && /^local-style-effect-[a-z0-9]+-[a-z0-9]{1,4}$/.test(record.id)
    && record.key === record.id && record.version === 'local:1'
    && record.type === 'ROUNDED_RECTANGLE' && record.styleType === 'EFFECT'
    && record.pageId === null && record.parentId === null
    && typeof record.name === 'string' && record.name.trim().length > 0
    && record.visible === true && record.locked === false && record.opacity === 1
    && Array.isArray(record.fills) && record.fills.length === 0
    && Array.isArray(record.strokes) && record.strokes.length === 0 && Array.isArray(record.effects);
  const isCreatedStyle = record => isCreatedFillStyle(record) || isCreatedEffectStyle(record);
  const documents = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
  for (const delta of scene?.documentState?.updatedNodes || []) {
    assert.ok(documents.has(delta.id), `Unknown updated fixture node ${delta.id}`);
    documents.set(delta.id, expandPersistedNodeRecord(delta, documents.get(delta.id)));
  }
  for (const record of scene?.documentState?.addedNodes || []) {
    assert.ok(!documents.has(record.id), `Duplicate added fixture node ${record.id}`);
    assert.ok(pages.has(record.pageId) || isCreatedStyle(record), 'Added node left private fixture');
    documents.set(record.id, structuredClone(record));
  }
  for (const id of scene?.documentState?.removedNodeIds || []) {
    assert.ok(documents.has(id), `Unknown removed fixture node ${id}`);
    documents.delete(id);
  }
  for (const record of documents.values()) assert.ok(pages.has(record.pageId) || isCreatedStyle(record), 'Updated node left private fixture');
  const locals = structuredClone(scene?.localObjects ?? fixture.figmigEditorState.localObjects);
  assert.ok(locals.every(record => pages.has(record.pageId)), 'Local record left private fixture');
  assert.equal(new Set(locals.map(record => record.id)).size, locals.length, 'Duplicate local fixture identity');
  return { documents, locals };
}

export function assertInspectorFillSelection(snapshot, expectedIds) {
  assert.deepEqual([...(snapshot?.selectedLayerTreeIds || [])].sort(), [...expectedIds].sort(),
    'Fill workflow requires exactly the intended owner-qualified selection, not a Layers range');
}

export function assertInspectorFillMixedPaint(before, after, opacity) {
  const pixel = (samples, name) => {
    const rgba = samples.find(sample => sample.name === name)?.rgba;
    assert.ok(Array.isArray(rgba) && rgba.length === 4, `Missing ${name} paint sample`);
    return rgba;
  };
  const backdrop = pixel(before, 'frame background');
  for (const name of ['selected document', 'selected local']) {
    const original = pixel(before, name), actual = pixel(after, name);
    const expected = original.map((channel, index) => index === 3 ? 255
      : Math.round(channel * opacity + backdrop[index] * (1 - opacity)));
    assert.ok(actual.every((channel, index) => Math.abs(channel - expected[index]) <= 2),
      `${name} canvas paint must show ${opacity * 100}% opacity: actual ${actual}, expected ${expected}`);
  }
  for (const name of ['unrelated stack', 'unrelated gradient', 'unrelated pink', 'frame background']) {
    assert.deepEqual(pixel(after, name), pixel(before, name), `${name} paint must survive the mixed edit`);
  }
}

// Serialized only into the exact private fixture at its fixed capture viewport.
// The points sit inside flat paint, away from chrome, edges and the picker.
async function readInspectorFillMixedPixels(encoded) {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);bitmap.close();
  return [['selected document', 668, 301], ['unrelated stack', 900, 300],
    ['unrelated gradient', 460, 535], ['unrelated pink', 720, 535], ['selected local', 920, 560],
    ['frame background', 700, 690]]
    .map(([name, x, y]) => ({ name, x, y, rgba: [...ctx.getImageData(x, y, 1, 1).data] }));
}

// This function is serialized into the already-authorized private fixture. It
// observes DOM identity/focus only; it never calls a viewer command or focuses.
// Keep the no-argument historical observer fixture usable; the acceptance
// capture always supplies its explicitly selected (React by default) mode.
export function installInspectorFillFocusObserver(legacyBaseline = true) {
  const body = document.getElementById('inspector-body');
  const sectionSelector = legacyBaseline ? '[data-design-section="fill"]' : '[data-design-section="fill"][data-inspector-fill="react"]';
  const rowSelector = legacyBaseline ? '.design-fill-row[data-layer-collection="fills"]' : '.design-fill-row[data-inspector-fill-row="fills"]';
  const indexAttribute = legacyBaseline ? 'data-layer-index' : 'data-inspector-fill-index';
  const hexSelector = legacyBaseline ? '[data-design-fill-hex-input]' : '[data-inspector-fill-field="hex"]';
  const grabberSelector = index => `${rowSelector}[${indexAttribute}="${index}"] ${legacyBaseline ? '[data-design-fill-row-grabber]' : '[data-inspector-fill-reorder]'}`;
  const originalSection = body?.querySelector(sectionSelector);
  const sourceGrabber = originalSection?.querySelector(grabberSelector(0));
  const destinationGrabber = originalSection?.querySelector(grabberSelector(2));
  const startedAt = performance.now(), samples = [], events = [];
  const limits = { samples: 8, events: 48, mutationNodes: 6 };
  const dropped = { samples: 0, events: 0 };
  let disposed = false, scheduled = false, raf1 = 0, raf2 = 0, delayedTimer = 0, deadlineTimer = 0;
  let twoFramesDone = false, delayDone = false, complete;
  const finished = new Promise(resolve => { complete = resolve; });
  const time = () => Math.round((performance.now() - startedAt) * 100) / 100;
  const describe = element => {
    if (!element) return null;
    const row = element.closest?.(rowSelector);
    return {
      tag: String(element.tagName || element.nodeName || '').slice(0, 40),
      id: String(element.id || '').slice(0, 100), role: element.getAttribute?.('role') || null,
      connected: element.isConnected === true, sourceIndex: row?.getAttribute(indexAttribute) ?? null,
      rowHex: row?.querySelector(hexSelector)?.value ?? null,
      isCapturedSource: element === sourceGrabber, isCapturedDestination: element === destinationGrabber,
    };
  };
  const optionalAudit = () => {
    const raw = body?.dataset?.inspectorPipelineAudit;
    if (!raw) return null;
    try {
      const audit = JSON.parse(raw);
      return Object.fromEntries(['previewBegins', 'previewEnds', 'reconcileSchedules', 'reconcileCommits',
        'bodyCommits', 'bodyReplacements', 'sectionCommits', 'focusRestores', 'suppressedRenders', 'documentContentRevision']
        .filter(key => typeof audit[key] === 'number').map(key => [key, audit[key]]));
    } catch { return { invalid: true }; }
  };
  const sample = (phase, extra = {}) => {
    if (disposed) return;
    if (samples.length >= limits.samples) { dropped.samples++; return; }
    const section = body?.querySelector(sectionSelector);
    samples.push({ phase, ms: time(), ...extra, active: describe(document.activeElement),
      capturedSectionConnected: originalSection?.isConnected === true,
      currentSectionIsCaptured: section === originalSection,
      capturedSource: describe(sourceGrabber), capturedDestination: describe(destinationGrabber),
      currentSource: describe(section?.querySelector(grabberSelector(0))),
      currentDestination: describe(section?.querySelector(grabberSelector(2))), audit: optionalAudit() });
  };
  const append = entry => {
    if (events.length < limits.events) events.push({ ms: time(), ...entry }); else dropped.events++;
  };
  const focus = event => append({ kind: event.type, target: describe(event.target), related: describe(event.relatedTarget), active: describe(document.activeElement) });
  const keyup = event => { if (event.key === 'Home') sample('home-keyup'); };
  const observer = new MutationObserver(records => {
    const currentSection = body?.querySelector(sectionSelector);
    for (const record of records) {
      const removed = [...record.removedNodes], added = [...record.addedNodes];
      const contains = (node, target) => node === target || node.contains?.(target) === true;
      const relevant = originalSection?.contains(record.target) || currentSection?.contains(record.target)
        || [...removed, ...added].some(node => contains(node, originalSection) || contains(node, currentSection));
      if (!relevant) continue;
      append({ kind: 'childList', target: describe(record.target),
        removedCapturedSection: removed.some(node => contains(node, originalSection)),
        removedCapturedSource: removed.some(node => contains(node, sourceGrabber)),
        removedCapturedDestination: removed.some(node => contains(node, destinationGrabber)),
        removed: removed.slice(0, limits.mutationNodes).map(describe), added: added.slice(0, limits.mutationNodes).map(describe),
        active: describe(document.activeElement) });
    }
  });
  const report = () => ({ version: 1, fixture: 'editor-inspector-fill-v1', observationOnly: true,
    strictAcceptanceDelayed: false, samples, events, dropped });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    document.removeEventListener('focusin', focus, true); document.removeEventListener('focusout', focus, true);
    document.removeEventListener('keyup', keyup, true);
    cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); clearTimeout(delayedTimer); clearTimeout(deadlineTimer);
    complete(report());
  };
  const finishIfReady = () => { if (twoFramesDone && delayDone) dispose(); };
  const afterHomeNormalSettle = strictFocus => {
    sample('after-home-normal-settle', { strictFocus });
    if (scheduled || disposed) return;
    scheduled = true;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => { sample('two-additional-raf'); twoFramesDone = true; finishIfReady(); });
    });
    delayedTimer = setTimeout(() => { sample('delayed-250ms'); delayDone = true; finishIfReady(); }, 250);
    deadlineTimer = setTimeout(() => { sample('evidence-deadline-750ms'); dispose(); }, 750);
  };
  document.addEventListener('focusin', focus, true); document.addEventListener('focusout', focus, true);
  document.addEventListener('keyup', keyup, true);
  if (body) observer.observe(body, { childList: true, subtree: true });
  sample('initial-before-home');
  return {
    afterHomeNormalSettle,
    async finish() {
      if (!scheduled) { sample('finished-before-focus-check'); dispose(); }
      return finished;
    },
    dispose,
  };
}

export async function captureInspectorFill({ page, checks, shot, expectReact = false, emitArtifact }) {
  const { url, fixture } = await assertInspectorFillFixture(page);
  const react = inspectorFillUsesReact();
  assert.ok(react || !expectReact, 'React Fill acceptance cannot use an archived native baseline');
  const selectors = react ? INSPECTOR_FILL_REACT_SELECTORS : {
    section: '[data-design-section="fill"]', row: '.design-fill-row[data-layer-collection="fills"]',
    sourceIndex: 'data-layer-index', reorder: '[data-design-fill-row-grabber]', add: '[data-design-add="fills"]',
    openEditor: '[data-design-paint-editor-open]', hex: '[data-design-fill-hex-input]', opacity: '[data-design-fill-opacity-input]',
    pickerHex: '[data-color-picker-field="hex"]', pickerOpacity: '[data-color-picker-field="opacity"]',
    gradientColor: '[data-color-picker-gradient-field="color"]',
    firstGradientColor: '[data-color-picker-gradient-field="color"][data-color-picker-gradient-stop-index="0"]',
  };
  const focusDiagnosticsEnabled = process.env.FIGMIG_EDITOR_INSPECTOR_FILL_FOCUS_DIAGNOSTICS === '1';
  const paintDiagnosticsEnabled = process.env.FIGMIG_EDITOR_INSPECTOR_FILL_PAINT_DIAGNOSTICS === '1';
  const nativeDiagnosticsEnabled = process.env.FIGMIG_EDITOR_INSPECTOR_FILL_NATIVE_DIAGNOSTICS === '1';
  const originalUrl = url.href, manifestUrl = new URL(url.searchParams.get('manifest'), url).href;
  const saved = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  let phase = 'setup', failure, focusDiagnostic, pickerOpen = false;
  const checkpoints = [];
  const root = page.locator(selectors.section);
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const paintRow = index => root.locator(`${selectors.row}[${selectors.sourceIndex}="${index}"]`);
  const picker = index => page.locator(react ? selectors.picker : `[data-color-picker-popover="fills-${index}"]:not([data-color-picker-gradient-stop-popover])`);
  const owner = async () => { if (react) assertInspectorFillOwner(await page.evaluate(readInspectorFillOwnerEvidence), { open: pickerOpen }); };
  const assertTriggerPresentation = async expected => {
    if (!react) return;
    const evidence = await root.evaluate(section => ({
      libraries: [...section.querySelectorAll('[data-inspector-fill-action="open-library"]')].map(button => ({
        expanded: button.getAttribute('aria-expanded'), active: button.classList.contains('is-open'),
      })),
      rows: [...section.querySelectorAll('[data-inspector-fill-row="fills"]')].map(row => ({
        index: Number(row.getAttribute('data-inspector-fill-index')), active: row.classList.contains('is-active'),
        triggers: [...row.querySelectorAll('[data-inspector-fill-action="open-editor"], [data-inspector-fill-action="opacity-picker"]')]
          .map(button => button.getAttribute('aria-expanded')),
      })),
    }));
    assertInspectorFillTriggerPresentation(evidence, expected);
  };
  const onPageError = error => console.error('Fill runtime error:', String(error?.stack || error).slice(0, 6000));
  const nativeDiagnostics = [], nativeDiagnosticTasks = new Set();
  let nativeDiagnosticCount = 0;
  const onNativeDiagnostic = message => {
    if (!['warning', 'error'].includes(message.type()) || nativeDiagnosticCount >= 12
      || !/(?:Fill (?:native operation|interaction) failed|Paint (?:record|preview|persistence|editor)|paint editor.*(?:failed|error))/i.test(message.text())) return;
    nativeDiagnosticCount++;
    const atPhase = phase;
    const task = (async () => {
      const args = await Promise.all(message.args().slice(0, 4).map(async handle => {
        try {
          return await handle.evaluate(value => {
            if (value && typeof value === 'object' && (value instanceof Error || typeof value.stack === 'string')) {
              return { name: String(value.name || 'Error').slice(0, 100), message: String(value.message || '').slice(0, 1500), stack: String(value.stack || '').slice(0, 6000) };
            }
            return String(value).slice(0, 1500);
          });
        } catch (error) { return `Console argument unavailable: ${String(error).slice(0, 300)}`; }
      }));
      const evidence = { phase: atPhase, type: message.type(), text: message.text().slice(0, 2000), args };
      nativeDiagnostics.push(evidence);
      console.error('Fill native diagnostic', JSON.stringify(evidence).slice(0, 10000));
    })();
    nativeDiagnosticTasks.add(task);
    void task.then(() => nativeDiagnosticTasks.delete(task), error => {
      nativeDiagnosticTasks.delete(task);
      console.error('Fill native diagnostic unavailable', String(error).slice(0, 500));
    });
  };
  page.on('pageerror', onPageError);
  if (nativeDiagnosticsEnabled) page.on('console', onNativeDiagnostic);
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) {
        throw new Error(document.getElementById('viewer-loading-error')?.textContent || 'Fill fixture bootstrap failed');
      }
      const viewport = document.getElementById('viewport');
      return document.body.classList.contains('viewer-ready') && !!window.FigmaViewerRuntime && viewport
        && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling');
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => {
    phase = name; await settle();
    await owner();
    const currentRecords = await records();
    checkpoints.push({
      name, state: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()),
      records: { documents: [...currentRecords.documents.values()], locals: currentRecords.locals },
    });
    return shot(name);
  };
  const definitionCapture = async name => {
    phase = name;await settle();
    const evidence = await page.evaluate(readInspectorFillOwnerEvidence, { definitions: true });
    pickerOpen = assertInspectorFillDefinitionOwner(evidence);
    const currentRecords = await records();
    checkpoints.push({ name, state: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()),
      owner: evidence, records: { documents: [...currentRecords.documents.values()], locals: currentRecords.locals } });
    return shot(name);
  };
  const select = async (id, modifiers = []) => {
    await layer(id).locator('.layer-name').click({ modifiers }); await settle();
    assert.equal(await layer(id).getAttribute('aria-selected'), 'true');
  };
  const selectMixedPair = async documentId => {
    await select(documentId);
    // Layers Shift is a contiguous range. Meta/Ctrl is the actual additive
    // toggle, so intervening gradient/stack rows must never enter this edit.
    await select('layer-local:fill-local', [modifier]);
    assertInspectorFillSelection(await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()),
      [documentId, 'layer-local:fill-local']);
  };
  const scene = () => page.evaluate(name => [localStorage, sessionStorage].flatMap(storage => Object.keys(storage)
    .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => {
      try { return JSON.parse(storage.getItem(key)); } catch { return null; }
    })).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, INSPECTOR_FILL_FIXTURE_NAME);
  const records = async () => materializeInspectorFillRecords(fixture, await scene());
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000; let value;
    do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value, (_key, item) => item instanceof Map ? [...item] : item).slice(0, 7000)}`);
  };
  const restoreRecords = (expected, label) => eventually(records, value => isDeepStrictEqual(value, expected), label);
  const history = async redo => {
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle();
  };
  const closePicker = async index => {
    await picker(index).getByRole('button', { name: 'Close', exact: true }).click();
    await picker(index).waitFor({ state: 'hidden' }); await settle();
    pickerOpen = false; await owner();
    await assertTriggerPresentation();
  };
  const observeMixedPaint = async baseline => {
    const samples = [];
    const times = paintDiagnosticsEnabled ? [['immediate', 0], ['250ms', 250], ['1250ms', 1000]] : [['immediate', 0]];
    for (const [label, delay] of times) {
      if (delay) await page.waitForTimeout(delay);
      const png = await shot(`fill-mixed-paint-${label}`);
      const pixels = await page.evaluate(readInspectorFillMixedPixels, png.toString('base64'));
      samples.push(await page.evaluate(({ pixels, label }) => {
        const dom = [...document.querySelectorAll('[data-local-object-id="fill-local"], .document-node-preview-root--realtime-ingress, .document-node-preview-source-cover')]
          .slice(0, 12).map(node => { const css = getComputedStyle(node);return { tag: node.tagName,
            className: node.getAttribute('class'), rect: node.getBoundingClientRect().toJSON(),
            display: css.display, visibility: css.visibility, opacity: css.opacity, zIndex: css.zIndex,
            markup: node.outerHTML.slice(0, 5000) }; });
        const tiles = window.__figmaViewerDebug?.__tileStatus?.();
        return { label, pixels, dom, state: window.FigmaViewerRuntime.getStateSnapshot(),
          tiles: tiles && { lastDocumentLayer: tiles.lastDocumentLayer, lastRenderReason: tiles.lastRenderReason,
            lastRender: tiles.lastRender, rasterNavigation: tiles.rasterNavigation, pendingTiles: tiles.pendingTiles } };
      }, { pixels, label }));
    }
    if (emitArtifact) await emitArtifact('fill-mixed-paint-diagnostics.json', samples);
    for (const sample of samples) assertInspectorFillMixedPaint(baseline, sample.pixels, 0.61);
  };
  const openPicker = async index => {
    await paintRow(index).locator(selectors.openEditor).first().click();
    await picker(index).waitFor({ state: 'visible' }); await settle();
    pickerOpen = true; await owner();
    await assertTriggerPresentation({ editorIndex: index });
  };
  const edit = async (input, value) => {
    await input.fill(value); await input.press('Enter'); await settle();
  };
  const hexInput = index => paintRow(index).locator(selectors.hex);
  const opacityInput = index => paintRow(index).locator(selectors.opacity);
  const colorMatches = (color, hex) => {
    const parts = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,[^)]*)?\)$/.exec(String(color));
    const normalized = parts ? parts.slice(1).map(value => Number(value).toString(16).padStart(2, '0')).join('') : String(color).replace(/^#/, '');
    return normalized.toUpperCase() === hex.toUpperCase();
  };
  const local = value => value.locals.find(record => record.id === 'fill-local');
  const assertPaintFootprint = (before, after, ids, style = false) => {
    assert.deepEqual([...after.documents.keys()], [...before.documents.keys()], 'Fill edit cannot replace document membership');
    assert.deepEqual(after.locals.map(record => record.id), before.locals.map(record => record.id), 'Fill edit cannot replace local membership');
    for (const [owner, prior, next] of [
      ['document', [...before.documents.values()], [...after.documents.values()]],
      ['local', before.locals, after.locals],
    ]) {
      for (let index = 0; index < prior.length; index++) {
        const original = structuredClone(prior[index]), edited = structuredClone(next[index]);
        if (ids.includes(`${owner}:${original.id}`)) {
          delete original.fills; delete edited.fills;
          if (style) {
            delete original.fillStyleRef; delete edited.fillStyleRef;
            delete original.fillStyleName; delete edited.fillStyleName;
          }
          if (owner === 'local') { delete original.fill; delete edited.fill; }
        }
        assert.deepEqual(edited, original, `${owner}:${original.id}: untargeted complete-record fields must survive`);
      }
    }
  };
  const roundTrip = async (name, ids, invoke, accept, style = false) => {
    phase = name; const before = await records();
    await invoke(); await settle();
    const after = await eventually(records, value => accept(value, before), `${name}: persisted native paint result`);
    assert.notDeepEqual(after, before, `${name}: actual records must change`);
    assertPaintFootprint(before, after, ids, style);
    await capture(name);
    await history(false); await restoreRecords(before, `${name}: one Undo restores every complete record`);
    await history(true); await restoreRecords(after, `${name}: one Redo restores every complete record`);
    await history(false); await restoreRecords(before, `${name}: cleanup Undo`);
  };
  try {
    await page.goto(manifestUrl);
    await page.evaluate(marker => { localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem(marker, '1'); }, SESSION);
    const next = new URL(originalUrl); next.searchParams.delete('restore-local-scene'); next.hash = 'page=page-1';
    await page.goto(next.href); await settle();
    assert.equal(await page.evaluate(marker => sessionStorage.getItem(marker), SESSION), '1');
    if (await layer('fill-frame').getAttribute('aria-expanded') !== 'true') {
      await layer('fill-frame').locator('[data-toggle-id]').click(); await settle();
    }
    // Cold restored local rows must be reachable without a cache-warming edit.
    await layer('layer-local:fill-local').waitFor({ state: 'visible' });
    await select('fill-empty'); await root.waitFor({ state: 'visible' });
    await owner();
    assert.equal(await root.locator('.design-fill-row').count(), 0);
    await capture('fill-empty');
    await roundTrip('fill-empty-added', ['document:fill-empty'],
      () => root.locator(selectors.add).click(),
      value => value.documents.get('fill-empty').fills?.length === 1);
    checks.push('Fill empty/Add creates one real paint; one Undo/Redo preserves every document and local record');

    await select('fill-solid'); await capture('fill-solid');
    await roundTrip('fill-solid-hex', ['document:fill-solid'], () => edit(hexInput(0), 'D56B42'),
      value => colorMatches(value.documents.get('fill-solid').fills[0].color, 'D56B42'));
    await roundTrip('fill-solid-opacity', ['document:fill-solid'], () => edit(opacityInput(0), '42'),
      value => value.documents.get('fill-solid').fills[0].opacity === 0.42);
    await roundTrip('fill-solid-opacity-expression', ['document:fill-solid'], () => edit(opacityInput(0), '50/2'),
      value => value.documents.get('fill-solid').fills[0].opacity === 0.25);
    const beforeInvalidOpacity = await records();
    await edit(opacityInput(0), '50/');
    await restoreRecords(beforeInvalidOpacity, 'Invalid opacity expression leaves complete records unchanged');
    checks.push('Fill opacity evaluates 50/2 as 25%, preserves exact Undo/Redo and rejects an incomplete expression');
    await roundTrip('fill-solid-hidden', ['document:fill-solid'], async () => {
      await paintRow(0).getByRole('checkbox', { name: 'Toggle visibility', exact: true }).click();
      assert.equal(await paintRow(0).getByRole('checkbox', { name: 'Toggle visibility', exact: true }).getAttribute('aria-checked'), 'false');
    }, value => value.documents.get('fill-solid').fills[0].visible === false);
    await roundTrip('fill-solid-removed', ['document:fill-solid'],
      () => paintRow(0).getByRole('button', { name: 'Remove', exact: true }).click(),
      value => value.documents.get('fill-solid').fills.length === 0);
    checks.push('Solid hex, paint opacity, visibility and removal each preserve other fields and one complete-record Undo/Redo');

    await select('fill-stack');
    assert.deepEqual(await root.locator(selectors.row).evaluateAll((rows, attribute) => rows.map(row => Number(row.getAttribute(attribute))), selectors.sourceIndex), [2, 1, 0]);
    await capture('fill-stack-source-order');
    await roundTrip('fill-stack-reordered', ['document:fill-stack'], async () => {
      if (focusDiagnosticsEnabled) focusDiagnostic = await page.evaluateHandle(installInspectorFillFocusObserver, !react);
      await paintRow(0).getByRole('button', { name: 'Drag to reorder fill', exact: true }).press('Home');
      await settle();
      const destination = paintRow(2).locator(selectors.reorder);
      const focused = focusDiagnostic
        ? await destination.evaluate((element, diagnostic) => {
          const result = element === document.activeElement;
          diagnostic.afterHomeNormalSettle(result);
          return result;
        }, focusDiagnostic)
        : await destination.evaluate(element => element === document.activeElement);
      assert.equal(focused, true,
        'Keyboard reorder restores focus to the moved source paint');
      if (focusDiagnostic) {
        // Keep the original immediate assertion above. Observe the later native
        // reconcile before history intentionally moves focus to the canvas.
        const report = await focusDiagnostic.evaluate(diagnostic => diagnostic.finish());
        const delayed = report.samples.find(sample => sample.phase === 'delayed-250ms');
        assert.ok(delayed, 'Focus observation must finish before another user action');
        assert.equal(delayed.active?.sourceIndex, '2',
          'Deferred Inspector reconciliation retains moved paint keyboard ownership');
        assert.equal(delayed.active?.rowHex, report.samples[0].capturedSource.rowHex,
          'The retained grabber belongs to the moved paint, not its previous destination');
        if (react) {
          assert.equal(delayed.capturedSectionConnected, true, 'React keeps the captured Fill section connected');
          assert.equal(delayed.currentSectionIsCaptured, true, 'Deferred native reconciliation retains the same React Fill section');
        }
      }
    }, (value, before) => {
      const paints = before.documents.get('fill-stack').fills;
      return isDeepStrictEqual(value.documents.get('fill-stack').fills, [paints[1], paints[2], paints[0]]);
    });
    checks.push('Fill rows present reversed source order; keyboard Home preserves each distinct paint payload and atomic reorder history');

    await select('fill-solid');
    const closed = await records(); await openPicker(0); await capture('fill-solid-picker');
    if (react) {
      for (const name of ['Libraries', 'Custom']) {
        await picker(0).getByRole('tab', { name, exact: true }).click();await settle();
        assert.equal(await picker(0).getByRole('tab', { name, exact: true }).getAttribute('aria-selected'), 'true');
        await assertTriggerPresentation({ editorIndex: 0 });
        await restoreRecords(closed, `Normal row ${name} tab preserves complete records`);
      }
    }
    await closePicker(0); await restoreRecords(closed, 'Unchanged shared Solid picker Close must not mutate records');
    if (react) {
      phase = 'fill-header-library';
      await root.locator('[data-inspector-fill-action="open-library"]').click();
      await picker(0).waitFor({ state: 'visible' });await settle();pickerOpen = true;await owner();
      assert.equal(await picker(0).getByRole('tab', { name: 'Libraries', exact: true }).getAttribute('aria-selected'), 'true');
      await assertTriggerPresentation({ libraryOpen: true });await capture('fill-header-library');
      for (const name of ['Custom', 'Libraries']) {
        await picker(0).getByRole('tab', { name, exact: true }).click();await settle();
        assert.equal(await picker(0).getByRole('tab', { name, exact: true }).getAttribute('aria-selected'), 'true');
        await assertTriggerPresentation({ libraryOpen: true });
        await restoreRecords(closed, `Apply styles ${name} tab preserves complete records`);
        await capture(`fill-header-library-${name.toLowerCase()}`);
      }
      await closePicker(0);await restoreRecords(closed, 'Apply styles Close preserves complete records');
      checks.push('Fill row and Apply styles header use exact active/aria-expanded ownership across open, both tabs and Close without record writes');
    }
    await openPicker(0);
    const pickerHex = picker(0).locator(selectors.pickerHex);
    await pickerHex.focus();
    assert.equal(await pickerHex.evaluate(element => element === document.activeElement), true);
    const editorBeforeEscape = react ? await page.evaluate(readInspectorFillOwnerEvidence)
      : await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot().activeColorEditor);
    const pickerBeforeEscape = react ? await picker(0).elementHandle() : null;
    await page.keyboard.press('Escape'); await settle();
    // Native field Escape completes the field and blurs it. It does not dismiss
    // the containing paint editor; preserve that distinct keyboard contract.
    assert.equal(await picker(0).isVisible(), true);
    assert.equal(await pickerHex.evaluate(element => element === document.activeElement), false);
    if (react) {
      assert.deepEqual(await page.evaluate(readInspectorFillOwnerEvidence), editorBeforeEscape);
      try {
        assert.equal(await picker(0).evaluate((element, original) => element === original, pickerBeforeEscape), true,
          'Field Escape retains the same mounted React picker node');
      } finally { await pickerBeforeEscape?.dispose(); }
    } else assert.deepEqual(await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot().activeColorEditor), editorBeforeEscape);
    await restoreRecords(closed, 'Unchanged Solid field Escape must retain every complete record');
    await capture('fill-solid-picker-field-escape');
    await closePicker(0); await restoreRecords(closed, 'Close after field Escape must retain every complete record');
    await roundTrip('fill-solid-picker-edited', ['document:fill-solid'], async () => {
      await openPicker(0); await edit(picker(0).locator(selectors.pickerHex), '4CA57C');
      await capture('fill-solid-picker-editing'); await closePicker(0);
    }, value => colorMatches(value.documents.get('fill-solid').fills[0].color, '4CA57C'));
    checks.push('Shared Solid picker opens, edits and closes; field Escape blurs without dismissing the editor or changing records, and edit history is atomic');

    await roundTrip('fill-solid-to-linear', ['document:fill-solid'], async () => {
      await openPicker(0);
      await (react ? picker(0).getByRole('radio', { name: 'Gradient', exact: true })
        : picker(0).locator('[role="radio"][data-color-picker-paint-type="GRADIENT_LINEAR"]')).click();
      await picker(0).locator(selectors.gradientColor).first().waitFor({ state: 'visible' });
      await capture('fill-converted-linear-picker'); await closePicker(0);
    }, value => value.documents.get('fill-solid').fills[0].type === 'GRADIENT_LINEAR');
    await select('fill-gradient'); await openPicker(0); await capture('fill-linear-picker'); await closePicker(0);
    await roundTrip('fill-linear-stop-color', ['document:fill-gradient'], async () => {
      await openPicker(0);
      await edit(picker(0).locator(selectors.firstGradientColor), 'BC5271');
      await capture('fill-linear-stop-editing'); await closePicker(0);
    }, value => {
      const paint = value.documents.get('fill-gradient').fills[0];
      return colorMatches((paint.gradientStops || paint.stops)?.[0]?.color, 'BC5271');
    });
    checks.push('Actual Solid-to-Linear conversion and authored Linear stop-color edit preserve whole records through one Undo/Redo');

    await select('layer-local:fill-local'); await capture('fill-local');
    await roundTrip('fill-local-hex', ['local:fill-local'], () => edit(hexInput(0), 'B98842'),
      value => colorMatches(local(value).fills[0].color, 'B98842'));
    await roundTrip('fill-local-opacity', ['local:fill-local'], () => edit(opacityInput(0), '55'),
      value => local(value).fills[0].opacity === 0.55);
    checks.push('Local Fill uses its real projected row and native converter; hex/opacity have complete local/document Undo/Redo');

    await roundTrip('fill-local-last-removed-reload', ['local:fill-local'], async () => {
      await paintRow(0).getByRole('button', { name: 'Remove', exact: true }).click();
      await settle();
      await eventually(records, value => local(value).fills?.length === 0, 'Last local Fill is saved as an authored empty stack');
      await page.reload(); await settle(); await select('layer-local:fill-local');
      assert.equal(await root.locator('.design-fill-row').count(), 0, 'Reload cannot resurrect the local default Fill');
    }, value => local(value).fills?.length === 0);
    checks.push('Removing the last local Fill survives actual reload, then one Undo/Redo restores exact complete records without default-paint resurrection');

    await selectMixedPair('fill-solid');
    const compatibleRecords = await records();
    assert.deepEqual(compatibleRecords.documents.get('fill-solid').fills, local(compatibleRecords).fills,
      'Both canonical owners must have the same paints before the compatible mixed test');
    const mixedPaintBaseline = await page.evaluate(readInspectorFillMixedPixels,
      (await capture('fill-mixed-compatible')).toString('base64'));
    for (const name of ['selected document', 'selected local']) {
      const rgba = mixedPaintBaseline.find(sample => sample.name === name)?.rgba;
      assert.ok(rgba?.every((channel, index) => Math.abs(channel - [104, 160, 200, 255][index]) <= 2),
        `${name} must visibly restore the fixture's full-opacity Fill after Undo, before the next edit: ${rgba}`);
    }
    assert.equal(await root.locator(selectors.opacity).count(), 0,
      'Compatible mixed opacity opens the shared picker instead of a single-owner input');
    await roundTrip('fill-mixed-opacity', ['document:fill-solid', 'local:fill-local'], async () => {
      await paintRow(0).locator('.design-fill-opacity-scrub').click();
      await picker(0).waitFor({ state: 'visible' });
      pickerOpen = true; await owner();
      await assertTriggerPresentation({ editorIndex: 0 });
      await edit(picker(0).locator(selectors.pickerOpacity), '61');
      await capture('fill-mixed-picker'); await observeMixedPaint(mixedPaintBaseline); await closePicker(0);
    }, value => value.documents.get('fill-solid').fills[0].opacity === 0.61 && local(value).fills[0].opacity === 0.61);
    checks.push('Compatible mixed document/local opacity updates both owners through one picker transaction and one complete-record Undo/Redo');

    await selectMixedPair('fill-other');
    const differentRecords = await records();
    assert.notDeepEqual(differentRecords.documents.get('fill-other').fills, local(differentRecords).fills,
      'Replacement coverage must begin with different canonical paint stacks');
    assert.match(await root.innerText(), /Click \+ to replace mixed content/);
    await capture('fill-mixed-replacement-helper');
    await roundTrip('fill-mixed-replaced', ['document:fill-other', 'local:fill-local'], async () => {
      await root.locator(selectors.add).click();
      await picker(0).waitFor({ state: 'visible' }); pickerOpen = true;
      await assertTriggerPresentation({ editorIndex: 0 });
      await capture('fill-mixed-replacement-picker'); await closePicker(0);
    }, value => value.documents.get('fill-other').fills.length === 1
      && isDeepStrictEqual(value.documents.get('fill-other').fills, local(value).fills));
    checks.push('Different mixed stacks use the native replacement helper; Add replaces both stacks atomically without changing unrelated records');
    if (react) {
      await select('fill-solid');
      await roundTrip('fill-provider-style-applied', ['document:fill-solid'], async () => {
        const before = await records();await openPicker(0);
        await picker(0).getByRole('tab', { name: 'Libraries', exact: true }).click();
        await picker(0).getByRole('textbox', { name: 'Search', exact: true }).fill('Vibrant Labels/Light/Vibrant Secondary');
        const row = picker(0).locator('.design-color-picker-library-style-row');
        await row.waitFor({ state: 'visible' });
        assert.equal(await row.count(), 1, 'Exact provider catalog search resolves one style');
        await row.getByRole('button', { name: 'Edit style', exact: true }).click();
        const viewer = page.getByRole('dialog', { name: 'View color style', exact: true });
        await viewer.waitFor({ state: 'visible' });
        assert.equal(await viewer.getByRole('row').count(), 2);
        await restoreRecords(before, 'Viewing captured provider style is read-only');
        await capture('fill-provider-style-viewer');
        await viewer.getByRole('button', { name: 'Close', exact: true }).click();
        await row.getByRole('button', { name: 'Vibrant Secondary', exact: true }).click();
        await closePicker(0);
      }, value => {
        const node = value.documents.get('fill-solid');
        return node.fillStyleName === 'Vibrant Labels/Light/Vibrant Secondary' && !!node.fillStyleRef
          && node.fills.length === 2 && colorMatches(node.fills[0].color, '3D3D3D') && node.fills[0].opacity === 1
          && colorMatches(node.fills[1].color, '7F7F7F') && node.fills[1].opacity === 0.5;
      }, true);
      checks.push('Captured provider details are read-only; ready two-paint style applies with exact definition identity, complete-record Undo/Redo and unchanged non-paint fields');
      await roundTrip('fill-shader-preset', ['document:fill-solid'], async () => {
        const before = await records();
        await openPicker(0);
        await picker(0).getByRole('radio', { name: 'Shader', exact: true }).click();
        const shader = page.getByRole('dialog', { name: 'Shader fills', exact: true });
        await shader.waitFor({ state: 'visible' });
        await restoreRecords(before, 'Opening Shader catalog must not change authored paint');
        await capture('fill-shader-catalog');
        await shader.getByRole('searchbox', { name: 'Search', exact: true }).fill('Nebula');
        await shader.getByRole('button', { name: 'Nebula', exact: true }).click();
        await shader.waitFor({ state: 'hidden' });
        await closePicker(0);
      }, value => value.documents.get('fill-solid').fills[0].type === 'CUSTOM'
        && value.documents.get('fill-solid').fills[0].shaderPreset === 'nebula');
      checks.push('Shader catalog opens without a record write; filtered preset applies native metadata with exact Undo/Redo (no renderer support claim)');

      await roundTrip('fill-image-type', ['document:fill-solid'], async () => {
        await openPicker(0);
        await picker(0).getByRole('radio', { name: 'Image', exact: true }).click();
        await picker(0).locator('.design-color-picker-media-preview').hover();
        const make = picker(0).getByRole('button', { name: 'Make an image', exact: true });
        await make.waitFor({ state: 'visible' });
        const beforeHint = await records();await make.click();
        await page.getByText('Figmig Make image generation is not available in this local viewer yet.', { exact: true }).waitFor({ state: 'visible' });
        await restoreRecords(beforeHint, 'Make image hint must not create another authored change');
        await capture('fill-image-picker');await closePicker(0);
      }, value => value.documents.get('fill-solid').fills[0].type === 'IMAGE');
      checks.push('Image picker preserves native unavailable-generation message and one type-change Undo/Redo');

      // Existing fixture paints deliberately share a dark, authored frame
      // backdrop. No record injection or extra fixture is needed to distinguish
      // captured ancestor compositing from the much lighter page background.
      const foreground = { r: 104, g: 160, b: 200, a: 1 };
      const background = { r: 53, g: 59, b: 72, a: 1 };
      const corrected = autocorrectColorForContrast(foreground, background, 7);
      const correctedHex = [corrected.r, corrected.g, corrected.b].map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase();
      const ratioLabel = color => contrastRatio(color, background).toFixed(2);
      const contrastPanel = () => picker(0).getByRole('group', { name: 'Color Contrast Menu', exact: true });
      const assertPaintedContrastContent = async (container, { rows, labels, count }, name) => {
        // Playwright visibility accepts positive descendant rects even when
        // overflow clips all of their ink. Observe the actual text-range and
        // row hit targets at left/middle/right without dispatching any event.
        const evidence = await container.evaluate((surface, selectors) => {
          const describe = element => element ? { tag: element.tagName,
            className: element.getAttribute('class'), text: element.textContent?.trim().slice(0, 100) } : null;
          const inspect = (element, text) => {
            const owner = element.closest('.design-color-picker-contrast-details-row, [role="menuitemcheckbox"]') || element;
            let rects;
            if (text) { const range = document.createRange();range.selectNodeContents(element);rects = [...range.getClientRects()]; }
            else rects = [element.getBoundingClientRect()];
            return { element: describe(element), rects: rects.map(rect => ({
              x: rect.x, y: rect.y, width: rect.width, height: rect.height,
              points: [rect.left + Math.min(2, rect.width / 4), rect.left + rect.width / 2,
                rect.right - Math.min(2, rect.width / 4)].map(x => {
                const y = rect.top + rect.height / 2, hit = document.elementFromPoint(x, y);
                return { x, y, insideViewport: x >= 0 && x < innerWidth && y >= 0 && y < innerHeight,
                  ownHit: !!hit && owner.contains(hit), hit: describe(hit) };
              }),
            })) };
          };
          return { rows: [...surface.querySelectorAll(selectors.rows)].map(element => inspect(element, false)),
            labels: [...surface.querySelectorAll(selectors.labels)].map(element => inspect(element, true)) };
        }, { rows, labels });
        if (emitArtifact) await emitArtifact(`${name}-painted-content.json`, evidence);
        assert.equal(evidence.rows.length, count.rows, `${name}: exact contrast row count`);
        assert.equal(evidence.labels.length, count.labels, `${name}: exact contrast label count`);
        for (const entry of [...evidence.rows, ...evidence.labels]) {
          assert.ok(entry.rects.length > 0, `${name}: text/row must occupy real painted bounds`);
          for (const rect of entry.rects) {
            assert.ok(rect.width > 0 && rect.height > 0, `${name}: empty text/row bounds`);
            for (const point of rect.points) assert.ok(point.insideViewport && point.ownHit,
              `${name}: clipped or covered contrast content ${JSON.stringify({ element: entry.element, rect, point })}`);
          }
        }
      };
      const showContrast = async () => {
        const toggle = picker(0).getByRole('button', { name: 'Check color contrast', exact: true });
        if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
        await contrastPanel().waitFor({ state: 'visible' });await settle();
      };
      const contrastSettings = async () => {
        const toggle = contrastPanel().getByRole('button', { name: 'Contrast settings', exact: true });
        if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
        const menu = contrastPanel().getByRole('menu', { name: 'Contrast settings', exact: true });
        await menu.waitFor({ state: 'visible' });return menu;
      };
      const contrastCanvas = async (name, before, targets) => {
        const pixels = await page.evaluate(readInspectorFillMixedPixels, (await shot(name)).toString('base64'));
        for (const sample of pixels) {
          if (targets.includes(sample.name)) {
            const expected = [corrected.r, corrected.g, corrected.b, 255];
            assert.ok(sample.rgba.every((value, index) => Math.abs(value - expected[index]) <= 2),
              `${name}: ${sample.name} canvas must paint the actual corrected persisted RGB (${sample.rgba} vs ${expected})`);
          } else assert.deepEqual(sample.rgba, before.find(value => value.name === sample.name)?.rgba,
            `${name}: unrelated canvas paint ${sample.name} must remain exact`);
        }
        if (emitArtifact) await emitArtifact(`${name}.json`, { before, after: pixels, corrected, targets });
      };
      for (const entry of [
        { name: 'document', ids: ['document:fill-solid'], samples: ['selected document'], select: () => select('fill-solid') },
        { name: 'local', ids: ['local:fill-local'], samples: ['selected local'], select: () => select('layer-local:fill-local') },
        { name: 'mixed', ids: ['document:fill-solid', 'local:fill-local'], samples: ['selected document', 'selected local'], select: () => selectMixedPair('fill-solid') },
      ]) {
        phase = `fill-contrast-${entry.name}`;await entry.select();
        const baselinePixels = await page.evaluate(readInspectorFillMixedPixels,
          (await shot(`fill-contrast-${entry.name}-before`)).toString('base64'));
        const pristine = await records();
        await roundTrip(`fill-contrast-${entry.name}-autocorrect`, entry.ids, async () => {
          await openPicker(0);await showContrast();
          const info = contrastPanel().getByRole('button', { name: /^Color contrast ratio:/ });
          assert.equal(await info.getAttribute('aria-label'), `Color contrast ratio: ${ratioLabel(foreground)}:1. View details`);
          await info.click();
          const details = contrastPanel().getByRole('dialog', { name: 'Contrast colors', exact: true });
          await details.waitFor({ state: 'visible' });await settle();
          assert.equal(await details.locator('.design-color-picker-contrast-details-row').filter({ hasText: 'Background' }).locator('b').textContent(), '353B48');
          assert.equal(await details.locator('.design-color-picker-contrast-details-row').filter({ hasText: 'Foreground' }).locator('b').textContent(), '68A0C8');
          await assertPaintedContrastContent(details, { rows: '.design-color-picker-contrast-details-row',
            labels: '.design-color-picker-contrast-details-row > span:first-child, .design-color-picker-contrast-detail-value b',
            count: { rows: 2, labels: 4 } }, `fill-contrast-${entry.name}-details`);
          await capture(`fill-contrast-${entry.name}-ancestor-details`);await info.click();
          let settings = await contrastSettings();
          await settings.getByRole('menuitemcheckbox', { name: 'Normal text', exact: true }).click();await settle();
          settings = await contrastSettings();
          const aaa = settings.getByRole('menuitemcheckbox', { name: /^AAA/ });
          assert.equal(await aaa.getAttribute('aria-disabled'), 'false');await aaa.click();await settle();
          settings = await contrastSettings();
          assert.equal(await settings.getByRole('menuitemcheckbox', { name: 'Normal text', exact: true }).getAttribute('aria-checked'), 'true');
          assert.equal(await settings.getByRole('menuitemcheckbox', { name: /^AAA/ }).getAttribute('aria-checked'), 'true');
          await assertPaintedContrastContent(settings, { rows: '[role="menuitemcheckbox"]',
            labels: '.design-color-picker-contrast-settings-heading, .design-color-picker-contrast-settings-option > span:last-child',
            count: { rows: 8, labels: 8 } }, `fill-contrast-${entry.name}-settings`);
          await capture(`fill-contrast-${entry.name}-settings`);
          await contrastPanel().getByRole('button', { name: 'Contrast settings', exact: true }).click();await settle();
          await restoreRecords(pristine, 'Contrast details, category and level are UI-only changes');
          const apply = contrastPanel().getByRole('button', { name: 'AAA Contrast standard not met. Autocorrect color contrast if available.', exact: true });
          assert.equal(await apply.isEnabled(), true);await apply.click();await settle();
          await eventually(records, value => entry.ids.every(id => {
            const node = id.startsWith('local:') ? local(value) : value.documents.get(id.slice('document:'.length));
            return colorMatches(node.fills[0].color, correctedHex);
          }), 'Contrast action must persist the source-specific native correction');
          const passed = contrastPanel().getByRole('button', { name: 'AAA Contrast standard met.', exact: true });
          await passed.waitFor({ state: 'visible' });
          assert.equal(await passed.getAttribute('aria-disabled'), 'true');assert.equal(await passed.isDisabled(), true);
          assert.equal(await contrastPanel().getByRole('button', { name: /^Color contrast ratio:/ }).getAttribute('aria-label'),
            `Color contrast ratio: ${ratioLabel(corrected)}:1. View details`);
          await capture(`fill-contrast-${entry.name}-passed`);
          const after = await records();await closePicker(0);
          await restoreRecords(after, 'Closing an already-passing contrast editor must not write or detach');
          await contrastCanvas(`fill-contrast-${entry.name}-canvas`, baselinePixels, entry.samples);
        }, value => entry.ids.every(id => {
          const node = id.startsWith('local:') ? local(value) : value.documents.get(id.slice('document:'.length));
          return colorMatches(node.fills[0].color, correctedHex);
        }));
        const restoredPixels = await page.evaluate(readInspectorFillMixedPixels,
          (await shot(`fill-contrast-${entry.name}-restored`)).toString('base64'));
        assert.deepEqual(restoredPixels, baselinePixels, 'Final contrast Undo must restore all sampled canvas paint');
        checks.push(`Captured ${entry.name} Fill contrast uses authored ancestor background, UI-only details/settings, native AAA correction, exact complete-record one Undo/Redo and corrected/restored canvas pixels`);
      }

      phase = 'fill-gradient-contrast-capability';await select('fill-gradient');
      const beforeGradientInspection = await records();await openPicker(0);
      assert.equal(await picker(0).getByRole('button', { name: 'Check color contrast', exact: true }).count(), 0,
        'Native gradient paint does not expose contrast autocorrect');
      const secondStop = picker(0).locator('[data-paint-editor-stop="1"]');
      assert.equal(await secondStop.locator(selectors.gradientColor).inputValue(), '699BE1');
      await secondStop.getByRole('button', { name: 'Solid color hex: 699BE1', exact: true }).click();await settle();
      const nested = page.locator('[data-paint-host-surface="stop"] [data-paint-editor-root="true"]');
      await nested.waitFor({ state: 'visible' });
      assert.equal(await nested.locator(selectors.pickerHex).inputValue(), '699BE1',
        'Nested picker displays the explicitly chosen second stop, not the first/parent paint');
      assert.equal(await nested.getByRole('button', { name: 'Check color contrast', exact: true }).count(), 0,
        'Native nested stop variant does not expose contrast autocorrect');
      assert.equal(await page.locator('[data-paint-editor-root="true"]').count(), 2, 'One main and one same-lease nested stop picker');
      await shot('fill-gradient-second-stop-inspection');
      await restoreRecords(beforeGradientInspection, 'Gradient stop inspection must not convert or edit parent paint');
      await nested.getByRole('button', { name: 'Close', exact: true }).click();await nested.waitFor({ state: 'hidden' });
      await settle();await owner();await closePicker(0);
      await restoreRecords(beforeGradientInspection, 'Nested and parent Close preserve the complete gradient records');
      checks.push('Gradient and nested stop preserve native unavailable contrast capability; actual second-stop color inspection stays on one parent lease without record writes');
    }
    if (process.env.FIGMIG_EDITOR_INSPECTOR_FILL_DEFINITIONS === '1') {
      assert.equal(react, true, 'Definition acceptance requires mounted React Fill');
      const { checkInspectorFillDefinitions } = await import('./editor-react-inspector-fill-definition-capture.mjs');
      await checkInspectorFillDefinitions({ page, checks, capture: definitionCapture, settle, select, records, history,
        eventually, openPicker, closePicker, emitArtifact });
    }
    if (process.env.FIGMIG_EDITOR_INSPECTOR_FILL_DEFINITION_RESOURCES === '1') {
      assert.equal(react, true, 'Definition resource acceptance requires mounted React Fill');
      phase = 'fill-definition-resources';
      const { checkInspectorFillDefinitionResources } = await import('./editor-react-inspector-fill-definition-resources.mjs');
      await checkInspectorFillDefinitionResources({ page, checks, shot, emitArtifact,
        sourceMapRequired: !process.env.FIGMIG_EDITOR_WEB_ROOT });
    }
    console.info('Fill baseline remaining cases:', JSON.stringify(INSPECTOR_FILL_UNCAPTURED));
  } catch (error) {
    failure = new Error(`[${phase}] ${String(error?.stack || error).slice(0, 5500)}`, { cause: error });
    console.error(failure.message);
    try {
      console.error('Fill bounded private fixture evidence', JSON.stringify({
        phase, url: page.url(), state: await page.evaluate(() => window.FigmaViewerRuntime?.getStateSnapshot?.()),
        records: await records(),
        inputs: await root.locator('input').evaluateAll(inputs => inputs.map(input => ({ value: input.value, label: input.getAttribute('aria-label'), dataset: { ...input.dataset } }))),
        owner: react ? await page.evaluate(readInspectorFillOwnerEvidence) : null,
        picker: await page.locator('[data-color-picker-popover], [data-paint-editor-root]').evaluateAll(items => items.map(item => ({ id: item.dataset.colorPickerPopover || item.closest('[data-paint-host-surface]')?.dataset.paintHostSurface, rect: item.getBoundingClientRect().toJSON() }))),
      }, (_key, item) => item instanceof Map ? [...item] : item).slice(0, 13000));
      await shot('fill-failure');
    } catch {}
  } finally {
    const errors = [];
    const clean = async (label, action) => {
      try { await action(); } catch (error) {
        const bounded = new Error(`[${label}] ${String(error?.stack || error).slice(0, 2500)}`, { cause: error });
        errors.push(bounded); console.error(bounded.message);
      }
    };
    if (nativeDiagnosticsEnabled) {
      page.off('console', onNativeDiagnostic);
      await clean('Fill native diagnostics', async () => {
        await Promise.allSettled([...nativeDiagnosticTasks]);
        if (emitArtifact) await emitArtifact('fill-native-diagnostics.json', nativeDiagnostics);
      });
    }
    if (focusDiagnostic) {
      await clean('Fill focus diagnostic', async () => {
        const report = await focusDiagnostic.evaluate(diagnostic => diagnostic.finish());
        console.info('Fill reorder focus diagnostic', JSON.stringify(report));
        if (emitArtifact) await emitArtifact('fill-reorder-focus-diagnostic.json', report);
      });
      await clean('Fill focus diagnostic disposal', async () => {
        try { await focusDiagnostic.evaluate(diagnostic => diagnostic.dispose()); }
        finally { await focusDiagnostic.dispose(); }
      });
    }
    await clean('pointer release', () => page.mouse.up());
    await clean('inert manifest navigation', () => page.goto(manifestUrl));
    await clean('original storage', () => page.evaluate(({ local, session }) => {
      localStorage.clear(); sessionStorage.clear();
      for (const [key, value] of local) localStorage.setItem(key, value);
      for (const [key, value] of session) sessionStorage.setItem(key, value);
    }, saved));
    await clean('original URL', async () => { await page.goto(originalUrl); await settle(); });
    page.off('pageerror', onPageError);
    if (errors.length) failure = new AggregateError([failure, ...errors].filter(Boolean), 'Fill fixture cleanup failed');
  }
  if (failure) throw failure;
  checks.push('Private Fill fixture restored both storage areas and original URL after inert pagehide; no native command/state injection');
  return { checkpoints, uncaptured: [...INSPECTOR_FILL_UNCAPTURED] };
}
