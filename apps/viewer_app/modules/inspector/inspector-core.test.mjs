import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createInspectorCore } from './inspector-core.js';
import { createInspectorReactIslandController } from '../../viewer-app/inspector-react-island-controller.js';

const viewerCss = fs.readFileSync(new URL('../../viewer.css', import.meta.url), 'utf8');
const inspectorCoreSource = fs.readFileSync(new URL('./inspector-core.js', import.meta.url), 'utf8');

function classList() {
  return {
    toggle() {},
  };
}

function createHarness(options = {}) {
  let suppress = false;
  let clock = 0;
  let ui = Object.freeze({ tab: options.inspectorTab || 'design', devTab: options.devTab || 'inspect', revision: 0 });
  const calls = [], state = { activeToolbarMode: options.activeToolbarMode || 'design', activeLocalObjectId: options.activeLocalObjectId || null };
  for (const name of ['inspectorTab', 'devModeInspectorTab']) Object.defineProperty(state, name, { get() { throw Error(`Retired native UI read ${name}`); }, set() { throw Error(`Retired native UI write ${name}`); } });
  const selected = {
    id: 'node-1',
    pageId: 'page-1',
    name: 'Rectangle',
    type: 'RECTANGLE',
  };
  const inspectorScroll = { scrollTop: Number(options.inspectorScrollTop) || 0 };
  let inspectorBodyHtml = '';
  const inspectorBody = { hidden: false };
  Object.defineProperty(inspectorBody, 'innerHTML', {
    get() {
      return inspectorBodyHtml;
    },
    set(value) {
      inspectorBodyHtml = value;
      if (options.simulateScrollReset) {
        inspectorScroll.scrollTop = 0;
      }
    },
  });
  const el = {
    inspector: { classList: classList() },
    inspectorBody: options.inspectorBody || inspectorBody,
    inspectorScroll,
    viewerCommentsShell: { hidden: true },
    inspectorTabsGroup: { hidden: false, classList: classList() },
    inspectorCommentsTitle: { hidden: true },
    inspectorTabs: options.inspectorTabs || [],
    inspectorSelectionIcon: { className: '', innerHTML: '' },
    inspectorSelectionName: { textContent: '' },
    inspectorSelectionMeta: { textContent: '' },
    fontMeta: { textContent: '' },
  };
  const selectionModel = options.selectionModel || {
    entries: [{ inspectorNode: selected, primary: true }],
    primary: { inspectorNode: selected, primary: true },
    isMulti: false,
  };
  const core = createInspectorCore({
    state,
    readInspectorUi: () => { calls.push(['ui-read']); return ui; },
    setInspectorUiTab: tab => { calls.push(['public-set', tab]); ui = Object.freeze({ ...ui, ...(tab.startsWith('dev-') ? { devTab: tab === 'dev-plugins' ? 'plugins' : 'inspect' } : { tab }), revision: ui.revision + 1 }); return true; },
    publishInspectorFrame: () => calls.push(['frame']),
    inspectorIslands: options.inspectorIslands,
    el,
    currentPage: () => ({ id: 'page-1', name: 'Page 1' }),
    selectedNode: () => selected,
    hoveredNode: () => null,
    localObjectForId: () => null,
    renderCanvas() { calls.push(['canvas']); },
    documentPreviewInspectorNode: (node) => node,
    inspectorNodeForDocumentNode: (node) => node,
    selectedInspectorSelectionModel: () => selectionModel,
    inspectorNodeForLocalObject: () => null,
    renderDesignPanel: options.renderDesignPanel || ((node) => `<div>${node?.name || ''}</div>`),
    renderPrototypePanel: () => '<div>Prototype</div>',
    renderMotionPanel: () => '<div>Motion</div>',
    renderDevModePanel: (node, page, devTab) => { calls.push(['dev', node?.id, page?.id, devTab]); return `<div>Dev ${devTab}</div>`; },
    designMultiSelectionPanelMarkup: () => '<div>Multi</div>',
    renderDesignFlyouts() {},
    renderUiMinimizedChrome() {},
    shouldSuppressInspectorBodyRender: () => suppress,
    layerIconMarkup: () => '<svg></svg>',
    layerIconClass: () => 'layer-icon--shape',
    componentVariantLabel: () => '',
    nodeKind: (node) => node.type,
    childrenById: new Map(),
    nowProvider: () => {
      clock += 0.25;
      return clock;
    },
  });
  return {
    core,
    el,
    state, calls, readUi: () => ui,
    setSuppress(value) {
      suppress = value;
    },
  };
}

