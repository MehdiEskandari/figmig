import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';

// Execute the actual bootstrap and stores. Only the client renderer is replaced;
// the first real frame SSR registers islands before subsequent root lookups.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('./src/main.tsx', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  plugins: [{ name: 'position-bootstrap-renderer', setup(builder) {
    builder.onResolve({ filter: /^react-dom(?:\/client)?$/ }, args =>
      args.importer.includes('/node_modules/react-dom/') ? undefined : { path: args.path, namespace: 'bootstrap-renderer' });
    builder.onLoad({ filter: /.*/, namespace: 'bootstrap-renderer' }, () => ({
      contents: `import {renderToStaticMarkup} from 'react-dom/server';export const createRoot=node=>({render:element=>globalThis.__mount(node,element.type.name,node.id==='editor-inspector-frame-root'?renderToStaticMarkup(element):'')});export const createPortal=element=>element;export const flushSync=callback=>callback();`,
      loader: 'js', resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    }));
  } }],
});
const entry = Buffer.from(outputFiles[0].contents).toString();
const frameIds = ['editor-inspector-section-parking', 'editor-inspector-selection-header-root', 'editor-inspector-mask-root', 'editor-inspector-components-root', 'editor-inspector-position-root', 'editor-inspector-typography-root', 'editor-text-style-editor-root', 'editor-color-style-editor-root', 'editor-inspector-layout-root', 'editor-inspector-appearance-root', 'editor-inspector-fill-root', 'editor-inspector-stroke-root', 'editor-inspector-pencil-root', 'editor-inspector-page-root', 'editor-inspector-motion-root', 'editor-inspector-dev-mode-root', 'editor-inspector-frame-presets-root', 'editor-inspector-scale-root', 'editor-inspector-export-root', 'editor-inspector-guides-root', 'editor-inspector-effects-root', 'editor-inspector-page-agents-root', 'viewer-comments-shell'];
function bootstrap(mode = 'editor') {
  const mounts = [], nodes = new Map();
  const node = id => { if (!nodes.has(id)) nodes.set(id, { id, dataset: {} }); return nodes.get(id); };
  const window = {}, document = {
    activeElement: null,
    documentElement: { dataset: { figmigSurface: mode === 'player' ? 'prototype' : 'design' } },
    getElementById(id) {
      if (mode === 'missing-frame' && id === 'editor-inspector-frame-root') return null;
      if (frameIds.includes(id)) return nodes.get(id) || null;
      return node(id);
    },
  };
  vm.runInNewContext(entry, {
    window, document,
    __mount(host, name, html) {
      mounts.push([host.id, name]);
      if (html) {
        host.html = html;
        for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {
          assert.equal(nodes.has(id), false, `duplicate frame island ${id}`);
          node(id);
        }
      }
    },
    require: createRequire(import.meta.url), module: { exports: {} }, exports: {}, process, console,
    setTimeout, clearTimeout, setImmediate, clearImmediate, queueMicrotask, Buffer, TextEncoder,
    TextDecoder, ReadableStream, AbortController, URL,
  }, { timeout: 10000 });
  return { ui: window.FigmigEditorUI, mounts, nodes };
}
function native() {
  const calls = [], context = { scopeKey: 'doc:actor', pageId: 'page', selectionKey: 'node:a', available: true, editable: true };
  return { calls, context, engine: {
    context() { calls.push('context'); return context; },
    read() { calls.push('read'); return { mode: 'node', vector: null, visible: false, multi: false, kicker: '', note: '', fields: [], alignmentEnabled: false, rotateEnabled: false, flipEnabled: false, more: 'none', layoutPositioning: null, autoLayoutChild: false, constraints: null }; },
    uiChanged() { calls.push('uiChanged'); }, parse: Number, format: String,
    begin() { calls.push('begin'); return 'token'; }, preview() { calls.push('preview'); return true; },
    finish() { calls.push('finish'); }, execute() { calls.push('execute'); return true; },
  } };
}
test('actual Editor bootstrap creates one parked Position root and retains shared Comments', () => {
  const h = bootstrap(), frame = h.nodes.get('editor-inspector-frame-root');
  const parking = frame.html.match(/id="editor-inspector-section-parking" hidden="" inert="">((?:<div id="[^"]+" style="display:contents"><\/div>)*)<\/div>/);
  assert.ok(parking, 'every section starts in the hidden inert parking carrier');
  assert.deepEqual([...parking[1].matchAll(/id="([^"]+)"/g)].map(match => match[1]), [
    'editor-inspector-selection-header-root', 'editor-inspector-mask-root', 'editor-inspector-components-root',
    'editor-inspector-position-root', 'editor-inspector-typography-root',
    'editor-text-style-editor-root', 'editor-color-style-editor-root',
    'editor-variables-manager-root', 'editor-variable-definition-editor-root',
    'editor-variable-binding-creation-root', 'editor-inspector-layout-root',
    'editor-inspector-appearance-root', 'editor-inspector-fill-root',
    'editor-inspector-selection-colors-root', 'editor-inspector-stroke-root',
    'editor-inspector-pencil-root', 'editor-inspector-page-root',
    'editor-inspector-prototype-root', 'editor-inspector-motion-root',
    'editor-inspector-dev-mode-root',
    'editor-inspector-frame-presets-root',
    'editor-inspector-scale-root', 'editor-inspector-frame-dimensions-root',
    'editor-inspector-export-root', 'editor-inspector-guides-root',
    'editor-inspector-effects-root', 'editor-inspector-page-agents-root',
  ]);
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-prototype-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-prototype-root')[1], 'InspectorPrototypeHost');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-motion-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-motion-root')[1], 'MotionInspectorHost');
  assert.equal(h.mounts.filter(([id]) => id === 'motion-timeline').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'motion-timeline')[1], 'MotionTimelineHost');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-dev-mode-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-dev-mode-root')[1], 'DevModeInspectorHost');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-dev-ready-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-dev-ready-root')[1], 'DevModeReadyHost');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-frame-dimensions-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-frame-dimensions-root')[1], 'InspectorFrameDimensionsMenu');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-effects-root').length, 1);
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-guides-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-guides-root')[1], 'InspectorGuidesHost');
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-effects-root')[1], 'InspectorEffectsHost');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-page-agents-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-page-agents-root')[1], 'InspectorPageAgentsHost');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-typography-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-typography-root')[1], 'InspectorTypographySection');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-text-style-editor-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-text-style-editor-root')[1], 'TextStyleEditor');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-color-style-editor-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-color-style-editor-root')[1], 'ColorStyleEditor');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-variables-manager-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-variables-manager-root')[1], 'VariablesManager');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-variable-definition-editor-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-variable-definition-editor-root')[1], 'VariableDefinitionEditor');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-position-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-position-root')[1], 'InspectorPositionSection');
  for (const id of ['viewer-comments-shell', 'editor-comments-canvas-root']) assert.equal(h.mounts.filter(([host]) => host === id).length, 1);
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-stroke-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-stroke-root')[1], 'InspectorStrokeHost');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-pencil-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-pencil-root')[1], 'InspectorPencilHost');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-frame-presets-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-frame-presets-root')[1], 'InspectorFramePresets');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-scale-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-scale-root')[1], 'InspectorScale');
  assert.equal(h.mounts.filter(([id]) => id === 'editor-inspector-appearance-root').length, 1);
  assert.equal(h.mounts.find(([id]) => id === 'editor-inspector-appearance-root')[1], 'InspectorAppearanceSection');
  const host = h.nodes.get('editor-inspector-position-root'), total = h.mounts.length, n = native();
  h.ui.connectInspectorPosition(n.engine); const reads = n.calls.filter(value => value === 'read').length;
  for (let i = 0; i < 10; i++) assert.deepEqual(JSON.parse(JSON.stringify(h.ui.readInspectorPositionUi())), { constraintsPreviewOpen: false, menu: null });
  assert.equal(n.calls.filter(value => value === 'read').length, reads, 'Guide reads must not project');
  h.ui.publishInspectorPosition(); h.ui.cancelInspectorPositionInteractions(); h.ui.disconnectInspectorPosition();
  assert.equal(h.nodes.get('editor-inspector-position-root'), host); assert.equal(h.mounts.length, total);
  assert.equal(n.calls.includes('execute'), false); assert.equal(n.calls.includes('begin'), false);
});

