import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createLayoutTestPresentation, renderLayoutSnapshot, layoutReactApi } from '../inspector/inspector-layout-react-test-support.mjs';

const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));
const parent = nodeById.get('9:1606');
const child = nodeById.get('9:1607');

test('locks the exact iOS Auto Layout parent and child inspector state', () => {
  assert.deepEqual({
    id: parent.id,
    name: parent.name,
    type: parent.type,
    pageId: parent.pageId,
    layoutMode: parent.layoutMode,
    itemSpacing: parent.itemSpacing,
    padding: [
      parent.paddingTop,
      parent.paddingRight,
      parent.paddingBottom,
      parent.paddingLeft,
    ],
    counterAxisAlignItems: parent.counterAxisAlignItems,
  }, {
    id: '9:1606',
    name: 'Content',
    type: 'FRAME',
    pageId: '5:54',
    layoutMode: 'VERTICAL',
    itemSpacing: 2,
    padding: [16, 16, 16, 16],
    counterAxisAlignItems: 'CENTER',
  });
  assert.deepEqual({
    id: child.id,
    name: child.name,
    type: child.type,
    parentId: child.parentId,
    layoutAlign: child.layoutAlign,
  }, {
    id: '9:1607',
    name: '✏️ Title',
    type: 'TEXT',
    parentId: '9:1606',
    layoutAlign: 'STRETCH',
  });
});

function findChoice(element, label) {
  if (!element || typeof element !== 'object') return null;
  if (element.type?.name === 'Choices' && element.props.label === label) return element;
  for (const child of [element.props?.children].flat(Infinity)) {
    const found = findChoice(child, label);if (found) return found;
  }
  return null;
}
function flowHarness() {
  let mode = 'VERTICAL', accepted = true;
  const commands = [], focused = [], context = { scopeKey: 'doc', pageId: parent.pageId, selectionKey: parent.id, available: true, editable: true };
  const projector = createLayoutTestPresentation({ nodeById });
  const read = () => projector.read({ node: { ...parent, layoutMode: mode } });
  const store = layoutReactApi.inspectorLayoutStore;
  store.getState().connect({ context: () => context, read, hover() {}, uiChanged() {},
    execute(command) { commands.push(command);if (!accepted) return false;mode = command.value;return true; } });
  return { commands, focused, reject: () => accepted = false, dispose: () => store.getState().disconnect(),
    key(key, startMode) {
      mode = startMode;store.getState().publish();
      const body = layoutReactApi.InspectorLayoutBody({ snapshot: read(), enabled: true });
      const choice = findChoice(body, 'Layout');assert.ok(choice);
      const buttons = choice.type(choice.props).props.children.filter(child => child.type === 'button');
      const selected = buttons.find(button => button.props['aria-checked']);assert.ok(selected);
      let prevented = false, stopped = false;
      selected.props.onKeyDown({ key, preventDefault() { prevented = true; }, stopPropagation() { stopped = true; },
        currentTarget: { parentElement: { querySelectorAll: () => buttons.map(button => ({
          getAttribute: () => button.props['aria-label'], focus: () => focused.push(button.props['aria-label']),
        })) } } });
      return { prevented, stopped };
    },
  };
}
test('actual Atomic flow handler wraps and supports boundary keys through the scoped store', () => {
  const h = flowHarness();
  try {
    for (const [key, start, next, label] of [
      ['ArrowRight', 'VERTICAL', 'HORIZONTAL', 'Horizontal'], ['ArrowDown', 'GRID', 'NONE', 'Freeform'],
      ['ArrowLeft', 'NONE', 'GRID', 'Grid'], ['ArrowUp', 'VERTICAL', 'NONE', 'Freeform'],
      ['Home', 'GRID', 'NONE', 'Freeform'], ['End', 'NONE', 'GRID', 'Grid'],
    ]) {
      assert.deepEqual(h.key(key, start), { prevented: true, stopped: true });
      assert.deepEqual(h.commands.at(-1), { kind: 'flow', value: next });assert.equal(h.focused.at(-1), label);
    }
    const count = h.commands.length;
    assert.deepEqual(h.key('Tab', 'VERTICAL'), { prevented: false, stopped: false });assert.equal(h.commands.length, count);
  } finally { h.dispose(); }
});
test('actual projected flow radios expose exactly one selected tab stop', () => {
  const snapshot = createLayoutTestPresentation({ nodeById }).read({ node: parent });
  const markup = renderLayoutSnapshot(snapshot);
  const radios = [...markup.matchAll(/<button[^>]*role="radio"[^>]*>/g)].map(match => match[0]);
  const flow = radios.filter(tag => /aria-label="(?:Freeform|Vertical|Horizontal|Grid)"/.test(tag));
  assert.equal(flow.length, 4);
  assert.equal(flow.filter(tag => /tabindex="0"/.test(tag)).length, 1);
  assert.match(flow.find(tag => /tabindex="0"/.test(tag)), /aria-label="Vertical"/);
});
test('rejected native flow commands cannot move keyboard focus to an unaccepted value', () => {
  const h = flowHarness();
  try { h.reject();h.key('ArrowRight', 'VERTICAL');assert.equal(h.commands.length, 1);assert.deepEqual(h.focused, []); }
  finally { h.dispose(); }
});
