import assert from 'node:assert/strict';
import test from 'node:test';
import { createInspectorPaintContrast } from './inspector-paint-contrast.js';
import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { createRecordPaintEditorEngine } from './paint-editor-record-gesture.js';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { createVariableResolver } from '../data/variable-resolver.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { fontWeightForStyle } from './typography-mutation-utils.js';
import { contrastRatio, autocorrectColorForContrast, contrastThresholdForCategory } from './color-contrast-utils.js';
import * as utils from '../core/utils.js';

const key = (owner, id) => JSON.stringify([owner, id]);
const solid = (color, extra = {}) => ({ type: 'SOLID', color, opacity: 1, visible: true, blendMode: 'NORMAL', ...extra });
const node = (id, parentId, extra = {}) => ({ id, pageId: 'page', parentId, type: 'RECTANGLE', width: 100, height: 100, fills: [solid('#888888')], ...extra });
function policy(extra = {}) {
  const env = { utils, fontWeightForStyle, clamp: utils.clamp, paintWithoutColorVariableBinding,
    FIGMA_CANVAS_COLOR: '#E5E5E5', FIGMA_LEGACY_PAGE_BACKGROUND: '#F5F5F5',
    currentPage: () => assert.fail('Captured contrast must never read the current page'),
    state: new Proxy({}, { get: () => assert.fail('Contrast color mutation must use explicit stop, never UI state') }),
    ...extra };
  for (const name of ['rgbaParts', 'rgbaFromParts', 'roundMetric', 'clonePaint', 'readPaintCollection', 'paintDisplayColor',
    'compositeContrastColor', 'normalizeCanvasPageBackgroundColor', 'currentPageStoredBackgroundColor',
    'currentPageCanvasColor', 'currentPageBackgroundColor', 'paintWithPickerColor']) env[name] = installedNative(name, env);
  return { env, contrast: createInspectorPaintContrast(env) };
}
function inputFor(records, target = { owner: 'document', id: 'selected' }, page = { id: 'page', backgroundColor: '#FFFFFF' }) {
  const parents = new Map(), sources = new Map(records.map(({ owner = 'document', ...record }) => [key(owner, record.id), record]));
  for (const { owner = 'document', ...record } of records) {
    if (record.parentId && record.parentId !== record.pageId) parents.set(key(owner, record.id), { owner: record.parentOwner || 'document', id: record.parentId });
  }
  return { target, parents, pageById: new Map([[page.id, page]]), projectSource: (owner, id) => ({ node: sources.get(key(owner, id)) }), sources };
}
const live = { isCurrent: () => true };

test('Pencil contrast reads only its captured tool identity and page background', () => {
  const { contrast } = policy({ pencilToolId: 'design-pencil-tool' });
  const page = { id: 'tool-page', backgroundColor: '#223344' }, source = { owner: 'tool', id: 'design-pencil-tool', record: [solid('#778899')] };
  const input = { source, pageId: page.id, pageById: new Map([[page.id, page]]) };
  assert.deepEqual(contrast.readTool(input, live), { background: 'rgba(34, 51, 68, 1)', isText: false, fontSize: 0, fontWeight: 400 });
  assert.equal(contrast.readTool(input, { isCurrent: () => false }), null);
  for (const foreign of [{ ...source, id: 'foreign' }, { ...source, owner: 'document' }, { ...source, record: {} }])
    assert.equal(contrast.readTool({ ...input, source: foreign }, live), null);
  assert.equal(contrast.readTool({ ...input, pageId: 'foreign' }, live), null);
});

test('captured ancestor compositing equals installed native policy, including reverse stacks and opacity', () => {
  const records = [node('selected', 'inner'), node('outer', 'page', { type: 'FRAME', opacity: .7,
    fills: [solid('#FF5500', { opacity: .4 }), solid('#0055AA', { opacity: .8 })] }),
  node('inner', 'outer', { type: 'FRAME', opacity: .8, fills: [solid('rgba(50,100,150,0.6)', { opacity: .5 })] })];
  const input = inputFor(records), original = structuredClone(records), { env, contrast } = policy();
  const legacyEnv = { ...env, currentPage: () => input.pageById.get('page'), nodeById: new Map(records.map(record => [record.id, record])) };
  const oldRead = installedNative('contrastBackgroundColorForNode', legacyEnv);
  const result = contrast.read(input, live);
  assert.equal(result.background, oldRead(records[0]));assert.notEqual(result.background, env.currentPageBackgroundColor(input.pageById.get('page')));
  assert.deepEqual(Object.keys(result), ['background', 'isText', 'fontSize', 'fontWeight']);assert.ok(Object.isFrozen(result));
  assert.deepEqual(records, original);
});

