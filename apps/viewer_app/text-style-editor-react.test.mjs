import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createNativeTextStyleEditor } from './viewer-app/native-text-style-editor.js';
import { createInspectorRecordTransaction } from './viewer-app/inspector-record-transaction.js';
import { textStyleDefinitionRecordPlan } from './viewer-app/text-style-editor.js';
import { createInspectorTypographyPresentation } from './viewer-app/inspector-typography-presentation.js';
import { createTypographySettingsPresentation } from './viewer-app/inspector-typography-settings.js';

const { outputFiles } = await build({ stdin: { contents: `export * from './src/features/text-style-editor/store';export * from './src/features/inspector-typography/store';`,
  resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const ui = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness() {
  const definition = { id: 'style', type: 'TEXT', styleType: 'TEXT', name: 'Typography / Shared', fontFamily: 'Arial', fontStyle: 'Regular', fontWeight: 400, fontSize: 16, lineHeight: 30, lineHeightUnit: 'PIXELS' };
  const document = new Map([['style', definition], ['text', { ...definition, id: 'text', styleType: undefined, textStyleRef: { nodeId: 'style' }, private: { retained: true } }]]);
  const versions = new Map(), history = [], typography = ui.createInspectorTypographyStore(), store = ui.createTextStyleEditorStore(typography);
  const scope = { scopeKey: 'source', pageId: 'page', selectionKey: '', available: true, editable: true };
  const readTarget = (_owner, id) => ({ record: document.get(id), version: versions.get(id) || 0 });
  const equivalent = (left, right) => JSON.stringify(left) === JSON.stringify(right), matches = (ref, style) => ref?.nodeId === style.id;
  const presentation = createInspectorTypographyPresentation({ isText: node => node?.type === 'TEXT', primaryFamily: value => value, formatMetric: String, fontAvailability: () => ({ installed: true }), nodeById: document });
  const settings = createTypographySettingsPresentation({ isText: node => node?.type === 'TEXT', decoration: node => node.textDecoration || 'NONE', linked: () => false,
    weight: node => node.fontWeight, format: String, underlineStyle: () => 'SOLID', underlineColor: () => ({ color: '#ffffff' }), family: value => value, lineHeight: node => node.lineHeight / node.fontSize,
    spacing: () => '0px', textCase: () => 'ORIGINAL', listStyle: () => 'NONE', verticalTrim: () => 'OFF', truncation: () => 'NONE', position: () => 'NORMAL' });
  let native, bridge;
  const transaction = createInspectorRecordTransaction({ getContext: () => native.context(), readTarget,
    acceptsTarget: request => request.action === 'definition', acceptsValue: (value, request) => value.id === request.previous.id, canEdit: () => scope.editable,
    capture: request => ({ request, targets: request.targets }), prepare: () => true,
    apply(captured, next, metadata) {
      const plan = textStyleDefinitionRecordPlan(captured.request.previous, next, { documentNodes: [...document.values()], localRecords: [], matches, equivalent });
      const changes = [...plan.document].map(([id, record]) => ({ owner: 'document', id, previousRecord: document.get(id), record }));
      if (!metadata.willWrite(changes)) return false;
      history.push([...document]); for (const change of changes) { document.set(change.id, change.record); versions.set(change.id, (versions.get(change.id) || 0) + 1); }
      return metadata.acknowledge(changes) && captured.request.acknowledge(changes);
    }, terminal: () => true, tokenPrefix: 'definition' });
  native = createNativeTextStyleEditor({ context: () => ({ ...scope }), readStyle: id => document.get(id), readTarget, equivalent,
    capture: style => style && [...document.values()].filter(node => node === style || matches(node.textStyleRef, style)).map(node => ({ owner: 'document', id: node.id, ...readTarget('document', node.id) })),
    readTypography: presentation.read, readSettings: settings.read,
    commit(previous, next, _label, guard) {
      const operation = { ...guard.context(), isCurrent: guard.isCurrent }, token = transaction.begin({ action: 'definition', previous, targets: guard.targets, acknowledge: guard.acknowledge }, 'input', operation);
      if (!token) return false; const accepted = transaction.preview(token, next, operation); transaction.finish(token, accepted ? 'commit' : 'cancel', operation); return accepted;
    }, connect(engine) { bridge = { typography: engine, context: engine.context, read: () => native.readEditor(),
      field: (field, value, operation) => native.field(field, value, operation), move: (left, top, operation) => native.move(left, top, operation),
      remove: operation => native.delete(operation), close: restore => native.close(restore) }; store.getState().connect(bridge); },
    disconnect: () => store.getState().disconnect(), publish: () => store.getState().publish(), restoreFocus() {},
  });
  assert.equal(native.open(definition, { left: 20, top: 30 }), true);
  return { document, history, scope, native, bridge, store, typography, records: () => structuredClone([...document]) };
}

test('definition metadata UI commits through the actual native record transaction, retains unrelated records and ignores repeated unchanged Enter', () => {
  const h = harness(), before = h.records(); h.store.getState().draft('name', 'Edited'); assert.deepEqual(h.records(), before);
  assert.equal(h.store.getState().finish(), true); assert.equal(h.document.get('style').name, 'Typography/Edited'); assert.equal(h.document.get('text').textStyleName, 'Typography/Edited'); assert.equal(h.history.length, 1);
  h.store.getState().draft('name', 'Edited'); assert.equal(h.store.getState().finish(), true); assert.equal(h.history.length, 1); assert.equal(h.native.current(), true);
  assert.deepEqual(h.document.get('text').private, { retained: true });
});
test('composing, cancelled and stale-capability metadata drafts never enter native history', () => {
  const h = harness(), before = h.records(); h.store.getState().draft('name', 'Composing', true); assert.equal(h.store.getState().finish(), false);
  h.store.getState().draft('name', 'Cancelled'); h.store.getState().cancel(); assert.equal(h.store.getState().finish(), false);
  h.store.getState().draft('description', 'Stale'); h.scope.editable = false; h.store.getState().publish(); h.scope.editable = true; h.store.getState().publish();
  assert.equal(h.store.getState().finish(), false); assert.deepEqual(h.records(), before); assert.equal(h.history.length, 0);
});
test('definition numeric UI cancels an invalid terminal after a valid private draft and commits a complete valid expression once', () => {
  const h = harness(), before = h.records(); h.typography.getState().beginEdit('fontSize'); h.typography.getState().setDraft('24'); h.typography.getState().setDraft('20garbage'); h.typography.getState().finishEdit();
  assert.deepEqual(h.records(), before); assert.equal(h.history.length, 0);
  h.typography.getState().beginEdit('fontSize'); h.typography.getState().setDraft('20 + 4'); assert.deepEqual(h.records(), before); h.typography.getState().finishEdit();
  assert.equal(h.document.get('style').fontSize, 24); assert.equal(h.document.get('text').fontSize, 24); assert.equal(h.history.length, 1); assert.equal(h.native.current(), true);
});
test('a synchronous close callback cannot disconnect a newly connected definition UI owner', () => {
  const h = harness(), nextScope = { ...h.native.context(), selectionKey: 'successor' };
  const successor = { ...h.bridge, context: () => nextScope, typography: { ...h.bridge.typography, context: () => nextScope } };
  h.bridge.close = () => h.store.getState().connect(successor);
  h.store.getState().close(); assert.equal(h.store.getState().scope.selectionKey, 'successor'); assert.equal(h.typography.getState().scope.selectionKey, 'successor');
});
