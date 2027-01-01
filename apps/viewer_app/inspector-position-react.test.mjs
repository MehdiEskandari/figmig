import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { figmaIconMarkup } from './viewer-app/figma-icon-markup.js';
import {
  numericScrubSpeedMultiplier,
  numericScrubValueFromDelta,
} from './viewer-app/numeric-scrub-utils.js';
// Frozen native baseline is test-only; active Position metadata lives in typed policy.
const nativePositionOptions = JSON.parse(readFileSync(new URL('./testfixtures/inspector-position-native-options.json', import.meta.url), 'utf8'));
import {
  createInspectorPositionReactAdapter,
  createInspectorPositionPresentation,
} from './viewer-app/inspector-position-react-adapter.js';
const { outputFiles } = await build({
  stdin: {
    contents:
      "export * from './src/features/inspector-position/store';export * from './src/features/inspector-position/policy';export * from './src/features/inspector-position/scrub-pointer-lock';export * from './src/components/organisms/InspectorPositionSection';export * from './src/components/atoms/InspectorPositionIcon';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  jsx: 'automatic',
  banner: {
    js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});`,
  },
});
const {
  inspectorPositionStore,
  POSITION_MORE,
  POSITION_CONSTRAINTS,
  InspectorPositionSection,
  InspectorPositionIcon,
  createElement,
  renderToStaticMarkup,
  createInspectorPositionStore,
  positionArrowDelta,
  positionScrubValue,
  positionScrubCursor,
  isolatePositionButtonKey,
  handlePositionMenuKey,
  createPositionScrubPointerLock,
} = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
);
function harness(store = createInspectorPositionStore()) {
  const scope = {
      scopeKey: 'private-document:actor',
      pageId: 'page-a',
      selectionKey: 'selection:a',
      available: true,
      editable: true,
    },
    calls = [];
  let snapshot = {
      mode: 'node',
      vector: null,
      visible: true,
      multi: false,
      kicker: '',
      note: '',
      fields: ['x', 'y', 'rotation'].map((property) => ({
        property,
        value: 10,
        display: '10',
        editorValue: '10',
        mixed: false,
        editable: true,
        scrubbable: true,
      })),
      alignmentEnabled: true,
      rotateEnabled: true,
      flipEnabled: true,
      more: 'selection',
      layoutPositioning: 'FLOW',
      autoLayoutChild: true,
      constraints: { horizontal: 'LEFT', vertical: 'TOP', forcedOpen: false },
    },
    read = () => snapshot,
    beginHook,
    previewHook,
    finishHook,
    uiHook;
  const editorUi = {
    readInspectorPositionUi: () => store.getState().readUi(),
    connectInspectorPosition: (engine) => store.getState().connect(engine),
    publishInspectorPosition: () => store.getState().publish(),
    cancelInspectorPositionInteractions: () => store.getState().cancelInteractions(),
    disconnectInspectorPosition: () => store.getState().disconnect(),
  };
  const adapter = createInspectorPositionReactAdapter({
    getContext: () => scope,
    read: () => {
      calls.push(['read']);
      return read();
    },
    format: (property, value) => `${value}${property === 'rotation' ? '°' : ''}`,
    begin: (property, kind, context) => {
      calls.push(['begin', property, kind, context]);
      beginHook?.();
      return `session-${calls.length}`;
    },
    preview: (token, value, context) => {
      calls.push(['preview', token, value, context]);
      previewHook?.();
      return true;
    },
    finish: (token, phase, context) => {
      calls.push(['finish', token, phase, context.isCurrent()]);
      finishHook?.();
    },
    uiChanged: (value, context) => {
      calls.push(['ui', value, context]);
      uiHook?.(value, context);
    },
    execute: (command, context) => {
      assert.equal(context.isCurrent(), true);
      calls.push(['execute', command]);
      return true;
    },
    editorUi,
  });
  return {
    store,
    scope,
    calls,
    adapter,
    state: () => store.getState(),
    setSnapshot(patch) {
      snapshot = { ...snapshot, ...patch };
    },
    setRead(fn) {
      read = fn;
    },
    setBegin(fn) {
      beginHook = fn;
    },
    setPreview(fn) {
      previewHook = fn;
    },
    setFinish(fn) {
      finishHook = fn;
    },
    setUi(fn) {
      uiHook = fn;
    },
  };
}
const calls = (h, type) => h.calls.filter((row) => row[0] === type);
test('projection snapshots are bounded immutable scalars; unchanged publication preserves identity', () => {
  const h = harness();
  const value = h.state().snapshot;
  for (let i = 0; i < 10; i++) h.adapter.publish();
  assert.equal(h.state().snapshot, value);
  assert.ok(Object.isFrozen(value.fields[0]));
  h.setSnapshot({
    node: { secret: true },
    html: '<script>',
    fields: [{ ...value.fields[0], node: { secret: true }, markup: '<x>' }],
  });
  h.adapter.publish();
  assert.deepEqual(Object.keys(h.state().snapshot.fields[0]), [
    'property',
    'value',
    'display',
    'editorValue',
    'mixed',
    'editable',
    'scrubbable',
  ]);
  assert.equal('node' in h.state().snapshot, false);
});
test('valid expressions preview one native session while partial drafts survive publication', () => {
  const h = harness();
  h.state().beginEdit('x');
  h.state().setDraft('12.');
  h.state().setDraft('12.');
  h.adapter.publish();
  assert.equal(h.state().edit.draft, '12.');
  assert.equal(calls(h, 'begin').length, 1);
  assert.equal(calls(h, 'preview').length, 1);
  h.state().setDraft('12 + 3');
  assert.equal(calls(h, 'preview').at(-1)[2], 15);
  h.state().finishEdit();
  h.state().finishEdit();
  assert.equal(calls(h, 'finish').length, 1);
  assert.equal(calls(h, 'finish')[0][2], 'commit');
});
test('invalid and composition drafts never preview partial native mutations', () => {
  const h = harness();
  h.state().beginEdit('y');
  h.state().setDraft('1+', false);
  assert.equal(h.state().edit.invalid, true);
  h.state().setDraft('21', true);
  assert.equal(calls(h, 'begin').length, 0);
  h.state().setDraft('21', false);
  assert.equal(calls(h, 'preview')[0][2], 21);
  h.state().finishEdit(true);
  assert.equal(calls(h, 'finish')[0][2], 'cancel');
});
test('input editing and committed control history have distinct native owners', () => {
  const h = harness();
  h.state().beginEdit('x');
  assert.equal(h.state().history('undo'), false);
  assert.equal(calls(h, 'execute').length, 0);
  h.state().finishEdit();
  assert.equal(h.state().history('undo'), true);
  assert.deepEqual(calls(h, 'execute')[0][1], { kind: 'history', direction: 'undo' });
});
test('source selection retirement releases old session without current permission and rejects late input', () => {
  const h = harness();
  h.state().beginEdit('x');
  h.state().setDraft('22');
  h.scope.selectionKey = 'selection:b';
  assert.equal(h.state().setDraft('33'), false);
  assert.equal(h.state().edit, null);
  assert.deepEqual(calls(h, 'finish')[0].slice(2), ['cancel', false]);
  assert.equal(calls(h, 'preview').length, 1);
});
test('page, actor and unavailable lifecycle cannot reuse opaque native sessions', () => {
  for (const change of [
    (scope) => (scope.pageId = 'next'),
    (scope) => (scope.scopeKey = 'other-actor'),
    (scope) => (scope.available = false),
  ]) {
    const h = harness();
    h.state().beginEdit('rotation');
    h.state().setDraft('20');
    change(h.scope);
    h.adapter.publish();
    assert.equal(h.state().edit, null);
    assert.equal(calls(h, 'finish').at(-1)[3], false);
    assert.equal(h.state().finishEdit(), false);
  }
});
test('readonly and field capability retirement cancel active preview and reject commands', () => {
  const h = harness();
  h.state().beginEdit('x');
  h.state().setDraft('14');
  h.scope.editable = false;
  h.adapter.publish();
  assert.equal(h.state().edit, null);
  assert.equal(h.state().execute({ kind: 'rotate' }), false);
  assert.equal(h.state().beginEdit('x'), false);
  assert.equal(calls(h, 'execute').length, 0);
  const other = harness();
  other.state().beginEdit('y');
  other.state().setDraft('18');
  other.setSnapshot({
    fields: other.state().snapshot.fields.map((field) => ({ ...field, editable: false })),
  });
  other.adapter.publish();
  assert.equal(other.state().edit, null);
  assert.equal(calls(other, 'finish').at(-1)[2], 'cancel');
});
test('native begin reentry cannot apply a new session to the old UI', () => {
  const h = harness();
  h.state().beginEdit('x');
  h.setBegin(() => {
    h.scope.pageId = 'other';
    h.adapter.publish();
  });
  assert.equal(h.state().setDraft('22'), false);
  assert.equal(calls(h, 'preview').length, 0);
  assert.equal(calls(h, 'finish').length, 1);
  assert.equal(calls(h, 'finish')[0][3], false);
});
test('native preview reentry retires session without republishing old draft', () => {
  const h = harness();
  h.state().beginEdit('x');
  h.setPreview(() => {
    h.scope.selectionKey = 'next';
    h.adapter.publish();
  });
  assert.equal(h.state().setDraft('55'), false);
  assert.equal(h.state().edit, null);
  assert.equal(calls(h, 'finish').length, 1);
});
test('reentrant read skips stale snapshots and never reads an unavailable source', () => {
  const h = harness();
  h.setRead(() => {
    h.scope.pageId = 'next';
    return { ...h.state().snapshot, kicker: 'stale' };
  });
  h.adapter.publish();
  assert.equal(h.state().snapshot, null);
  const reads = calls(h, 'read').length;
  h.scope.available = false;
  h.adapter.publish();
  assert.equal(calls(h, 'read').length, reads);
});
test('Position scrubs use real UI threshold/direction and finish exactly once, without pointer lock', () => {
  const h = harness();
  assert.equal(h.state().beginScrub('x', 3, 100, 40), true);
  h.state().moveScrub(3, 102, 40);
  assert.equal(calls(h, 'begin').length, 0);
  h.state().moveScrub(3, 106, 41);
  assert.equal(calls(h, 'preview')[0][2], 13);
  assert.equal(h.state().moveScrub(4, 120, 40), false);
  h.state().moveScrub(3, 108, 40);
  h.state().finishScrub(3);
  assert.equal(h.state().finishScrub(3), false);
  assert.equal(calls(h, 'begin').length, 1);
  assert.equal(calls(h, 'finish').length, 1);
  assert.equal(positionScrubValue('rotation', 10, 8), 6);
  assert.equal(positionScrubValue('y', 10, -8), 6);
});
test('scrub cancellation, disconnect and untouched click have correct terminal ownership', () => {
  const h = harness();
  h.state().beginScrub('rotation', 1, 100, 30);
  h.state().moveScrub(1, 104, 30);
  h.state().finishScrub(1, true);
  assert.equal(calls(h, 'finish')[0][2], 'cancel');
  h.state().beginScrub('x', 2, 100, 30);
  h.state().finishScrub(2);
  assert.equal(calls(h, 'finish').length, 1);
  h.state().beginScrub('x', 3, 100, 30);
  h.state().moveScrub(3, 108, 30);
  h.adapter.dispose();
  assert.equal(calls(h, 'finish').at(-1)[3], true);
  assert.equal(h.state().ready, false);
});
test('mixed multiple X/Y remain un-scrubbable, rotation retains the native zero baseline', () => {
  const h = harness();
  h.setSnapshot({
    multi: true,
    fields: h
      .state()
      .snapshot.fields.map((field) => ({
        ...field,
        value: null,
        display: 'Mixed',
        editorValue: 'Mixed',
        mixed: true,
        scrubbable: field.property === 'rotation',
      })),
  });
  h.adapter.publish();
  assert.equal(h.state().beginScrub('x', 1, 0, 0), false);
  assert.equal(h.state().beginScrub('rotation', 1, 0, 0), true);
  h.state().moveScrub(1, 6, 0);
  assert.equal(calls(h, 'preview')[0][2], -3);
});
test('arrows preserve opposite rotation direction and Shift increments without document math', () => {
  assert.equal(positionArrowDelta('rotation', 'ArrowUp', true), -15);
  assert.equal(positionArrowDelta('x', 'ArrowUp', true), 10);
  assert.equal(positionArrowDelta('y', 'ArrowDown'), -1);
  assert.equal(positionArrowDelta('x', 'Home'), null);
  const h = harness();
  h.state().step('rotation', 'ArrowUp', true);
  assert.equal(calls(h, 'preview')[0][2], -5);
  assert.equal(h.state().edit.draft, '-5°');
});
test('constraint/transform commands preserve capability and literal axis validation', () => {
  const h = harness();
  assert.equal(h.state().execute({ kind: 'constraint', axis: 'horizontal', value: 'TOP' }), false);
  assert.equal(
    h.state().execute({ kind: 'constraint', axis: 'vertical', value: 'TOP_BOTTOM' }),
    true,
  );
  h.setSnapshot({ rotateEnabled: false, flipEnabled: false });
  h.adapter.publish();
  assert.equal(h.state().execute({ kind: 'rotate' }), false);
  assert.equal(h.state().execute({ kind: 'flip', axis: 'horizontal' }), false);
  assert.equal(h.state().execute({ kind: 'layout-positioning', value: 'FLOW' }), false);
});
test('variant More excludes disabled Tidy up in pointer and keyboard selection', () => {
  const h = harness();
  h.setSnapshot({ more: 'variant' });
  h.adapter.publish();
  h.state().openMenu('more', { left: 1, right: 20, top: 3, bottom: 30 }, true);
  assert.equal(h.state().menu.index, 1);
  assert.equal(h.state().chooseMenu(0), false);
  h.state().menuKey('End');
  assert.equal(h.state().menu.index, 2);
  h.state().menuKey('ArrowDown');
  assert.equal(h.state().menu.index, 1);
  h.state().menuKey('Enter');
  assert.deepEqual(calls(h, 'execute').at(-1)[1], {
    kind: 'more',
    action: 'distribute-vertical-spacing',
  });
});
test('constraint menus focus current choice, Escape restores trigger and Tab closes without trapping', () => {
  const h = harness();
  h.state().openMenu('horizontal', { left: 1, right: 20, top: 3, bottom: 30 }, true);
  h.state().menuKey('End');
  assert.equal(h.state().menu.index, 4);
  h.state().menuKey('Escape');
  assert.equal(h.state().menu, null);
  assert.equal(h.state().focus.target, 'trigger');
  h.state().openMenu('vertical', { left: 1, right: 20, top: 3, bottom: 30 });
  assert.equal(h.state().menuKey('Tab'), false);
  assert.equal(h.state().menu, null);
});
test('button activation isolation leaves browser default and global shortcut modifiers intact', () => {
  for (const key of ['Enter', ' ']) {
    let stops = 0;
    assert.equal(
      isolatePositionButtonKey({
        key,
        stopPropagation() {
          stops++;
        },
      }),
      true,
    );
    assert.equal(stops, 1);
    assert.equal(
      isolatePositionButtonKey({
        key,
        ctrlKey: true,
        stopPropagation() {
          throw Error('unexpected');
        },
      }),
      false,
    );
  }
});
function projector() {
  const nodes = new Map(),
    calls = [];
  return {
    nodes,
    calls,
    project: createInspectorPositionPresentation({
      positionValues: (node) => {
        calls.push('position');
        return { x: node.x ?? 0, y: node.y ?? 0 };
      },
      rotationValue: (node) => node.rotation ?? 0,
      parentForInspector: (node) => nodes.get(node.parentId),
      childContext: (node, parent) => ({
        isAutoLayoutChild: !!parent?.layoutMode,
        isAbsolute: node.layoutPositioning === 'ABSOLUTE',
      }),
      canMove: (node) => !node.locked,
      supportsConstraints: (node) => node.constraintsSupported !== false,
      selectionBounds: (selection) =>
        selection.empty ? null : { x: 0, y: 0, width: 100, height: 100 },
      autoLayoutInfo: (node) => node?.layoutMode,
      nodeById: nodes,
      variantOwner: (node) => node.variant === true,
      formatMetric: String,
      formatDegrees: (value) => `${value}°`,
    }),
  };
}
test('native projection never reads nodes on inactive Page/Dev/tool routes', () => {
  const h = projector();
  assert.equal(h.project.read({ active: false, node: { x: 33 } }).visible, false);
  assert.deepEqual(h.calls, []);
  assert.equal(h.project.read({}).visible, false);
});
test('native projection preserves page-root frame vs layer alignment and crop/connector/section guards', () => {
  const h = projector();
  h.nodes.set('page', { type: 'CANVAS' });
  const node = { parentId: 'page', type: 'FRAME', x: 4, y: 7 };
  assert.equal(h.project.read({ node }).alignmentEnabled, true);
  assert.equal(h.project.read({ node: { ...node, type: 'RECTANGLE' } }).alignmentEnabled, false);
  assert.equal(h.project.read({ node: { ...node, kind: 'CONNECTOR' } }).rotateEnabled, false);
  assert.equal(h.project.read({ node, crop: true }).flipEnabled, false);
  assert.equal(h.project.read({ node: { ...node, kind: 'SECTION' } }).fields.length, 2);
});
test('native projection preserves flow/absolute field capability, forced constraints and storage aliases', () => {
  const h = projector();
  h.nodes.set('parent', { type: 'FRAME', layoutMode: 'HORIZONTAL' });
  const node = {
    type: 'RECTANGLE',
    parentId: 'parent',
    constraints: { horizontal: 'STRETCH', vertical: 'MAX' },
  };
  let value = h.project.read({ node });
  assert.equal(value.fields[0].editable, false);
  assert.equal(value.constraints, null);
  assert.equal(value.layoutPositioning, 'FLOW');
  value = h.project.read({ node: { ...node, layoutPositioning: 'ABSOLUTE' } });
  assert.deepEqual(value.constraints, {
    horizontal: 'LEFT_RIGHT',
    vertical: 'BOTTOM',
    forcedOpen: true,
  });
  assert.equal(value.fields[0].editable, true);
});
test('native multi projection keeps scalar Mixed tolerance and text-flow-specific toggles', () => {
  const h = projector();
  h.nodes.set('parent', { layoutMode: 'HORIZONTAL' });
  const selection = {
    isMulti: true,
    entries: [
      { movable: true, inspectorNode: { x: 1, y: 5, rotation: 20, parentId: 'parent' } },
      { movable: true, inspectorNode: { x: 1.0009, y: 8, rotation: 21, parentId: 'parent' } },
    ],
  };
  const snapshot = h.project.read({ selection, textSelection: true });
  assert.equal(snapshot.fields[0].mixed, false);
  assert.equal(snapshot.fields[1].mixed, true);
  assert.equal(snapshot.fields[1].value, null);
  assert.equal(snapshot.fields[2].scrubbable, true);
  assert.equal(snapshot.layoutPositioning, 'FLOW');
  assert.equal(snapshot.kicker, '');
  assert.equal(snapshot.alignmentEnabled, false);
  assert.equal(snapshot.constraints, null);
});
test('same-value edits and pointer clicks create no native history session', () => {
  const h = harness();
  h.state().beginEdit('x');
  h.state().setDraft('10');
  h.state().finishEdit();
  assert.equal(calls(h, 'begin').length, 0);
  assert.equal(calls(h, 'preview').length, 0);
  assert.equal(calls(h, 'finish').length, 0);
});
test('ending a native edit cannot open a menu or execute a command for a replacement selection', () => {
  for (const operation of [
    (h) => h.state().openMenu('more', { left: 0, right: 30, top: 20, bottom: 50 }),
    (h) => h.state().execute({ kind: 'rotate' }),
  ]) {
    const h = harness();
    h.state().beginEdit('x');
    h.state().setDraft('23');
    h.setFinish(() => {
      h.scope.selectionKey = 'replacement';
      h.adapter.publish();
    });
    assert.equal(operation(h), false);
    assert.equal(h.state().menu, null);
    assert.equal(calls(h, 'execute').length, 0);
  }
});
test('readonly changes permit captured cancellation cleanup but block all new writes', () => {
  const h = harness();
  h.state().beginEdit('x');
  h.state().setDraft('23');
  h.scope.editable = false;
  h.adapter.publish();
  assert.deepEqual(calls(h, 'finish').at(-1).slice(2), ['cancel', true]);
  assert.equal(h.state().setDraft('30'), false);
});
test('Atomic Position preserves exact fields/roles, literal copy, fixed heading and disabled flow controls', () => {
  const h = harness(inspectorPositionStore);
  h.setSnapshot({
    kicker: '<2 & فارسی>',
    fields: h
      .state()
      .snapshot.fields.map((field) => ({
        ...field,
        editable: field.property === 'rotation',
        value: field.property === 'y' ? null : field.value,
        mixed: field.property === 'y',
        display: field.property === 'y' ? 'Mixed' : field.display,
        editorValue: field.property === 'y' ? 'Mixed' : field.editorValue,
      })),
    rotateEnabled: false,
  });
  h.adapter.publish();
  const render = () => {
    inspectorPositionStore.getInitialState = inspectorPositionStore.getState;
    return renderToStaticMarkup(createElement(InspectorPositionSection));
  };
  const html = render();
  assert.match(html, /data-inspector-position="react"/);
  assert.match(html, /<h2 class="design-section-heading">/);
  assert.match(html, /&lt;2 &amp; فارسی&gt;/);
  assert.equal((html.match(/role="spinbutton"/g) || []).length, 3);
  assert.match(html, /aria-label="Y-position" role="spinbutton" aria-valuetext="Mixed"/);
  assert.equal(/aria-label="Y-position"[^>]*aria-valuenow/.test(html), false);
  assert.match(html, /title="Rotate 90˚ right" disabled/);
  assert.equal(html.includes('data-action="toggle-design-section"'), false);
  assert.equal(html.includes('data-design-action='), false);
  h.state().openMenu('horizontal', { left: 500, right: 600, top: 100, bottom: 120 }, true);
  const menu = render();
  assert.match(menu, /role="menu" aria-label="Horizontal constraints"/);
  assert.equal((menu.match(/role="menuitemradio"/g) || []).length, 5);
  assert.match(menu, /aria-checked="true"/);
  assert.match(menu, /design-select-menu-option-check[^>]*><svg/);
  h.adapter.dispose();
});
test('all Position glyphs keep the exact native SVG paths including More actions and checkmark', () => {
  const names = [
    'positionLeft',
    'positionCenterX',
    'positionRight',
    'positionTop',
    'positionCenterY',
    'positionBottom',
    'constraintLeft',
    'constraintRight',
    'constraintCenterX',
    'constraintScaleX',
    'constraintTop',
    'constraintBottom',
    'constraintCenterY',
    'constraintScaleY',
    'rotationAngle',
    'rotate90Right',
    'flipHorizontal',
    'flipVertical',
    'positionMoreActions',
    'ignoreAutoLayout',
    'caretDown',
    'checkSmall',
  ];
  const paths = (html) => [...html.matchAll(/<path[^>]*\sd="([^"]*)"/g)].map((match) => match[1]);
  for (const name of names)
    assert.deepEqual(
      paths(renderToStaticMarkup(createElement(InspectorPositionIcon, { name }))),
      paths(figmaIconMarkup(name)),
      name,
    );
  for (const [index, name] of ['moreTidy', 'moreVertical', 'moreHorizontal'].entries())
    assert.deepEqual(
      paths(renderToStaticMarkup(createElement(InspectorPositionIcon, { name }))),
      paths(nativePositionOptions.more[index].iconMarkup),
    );
});
test('switching fields cannot initialize a draft from a replaced source after native finish reentry', () => {
  const h = harness();
  h.state().beginEdit('x');
  h.state().setDraft('42');
  h.setFinish(() => {
    h.scope.selectionKey = 'other';
    h.adapter.publish();
  });
  assert.equal(h.state().beginEdit('y'), false);
  assert.equal(h.state().edit, null);
});
test('scrub cursor preserves native screen wrapping and hotspot offset', () => {
  assert.deepEqual(positionScrubCursor(100.4, 40.7, 1000, 800), { x: 100, y: 33 });
  assert.deepEqual(positionScrubCursor(998, 40, 1000, 800), { x: 14, y: 32 });
  assert.deepEqual(positionScrubCursor(4, 900, 1000, 800), { x: 988, y: 784 });
});
test('deferred focus cannot escape to a newer modal or a different page', () => {
  const trigger = {},
    body = {},
    modal = {};
  let active = trigger;
  const store = createInspectorPositionStore({
      focusEnvironment: () => ({ activeElement: active, body }),
    }),
    h = harness(store);
  h.state().openMenu('more', { left: 1, right: 20, top: 2, bottom: 25 }, true);
  const sequence = h.state().focus.sequence;
  assert.equal(h.state().canApplyFocus(sequence), true);
  active = modal;
  assert.equal(h.state().canApplyFocus(sequence), false);
  active = trigger;
  h.scope.pageId = 'other';
  assert.equal(h.state().canApplyFocus(sequence), false);
  assert.equal(h.state().focus, null);
});

// Frozen pre-cutover SVG geometry, retained as test data after native markup retirement.
const POSITION_VECTOR_GLYPHS = {
  appearanceCornerRadius:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6.5 14a.5.5 0 0 1 .5.5v.6c0 .428 0 .72.019.945.017.219.05.331.09.41.096.187.249.34.437.436.078.04.19.073.41.09.224.019.516.019.944.019h.6a.5.5 0 0 1 0 1h-.621c-.402 0-.734 0-1.005-.023-.281-.022-.54-.071-.782-.195a2 2 0 0 1-.874-.874c-.124-.242-.173-.501-.196-.782A13 13 0 0 1 6 15.121V14.5a.5.5 0 0 1 .5-.5m11 0a.5.5 0 0 1 .5.5v.621c0 .402 0 .734-.023 1.005-.022.281-.071.54-.195.782a2 2 0 0 1-.874.874c-.242.124-.501.173-.782.195-.27.023-.603.023-1.005.023H14.5a.5.5 0 0 1 0-1h.6c.428 0 .72 0 .945-.019.219-.018.331-.05.41-.09a1 1 0 0 0 .436-.437c.04-.078.073-.19.09-.41.019-.224.019-.516.019-.944v-.6a.5.5 0 0 1 .5-.5m-8-8a.5.5 0 0 1 0 1h-.6c-.428 0-.719 0-.944.019-.22.017-.332.05-.41.09a1 1 0 0 0-.437.437c-.04.078-.073.19-.09.41C7 8.18 7 8.471 7 8.9v.6a.5.5 0 0 1-1 0v-.621c0-.402 0-.734.022-1.005.023-.281.072-.54.196-.782a2 2 0 0 1 .874-.874c.242-.124.501-.173.782-.196C8.144 6 8.477 6 8.88 6zm5.621 0c.402 0 .734 0 1.005.022.281.023.54.072.782.196a2 2 0 0 1 .874.874c.124.242.173.501.195.782.023.27.023.603.023 1.005V9.5a.5.5 0 0 1-1 0v-.6c0-.428 0-.72-.019-.945-.018-.219-.05-.33-.09-.41a1 1 0 0 0-.437-.436c-.078-.04-.19-.073-.41-.09A13 13 0 0 0 15.1 7h-.6a.5.5 0 0 1 0-1z"></path></svg>',
  editObject:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M8 9a1 1 0 1 1 0-2 1 1 0 0 1 0 2m1 .732A2 2 0 0 0 9.732 9h4.536c.175.304.428.557.732.732v4.536a2 2 0 0 0-.732.732H9.732A2 2 0 0 0 9 14.268zM16 14a2 2 0 1 1-2 2h-4a2 2 0 1 1-2-2v-4a2 2 0 1 1 2-2h4a2 2 0 1 1 2 2zm0-5a1 1 0 1 0 0-2 1 1 0 0 0 0 2m0 6a1 1 0 1 0 0 2 1 1 0 0 0 0-2m-8 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2" clip-rule="evenodd"></path></svg>',
  vectorMirrorNone:
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24"><path fill="currentColor" d="M9 7a2 2 0 0 1 1.935 1.5H18a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5h-7.065A2 2 0 0 1 9 11c-.37 0-.717-.103-1.015-.28L6 12.708v.793a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h.793l1.985-1.986A2 2 0 0 1 9 7m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2"></path><path fill="var(--figma-position-icon-tertiary, rgba(255,255,255,.42))" fill-rule="evenodd" d="M6.734 11.973a16 16 0 0 0-.223.922 28 28 0 0 0-.398 2.452 31 31 0 0 0-.105 1.034l-.005.061-.001.016v.003L6 16.463l.499.037-.5-.035a.5.5 0 0 0 .981.17l.018-.1v-.017l.003-.022.003-.034v-.003l.018-.214a27 27 0 0 1 .466-3.14c.183-.854.42-1.672.715-2.27a2 2 0 0 1-.22-.112zM10.937 9.5c-.08.313-.235.597-.444.83.41.17.826.4 1.245.68.94.626 1.848 1.47 2.646 2.33a28 28 0 0 1 2.647 3.357l.021.032.016.024.009.014.002.003.063.08a.5.5 0 0 0 .825-.53l-.046-.09-.002-.003h-.001l-.002-.003-.003-.006-.007-.011-.018-.027-.023-.035-.003-.004q-.052-.08-.15-.224a29 29 0 0 0-2.596-3.257c-.827-.89-1.794-1.796-2.823-2.482A8.6 8.6 0 0 0 11.09 9.5z" clip-rule="evenodd"></path></svg>',
  vectorMirrorAngle:
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24"><path fill="currentColor" d="M9 7a2 2 0 0 1 1.935 1.5H18a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5h-7.065a1.999 1.999 0 0 1-3.87 0H6a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5h1.065A2 2 0 0 1 9 7m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2"></path><path fill="var(--figma-position-icon-tertiary, rgba(255,255,255,.42))" fill-rule="evenodd" d="M6.218 9.5q-.15.21-.269.44c-.41.779-.641 1.784-.775 2.74a21 21 0 0 0-.186 2.642 24 24 0 0 0 .015 1.17v.01l.002.018v.005l.499-.025-.5.026a.5.5 0 0 0 .995.05l.005-.102-.001-.004v-.015l-.001-.016L6 16.396l-.007-.231c-.005-.2-.009-.487-.005-.831.008-.691.048-1.606.176-2.515.129-.918.341-1.788.67-2.415q.173-.327.366-.531a2 2 0 0 1-.137-.373zm4.72 0q-.043.16-.109.31c2.52.589 4.19 1.928 5.284 3.257.735.894 1.213 1.79 1.507 2.461a9 9 0 0 1 .376 1.024l.015.053.003.012v.002l.034.095A.5.5 0 0 0 19 16.48l-.015-.1v-.003l-.002-.007-.005-.02-.011-.04-.01-.032a7 7 0 0 0-.077-.256 10 10 0 0 0-.344-.895 11.6 11.6 0 0 0-1.65-2.695 10.4 10.4 0 0 0-3.84-2.933z" clip-rule="evenodd"></path></svg>',
  vectorMirrorAngleAndLength:
    '<svg width="24" height="24" fill="none" viewBox="0 0 24 24"><path fill="currentColor" d="M12 7a2 2 0 0 1 1.935 1.5H18a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5h-4.065a1.999 1.999 0 0 1-3.87 0H6a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5h4.065A2 2 0 0 1 12 7m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2"></path><path fill="var(--figma-position-icon-tertiary, rgba(255,255,255,.42))" fill-rule="evenodd" d="M8.616 9.5c-1.158.785-1.95 1.927-2.483 3.033a12.7 12.7 0 0 0-.918 2.686 13 13 0 0 0-.201 1.136l-.005.038-.004.032-.002.018v.006l-.001.002.498.049-.498-.048a.5.5 0 0 0 .996.096v-.016l.004-.028.004-.027q.009-.077.031-.224c.03-.195.078-.477.154-.816.153-.679.413-1.577.843-2.47.637-1.322 1.616-2.584 3.139-3.152a2 2 0 0 1-.11-.315zm5.321 0a2 2 0 0 1-.11.315c1.523.569 2.502 1.83 3.139 3.152.43.893.69 1.791.842 2.47a12 12 0 0 1 .186 1.04l.003.027.004.028v.016l.021.1a.5.5 0 0 0 .976-.196l-.498.048.498-.049-.001-.002v-.006l-.002-.018q0-.014-.004-.032l-.005-.038-.034-.253a13 13 0 0 0-.167-.883 12.7 12.7 0 0 0-.918-2.686c-.533-1.106-1.325-2.248-2.483-3.033z" clip-rule="evenodd"></path></svg>',
};

function vectorSnapshot(
  h,
  { source = 'local', editable = true, mirrorEnabled = true, editToggle = true } = {},
) {
  h.setSnapshot({
    mode: 'vector-point',
    vector: {
      source,
      editing: true,
      editToggle,
      mirrorMode: 'ANGLE',
      mirrorEnabled,
      points: [{ private: true }],
    },
    fields: ['x', 'y', 'cornerRadius'].map((property) => ({
      property,
      value: 10,
      display: '10',
      editorValue: '10',
      mixed: false,
      editable: editable && (source !== 'document' || property !== 'cornerRadius'),
      scrubbable: editable && (source !== 'document' || property !== 'cornerRadius'),
    })),
    layoutPositioning: null,
    autoLayoutChild: false,
    constraints: null,
    rotateEnabled: false,
    flipEnabled: false,
  });
  h.adapter.publish();
}
test('cheap scoped UI read is stable, detached, frozen and never projects native source', () => {
  const h = harness(),
    initial = h.adapter.readUi(),
    reads = calls(h, 'read').length;
  assert.deepEqual(initial, { constraintsPreviewOpen: false, menu: null });
  assert.ok(Object.isFrozen(initial));
  for (let i = 0; i < 20; i++) assert.equal(h.adapter.readUi(), initial);
  assert.equal(calls(h, 'read').length, reads);
  h.state().togglePreview();
  h.state().openMenu('horizontal', { left: 1, right: 2, top: 3, bottom: 4 });
  const open = h.adapter.readUi();
  assert.deepEqual(open, { constraintsPreviewOpen: true, menu: 'horizontal' });
  assert.equal('anchor' in open, false);
  h.scope.selectionKey = 'next';
  const before = calls(h, 'read').length;
  assert.deepEqual(h.adapter.readUi(), { constraintsPreviewOpen: true, menu: null });
  assert.equal(calls(h, 'read').length, before);
  h.scope.scopeKey = 'other-actor';
  assert.deepEqual(h.adapter.readUi(), initial);
  h.scope.available = false;
  assert.deepEqual(h.adapter.readUi(), initial);
  const absent = createInspectorPositionReactAdapter({});
  assert.deepEqual(absent.readUi(), initial);
  assert.ok(Object.isFrozen(absent.readUi()));
});
test('UI changes publish guide invalidation once, excluding unchanged publication and menu focus movement', () => {
  const h = harness();
  h.state().togglePreview();
  h.state().openMenu('horizontal', { left: 1, right: 2, top: 3, bottom: 4 });
  h.state().menuKey('End');
  h.adapter.publish();
  h.state().closeMenu();
  h.state().closeMenu();
  assert.deepEqual(
    calls(h, 'ui').map((row) => row[1]),
    [
      { constraintsPreviewOpen: true, menu: null },
      { constraintsPreviewOpen: true, menu: 'horizontal' },
      { constraintsPreviewOpen: true, menu: null },
    ],
  );
  assert.ok(calls(h, 'ui').every((row) => row[2].isCurrent()));
});
test('reentrant UI invalidation cannot focus retired menu or restore its trigger into a replacement source', () => {
  for (const opening of [true, false]) {
    const h = harness();
    if (!opening) h.state().openMenu('more', { left: 1, right: 2, top: 3, bottom: 4 });
    h.setUi(() => {
      h.scope.selectionKey = 'replacement';
      h.adapter.publish();
    });
    if (opening)
      assert.equal(
        h.state().openMenu('more', { left: 1, right: 2, top: 3, bottom: 4 }, true),
        false,
      );
    else h.state().closeMenu(true);
    assert.equal(h.state().menu, null);
    assert.equal(h.state().focus, null);
  }
});
test('vector metadata is scalar and frozen; document radius remains readonly and no-selected-point mirroring stays native', () => {
  const h = harness();
  vectorSnapshot(h, { source: 'document', editable: false });
  assert.deepEqual(Object.keys(h.state().snapshot.vector), [
    'source',
    'editing',
    'editToggle',
    'mirrorMode',
    'mirrorEnabled',
  ]);
  assert.ok(Object.isFrozen(h.state().snapshot.vector));
  assert.equal(h.state().beginEdit('cornerRadius'), false);
  assert.equal(h.state().beginScrub('x', 1, 0, 0), false);
  assert.equal(h.state().execute({ kind: 'vector-mirror', mode: 'NONE' }), true);
  assert.equal(h.state().execute({ kind: 'vector-mirror', mode: 'INVALID' }), false);
  assert.equal(h.state().execute({ kind: 'vector-edit-toggle' }), false);
  assert.equal(h.state().execute({ kind: 'rotate' }), false);
  assert.equal(h.state().openMenu('horizontal', { left: 1, right: 2, top: 3, bottom: 4 }), false);
  assert.equal(h.state().openMenu('more', { left: 1, right: 2, top: 3, bottom: 4 }), true);
  assert.equal(h.state().chooseMenu(1), true);
  assert.deepEqual(
    calls(h, 'execute').map((row) => row[1]),
    [
      { kind: 'vector-mirror', mode: 'NONE' },
      { kind: 'more', action: 'distribute-vertical-spacing' },
    ],
  );
});
test('local and pen vector modes retain native Edit/Done and capability guards without creating numeric draft fallback', () => {
  const h = harness();
  vectorSnapshot(h);
  assert.equal(h.state().execute({ kind: 'vector-edit-toggle' }), true);
  assert.equal(h.state().beginEdit('cornerRadius'), true);
  h.state().setDraft('12+2');
  h.state().finishEdit();
  assert.equal(calls(h, 'preview').at(-1)[2], 14);
  vectorSnapshot(h, { source: 'pen-draft', editable: false });
  assert.equal(h.state().beginEdit('x'), false);
  assert.equal(h.state().beginEdit('cornerRadius'), false);
  assert.equal(h.state().execute({ kind: 'vector-mirror', mode: 'ANGLE_AND_LENGTH' }), true);
  h.scope.editable = false;
  assert.equal(h.state().execute({ kind: 'vector-mirror', mode: 'NONE' }), false);
  assert.equal(h.state().execute({ kind: 'vector-edit-toggle' }), false);
});
test('vector UI renders the complete native header, readonly document radius and separate numeric radius row', () => {
  const h = harness(inspectorPositionStore);
  vectorSnapshot(h, { source: 'document' });
  inspectorPositionStore.getInitialState = inspectorPositionStore.getState;
  const render = () => renderToStaticMarkup(createElement(InspectorPositionSection));
  let html = render();
  assert.match(
    html,
    /design-section design-vector-header-section[^>]*data-design-section="vectorPath"/,
  );
  assert.match(html, /<h1 class="design-component-header-title">Vector<\/h1>/);
  assert.equal((html.match(/role="spinbutton"/g) || []).length, 3);
  assert.equal((html.match(/role="radio"/g) || []).length, 3);
  assert.match(html, /aria-label="Corner radius"[^>]*readOnly=""[^>]*aria-disabled="true"/);
  assert.match(
    html,
    /design-vector-corner-radius-row"><label class="design-field design-position-field design-position-field--cornerRadius"/,
  );
  assert.doesNotMatch(
    html,
    /aria-label="Rotation"|>Constraints<|>Position<|Done editing path|data-design-action=/,
  );
  vectorSnapshot(h);
  html = render();
  assert.match(html, /title="Done editing path"/);
  assert.match(html, /aria-label="Mirror angle"/);
  assert.match(html, /design-input"[^>]*title="Drag to adjust. Shift = coarse, Alt = fine."/);
  h.adapter.dispose();
});
test('vector glyph geometry preserves every retired native path', () => {
  const paths = (html) => [...html.matchAll(/<path[^>]*\sd="([^"]*)"/g)].map((match) => match[1]);
  for (const [name, markup] of Object.entries(POSITION_VECTOR_GLYPHS))
    assert.deepEqual(
      paths(renderToStaticMarkup(createElement(InspectorPositionIcon, { name }))),
      paths(markup),
      name,
    );
});
test('radius scrubs preserve native weighting/modifiers, locked delta, scoped cancellation, and ordinary fixed transform rate', () => {
  for (const modifiers of [
    {},
    { shiftKey: true },
    { altKey: true },
    { shiftKey: true, altKey: true },
  ]) {
    const h = harness();
    vectorSnapshot(h);
    h.state().beginScrub('cornerRadius', 1, 100, 0);
    h.state().moveScrub(1, 104, 0, modifiers);
    let weighted = 4 * numericScrubSpeedMultiplier(4);
    assert.equal(
      calls(h, 'preview').at(-1)[2],
      numericScrubValueFromDelta(
        { initialValue: 10, target: { dataset: { designProperty: 'cornerRadius' } } },
        modifiers,
        weighted,
      ),
    );
    h.state().moveScrub(1, 104, 0, { ...modifiers, pointerLocked: true, movementX: -2 });
    weighted += -2 * numericScrubSpeedMultiplier(-2);
    assert.equal(
      calls(h, 'preview').at(-1)[2],
      numericScrubValueFromDelta(
        { initialValue: 10, target: { dataset: { designProperty: 'cornerRadius' } } },
        modifiers,
        weighted,
      ),
    );
    h.scope.selectionKey = 'different-point';
    h.state().finishScrub(1);
    assert.deepEqual(calls(h, 'finish').at(-1).slice(2), ['cancel', false]);
    const ordinary = harness();
    ordinary.state().beginScrub('x', 1, 100, 0);
    ordinary.state().moveScrub(1, 116, 0, modifiers);
    assert.equal(calls(ordinary, 'preview').at(-1)[2], 18);
  }
});
test('menu owns canvas key bubbling and modified shortcuts; composition and Tab preserve browser editing/focus defaults', () => {
  for (const key of [
    'Delete',
    'Backspace',
    'x',
    'ArrowLeft',
    'Enter',
    ' ',
    'ArrowDown',
    'Escape',
    'Tab',
    'z',
  ]) {
    const h = harness();
    h.state().openMenu('more', { left: 1, right: 2, top: 3, bottom: 4 }, true);
    let stopped = 0,
      prevented = 0;
    handlePositionMenuKey(
      {
        key,
        ctrlKey: key === 'z',
        stopPropagation() {
          stopped++;
        },
        preventDefault() {
          prevented++;
        },
      },
      (value) => h.state().menuKey(value),
    );
    assert.equal(stopped, 1);
    assert.equal(prevented, ['Enter', ' ', 'ArrowDown', 'Escape', 'z'].includes(key) ? 1 : 0);
    assert.equal(calls(h, 'execute').length, ['Enter', ' '].includes(key) ? 1 : 0);
    if (key === 'Tab') assert.equal(h.state().menu, null);
  }
  let called = false;
  assert.equal(
    handlePositionMenuKey(
      {
        key: 'Enter',
        nativeEvent: { isComposing: true },
        stopPropagation() {},
        preventDefault() {
          throw Error('composition prevented');
        },
      },
      () => {
        called = true;
        return true;
      },
    ),
    false,
  );
  assert.equal(called, false);
});

test('actual section captures pointer-open menu keys before its focused trigger and native canvas shortcuts', async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: "export * from './src/components/organisms/InspectorPositionSection';export * from './src/features/inspector-position/store';",
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    },
    bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
    plugins: [{ name: 'position-section-event-harness', setup(builder) {
      builder.onResolve({ filter: /^(react|react-dom|zustand)$/ }, args =>
        args.importer.includes('/node_modules/') ? undefined : { path: args.path, namespace: 'position-hooks' });
      builder.onLoad({ filter: /.*/, namespace: 'position-hooks' }, args => ({
        contents: args.path === 'react'
          ? 'export const useRef=value=>({current:value});export const useEffect=()=>{};export const useLayoutEffect=()=>{};'
          : args.path === 'zustand'
            ? 'export const useStore=(store,select)=>select(store.getState());'
            : 'export const createPortal=node=>node;',
        loader: 'js',
      }));
    } }],
    banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
  });
  const component = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
  for (const kind of ['horizontal', 'vertical', 'more']) {
    const h = harness(component.inspectorPositionStore);
    try {
      h.state().openMenu(kind, { left: 0, right: 24, top: 20, bottom: 44 }, false);
      assert.equal(h.state().focus, null, 'Pointer opening retains trigger focus');
      const section = component.InspectorPositionSection();
      assert.equal(typeof section.props.onKeyDownCapture, 'function');
      const dispatch = (key, extras = {}) => {
        let stopped = 0, prevented = 0;
        section.props.onKeyDownCapture({ key, stopPropagation() { stopped++; }, preventDefault() { prevented++; }, ...extras });
        return { stopped, prevented };
      };
      assert.deepEqual(dispatch('ArrowDown'), { stopped: 1, prevented: 1 });
      assert.equal(h.state().menu.kind, kind, 'Open trigger must navigate instead of toggling closed');
      assert.equal(h.state().menu.index, 1);
      assert.equal(h.state().focus.target, 'menu');
      assert.deepEqual(dispatch('z', { metaKey: true }), { stopped: 1, prevented: 1 });
      assert.deepEqual(dispatch('Escape'), { stopped: 1, prevented: 1 });
      assert.equal(h.state().menu, null);
      assert.equal(h.state().focus.target, 'trigger');
      assert.equal(h.state().focus.menu, kind);
      assert.deepEqual(dispatch('Escape'), { stopped: 0, prevented: 0 }, 'Closed menu does not swallow later canvas keys');
      h.state().openMenu(kind, { left: 0, right: 24, top: 20, bottom: 44 }, false);
      assert.deepEqual(dispatch('Tab'), { stopped: 1, prevented: 0 });
      assert.equal(h.state().menu, null);
      assert.equal(h.state().focus, null, 'Tab keeps normal browser focus navigation');
      assert.equal(calls(h, 'execute').length, 0, 'Navigation and dismissal do not mutate native selection or records');
      h.state().openMenu(kind, { left: 0, right: 24, top: 20, bottom: 44 }, false);
      assert.deepEqual(dispatch('Enter'), { stopped: 1, prevented: 1 });
      assert.equal(h.state().menu, null);
      assert.equal(calls(h, 'execute').length, 1, 'Default button click and portal bubble cannot execute a second command');
    } finally { h.adapter.dispose(); }
  }
});
function lockHarness() {
  let resolve,
    reject,
    current = true,
    lost = 0;
  const pending = new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    }),
    listeners = new Map();
  const target = { requestPointerLock: () => pending },
    document = {
      pointerLockElement: null,
      exits: 0,
      exitPointerLock() {
        this.exits++;
        this.pointerLockElement = null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
    };
  const options = { target, document, isCurrent: () => current, onLost: () => lost++ };
  return {
    target,
    document,
    options,
    pending,
    resolve,
    reject,
    retire() {
      current = false;
    },
    lost: () => lost,
    listeners,
    emit(type) {
      for (const fn of [...(listeners.get(type) || [])]) fn();
    },
  };
}
test('radius pointer lock exits after acquired cancellation and cancels only its own lock loss', async () => {
  const h = lockHarness(),
    lock = createPositionScrubPointerLock(h.options);
  lock.request();
  h.document.pointerLockElement = h.target;
  h.emit('pointerlockchange');
  h.resolve();
  await h.pending;
  lock.dispose();
  assert.equal(h.document.exits, 1);
  assert.equal(h.lost(), 0);
  assert.equal(h.listeners.get('pointerlockchange').size, 0);
  const k = lockHarness(),
    other = createPositionScrubPointerLock(k.options);
  other.request();
  k.document.pointerLockElement = k.target;
  k.emit('pointerlockchange');
  k.document.pointerLockElement = null;
  k.emit('pointerlockchange');
  assert.equal(k.lost(), 1);
  other.dispose();
  k.resolve();
  await k.pending;
});
test('held pointer-lock completion cannot survive retired scope or steal a newer same-target gesture', async () => {
  const h = lockHarness(),
    old = createPositionScrubPointerLock(h.options);
  old.request();
  old.dispose();
  h.document.pointerLockElement = h.target;
  h.resolve();
  await h.pending;
  await Promise.resolve();
  assert.equal(h.document.exits, 1);
  assert.equal(h.listeners.get('pointerlockchange').size, 0);
  const k = lockHarness(),
    first = createPositionScrubPointerLock(k.options);
  first.request();
  first.dispose();
  const second = createPositionScrubPointerLock(k.options);
  second.request();
  k.document.pointerLockElement = k.target;
  k.resolve();
  await k.pending;
  await Promise.resolve();
  assert.equal(k.document.exits, 0);
  second.dispose();
  assert.equal(k.document.exits, 1);
});
test('pointer lock rejection removes retired listeners and never affects unrelated lock ownership', async () => {
  const h = lockHarness(),
    lock = createPositionScrubPointerLock(h.options);
  lock.request();
  lock.dispose();
  h.document.pointerLockElement = {};
  h.reject(Error('denied'));
  await h.pending.catch(() => {});
  await Promise.resolve();
  assert.equal(h.document.exits, 0);
  assert.equal(h.listeners.get('pointerlockchange').size, 0);
});
test('a scrub beginning during native terminal reentry cannot capture the replacement selection', () => {
  const h = harness();
  h.state().beginEdit('x');
  h.state().setDraft('22');
  h.setFinish(() => {
    h.scope.selectionKey = 'replacement';
    h.adapter.publish();
  });
  assert.equal(h.state().beginScrub('y', 4, 100, 20), false);
  assert.equal(h.state().edit, null);
  assert.equal(h.state().scrub, null);
});


test('typed Position menu metadata preserves the frozen native More and horizontal/vertical constraint contracts', () => {
  assert.deepEqual(POSITION_MORE, nativePositionOptions.more.map(({ value, label, shortcut }) => [value, label, shortcut]));
  for (const axis of ['horizontal', 'vertical'])
    assert.deepEqual(POSITION_CONSTRAINTS[axis], nativePositionOptions[axis].map(({ value, label }) => [value, label]));
  const h = harness(inspectorPositionStore);
  const initial = inspectorPositionStore.getInitialState;
  inspectorPositionStore.getInitialState = inspectorPositionStore.getState;
  try {
    h.state().openMenu('more', { left: 10, right: 20, top: 30, bottom: 40 });
    const markup = renderToStaticMarkup(createElement(InspectorPositionSection));
    for (const option of nativePositionOptions.more) assert.ok(markup.includes(`aria-keyshortcuts="${option.keyShortcut}"`), option.value);
  } finally { inspectorPositionStore.getInitialState = initial;h.adapter.dispose(); }
});

test('untouched Position fields follow a moved selection and step from its latest value', () => {
  const h = harness();
  h.state().beginEdit('x');
  h.setSnapshot({ fields: [{ ...h.state().snapshot.fields[0], value: 30, editorValue: '30', display: '30' }] });
  h.adapter.publish();
  assert.equal(h.state().edit.draft, '30');
  assert.equal(calls(h, 'begin').length, 0);
  h.state().step('x', 'ArrowUp');
  assert.equal(calls(h, 'preview').at(-1)[2], 31);
});

test('invalid Position replacement cancels its preview instead of committing the last parseable prefix', () => {
  for (const draft of ['25+', '']) {
    const h = harness();
    h.state().beginEdit('x');
    h.state().setDraft('25');
    h.state().setDraft(draft);
    h.state().finishEdit();
    assert.deepEqual(calls(h, 'finish').map(row => row[2]), ['cancel']);
  }
});

test('position scrubs consume one native projection per changed value', () => {
  const h = harness();
  h.setPreview(() => {
    const x = calls(h, 'preview').at(-1)[2];
    h.setSnapshot({ fields: [{ ...h.state().snapshot.fields[0], value: x, editorValue: String(x) }] });
    h.adapter.publish();
  });
  h.setFinish(() => h.adapter.publish());
  h.state().beginScrub('x', 7, 10, 10);
  const initialReads = calls(h, 'read').length;
  for (let y = 10; y < 18; y++) h.state().moveScrub(7, 22, y);
  assert.equal(h.state().snapshot.fields[0].value, 16);
  assert.equal(calls(h, 'read').length - initialReads, 1);
  h.state().finishScrub(7);
  assert.equal(calls(h, 'read').length - initialReads, 2);
  assert.deepEqual(calls(h, 'finish').map(row => row[2]), ['commit']);
});