test('only visible normal Solid ancestor paints contribute; selected paint never becomes its own background', () => {
  const input = inputFor([node('selected', 'frame', { fills: [solid('#000000')] }), node('frame', 'page', { type: 'FRAME', fills: [
    solid('#00FF00', { visible: false }), solid('#FF0000', { blendMode: 'MULTIPLY' }),
    { type: 'GRADIENT_LINEAR', color: '#0000FF', opacity: 1 }, solid('#FFFFFF', { opacity: .5 }),
  ] })], undefined, { id: 'page', backgroundColor: '#000000' });
  const { contrast } = policy();assert.equal(contrast.read(input, live).background, 'rgba(128, 128, 128, 1)');
  input.sources.get(key('document', 'frame')).visible = false;
  assert.equal(contrast.read(input, live).background, 'rgba(0, 0, 0, 1)');
  input.sources.get(key('document', 'frame')).visible = true;input.sources.get(key('document', 'frame')).opacity = 0;
  assert.equal(contrast.read(input, live).background, 'rgba(0, 0, 0, 1)');
});

test('cold retired input does not traverse resources; absent/cyclic or owner-mismatched lineage rejects', () => {
  const { contrast } = policy(), cold = new Proxy({}, { get: () => assert.fail('Retired read must stay cold') });
  assert.equal(contrast.read(cold, { isCurrent: () => false }), null);
  const input = inputFor([node('selected', 'frame')]);assert.equal(contrast.read(input, live), null);
  input.sources.set(key('document', 'frame'), node('frame', 'selected'));input.parents.set(key('document', 'frame'), { owner: 'document', id: 'selected' });
  assert.equal(contrast.read(input, live), null);
  input.parents.set(key('document', 'selected'), { owner: 'local', id: 'frame' });
  assert.equal(contrast.read(input, live), null, 'Never borrow same-ID document ancestor for missing local owner');
  input.parents.clear();assert.equal(contrast.read(input, live), null, 'Missing captured lineage is not a root');
});

function boundFixture() {
  const page = { id: 'page', backgroundColor: '#FFFFFF', variableModeBySet: [{ setId: 'theme', modeId: 'light' }] };
  const variables = [{ id: 'color-alias', identityAliases: ['legacy-color'], collectionId: 'theme', resolvedType: 'COLOR',
    valuesByMode: { light: { type: 'VARIABLE_ALIAS', id: 'color-leaf' }, dark: { type: 'VARIABLE_ALIAS', id: 'color-leaf' } } },
  { id: 'color-leaf', collectionId: 'theme', resolvedType: 'COLOR', valuesByMode: {
    light: { type: 'COLOR', color: { r: 1, g: 1, b: 1, a: 1 } }, dark: { type: 'COLOR', color: { r: 0, g: 0, b: 0, a: 1 } },
  } }];
  const collections = [{ id: 'theme', defaultModeId: 'light', modes: [{ id: 'light' }, { id: 'dark' }] }];
  const records = [node('selected', 'frame'), node('selected', 'frame', { owner: 'local', parentOwner: 'local', sourceLocalObjectId: 'selected' }),
    node('frame', 'page', { type: 'FRAME', fills: [solid('#FF0000', { colorVariableId: 'legacy-color' })] }),
    node('frame', 'page', { owner: 'local', sourceLocalObjectId: 'frame', type: 'FRAME', variableModeBySet: [{ setId: 'theme', modeId: 'dark' }], fills: [solid('#00FF00', { colorVariableId: 'legacy-color' })] })];
  const input = inputFor(records, undefined, page), resolver = createVariableResolver({ variables, variableCollections: collections });
  const rawProject = input.projectSource;
  input.projectSource = (owner, id) => {
    const raw = rawProject(owner, id).node;if (!raw) return null;
    const lookup = new Map();let cursor = { owner, id };
    while (cursor) { const source = rawProject(cursor.owner, cursor.id).node;lookup.set(cursor.id, source);cursor = input.parents.get(key(cursor.owner, cursor.id)); }
    const modes = resolveActiveVariableModes(raw, { nodeById: lookup, pageById: input.pageById });
    return { node: { ...raw, fills: raw.fills.map(paint => {
      const color = resolver.resolveColor(paintColorVariableId(paint), modes);return color ? { ...paint, color } : paint;
    }) }, modes };
  };
  return { input, variables, records, page };
}

