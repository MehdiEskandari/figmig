import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Execute the actual Atomic owner and React SSR entirely in memory. These
// scalar UI fixtures test presentation capabilities, not native record writes.
const { outputFiles } = await build({
  stdin: {
    contents: `export { PrototypeInteractionActionStack } from './src/components/molecules/PrototypeInteractionActionStack';
      export { createElement } from 'react'; export { renderToStaticMarkup } from 'react-dom/server';`,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import { createRequire } from 'node:module'; const require = createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
const ui = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const root = actionIndex => ({ scope: 'root', actionIndex, branchIndex: null, branchActionIndex: null });
function render({ editable = false, secondCanSelect = true } = {}) {
  const action = (index, summary, canSelect) => ({ address: root(index), summary, draft: false,
    active: index === 0, canSelect, canDrag: true, canMoveUp: true, canMoveDown: true, canRemove: true });
  const context = {
    snapshot: { authorityKey: 'opening-ui-capability', editable,
      rootActions: [action(0, 'Open link', true), action(1, 'Navigate to', secondCanSelect)],
      appendAction: { active: false }, selectors: { actionStack: 'data-prototype-interaction-action-stack' } },
    ui: { drag: null }, onCommand() {}, onUi() {}, onField() {},
  };
  return ui.renderToStaticMarkup(ui.createElement(ui.PrototypeInteractionActionStack, { context }));
}
function button(html, label) {
  const tag = [...html.matchAll(/<button\b[^>]*>/g)].map(match => match[0])
    .find(value => value.includes(`aria-label="${label}"`));
  assert.ok(tag, `actual Atomic button missing: ${label}`);
  return tag;
}
const disabled = tag => /\sdisabled(?:=|\s|>)/.test(tag);

test('readonly root actions remain inspectable while drag, move and remove stay blocked', () => {
  const html = render();
  assert.equal(disabled(button(html, 'Edit action 1: Open link')), false);
  assert.equal(disabled(button(html, 'Edit action 2: Navigate to')), false);
  for (const index of [1, 2]) {
    assert.equal(disabled(button(html, `Move action ${index} up`)), true);
    assert.equal(disabled(button(html, `Move action ${index} down`)), true);
    assert.equal(disabled(button(html, `Remove action ${index}`)), true);
  }
  const dragHandles = [...html.matchAll(/<span\b[^>]*data-prototype-interaction-action-drag="[01]"[^>]*>/g)].map(match => match[0]);
  assert.equal(dragHandles.length, 2);
  for (const handle of dragHandles) assert.match(handle, /\sdraggable="false"/);
});

test('root action inspection still honors an explicit denied selection capability', () => {
  const html = render({ editable: true, secondCanSelect: false });
  assert.equal(disabled(button(html, 'Edit action 1: Open link')), false);
  assert.equal(disabled(button(html, 'Edit action 2: Navigate to')), true);
});