test('inspector pipeline audit counts derives, cache hits, commits, suppression, and invalidation', () => {
  const harness = createHarness();

  harness.core.renderInspector();
  assert.equal(harness.el.inspectorBody.innerHTML, '<div>Rectangle</div>');
  assert.deepEqual(harness.core.getPipelineAuditSnapshot(), {
    renderRequests: 1,
    suppressedRenders: 0,
    markupDerives: 1,
    cacheHits: 0,
    bodyCommits: 1,
    bodyReplacements: 1,
    sectionCommits: 0,
    directSectionPatches: 0,
    forcedInvalidations: 0,
    lastMs: 1.25,
    lastMarkupDeriveMs: 0.25,
    lastBodyCommitMs: 0.25,
    lastSectionPatchMs: 0,
  });

  harness.core.renderInspector();
  let snapshot = harness.core.getPipelineAuditSnapshot();
  assert.equal(snapshot.renderRequests, 2);
  assert.equal(snapshot.markupDerives, 2);
  assert.equal(snapshot.cacheHits, 1);
  assert.equal(snapshot.bodyCommits, 1);

  harness.setSuppress(true);
  harness.core.renderInspector();
  snapshot = harness.core.getPipelineAuditSnapshot();
  assert.equal(snapshot.renderRequests, 3);
  assert.equal(snapshot.suppressedRenders, 1);
  assert.equal(snapshot.markupDerives, 2);

  harness.setSuppress(false);
  harness.core.invalidateInspector();
  harness.core.renderInspector();
  snapshot = harness.core.getPipelineAuditSnapshot();
  assert.equal(snapshot.forcedInvalidations, 1);
  assert.equal(snapshot.bodyCommits, 2);

  snapshot.renderRequests = 999;
  assert.equal(harness.core.getPipelineAuditSnapshot().renderRequests, 4);
});

test('mixed document and local selection renders the multi inspector even with a local primary', () => {
  const documentNode = { id: 'doc-1', pageId: 'page-1', name: 'Document', type: 'RECTANGLE' };
  const localNode = { id: 'local:local-1', sourceLocalObjectId: 'local-1', pageId: 'page-1', name: 'Local', type: 'ELLIPSE' };
  const harness = createHarness({
    activeLocalObjectId: 'local-1',
    selectionModel: {
      entries: [
        { owner: 'document', inspectorNode: documentNode, primary: false },
        { owner: 'local', inspectorNode: localNode, primary: true },
      ],
      primary: { owner: 'local', inspectorNode: localNode, primary: true },
      isMulti: true,
    },
  });

  harness.core.renderInspector();

  assert.equal(harness.el.inspectorBody.innerHTML, '<div>Multi</div>');
  assert.equal(harness.el.inspectorSelectionName.textContent, '2 layers selected');
});

test('core routes through canonical UI and the public setter without retaining a tab owner or duplicating native effects', () => {
  const harness = createHarness(); assert.equal(harness.core.getInspectorTab(), 'design');
  assert.equal(harness.core.setInspectorTab('prototype'), true); assert.equal(harness.core.getInspectorTab(), 'prototype');
  assert.deepEqual(harness.calls.filter(call => call[0] === 'public-set'), [['public-set', 'prototype']]);
  assert.equal(harness.calls.filter(call => call[0] === 'canvas').length, 0, 'The public native transition alone owns effects');
  assert.equal(harness.core.getPipelineAuditSnapshot().forcedInvalidations, 0);
  harness.core.renderInspector(); assert.equal(harness.el.inspectorBody.innerHTML, '<div>Prototype</div>');
  harness.core.setInspectorTab('dev-plugins'); assert.equal(harness.readUi().tab, 'prototype'); assert.equal(harness.readUi().devTab, 'plugins');
  harness.state.activeToolbarMode = 'handoff'; harness.core.renderInspector(); assert.equal(harness.el.inspectorBody.innerHTML, '<div>Dev plugins</div>');
  assert.deepEqual(harness.calls.filter(call => call[0] === 'dev').at(-1), ['dev', 'node-1', undefined, 'plugins']);
  harness.core.setInspectorTab('comments'); harness.core.renderInspector(); assert.equal(harness.el.inspectorBody.innerHTML, '', 'Comments precedence clears only native body content');
  harness.state.activeToolbarMode = 'design'; harness.core.setInspectorTab('motion'); harness.core.renderInspector(); assert.equal(harness.el.inspectorBody.innerHTML, '<div>Motion</div>');
});