test('same raw IDs preserve captured document/local parent modes and aliases independently', () => {
  const h = boundFixture(), before = structuredClone(h.records), { contrast } = policy();
  const doc = contrast.read(h.input, live), local = contrast.read({ ...h.input, target: { owner: 'local', id: 'selected' } }, live);
  assert.equal(doc.background, 'rgba(255, 255, 255, 1)');assert.equal(local.background, 'rgba(0, 0, 0, 1)');
  assert.deepEqual(h.records, before, 'Mode resolution remains presentation, never authored metadata');
});

test('actual capture invalidates contrast on ancestor/alias replacement and never revives after ABA', () => {
  for (const changed of ['ancestor', 'alias']) {
    const h = boundFixture(), { contrast } = policy();
    const sources = new Map([...h.input.sources].map(([key, record]) => [key, { owner: JSON.parse(key)[0], id: record.id, record, version: 0 }]));
    for (const variable of h.variables) sources.set(key('variable', variable.id), { owner: 'variable', id: variable.id, record: variable, version: 0 });
    const scope = { scopeKey: 'doc', documentId: 'doc', actorKey: 'actor', pageId: 'page', selectionKey: 'selected', routeKey: 'design', generation: 1, permissionEpoch: 1, editorEpoch: 1, available: true, editable: true };
    const slot = () => ({ owner: 'document', id: 'selected', collection: 'fills', index: 0, exists: true,
      item: sources.get(key('document', 'selected')).record.fills[0], version: 0 });
    const capture = createInspectorPaintCapture({ getContext: () => scope,
      resolveTarget: () => ({ sources: [...sources.values()], slots: [slot()] }),
      readSource: (owner, id) => sources.get(key(owner, id)), readSlot: slot,
      cloneRecord: (_owner, record) => structuredClone(record), canUse: () => true });
    const token = capture.capture({ collection: 'fills', index: 0 });assert.ok(token);
    const guard = { isCurrent: () => capture.isCurrent(token) };
    assert.ok(contrast.read(h.input, guard));
    const changedKey = changed === 'ancestor' ? key('document', 'frame') : key('variable', 'color-leaf');
    const original = sources.get(changedKey);sources.set(changedKey, { ...original, record: structuredClone(original.record) });
    assert.equal(contrast.read(h.input, guard), null);sources.set(changedKey, original);
    assert.equal(contrast.read(h.input, guard), null);
  }
});

test('autocorrect follows native math, preserves paint footprint and detaches only a real correction', () => {
  const { env, contrast } = policy();
  const context = contrast.read(inputFor([node('selected', 'page', { type: 'TEXT', fontSize: 16, fontStyle: 'Regular' })]), live);
  const paint = solid('#FF0000', { opacity: .45, colorVariableId: 'legacy', custom: { retained: [1, 2] } }), before = structuredClone(paint);
  assert.equal(contrast.autocorrect(paint, context, live).valid, false, 'Bound correction requires source-resolved color');
  const result = contrast.autocorrect(paint, context, { ...live, displayColor: '#999999' });
  const expected = autocorrectColorForContrast(env.rgbaParts('#999999'), env.rgbaParts(context.background), contrastThresholdForCategory('auto', context, 'AA'));
  assert.equal(result.changed, true);assert.deepEqual(env.rgbaParts(result.nextPaint.color), { ...expected, a: 1 });
  assert.equal(paintColorVariableId(result.nextPaint), '');assert.equal(result.nextPaint.opacity, .45);
  assert.deepEqual(result.nextPaint.custom, paint.custom);assert.deepEqual(paint, before);
  assert.ok(contrastRatio(env.rgbaParts(result.nextPaint.color), env.rgbaParts(context.background)) >= 4.5);
  const noop = contrast.autocorrect(paint, context, { ...live, displayColor: '#000000' });
  assert.equal(noop.changed, false);assert.equal(noop.nextPaint, paint);assert.equal(paintColorVariableId(noop.nextPaint), 'legacy');
});

