import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createNativeTextStyleEditor } from './native-text-style-editor.js';
import { textStyleDefinitionRecordPlan } from './text-style-editor.js';
import { createInspectorTypographyPresentation } from './inspector-typography-presentation.js';
import { createTypographySettingsPresentation } from './inspector-typography-settings.js';

const copy = value => structuredClone(value);
const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const equivalent = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function harness() {
  const definition = { id: 'style', type: 'TEXT', styleType: 'TEXT', name: 'Typography / Shared', fontFamily: 'Arial', fontStyle: 'Regular', fontSize: 16, fontWeight: 400, lineHeight: 24, lineHeightUnit: 'PIXELS', letterSpacing: 0 };
  const ref = { nodeId: 'style', assetId: 'style' };
  const documents = new Map([['style', definition], ['text', { id: 'text', type: 'TEXT', fontSize: 16, fontFamily: 'Arial', textStyleRef: ref, text: 'Authored', textAlignHorizontal: 'RIGHT', private: { unchanged: true } }]]);
  const locals = new Map([['local', { id: 'local', kind: 'text', textStyleRef: ref, fontSize: 16, fontFamily: 'Arial', lineHeight: 24, lineHeightUnit: 'PIXELS', x: 17.125, y: 4.5, private: { preserve: [1, 2] }, variableBindings: [{ field: 'TEXT_DATA', value: { aliasId: 'content' } }] }]]);
  const versions = new Map(), scope = { scopeKey: 'document:actor', pageId: 'page', available: true, editable: true };
  const readTarget = (owner, id) => ({ record: (owner === 'local' ? locals : documents).get(id), version: versions.get(`${owner}:${id}`) || 0 });
  const matches = (ref, style) => ref?.nodeId === style.id;
  let editor, engine, commits = 0, reject = false, sourceCurrent = true, duringCommit = null;
  const presentation = createInspectorTypographyPresentation({ isText: node => node?.type === 'TEXT', primaryFamily: value => value, formatMetric: String,
    fontAvailability: () => ({ installed: true }), nodeById: documents });
  const settings = createTypographySettingsPresentation({ isText: node => node?.type === 'TEXT', decoration: node => node.textDecoration || 'NONE', linked: () => false,
    weight: node => node.fontWeight, format: String, underlineStyle: node => node.textDecorationStyle || 'SOLID', underlineColor: () => ({ color: '#fff', label: 'Color', title: 'Color', ariaLabel: 'Color' }),
    family: value => value, lineHeight: node => node.lineHeight / node.fontSize, spacing: node => `${node.letterSpacing}px`, textCase: node => node.textCase || 'ORIGINAL',
    listStyle: () => 'NONE', verticalTrim: () => 'OFF', truncation: () => 'NONE', position: () => 'NORMAL' });
  editor = createNativeTextStyleEditor({
    context: () => ({ ...scope }), readStyle: id => documents.get(id), readTarget, equivalent,
    capture(style) { if (!style || documents.get(style.id) !== style) return null;
      return [{ owner: 'document', id: style.id, ...readTarget('document', style.id) },
        ...[...documents.values()].filter(node => !node.styleType && matches(node.textStyleRef, style)).map(node => ({ owner: 'document', id: node.id, ...readTarget('document', node.id) })),
        ...[...locals.values()].filter(node => matches(node.textStyleRef, style)).map(node => ({ owner: 'local', id: node.id, ...readTarget('local', node.id) }))]; },
    readTypography: presentation.read, readSettings: settings.read,
    readFonts: (_node, query) => (query.kind === 'family' ? ['Arial', 'Times New Roman'] : ['Regular', 'Bold']).map(value => ({ value, label: value, fontFamilyCss: value })),
    readVariables: () => ({ rows: [{ id: 'variable', name: 'Variable', leaf: 'Variable', value: '24', collection: 'File' }], sets: [], activeId: '' }),
    captureVariable: () => ({}), variableCurrent: () => true, styleWithVariable: node => ({ ...node, fontSize: 24 }),
    createVariable: () => true, openVariable: () => true, history: () => true,
    commit(previous, next, _label, guard) {
      if (reject || !guard.isCurrent()) return false;
      duringCommit?.(guard);
      if (!guard.isCurrent()) return false;
      const plan = textStyleDefinitionRecordPlan(previous, next, { documentNodes: [...documents.values()], localRecords: [...locals.values()], matches, equivalent });
      const changes = [];
      for (const [owner, map, records] of [['document', documents, plan.document], ['local', locals, plan.local]]) for (const [id, record] of records) {
        const previousRecord = map.get(id); map.set(id, record); versions.set(`${owner}:${id}`, (versions.get(`${owner}:${id}`) || 0) + 1);
        changes.push({ owner, id, previousRecord, record });
      }
      assert.equal(guard.acknowledge(changes), true); commits++; return true;
    },
    delete: () => true, connect: value => { engine = value; }, disconnect() {}, publish() {}, restoreFocus() {},
  });
  assert.equal(editor.open(definition, { left: 10, top: 20 }, 'test', () => sourceCurrent), true);
  const op = () => { const captured = engine.context(); return { ...captured, isCurrent: () => {
    const current = engine.context(); return current.available && captured.scopeKey === current.scopeKey && captured.pageId === current.pageId && captured.selectionKey === current.selectionKey;
  } }; };
  return { editor, engine, op, documents, locals, scope, commits: () => commits, reject: value => { reject = value; }, source: value => { sourceCurrent = value; }, duringCommit: callback => { duringCommit = callback; }, records: () => copy({ documents: [...documents], locals: [...locals] }) };
}

