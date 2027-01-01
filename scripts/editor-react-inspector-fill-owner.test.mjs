import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {
  inspectorFillFixtureUrl, inspectorFillUsesReact,
  assertInspectorFillOwner, readInspectorFillOwnerEvidence, assertInspectorFillTriggerPresentation,
} from './editor-react-inspector-fill-capture.mjs';

const closed = Object.freeze({ ready: true, paintReady: true, open: false,
  sections: 1, reactSections: 1, hosts: 1, main: 0, total: 0,
  legacyPickers: 0, legacyRows: 0, legacyActive: false });

function reader(href, { open = false, marker = '1' } = {}) {
  let reads = 0;
  const counts = new Map([
    ['#inspector-body [data-design-section="fill"]', 1],
    ['#inspector-body [data-design-section="fill"][data-inspector-fill="react"]', 1],
    ['#editor-inspector-fill-root [data-editor-inspector-fill-host="react"]', 1],
    ['[data-paint-host-surface="main"] [data-paint-editor-root="true"]', Number(open)],
    ['[data-paint-editor-root="true"]', Number(open)],
  ]);
  const context = {
    URL, location: { href },
    sessionStorage: { getItem(key) { assert.equal(key, 'figmig:editor-inspector-fill-fixture:v1');return marker; } },
    document: { querySelectorAll(selector) { reads++;return Array(counts.get(selector) || 0); } },
    window: {
      FigmigEditorUI: {
        isInspectorFillReady() { reads++;return true; },
        isPaintEditorReady(collection) { reads++;assert.equal(collection, 'fills');return true; },
        isPaintEditorOpen(collection) { reads++;assert.equal(collection, 'fills');return open; },
      },
      FigmaViewerRuntime: { getStateSnapshot() { reads++;return { activeColorEditor: null }; } },
    },
  };
  const read = vm.runInNewContext(`(${readInspectorFillOwnerEvidence.toString()})`, context);
  return { read: () => JSON.parse(JSON.stringify(read())), reads: () => reads };
}

test('serialized Fill owner reader accepts both exact byte-verified private fixture routes', () => {
  for (const manifest of ['/fixture.json', '/inspector-fill-fixture.json']) {
    const href = `http://127.0.0.1:8123/design/?manifest=${manifest}&audit=1#page=page-1`;
    inspectorFillFixtureUrl(href);
    for (const open of [false, true]) {
      const actual = reader(href, { open }).read();
      assert.deepEqual(actual, { ...closed, open, main: Number(open), total: Number(open) });
      assertInspectorFillOwner(actual, { open });
    }
  }
});

test('serialized Fill owner guard rejects other resources and unauthorized scope before DOM or bridge reads', () => {
  const base = 'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1';
  for (const href of [
    base.replace('/fixture.json', '/jobs/private/manifest.json'),
    base.replace('/fixture.json', '/other-fixture.json'),
    base.replace('127.0.0.1', 'example.test'), base.replace('http:', 'https:'),
    `${base}&doc=private`, `${base}&manifest=/fixture.json`, `${base}&audit=1`,
  ]) {
    const guarded = reader(href);
    assert.throws(guarded.read, /exact private fixture/);assert.equal(guarded.reads(), 0);
  }
  const noSession = reader(base, { marker: null });
  assert.throws(noSession.read, /exact private fixture/);assert.equal(noSession.reads(), 0);
});

test('Fill acceptance defaults to React and rejects every missing, duplicate or native owner', () => {
  assert.equal(inspectorFillUsesReact({}), true);
  assert.equal(inspectorFillUsesReact({ FIGMIG_EDITOR_INSPECTOR_FILL_REACT: '0' }), true);
  assert.equal(inspectorFillUsesReact({ FIGMIG_EDITOR_INSPECTOR_FILL_LEGACY_BASELINE: '1' }), false);
  assert.throws(() => inspectorFillUsesReact({ FIGMIG_EDITOR_INSPECTOR_FILL_LEGACY_BASELINE: '1', FIGMIG_EDITOR_INSPECTOR_FILL_REACT: '1' }));
  assertInspectorFillOwner(closed);
  for (const [key, value] of Object.entries(closed)) {
    assert.throws(() => assertInspectorFillOwner({ ...closed, [key]: typeof value === 'boolean' ? !value : value + 1 }), key);
  }
});

test('Fill trigger gate rejects stale row/header paint or aria ownership independently', () => {
  const closed = { libraries: [{ expanded: 'false', active: false }], rows: [
    { index: 1, active: false, triggers: ['false'] }, { index: 0, active: false, triggers: ['false', 'false'] },
  ] };
  assertInspectorFillTriggerPresentation(closed);
  const rowOpen = structuredClone(closed);rowOpen.rows[1] = { index: 0, active: true, triggers: ['true', 'true'] };
  assertInspectorFillTriggerPresentation(rowOpen, { editorIndex: 0 });
  assert.throws(() => assertInspectorFillTriggerPresentation(closed, { editorIndex: 0 }), /active paint/);
  const ariaStale = structuredClone(rowOpen);ariaStale.rows[1].triggers[1] = 'false';
  assert.throws(() => assertInspectorFillTriggerPresentation(ariaStale, { editorIndex: 0 }), /aria-expanded/);
  const headerOpen = structuredClone(closed);headerOpen.libraries[0] = { expanded: 'true', active: true };
  assertInspectorFillTriggerPresentation(headerOpen, { libraryOpen: true });
  assert.throws(() => assertInspectorFillTriggerPresentation(headerOpen), /Library aria-expanded/);
  const headerPaintStale = structuredClone(headerOpen);headerPaintStale.libraries[0].active = false;
  assert.throws(() => assertInspectorFillTriggerPresentation(headerPaintStale, { libraryOpen: true }), /Library active paint/);
  assert.throws(() => assertInspectorFillTriggerPresentation({ ...closed, rows: [] }, { editorIndex: 0 }), /source row must exist/);
  assert.throws(() => assertInspectorFillTriggerPresentation({ ...closed, libraries: [] }), /Exactly one/);
});
