import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { exportReactApi, createInspectorExportNativeTestHarness as harness, renderInspectorExportNode } from '../viewer-app/inspector-export-react-test-support.mjs';
const {exportConstraintShortcutMenuId,handleExportChoiceKeydown}=exportReactApi;

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');



test('the authored 3x scale field exposes Figma spinbutton and list-entry semantics', () => {
  const markup = renderInspectorExportNode({ id: '36:6685', name: 'Lockscreen', exportSettings: [{constraintMode:'scale',constraintValue:3,format:'PNG'}] });

  assert.match(markup, /role="spinbutton"/);
  assert.match(markup, /value="3"/);
  assert.match(markup, /aria-valuetext="3x"/);
  assert.match(markup, /aria-autocomplete="list"/);
  assert.match(markup, /aria-description="Press Command \+ Down to open options menu"/);
  assert.match(markup, /data-design-menu-trigger="export-constraint-0"/);
});

test('Command or Control plus ArrowDown opens only the owning Export scale menu', () => {
  const exportTarget = {
    closest: (selector) => selector === '.design-export-constraint-field'
      ? { dataset: { designIndex: '2' } }
      : null,
  };
  const ordinaryTextTarget = { closest: () => null };

  assert.equal(
    exportConstraintShortcutMenuId({ key: 'ArrowDown', metaKey: true }, exportTarget),
    'export-constraint-2',
  );
  assert.equal(
    exportConstraintShortcutMenuId({ key: 'ArrowDown', ctrlKey: true }, exportTarget),
    'export-constraint-2',
  );
  assert.equal(
    exportConstraintShortcutMenuId({ key: 'ArrowDown', metaKey: true }, ordinaryTextTarget),
    '',
  );
  assert.equal(
    exportConstraintShortcutMenuId({ key: 'ArrowDown' }, exportTarget),
    '',
  );
});

test('React Export keyboard entry and menus own the captured store instead of the native flyout delegate', () => {
  const field=fs.readFileSync(path.resolve(here,'../src/components/molecules/InspectorExportField.tsx'),'utf8');
  const menus=fs.readFileSync(path.resolve(here,'../src/components/organisms/InspectorExportMenus.tsx'),'utf8');
  assert.match(field,/exportConstraintShortcutMenuId\(event, event.currentTarget\)/);assert.match(menus,/handleExportChoiceKeydown\(event, event.currentTarget/);
  assert.doesNotMatch(viewerSource,/focusExportChoiceMenu|exportConstraintShortcutMenuId|handleExportChoiceKeydown/);
  const h=harness();assert.equal(h.store.getState().openMenu(h.token,{kind:'constraint',index:0}),true);assert.equal(h.store.getState().closeMenu(h.token),true);assert.equal(h.store.getState().menu,null);assert.equal(h.env.localHistory.undo.length,0);
});


test('Export choice arrows move menu focus; Enter selects once and Delete cannot reach the canvas', () => {
  let focused = null, clicked = null;
  const choices = ['PNG', 'JPG', 'SVG', 'PDF'].map((format, index) => ({
    getAttribute: (key) => key === 'aria-selected' && index === 0 ? 'true' : 'false',
    focus() { focused = this; }, click() { clicked = format; },
  }));
  const menu = { querySelectorAll: () => choices };
  const key = (value) => ({ key: value, stopped: false, prevented: false,
    stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; },
    preventDefault() { this.prevented = true; },
  });
  const down = key('ArrowDown');
  assert.equal(handleExportChoiceKeydown(down, menu, choices[0]), true);
  assert.equal(focused, choices[1]);
  assert.equal(clicked, null);
  assert.equal(down.stopped && down.prevented, true);
  handleExportChoiceKeydown(key('ArrowDown'), menu, focused);
  handleExportChoiceKeydown(key('Enter'), menu, focused);
  assert.equal(clicked, 'SVG');
  const remove = key('Delete');
  assert.equal(handleExportChoiceKeydown(remove, menu, focused), false);
  assert.equal(remove.stopped, true);
  assert.equal(handleExportChoiceKeydown(key('ArrowDown'), null, null), false);
  const disabled = { closest: () => ({ getAttribute: () => 'true', dataset: { designIndex: '0' } }) };
  assert.equal(exportConstraintShortcutMenuId({ key: 'ArrowDown', metaKey: true }, disabled), '');
});