test('actual native Style handoff survives picker epoch retirement, rejects stale entry and retires on actual source selection change', () => {
  const h = harness(), state = { selectedId: 'text', activeLocalObjectId: null, selectedLayerTreeId: 'text',
    selectedLayerTreeIds: ['text'], activeTool: 'move', activeMoveTool: 'move', localTextEditor: null };
  let parentCurrent = true;
  const env = { state, nativeTextStyleEditor: h.editor, contextMenuIdentity: value => value ? 1 : 0,
    window: { innerWidth: 1200, innerHeight: 900, FigmigEditorUI: { connectInspectorTextStyleEditor() {} } },
    utils: { clamp: (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value)) } };
  const install = name => Function('env', `with(env){return (${viewerFunctionSource(viewerSource, name)});}`)(env);
  env.textStyleDefinitionSourceSelectionKey = install('textStyleDefinitionSourceSelectionKey');
  const open = install('openTextStyleEditor');
  parentCurrent = false;
  const entry = { source: 'typography-react-picker', isCurrent: () => parentCurrent };
  assert.equal(open(h.documents.get('style'), null, entry), false);
  parentCurrent = true;
  assert.equal(open(h.documents.get('style'), null, entry), true);
  parentCurrent = false;
  assert.equal(h.editor.current(), true, 'Catalog invalidation of the originating picker cannot close its adopted definition');
  assert.equal(h.editor.activeId(), 'style');
  const operation = h.op(), token = h.engine.begin('fontSize', 'input', operation);
  assert.equal(h.engine.preview(token, 40, operation), true);
  assert.equal(h.engine.finish(token, 'commit', operation), true);
  assert.equal(h.documents.get('text').fontSize, 40); assert.equal(h.locals.get('local').fontSize, 40);
  const records = h.records(); state.selectedId = 'other'; state.selectedLayerTreeId = 'other'; state.selectedLayerTreeIds = ['other'];
  assert.equal(h.editor.current(), false);
  assert.equal(h.editor.activeId(), null);
  state.selectedId = state.selectedLayerTreeId = 'text'; state.selectedLayerTreeIds = ['text'];
  assert.equal(h.editor.field('name', 'Must remain stale', operation), false); assert.deepEqual(h.records(), records);
});