test('native core never mutates React-owned frame classes, visibility, tabs or ARIA', () => {
  const harness = createHarness();
  const forbidden = () => { throw Error('Native frame mutation'); }, hidden = node => Object.defineProperty(node, 'hidden', { get: () => false, set: forbidden });
  for (const key of ['inspector', 'inspectorTabsGroup']) harness.el[key].classList.toggle = forbidden;
  for (const key of ['inspectorBody', 'viewerCommentsShell', 'inspectorTabsGroup', 'inspectorCommentsTitle']) hidden(harness.el[key]);
  harness.el.inspectorTabs = [{ setAttribute: forbidden, classList: { toggle: forbidden }, dataset: { inspectorTab: 'design' }, set tabIndex(value) { forbidden(); }, set hidden(value) { forbidden(); } }];
  for (const tab of ['design', 'prototype', 'comments', 'motion', 'dev-plugins']) { harness.core.setInspectorTab(tab); harness.core.renderInspector(); }
  assert.equal(harness.calls.filter(call => call[0] === 'frame').length, 5);
  harness.setSuppress(true); harness.core.renderInspector(); assert.equal(harness.calls.filter(call => call[0] === 'frame').length, 6, 'Suppressed native section work must still publish cheap frame metadata');
});

test('core construction requires explicit canonical UI ports with no native state fallback', () => {
  assert.throws(() => createInspectorCore({ state: {} }), /canonical UI/);
  assert.doesNotMatch(inspectorCoreSource, /state\.(?:inspectorTab|devModeInspectorTab)\b/);
});

test('inspector body commits preserve the outer inspector scroll offset', () => {
  const harness = createHarness({
    inspectorScrollTop: 317,
    simulateScrollReset: true,
  });

  harness.core.renderInspector();

  assert.equal(harness.el.inspectorScroll.scrollTop, 317);
  assert.match(viewerCss, /\.inspector-scroll\s*\{[^}]*overflow-anchor:\s*none;/s);
});