test('player and missing frame keep Guides, Frame presets, Scale and Motion cold and never manufacture a detached root', () => {
  for (const mode of ['player', 'missing-frame']) {
    const h = bootstrap(mode), calls = [];
    const engine = new Proxy({}, { get: (_, name) => () => { calls.push(name);return null; } });
    h.ui.connectInspectorGuides(engine);h.ui.publishInspectorGuides();
    h.ui.cancelInspectorGuidesInteractions();h.ui.disconnectInspectorGuides();
    h.ui.connectInspectorFramePresets(engine);h.ui.publishInspectorFramePresets();h.ui.disconnectInspectorFramePresets();
    assert.equal(h.nodes.has('editor-inspector-guides-root'), false);
    assert.equal(h.mounts.some(([id]) => id === 'editor-inspector-guides-root'), false);
    assert.equal(h.nodes.has('editor-inspector-frame-presets-root'), false);
    assert.equal(h.mounts.some(([id]) => id === 'editor-inspector-frame-presets-root'), false);
    h.ui.connectInspectorScale(engine);h.ui.publishInspectorScale();h.ui.cancelInspectorScaleInteractions();
    h.ui.clearInspectorScaleTooltip();h.ui.disconnectInspectorScale();
    assert.equal(h.nodes.has('editor-inspector-scale-root'), false);
    assert.equal(h.mounts.some(([id]) => id === 'editor-inspector-scale-root'), false);
    h.ui.connectMotionTimeline(engine);h.ui.publishMotionTimeline(null);
    h.ui.cancelMotionTimelineInteractions();h.ui.disconnectMotionTimeline();
    assert.equal(h.ui.readMotionTimelineInteraction(), null);
    assert.equal(h.nodes.has('editor-inspector-motion-root'), false);
    assert.equal(h.mounts.some(([id]) => id === 'editor-inspector-motion-root' || id === 'motion-timeline'), false);
    assert.deepEqual(calls, []);
  }
});
test('actual Layout bridge keeps its permanent host and scalar UI ingress separate from native commands', () => {
  const h = bootstrap(), n = native();
  n.engine.read = ui => {
    n.calls.push('read');
    return { visible: true, variant: 'active', title: 'Auto layout', dimensionLabel: 'Dimensions',
      showDimensionLabel: true, fields: [], flow: [], textResize: [], fit: false,
      toggle: null, aspect: null, clip: null, wrap: false, gridAutoPosition: false,
      alignment: [], direction: 'horizontal', spaceBetween: false,
      padding: { independent: ui.paddingIndependent, forced: false }, settings: null,
      grid: { columns: 2, rows: 2, tracks: [] } };
  };
  n.engine.hover = () => n.calls.push('hover');
  const host = h.nodes.get('editor-inspector-layout-root'), positionHost = h.nodes.get('editor-inspector-position-root');
  assert.ok(host); assert.notEqual(host, positionHost);
  assert.equal(h.mounts.filter(([id]) => id === host.id).length, 1);
  assert.equal(h.mounts.find(([id]) => id === host.id)[1], 'InspectorLayoutSection');
  const mounts = h.mounts.length;
  h.ui.connectInspectorLayout(n.engine);
  const reads = n.calls.filter(value => value === 'read').length;
  for (let i = 0; i < 10; i++) {
    const ui = h.ui.readInspectorLayoutUi(); assert.ok(Object.isFrozen(ui));
    assert.deepEqual(JSON.parse(JSON.stringify(ui)), { panel: 'section', paddingIndependent: false, pendingConstraint: null, menu: null });
  }
  assert.equal(n.calls.filter(value => value === 'read').length, reads, 'UI reads cannot project or render Layout');
  assert.equal(h.ui.changeInspectorLayoutUi({ panel: 'grid', paddingIndependent: true }), true);
  assert.deepEqual(JSON.parse(JSON.stringify(h.ui.readInspectorLayoutUi())), { panel: 'grid', paddingIndependent: true, pendingConstraint: null, menu: null });
  const calls = n.calls.filter(value => value !== 'context');
  assert.equal(h.ui.changeInspectorLayoutUi({ panel: 'grid', paddingIndependent: true }), true);
  assert.deepEqual(n.calls.filter(value => value !== 'context'), calls, 'Repeated ingress is idempotent');
  h.ui.publishInspectorLayout(); h.ui.cancelInspectorLayoutInteractions(); h.ui.disconnectInspectorLayout();
  assert.equal(h.nodes.get(host.id), host); assert.equal(h.nodes.get(positionHost.id), positionHost);
  assert.equal(h.mounts.length, mounts);
  for (const command of ['begin', 'preview', 'finish', 'execute']) assert.equal(n.calls.includes(command), false, command);
});
test('player retains Comments but never mounts or connects Position native ports', () => {
  const h = bootstrap('player'), n = native();
  assert.equal(h.nodes.has('editor-inspector-position-root'), false);
  assert.equal(h.nodes.has('editor-inspector-section-parking'), false);
  assert.equal(h.mounts.some(([id]) => id === 'editor-inspector-position-root'), false);
  for (const id of ['viewer-comments-shell', 'editor-comments-canvas-root']) assert.equal(h.mounts.filter(([host]) => host === id).length, 1);
  h.ui.connectInspectorPosition(n.engine); h.ui.publishInspectorPosition(); h.ui.cancelInspectorPositionInteractions();
  const ui = h.ui.readInspectorPositionUi(); assert.ok(Object.isFrozen(ui)); assert.deepEqual(JSON.parse(JSON.stringify(ui)), { constraintsPreviewOpen: false, menu: null });
  h.ui.disconnectInspectorPosition(); assert.deepEqual(n.calls, []);
});
test('missing frame cannot manufacture a detached Position root or read its native engine', () => {
  const h = bootstrap('missing-frame'), n = native();
  h.ui.connectInspectorPosition(n.engine); h.ui.publishInspectorPosition(); h.ui.readInspectorPositionUi(); h.ui.cancelInspectorPositionInteractions(); h.ui.disconnectInspectorPosition();
  assert.equal(h.nodes.has('editor-inspector-position-root'), false); assert.equal(h.mounts.some(([id]) => id === 'editor-inspector-position-root'), false); assert.deepEqual(n.calls, []);
});
test('player and missing frame keep Layout bridge cold without a detached root or UI mutation', () => {
  for (const mode of ['player', 'missing-frame']) {
    const h = bootstrap(mode), n = native();
    h.ui.connectInspectorLayout(n.engine); h.ui.publishInspectorLayout();
    const value = h.ui.readInspectorLayoutUi();
    assert.ok(Object.isFrozen(value));
    assert.deepEqual(JSON.parse(JSON.stringify(value)), { panel: 'section', paddingIndependent: false, pendingConstraint: null, menu: null });
    assert.equal(h.ui.changeInspectorLayoutUi({ panel: 'grid', paddingIndependent: true }), false);
    h.ui.cancelInspectorLayoutInteractions(); h.ui.disconnectInspectorLayout();
    assert.equal(h.nodes.has('editor-inspector-layout-root'), false);
    assert.equal(h.mounts.some(([id]) => id === 'editor-inspector-layout-root'), false);
    assert.deepEqual(n.calls, []);
  }
});
test('player and missing frame keep Appearance cold alongside the existing section roots', () => {
  for (const mode of ['player', 'missing-frame']) {
    const h = bootstrap(mode), n = native();
    h.ui.connectInspectorAppearance(n.engine); h.ui.publishInspectorAppearance();
    assert.deepEqual(JSON.parse(JSON.stringify(h.ui.readInspectorAppearanceUi())), { individualCornersOpen: false, menu: null });
    assert.equal(h.ui.changeInspectorAppearanceUi({ individualCornersOpen: true }), false);
    h.ui.cancelInspectorAppearanceInteractions(); h.ui.disconnectInspectorAppearance();
    assert.equal(h.nodes.has('editor-inspector-appearance-root'), false);
    assert.equal(h.mounts.some(([id]) => id === 'editor-inspector-appearance-root'), false);
    assert.deepEqual(n.calls, []);
  }
});
test('player and missing frame keep Pencil ports cold without manufacturing a detached tool panel', () => {
  for (const mode of ['player', 'missing-frame']) {
    const h = bootstrap(mode), calls = [];
    const engine = new Proxy({}, { get: (_, key) => () => { calls.push(key);throw Error('Unavailable Pencil read'); } });
    h.ui.connectInspectorPencil(engine);h.ui.publishInspectorPencil();h.ui.cancelInspectorPencilInteractions();h.ui.disconnectInspectorPencil();
    assert.equal(h.nodes.has('editor-inspector-pencil-root'), false);
    assert.equal(h.mounts.some(([id]) => id === 'editor-inspector-pencil-root'), false);
    assert.deepEqual(calls, []);
  }
});
test('HTML leaves section hosts and parking to the canonical frame instead of duplicate static hosts', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  for (const id of frameIds) assert.equal(html.includes(`id="${id}"`), false, id);
});

