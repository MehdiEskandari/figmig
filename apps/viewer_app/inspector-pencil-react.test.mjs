import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createInitialState } from './state/create-state.js';
import * as utils from './core/utils.js';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import { createStrokePresentationFixture } from './viewer-app/inspector-stroke-test-support.mjs';
import { PENCIL_STROKE_PREFERENCE_FIELDS, createDesignPencilStrokePreferences } from './viewer-app/design-pencil-stroke-preferences.js';
import { createInspectorPencilReactAdapter } from './viewer-app/inspector-pencil-react-adapter.js';

const { outputFiles } = await build({ stdin: { contents: `export * from './src/features/inspector-pencil/store';
  export * from './src/features/inspector-pencil/components/organisms/InspectorPencil';
  export * from './src/features/inspector-pencil/components/organisms/PencilSettings';
  export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`,
  resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const api = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const source = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8');

/** Actual native default factory, Pencil-to-drawing projection and shared
 * Stroke presentation. The fixture install is an observed tool owner only:
 * no document/history/renderer behavior is simulated or claimed here. */
function fixture() {
  const state = createInitialState({ pages: [] }, [], () => []), errors = [], writes = [], opened = [], published = [];
  state.designPencilStrokePaints = [{ type: 'SOLID', color: 'rgba(17,34,51,1)', opacity: 1, visible: true }];
  const context = { available: true, editable: true, pageId: 'page', actorEpoch: 0, routeEpoch: 0 };
  let revision = 0;
  const store = api.createInspectorPencilStore(error => errors.push(error));
  const { presenter } = createStrokePresentationFixture();
  const env = { state, utils, DESIGN_PENCIL_TOOL_NODE_ID: '__design-pencil-tool__', clonePaint: structuredClone,
    designPencilToolPaints: () => state.designPencilStrokePaints, activeDrawStrokeSize: () => state.drawPencilSize };
  const nativeFunction = name => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  env.designPencilToolStateRecord = nativeFunction('designPencilToolStateRecord');
  const drawFields = nativeFunction('designPencilStrokeObjectFields');
  const readSource = () => {
    const preferences = Object.fromEntries(PENCIL_STROKE_PREFERENCE_FIELDS.map(key => [key, structuredClone(state[key])]));
    return { preferences, preferencesVersion: JSON.stringify([revision, preferences]), paints: state.designPencilStrokePaints, paintVersion: revision };
  };
  const h = { state, context, store, errors, writes, opened, published, duringPublish: null, drawFields, readSource };
  const engine = createInspectorPencilReactAdapter({
    getContext: () => ({ ...context }), initialize() {}, readSource,
    normalizedDrawStrokeSize: nativeFunction('normalizedDrawStrokeSize'), clamp: utils.clamp, roundMetric: (value, places) => Number(value.toFixed(places)),
    clonePaint: structuredClone, parseColor: utils.parseColorString, detachPaint: paint => paint,
    project(ui) {
      const node = env.designPencilToolStateRecord(), view = presenter.read({ active: context.available, node, editable: context.editable }, ui);
      return { visible: context.available, editable: context.editable, cap: node.strokeCap, weight: view.fields[0], libraryOpen: false,
        settings: { ...view.settings, fields: view.settings.fields.map(field => field.id === 'brushRotation' ? { ...field, enabled: false } : field) },
        rows: node.strokes.map((paint, index) => ({ index, hex: '112233', compactHex: '123', color: paint.color,
          opacity: String(paint.opacity * 100), variableName: '', variableLabel: '', visible: paint.visible !== false, active: false, boundOpen: false })) };
    },
    install(expected, plan, current) {
      const actual = readSource();
      if (!current() || actual.preferencesVersion !== expected.preferencesVersion || actual.paints !== expected.paints) return null;
      if (plan.patch) Object.assign(state, structuredClone(plan.patch));
      if (plan.paints) state.designPencilStrokePaints = structuredClone(plan.paints);
      revision++;writes.push(structuredClone(plan));return readSource();
    },
    publish() { published.push(revision);h.duringPublish?.();store.getState().publish(); },
    openPicker(request) { opened.push(request);return true; }, closePicker() {},
  });
  h.engine = engine;h.connect = () => { store.getState().connect(engine);return store.getState().token; };
  h.external = patch => { Object.assign(state, patch);revision++; };
  return h;
}

test('accepted live tool previews survive Escape without fabricating a document Undo transaction', () => {
  const h = fixture(), token = h.connect(), get = h.store.getState;
  const edit = get().begin(token, { kind: 'setting', field: 'strokeWeight' });
  assert.equal(get().input(token, edit, '7.5'), true);assert.equal(h.state.drawPencilSize, 8);
  assert.deepEqual(get().finish(token, edit, 'escape'), { status: 'committed', accepted: true });
  assert.equal(h.state.drawPencilSize, 8);assert.equal(h.writes.length, 1);
  assert.equal(get().token, token);assert.deepEqual(h.errors, []);
});

test('non-live Dynamic drafts install only on Enter; native Pencil clamps flow to actual future drawing fields', () => {
  const h = fixture(), token = h.connect(), get = h.store.getState;
  assert.equal(get().command(token, { kind: 'choice', id: 'set-stroke-type', value: 'DYNAMIC' }), true);
  const id = get().begin(token, { kind: 'setting', field: 'dynamicFrequency' });
  assert.equal(get().input(token, id, '0%'), true);assert.equal(h.drawFields().strokeDynamicFrequency, 75);
  assert.deepEqual(get().finish(token, id, 'enter'), { status: 'committed', accepted: true });
  assert.equal(h.drawFields().strokeDynamicFrequency, 1);
  assert.equal(get().finish(token, id, 'blur'), null, 'Blur cannot commit a completed Enter twice');
});

test('Pencil style changes reset authored patterns and scatter preset Rotation stays read-only', () => {
  const h = fixture(), token = h.connect(), get = h.store.getState;
  h.state.designPencilDashPattern = [9, 3];h.external({});get().publish();
  const current = get().token;
  assert.notEqual(current, token);
  assert.equal(get().command(current, { kind: 'choice', id: 'set-stroke-style', value: 'DASHED' }), true);
  assert.deepEqual(h.drawFields().dashPattern, [4]);
  assert.equal(get().command(current, { kind: 'choice', id: 'set-stroke-type', value: 'BRUSH' }), true);
  assert.equal(get().command(current, { kind: 'choice', id: 'set-stroke-brush', value: 'Witch house' }), true);
  const config = h.drawFields();assert.equal(config.strokeBrushGap, 39);assert.equal(config.strokeBrushRotation, 179);
  assert.equal(get().begin(current, { kind: 'setting', field: 'brushRotation' }), null);
  assert.equal(get().snapshot.settings.fields.find(field => field.id === 'brushRotation').enabled, false);
  const policy = createDesignPencilStrokePreferences({ clamp: utils.clamp, normalizedDrawStrokeSize: value => value });
  assert.equal(policy.field('brushRotation', '0', h.readSource().preferences).readonly, true);
});

test('invalid/composing color drafts never enter the native tool paint and later six-digit input owns one successor', () => {
  const h = fixture(), token = h.connect(), get = h.store.getState;
  const id = get().begin(token, { kind: 'paint', field: 'hex', index: 0 });
  assert.equal(get().input(token, id, 'ABC'), false);assert.equal(h.writes.length, 0);
  assert.equal(get().edit.valid, false);assert.equal(get().input(token, id, '未', true), true);assert.equal(h.writes.length, 0);
  assert.equal(get().input(token, id, '119955'), true);
  assert.equal(h.state.designPencilStrokePaints[0].color, utils.parseColorString('#119955'));
  assert.equal(get().token, token);assert.equal(get().edit.draft, '119955');
});

test('captured Dynamic endpoints configure actual future Pencil drawing fields without changing the Basic cap', () => {
  const h = fixture(), token = h.connect(), get = h.store.getState;
  const basicCap = h.state.designPencilStrokeCap;
  assert.equal(get().command(token, { kind: 'choice', id: 'set-stroke-type', value: 'DYNAMIC' }), true);
  assert.equal(get().command(token, { kind: 'choice', id: 'set-stroke-start-cap', value: 'ROUND' }), true);
  assert.equal(get().command(token, { kind: 'choice', id: 'set-stroke-end-cap', value: 'ARROW_LINES' }), true);
  const config = h.drawFields();
  assert.equal(config.strokeStartCap, 'ROUND');assert.equal(config.strokeEndCap, 'ARROW_LINES');
  assert.equal(h.state.designPencilStrokeCap, basicCap);
  assert.deepEqual(h.errors, []);
});

test('actor/page/permission/foreign-source retirement fences held fields, old blur and old picker requests', () => {
  for (const retire of [h => h.context.actorEpoch++, h => { h.context.pageId = 'other'; }, h => { h.context.editable = false; }, h => h.external({ drawPencilSize: 12 })]) {
    const h = fixture(), token = h.connect(), get = h.store.getState;
    const id = get().begin(token, { kind: 'setting', field: 'strokeWeight' });get().input(token, id, '8');retire(h);get().publish();
    assert.notEqual(get().token, token);
    const writes = h.writes.length;
    assert.equal(get().input(token, id, '20'), false);assert.equal(get().finish(token, id, 'blur'), null);
    assert.equal(get().openPicker(token, { kind: 'color', index: 0 }), false);
    assert.equal(h.writes.length, writes);assert.equal(h.opened.length, 0);
  }
});

test('reentrant publication cannot retain an orphan session or publish into a disconnected UI owner', () => {
  const h = fixture(), token = h.connect(), get = h.store.getState;
  const id = get().begin(token, { kind: 'setting', field: 'strokeWeight' });
  h.duringPublish = () => get().disconnect();
  assert.equal(get().input(token, id, '9'), false);assert.equal(get().snapshot, null);assert.equal(get().edit, null);
  assert.equal(h.state.drawPencilSize, 9, 'Accepted tool preference before retirement is not rolled back');
  assert.equal(h.engine.interaction(), null);assert.equal(get().input(token, id, '10'), false);
});

test('readonly tool inspection rejects edits and the last paint cannot be removed', () => {
  const h = fixture(), token = h.connect(), get = h.store.getState;
  assert.equal(get().command(token, { kind: 'remove', index: 0 }), false);
  h.context.editable = false;get().publish();const readonly = get().token;
  assert.equal(get().begin(readonly, { kind: 'setting', field: 'strokeWeight' }), null);
  assert.equal(get().command(readonly, { kind: 'add' }), false);
  assert.equal(get().openPicker(readonly, { kind: 'color', index: 0 }), false);
  assert.equal(h.writes.length, 0);
});

test('app-session tip dismissal survives native tool retirement; Atomic markup transports no native HTML', () => {
  const h = fixture(), token = h.connect(), get = h.store.getState;
  get().dismissTip(token);h.context.routeEpoch++;get().publish();assert.equal(get().tipHidden, true);
  const html = api.renderToStaticMarkup(api.createElement(api.InspectorPencil, { store: h.store, state: get() }));
  assert.match(html, /data-editor-inspector-pencil="react"/);assert.match(html, /role="radiogroup" aria-label="End points"/);
  assert.doesNotMatch(html, /Hold Shift to draw straight lines/);
  assert.equal(get().snapshot.node, undefined);assert.equal(get().snapshot.preferences, undefined);
});