test('Page inspector commits use keyed sections without replacing the whole panel', () => {
  assert.match(inspectorCoreSource, /classList\?\.contains\('design-page-panel'\)[\s\S]*currentPanelKind === 'page' \? 'data-design-page-section' : 'data-design-section'/);
  assert.match(inspectorCoreSource, /currentSection\.replaceWith\(resolvedSection\)/);
  assert.match(inspectorCoreSource, /currentPanel\.children\[index\][\s\S]*currentPanel\.insertBefore\(resolvedSection, sectionAtTargetIndex\)/);
  assert.doesNotMatch(inspectorCoreSource, /currentPanel\.replaceChildren\(/);
});


// Structural native DOM seam, not a browser/focus emulator. Template parsing maps
// exact fixture markup to fresh native nodes; serializing a React slot throws.
class NativeElement {
  constructor(attributes = {}, classes = [], markup = '') {
    this.values = new Map(Object.entries(attributes));
    this.children = []; this.parentElement = null; this.moves = 0; this.markup = markup;
    this.classList = { contains: name => classes.includes(name) };
  }
  get childNodes() { return this.children; }
  get attributes() { return [...this.values].map(([name, value]) => ({ name, value })); }
  getAttribute(name) { return this.values.get(name) ?? null; }
  hasAttribute(name) { return this.values.has(name); }
  setAttribute(name, value) { this.values.set(name, String(value)); }
  removeAttribute(name) { this.values.delete(name); }
  contains(node) { return !!node && (node === this || this.children.some(child => child.contains(node))); }
  appendChild(node) { return this.insertBefore(node, null); }
  insertBefore(node, reference) {
    node.remove(); const index = reference ? this.children.indexOf(reference) : this.children.length;
    assert.ok(index >= 0); this.children.splice(index, 0, node); node.parentElement = this; node.moves++; return node;
  }
  replaceWith(next) { const parent = this.parentElement; parent.insertBefore(next, this); this.remove(); }
  remove() {
    if (!this.parentElement) return;
    const siblings = this.parentElement.children; siblings.splice(siblings.indexOf(this), 1); this.parentElement = null;
  }
  get outerHTML() {
    if (this.hasAttribute('data-inspector-react-slot')) throw Error('React slot serialization is forbidden');
    return this.markup;
  }
}
function islandCoreHarness() {
  const html = {
    first: '<div class="design-panel"><div data-inspector-react-slot="position"></div><section data-design-section="fill">red</section></div>',
    second: '<div class="design-panel"><div data-inspector-react-slot="position"></div><section data-design-section="fill">blue</section></div>',
    absent: '<div class="design-panel"><section data-design-section="fill">blue</section></div>',
    prototype: '<div>Prototype</div>',
  };
  const parse = value => {
    if (value === '') return [];
    if (value === html.prototype) return [new NativeElement({}, [], value)];
    assert.ok(Object.values(html).includes(value), `Unexpected native fixture markup: ${value}`);
    const panel = new NativeElement({}, ['design-panel']);
    if (value !== html.absent) panel.appendChild(new NativeElement({ 'data-inspector-react-slot': 'position' }));
    panel.appendChild(new NativeElement({ 'data-design-section': 'fill' }, [], value === html.first ? '<section>red</section>' : '<section>blue</section>'));
    return [panel];
  };
  const frame = new NativeElement(), body = frame.appendChild(new NativeElement()), parking = frame.appendChild(new NativeElement());
  const host = parking.appendChild(new NativeElement({ id: 'editor-inspector-position-root' }));
  const input = host.appendChild(new NativeElement()); input.value = '12 +'; input.composing = true; input.capture = 7;
  let bodyWrites = 0, markup = html.first, onCancel = () => {}, onPublish = () => {}, beforeRemoval = () => true;
  Object.defineProperty(body, 'innerHTML', { set(value) { bodyWrites++; for (const child of [...body.children]) child.remove(); for (const child of parse(value)) body.appendChild(child); } });
  const events = [];
  const islands = createInspectorReactIslandController({ body, parking, sections: [{ key: 'position', host,
    cancel() { events.push(['cancel', body.contains(input)]); onCancel(); },
    publish(visible) { events.push(['publish', visible]); onPublish(visible); },
  }] });
  const h = createHarness({ inspectorBody: body, inspectorIslands: { ...islands, beforeRemove(node) { return beforeRemoval(node) !== false && islands.beforeRemove(node); } }, renderDesignPanel: () => markup, inspectorScrollTop: 317 });
  const previousDocument = globalThis.document;
  globalThis.document = { createElement(tag) {
    assert.equal(tag, 'template'); const template = { content: { children: [] } };
    Object.defineProperty(template, 'innerHTML', { set(value) { template.content.children = parse(value); } }); return template;
  } };
  return { ...h, html, body, parking, host, input, islands, events,
    writes: () => bodyWrites, setMarkup: value => { markup = value; },
    beforeRemoval: value => { beforeRemoval = value; },
    onCancel: value => { onCancel = value; }, onPublish: value => { onPublish = value; },
    restore() { if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument; },
  };
}

test('actual core preserves the same island and input through cache hits, suppression and neighboring section updates', () => {
  const h = islandCoreHarness();
  try {
    h.core.renderInspector(); const panel = h.body.children[0], slot = h.host.parentElement, moves = h.host.moves;
    assert.equal(h.islands.isAttached('position'), true); assert.equal(h.writes(), 1);
    h.core.renderInspector(); h.setSuppress(true); h.core.renderInspector(); h.setSuppress(false);
    h.setMarkup(h.html.second); h.core.renderInspector();
    assert.equal(h.body.children[0], panel); assert.equal(h.host.parentElement, slot); assert.equal(h.writes(), 1);
    assert.equal(h.core.patchDesignSection('position', h.html.second), true);
    assert.equal(h.core.patchDesignSection('fill', h.html.first), true);
    assert.equal(h.host.moves, moves); assert.equal(h.host.children[0], h.input);
    assert.equal(h.input.value, '12 +'); assert.equal(h.input.composing, true); assert.equal(h.input.capture, 7);
    assert.equal(h.el.inspectorScroll.scrollTop, 317); assert.equal(h.events.some(event => event[0] === 'cancel'), false);
    assert.ok(h.events.filter(event => event[0] === 'publish').length >= 6);
  } finally { h.restore(); }
});

test('actual core parks before destructive route changes and keeps reentrant cleanup from writing or detaching React content', () => {
  const h = islandCoreHarness();
  try {
    h.core.renderInspector();
    h.onCancel(() => {
      assert.equal(h.body.contains(h.input), true); const before = h.writes();
      h.core.clearInspector(); h.core.renderInspector();
      assert.equal(h.core.patchDesignSection('position', h.html.second), false);
      assert.equal(h.writes(), before); assert.equal(h.body.contains(h.input), true);
    });
    h.core.setInspectorTab('prototype'); h.core.renderInspector();
    assert.equal(h.host.parentElement, h.parking); assert.deepEqual(h.events.filter(event => event[0] === 'cancel'), [['cancel', true]]);
    assert.deepEqual(h.events.at(-1), ['publish', false]);
    h.core.setInspectorTab('design'); h.core.renderInspector();
    assert.equal(h.islands.isAttached('position'), true); assert.equal(h.host.children[0], h.input);
    assert.equal(h.input.value, '12 +'); assert.equal(h.el.inspectorScroll.scrollTop, 317);
  } finally { h.restore(); }
});

test('keyed section removal cancels while connected and never falls back to whole-body replacement', () => {
  const h = islandCoreHarness();
  try {
    h.core.renderInspector(); const panel = h.body.children[0];
    h.onCancel(() => assert.equal(h.body.contains(h.input), true));
    h.setMarkup(h.html.absent); h.core.renderInspector();
    assert.equal(h.body.children[0], panel); assert.equal(h.writes(), 1); assert.equal(h.host.parentElement, h.parking);
    assert.deepEqual(h.events.filter(event => event[0] === 'cancel'), [['cancel', true]]);
    h.setMarkup(h.html.first); h.core.renderInspector();
    assert.equal(h.body.children[0], panel); assert.equal(h.islands.isAttached('position'), true); assert.equal(h.writes(), 1);
  } finally { h.restore(); }
});

test('failed cleanup aborts native removal and preserves its cache for a later successful route transition', () => {
  const h = islandCoreHarness();
  try {
    h.core.renderInspector(); const panel = h.body.children[0];
    h.onCancel(() => { throw Error('rollback failed'); });
    h.setMarkup(h.html.absent); assert.throws(() => h.core.renderInspector(), /rollback failed/);
    assert.equal(h.body.children[0], panel); assert.equal(h.writes(), 1); assert.equal(h.islands.isAttached('position'), true);
    h.onCancel(() => {}); h.core.renderInspector();
    assert.equal(h.host.parentElement, h.parking); assert.equal(h.writes(), 1);
  } finally { h.restore(); }
});

test('island publication cannot reenter native body clearing', () => {
  const h = islandCoreHarness();
  try {
    h.core.renderInspector();
    // The real controller denies destructive work while it publishes. Calling
    // the core there must be blocked before any HTML comparison or mutation.
    h.onPublish(() => { const writes = h.writes(); h.core.clearInspector(); assert.equal(h.writes(), writes); });
    h.core.renderInspector(); assert.equal(h.writes(), 1); assert.equal(h.islands.isAttached('position'), true);
    h.onPublish(() => {}); h.core.clearInspector();
    assert.equal(h.writes(), 2); assert.equal(h.host.parentElement, h.parking);
  } finally { h.restore(); }
});


test('a denied island removal cannot fall through to whole-body replacement or poison its cache', () => {
  const h = islandCoreHarness();
  try {
    h.core.renderInspector(); const panel = h.body.children[0];
    h.beforeRemoval(() => false); h.setMarkup(h.html.absent); h.core.renderInspector();
    assert.equal(h.writes(), 1); assert.equal(h.body.children[0], panel); assert.equal(h.islands.isAttached('position'), true);
    h.core.clearInspector(); assert.equal(h.writes(), 1); assert.equal(h.islands.isAttached('position'), true);
    h.beforeRemoval(() => true); h.core.renderInspector();
    assert.equal(h.writes(), 1); assert.equal(h.body.children[0], panel); assert.equal(h.host.parentElement, h.parking);
  } finally { h.restore(); }
});