test('per-target background gives opposite corrections; unavailable and retired actions never mutate', () => {
  const h = boundFixture(), { env, contrast } = policy(), paint = solid('#888888'), before = structuredClone(paint);
  const doc = contrast.read(h.input, live), local = contrast.read({ ...h.input, target: { owner: 'local', id: 'selected' } }, live);
  const a = contrast.autocorrect(paint, doc, { ...live, category: 'normal-text', level: 'AAA' });
  const b = contrast.autocorrect(paint, local, { ...live, category: 'normal-text', level: 'AAA' });
  assert.ok(env.rgbaParts(a.nextPaint.color).r < 136);assert.ok(env.rgbaParts(b.nextPaint.color).r > 136);
  assert.equal(contrast.autocorrect(paint, doc, { ...live, level: 'AAA' }).valid, false, 'Native graphics has no AAA action');
  assert.equal(contrast.autocorrect(paint, doc, { isCurrent: () => false }).valid, false);assert.deepEqual(paint, before);
});

test('real captured record planner/installer commits one mixed contrast action and exact Undo/Redo; repeat is no-op', () => {
  let env, contrast, capturedContexts;
  const resolved = boundFixture();
  const h = createRecordPaintTestHarness({ mixed: true, engineFactory({ native, engine, environment }) {
    env = environment.env;contrast = policy().contrast;
    capturedContexts = new Map([
      [key('document', 'shape'), contrast.read(resolved.input, live)],
      [key('local', 'local'), contrast.read({ ...resolved.input, target: { owner: 'local', id: 'selected' } }, live)],
    ]);
    return createRecordPaintEditorEngine({ native, engine: { ...engine,
      createCommands({ planRecords, install }) {
        return { 'contrast-autocorrect'(snapshot, _target, command, protocol) {
          const plan = planRecords(snapshot, (paint, slot) => contrast.autocorrect(paint, capturedContexts.get(key(slot.owner, slot.id)), {
            category: 'normal-text', level: 'AAA', isCurrent: protocol.isCurrent,
          }), { isCurrent: protocol.isCurrent });
          return !!plan && (plan.changed ? install(snapshot, plan, protocol, { kind: 'command', command }) : protocol.acceptUnchanged());
        } };
      },
    } });
  } });
  h.documents.get('shape').fills = [solid('#888888')];h.state.localObjects[0].fills = [solid('#888888')];
  const before = h.records();assert.equal(h.open(), true);
  assert.equal(h.ui().execute({ kind: 'contrast-autocorrect' }), true, h.calls.reports.map(String).join('\n'));
  const after = h.records();assert.equal(h.count(), 1);assert.notDeepEqual(after, before);
  assert.ok(env.rgbaParts(after.documents.find(value => value.id === 'shape').fills[0].color).r < 136);
  assert.ok(env.rgbaParts(after.locals[0].fills[0].color).r > 136);
  assert.equal(h.ui().execute({ kind: 'contrast-autocorrect' }), true);assert.equal(h.count(), 1);assert.deepEqual(h.records(), after);
  env.selectedNode = () => h.documents.get('shape');assert.equal(env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);assert.deepEqual(h.calls.reports, []);
});

test('command preflight bypasses generic style-detaching planner for an all-unchanged capture', () => {
  const { contrast } = policy();let accepted = 0;
  const paint = solid('#000000', { colorVariableId: 'black' });
  const snapshot = { slots: [{ owner: 'document', id: 'a', collection: 'fills', index: 0, exists: true, item: paint }] };
  const execute = contrast.createCommand({
    resolve: () => ({ context: { background: '#FFFFFF', isText: false, fontSize: 0, fontWeight: 400 }, displayColor: '#000000' }),
    planRecords: () => assert.fail('No-op must not enter ordinary style-detaching planner'),
    install: () => assert.fail('No-op must not allocate history or install records'),
  });
  assert.equal(execute(snapshot, {}, { kind: 'contrast-autocorrect' }, { isCurrent: () => true, acceptUnchanged: () => { accepted++;return true; } }), true);
  assert.equal(accepted, 1);assert.equal(snapshot.slots[0].item, paint);assert.equal(paintColorVariableId(paint), 'black');
});