test('Typography is cold in player/missing frame and retains one native-free host in the Editor', () => {
  for (const mode of ['player', 'missing-frame']) {
    const h = bootstrap(mode), calls = [];
    const engine = new Proxy({}, { get: (_, name) => () => { calls.push(name); return null; } });
    h.ui.connectInspectorTypography(engine); h.ui.publishInspectorTypography();
    h.ui.cancelInspectorTypographyInteractions(); h.ui.disconnectInspectorTypography();
    assert.equal(h.nodes.has('editor-inspector-typography-root'), false);
    assert.equal(h.mounts.some(([id]) => id === 'editor-inspector-typography-root'), false);
    assert.deepEqual(calls, []);
  }
  const h = bootstrap(), host = h.nodes.get('editor-inspector-typography-root'), count = h.mounts.length;
  const n = native(); n.engine.read = () => { n.calls.push('read'); return { presentation: null, menuId: '' }; };
  h.ui.connectInspectorTypography(n.engine); h.ui.publishInspectorTypography();
  h.ui.cancelInspectorTypographyInteractions(); h.ui.disconnectInspectorTypography();
  assert.equal(h.nodes.get('editor-inspector-typography-root'), host); assert.equal(h.mounts.length, count);
  for (const name of ['begin', 'preview', 'finish', 'execute']) assert.equal(n.calls.includes(name), false);
});