test('definition fields stage privately and commit every linked document/local record without geometry or unrelated binding changes', () => {
  const h = harness(), before = h.records(), operation = h.op(), token = h.engine.begin('fontSize', 'input', operation);
  assert.equal(h.engine.preview(token, 24, operation), true); assert.deepEqual(h.records(), before); assert.equal(h.commits(), 0);
  assert.equal(h.engine.finish(token, 'commit', operation), true);
  assert.equal(h.documents.get('style').fontSize, 24); assert.equal(h.documents.get('text').fontSize, 24); assert.equal(h.locals.get('local').fontSize, 24);
  assert.deepEqual(h.locals.get('local').private, before.locals[0][1].private); assert.deepEqual(h.locals.get('local').variableBindings, before.locals[0][1].variableBindings);
  assert.equal(h.locals.get('local').x, 17.125); assert.equal(h.documents.get('text').textAlignHorizontal, 'RIGHT'); assert.equal(h.commits(), 1);
  assert.equal(h.editor.current(), true);
});
test('cancel and rejected terminal writes leave complete native records untouched', () => {
  const h = harness(), before = h.records(), operation = h.op();
  let token = h.engine.begin('fontSize', 'input', operation); h.engine.preview(token, 32, operation); h.engine.finish(token, 'cancel', operation);
  assert.deepEqual(h.records(), before); h.reject(true); token = h.engine.begin('fontSize', 'input', operation); h.engine.preview(token, 48, operation);
  assert.equal(h.engine.finish(token, 'commit', operation), false); assert.deepEqual(h.records(), before);
});
test('a captured definition write cannot adopt a successor lease opened during a synchronous native callback', () => {
  const h = harness(), before = h.records(), operation = h.op();
  h.duringCommit(guard => {
    h.editor.close(); assert.equal(h.editor.open(h.documents.get('style'), { left: 40, top: 50 }), true);
    assert.equal(guard.isCurrent(), false); assert.equal(guard.acknowledge([]), false);
  });
  assert.equal(h.editor.field('name', 'Stale write', operation), false);
  assert.deepEqual(h.records(), before); assert.equal(h.commits(), 0); assert.equal(h.editor.current(), true);
});
test('in-place definition drift, cohort replacement and added consumers cannot revive an observed retired lease', () => {
  for (const mutation of [h => { h.documents.get('style').name = 'Foreign'; }, h => h.locals.set('local', copy(h.locals.get('local'))), h => h.documents.set('new', { id: 'new', textStyleRef: { nodeId: 'style' } })]) {
    const h = harness(), before = h.records(), operation = h.op(); mutation(h); const foreign = h.records();
    assert.equal(h.editor.current(), false); assert.equal(h.editor.field('name', 'Owned', operation), false); assert.deepEqual(h.records(), foreign);
    h.documents.clear(); before.documents.forEach(([id, record]) => h.documents.set(id, record)); assert.equal(h.editor.current(), false);
  }
});
test('page/source retirement and capability ABA fence old pending fields and child commands', () => {
  for (const retire of [h => { h.scope.pageId = 'other'; }, h => h.source(false)]) {
    const h = harness(), before = h.records(), operation = h.op(), token = h.engine.begin('fontSize', 'input', operation); h.engine.preview(token, 24, operation);
    retire(h); assert.equal(h.editor.current(), false); h.scope.pageId = 'page'; h.source(true);
    assert.equal(h.engine.finish(token, 'commit', operation), false); assert.deepEqual(h.records(), before);
  }
  const h = harness(), before = h.records(), operation = h.op(), token = h.engine.begin('fontSize', 'input', operation); h.engine.preview(token, 24, operation);
  h.scope.editable = false; assert.equal(h.engine.context().editable, false); h.scope.editable = true; h.engine.context();
  assert.equal(h.engine.finish(token, 'commit', operation), false); assert.deepEqual(h.records(), before);
});
test('shared font/settings commands reject unknown offers and definition-owned alignment, preserve inspection-only name spacing and update local details', () => {
  const h = harness(), before = h.records(); assert.equal(h.editor.field('name', 'Shared', h.op()), true); assert.deepEqual(h.records(), before); assert.equal(h.commits(), 0);
  const operation = h.op(), token = h.engine.fonts.open('family', operation); h.engine.fonts.read({ kind: 'family' }, operation);
  assert.equal(h.engine.fonts.choose(token, 'Unlisted', operation), false); assert.deepEqual(h.records(), before);
  assert.equal(h.engine.fonts.choose(token, 'Times New Roman', operation), true); assert.equal(h.locals.get('local').fontFamily, 'Times New Roman');
  const settings = h.engine.settings.open(h.op()); assert.equal(h.engine.settings.choose(settings, { action: 'set-text-align', property: 'textAlignHorizontal', value: 'LEFT' }, h.op()), false);
  assert.equal(h.engine.settings.choose(settings, { action: 'set-text-decoration', value: 'UNDERLINE' }, h.op()), true);
  assert.equal(h.engine.settings.choose(settings, { action: 'set-text-decoration-color', value: '#abcdef' }, h.op()), true);
  assert.equal(h.locals.get('local').textDecorationColor, '#abcdef'); assert.equal(h.documents.get('text').textAlignHorizontal, 'RIGHT');
});

test('native definition plan changes numeric alias identity even when its resolved value is unchanged, and rename adds no local defaults', () => {
  const style = { id: 'style', name: 'Body', fontSize: 16, variableBindings: [{ field: 'FONT_SIZE', value: { aliasId: 'old' } }] };
  const local = { id: 'local', kind: 'text', textStyleRef: { nodeId: 'style' }, fontSize: 16, variableBindings: [{ field: 'FONT_SIZE', value: { aliasId: 'old' } }, { field: 'TEXT_DATA', value: { aliasId: 'content' } }], private: true };
  const options = { localRecords: [local], matches: (ref, value) => ref?.nodeId === value.id, equivalent };
  let plan = textStyleDefinitionRecordPlan(style, { ...style, name: 'Renamed' }, options);
  assert.equal(Object.hasOwn(plan.local.get('local'), 'lineHeightPx'), false); assert.equal(plan.local.get('local').private, true);
  plan = textStyleDefinitionRecordPlan(style, { ...style, variableBindings: [{ field: 'FONT_SIZE', value: { aliasId: 'new' } }] }, options);
  assert.deepEqual(plan.local.get('local').variableBindings, [local.variableBindings[1], { field: 'FONT_SIZE', value: { aliasId: 'new' } }]);
  assert.deepEqual(local.variableBindings[0], { field: 'FONT_SIZE', value: { aliasId: 'old' } });
});