test('mixed command filters only write slots but retains complete dependency closure for planning and acknowledgement', () => {
  const { contrast } = policy(), captured = { sources: [{ owner: 'style', id: 'keep' }], originals: [{ owner: 'style', id: 'keep' }],
    slots: [{ owner: 'document', id: 'passed', collection: 'fills', index: 0, exists: true, item: solid('#000000') },
      { owner: 'local', id: 'failed', collection: 'fills', index: 0, exists: true, item: solid('#888888') }] };
  const planned = { changed: true };let installs = 0;
  const execute = contrast.createCommand({
    resolve: () => ({ context: { background: '#FFFFFF', isText: true, fontSize: 14, fontWeight: 400 } }),
    planRecords(snapshot, mutate, options) {
      assert.equal(snapshot.sources, captured.sources);assert.equal(snapshot.originals, captured.originals);
      assert.deepEqual(snapshot.slots, [captured.slots[1]]);assert.equal(options.isCurrent(), true);
      assert.equal(mutate({}, snapshot.slots[0]).changed, true);return planned;
    },
    install(snapshot, plan, protocol, metadata) {
      installs++;assert.equal(snapshot, captured);assert.equal(plan, planned);
      assert.equal(protocol.isCurrent(), true);assert.equal(metadata.kind, 'command');return true;
    },
  });
  assert.equal(execute(captured, {}, { kind: 'contrast-autocorrect' }, { isCurrent: () => true, acceptUnchanged: () => assert.fail('Changed command cannot fake no-op') }), true);
  assert.equal(installs, 1);
});

test('whole contrast batch preflights before planning; stale or missing second target cannot partly correct the first', () => {
  const { contrast } = policy(), snapshot = { slots: [
    { owner: 'document', id: 'one', collection: 'fills', index: 0, exists: true, item: solid('#888888') },
    { owner: 'local', id: 'two', collection: 'fills', index: 0, exists: true, item: solid('#888888') },
  ] };
  for (const mode of ['missing', 'retired']) {
    let active = true;
    const execute = contrast.createCommand({ resolve(_snapshot, slot) {
      if (slot.id === 'two') { if (mode === 'retired') active = false;return null; }
      return { context: { background: '#FFFFFF', isText: true, fontSize: 14, fontWeight: 400 } };
    }, planRecords: () => assert.fail('No partial plan'), install: () => assert.fail('No partial write') });
    assert.equal(execute(snapshot, {}, { kind: 'contrast-autocorrect' }, { isCurrent: () => active, acceptUnchanged: () => assert.fail('Incomplete batch cannot succeed') }), false);
  }
});

for (const unchangedOwner of ['document', 'local']) {
  test(`real mixed contrast command preserves an unchanged styled ${unchangedOwner} beside corrected peer through history`, () => {
    const { contrast } = policy();let plans = 0;
    const h = createRecordPaintTestHarness({ mixed: true, engineFactory({ native, engine }) {
      return createRecordPaintEditorEngine({ native, engine: { ...engine, createCommands({ planRecords, install }) {
        return { 'contrast-autocorrect': contrast.createCommand({
          resolve: () => ({ context: { background: '#FFFFFF', isText: true, fontSize: 14, fontWeight: 400 } }),
          planRecords(...args) { plans++;return planRecords(...args); }, install,
        }) };
      } } });
    } });
    const doc = h.documents.get('shape'), local = h.state.localObjects[0];
    doc.fills = [solid(unchangedOwner === 'document' ? '#000000' : '#888888')];
    local.fills = [solid(unchangedOwner === 'local' ? '#000000' : '#888888')];
    const kept = unchangedOwner === 'document' ? doc : local;
    kept.fillStyleRef = { nodeId: 'keep-style' };kept.fillStyleName = 'Keep style';
    const before = h.records();assert.equal(h.open(), true);
    assert.equal(h.ui().execute({ kind: 'contrast-autocorrect' }), true, h.calls.reports.map(String).join('\n'));
    const after = h.records();assert.equal(h.count(), 1);assert.equal(plans, 1);
    assert.deepEqual(unchangedOwner === 'document' ? after.documents : after.locals,
      unchangedOwner === 'document' ? before.documents : before.locals);
    assert.equal(unchangedOwner === 'document' ? h.documents.get('shape') : h.state.localObjects[0], kept,
      'An unchanged styled target retains its canonical reference');
    assert.equal(h.ui().execute({ kind: 'contrast-autocorrect' }), true);assert.equal(plans, 1);assert.equal(h.count(), 1);
    h.env.selectedNode = () => h.documents.get('shape');
    assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
    assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);assert.deepEqual(h.calls.reports, []);
  });
}
