import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createInspectorFillPresentation } from './viewer-app/inspector-fill-presentation.js';
import { createFillSectionRenderer } from './inspector/fill-section.js';
import { figmaIconMarkup } from './viewer-app/figma-icon-markup.js';
import { paintColorVariableId } from './data/paint-variable-bindings.js';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import * as utils from './core/utils.js';

const { outputFiles } = await build({ stdin: { contents: `
export * from './src/components/atoms/InspectorPaintSwatch';
export * from './src/components/molecules/InspectorPaintRow';
export * from './src/components/molecules/InspectorFillHeader';
export * from './src/components/organisms/InspectorFillSection';
export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`,
resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
 banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const api = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const source = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8');
const native = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const solid = (color = '#ffffff', extra = {}) => ({ type: 'SOLID', color, opacity: 1, ...extra });
const shape = (fills = [], extra = {}) => ({ id: 'shape', type: 'RECTANGLE', fills, ...extra });
function fixture(node = shape([solid()]), options = {}) {
  const state = { designSectionsOpen: {}, activeColorEditor: options.ui?.editor ? { nodeId: node.id, collection: options.ui.editor.collection, index: options.ui.editor.sourceIndex } : null,
    fillHexAutocomplete: options.ui?.autocomplete ? { nodeId: node.id, collection: options.ui.autocomplete.collection, index: options.ui.autocomplete.sourceIndex } : null };
  const env = { utils, state, escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'), figmaIconMarkup, paintColorVariableId,
    variableById: new Map([['color-variable', { id: 'color-variable', name: 'Palette/Surface' }]]),
    designVariableDisplayName: variable => variable.name, shortType: value => String(value).toLowerCase().replaceAll('_', ' '),
    sceneDocumentImageHref: paint => paint?.imageUrl || paint?.posterUrl || '', inspectorSectionBodyId: id => `design-section-body-${id}` };
  for (const name of ['rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'colorHexToken', 'paintDisplayColor', 'paintPreviewBackground', 'paintKindLabel', 'designVariableNameForPaint', 'designVariableInspectorLabel', 'assetPreviewUrlForPaint', 'designSectionMarkup']) env[name] = native(name, env);
  const deps = { ...env, clamp: utils.clamp, selectedId: () => node.id, designMenuIsOpen: key => key === `paint-apply-styles-${options.ui?.libraryCollection}` };
  const projector = createInspectorFillPresentation(deps);
  const input = { active: true, node, editable: true, ...options.input };
  const snapshot = projector.read(input, options.ui);
  const renderer = createFillSectionRenderer(deps);
  const calls = [];
  const callbacks = {
    command: (...args) => calls.push(['command', ...args]),
    field: (...args) => { calls.push(['field', ...args]);return options.acceptKey === true; },
    scrub: (...args) => { calls.push(['scrub', ...args]);return options.acceptPointer !== false; },
    reorder: (...args) => { calls.push(['reorder', ...args]);return options.acceptPointer !== false; },
  };
  return { node, snapshot, calls, callbacks, projector, renderer, input,
    row: snapshot.rows[0], html: () => render(api.InspectorFillSection, { snapshot, callbacks }) };
}
const render = (Component, props) => api.renderToStaticMarkup(api.createElement(Component, props));
// Invoke actual compiled, hook-free presentation functions, then inspect their
// intrinsic leaves/callbacks. No synthetic native dispatcher or store is used.
function leaves(element) {
  if (element == null || typeof element !== 'object') return [];
  if (Array.isArray(element)) return element.flatMap(leaves);
  if (typeof element.type === 'function') return leaves(element.type(element.props));
  return [element, ...leaves(element.props?.children)];
}
function rowLeaves(h, ui = {}, row = h.row) { return leaves(api.createElement(api.InspectorPaintRow, { row, ui, callbacks: h.callbacks })); }
const action = (nodes, name) => nodes.find(node => node.props?.['data-inspector-fill-action'] === name);
const field = (nodes, name) => nodes.find(node => node.props?.['data-inspector-fill-field'] === name);
function event(extra = {}) {
  return { key: '', button: 0, metaKey: false, ctrlKey: false, altKey: false,
    nativeEvent: { isComposing: false }, currentTarget: { value: '' }, target: { closest: () => null }, stopped: 0, prevented: 0,
    stopPropagation() { this.stopped++; }, preventDefault() { this.prevented++; }, ...extra };
}
const attributes = (html, attribute) => [...html.matchAll(new RegExp(`\\b${attribute}="([^"]*)"`, 'g'))].map(match => match[1]);
const paths = html => attributes(html, 'd');

// The native renderer is the compatibility reference, not an imported frozen HTML string.
test('row carriers preserve actual native classes, labels, swatches and opacity placement', () => {
  for (const paint of [solid('#112233', { opacity: .4567 }), solid('#fff', { visible: false }),
    solid('#fff', { colorVariableId: 'color-variable' }),
    { type: 'GRADIENT_LINEAR', stops: [{ color: '#ab12ff', position: 0 }, { color: '#123456', position: 1 }], opacity: .33 },
    { type: 'GRADIENT_RADIAL', colorVariableId: 'color-variable', stops: [], opacity: .7 },
    { type: 'IMAGE', imageUrl: '/private/image.png' }, { type: 'VIDEO', posterUrl: '/private/poster.png' }, { type: 'IMAGE' }, { type: 'VIDEO' }]) {
    const h = fixture(shape([paint]));
    const old = h.renderer.designFillRowMarkup(paint, 0, 'fills', { node: h.node });
    const next = render(api.InspectorPaintRow, { row: h.row, callbacks: h.callbacks });
    const oldClasses = attributes(old, 'class').map(value => value.split(' ').filter(Boolean).sort().join(' '));
    const nextClasses = attributes(next, 'class').map(value => value.split(' ').filter(Boolean).sort().join(' '));
    assert.deepEqual(nextClasses, oldClasses, paint.type);
    for (const label of attributes(old, 'aria-label')) assert.ok(next.includes(`aria-label="${label}"`), label);
    assert.deepEqual(attributes(next, 'src'), attributes(old, 'src'));
    assert.deepEqual(paths(next), paths(old), 'actual native SVG paths');
    assert.equal(next.includes('data-inspector-fill-field="hex"'), old.includes('data-design-fill-hex-input="true"'));
    assert.equal(next.includes('data-inspector-fill-field="opacity"'), old.includes('data-design-fill-opacity-input="true"'));
    assert.ok(next.includes(`aria-checked="${h.row.visible}"`));
  }
});

test('the section keeps projected Fill display order while the same row renders Stroke forward order', () => {
  const paints = [solid('#ff0000'), solid('#00ff00'), solid('#0000ff')];
  const h = fixture(shape(paints, { strokes: paints }));
  assert.deepEqual(attributes(h.html(), 'data-inspector-fill-index'), ['2', '1', '0']);
  const rows = h.projector.paintRows(h.input, 'strokes');
  assert.deepEqual(rows.map(row => row.sourceIndex), [0, 1, 2]);
  for (const row of rows) {
    const nodes = rowLeaves(h, {}, row);
    assert.equal(nodes.some(node => node.props?.['data-inspector-fill-reorder']), false);
    action(nodes, 'remove').props.onClick(event());
  }
  assert.deepEqual(h.calls.map(call => call[1].target), [0, 1, 2].map(sourceIndex => ({ collection: 'strokes', sourceIndex })));
  assert.equal(h.node.fills, paints);
});

test('controlled hex/opacity drafts are not normalized, and IME completion belongs to the callback owner', () => {
  const h = fixture(shape([solid('#112233', { opacity: .4567 })]), { acceptKey: true });
  const nodes = rowLeaves(h, { hexDraft: 'raw-token', opacityDraft: '46+2', composing: 'hex' });
  const hex = field(nodes, 'hex'), opacity = field(nodes, 'opacity');
  assert.equal(hex.props.value, 'raw-token');assert.equal(opacity.props.value, '46+2');assert.equal(h.row.opacity.value, .4567);
  hex.props.onFocus(event());hex.props.onCompositionStart(event({ currentTarget: { value: '色' } }));
  hex.props.onChange(event({ currentTarget: { value: '色彩' } }));
  const compositionKey = event({ key: 'Enter' });hex.props.onKeyDown(compositionKey);
  assert.equal(compositionKey.stopped, 1);assert.equal(compositionKey.prevented, 0);
  hex.props.onCompositionEnd(event({ currentTarget: { value: 'FF0000' } }));
  assert.deepEqual(h.calls.map(call => call[3].kind), ['focus', 'composition-start', 'input', 'composition-end']);
  assert.equal(h.calls[2][3].composing, true);assert.equal(h.calls[2][3].value, '色彩');
  const settled = field(rowLeaves(h), 'hex'), key = event({ key: 'Enter' });settled.props.onKeyDown(key);
  assert.equal(key.prevented, 1);assert.equal(key.stopped, 1);
  settled.props.onBlur(event());assert.equal(h.calls.at(-1)[3].kind, 'blur');
  assert.deepEqual(h.node.fills, [solid('#112233', { opacity: .4567 })]);
});

test('unhandled field keys retain browser editing but never bubble into canvas tool shortcuts', () => {
  const h = fixture();const input = field(rowLeaves(h), 'hex');
  for (const key of ['ArrowLeft', 'ArrowRight', 'Backspace', 'a', 'Escape']) {
    const keyEvent = event({ key });input.props.onKeyDown(keyEvent);
    assert.equal(keyEvent.stopped, 1);assert.equal(keyEvent.prevented, 0);
  }
  const ime = event({ key: 'Enter', nativeEvent: { isComposing: true } });const before = h.calls.length;
  input.props.onKeyDown(ime);assert.equal(h.calls.length, before);assert.equal(ime.prevented, 0);
});

test('read-only permits inspecting a picker but fences all mutation callbacks; inert also disables inspection', () => {
  for (const inert of [false, true]) {
    const h = fixture(shape([solid()]), { input: { editable: false, inert } }), nodes = rowLeaves(h);
    const hex = field(nodes, 'hex'), opacity = field(nodes, 'opacity');
    assert.equal(hex.props.readOnly, true);assert.equal(opacity.props.readOnly, true);
    for (const input of [hex, opacity]) {
      input.props.onFocus(event());input.props.onChange(event({ currentTarget: { value: 'mutate' } }));input.props.onBlur(event());
    }
    for (const name of ['remove', 'toggle-visibility']) { const item = action(nodes, name);assert.equal(item.props.disabled, true);item.props.onClick(event()); }
    assert.equal(h.calls.length, 0);
    action(nodes, 'open-editor').props.onClick(event());assert.equal(h.calls.length, inert ? 0 : 1);
    const html = h.html();assert.match(html, /readonly=""/i);
  }
});

test('viewer-mode inspection controls opt into the existing semantic pointer policy only when capable', () => {
  const variants=[shape([solid()]),shape([{type:'GRADIENT_LINEAR',stops:[]}]),shape([{type:'IMAGE',imageUrl:'/private/image.png'}]),
    shape([solid('#fff',{colorVariableId:'color-variable'})]),
    shape([solid()],{__mixedSelection:true,__mixedSelectionValues:{fills:{compatible:true,kind:'shared'}}}),
    shape([solid()],{__mixedSelection:true,__mixedSelectionValues:{fills:{compatible:true,kind:'mixed'}}}),
    shape([solid()],{fillStyleRef:{id:'style'},fillStyleName:'Local style'}),shape()];
  const inspections=new Set(['open-editor','opacity-picker','open-library','disclosure']);
  for(const inert of [false,true])for(const node of variants){
    const h=fixture(node,{input:{editable:false,inert}}),nodes=leaves(api.createElement(api.InspectorFillSection,{snapshot:h.snapshot,callbacks:h.callbacks}));
    for(const item of nodes.filter(item=>item.type==='button')){
      const kind=item.props['data-inspector-fill-action'];
      const capable=inspections.has(kind)&&(kind==='disclosure'?!h.snapshot.disclosure.forceClosed:!item.props.disabled);
      assert.equal(item.props['data-design-readonly-allowed'],capable?true:undefined,`${node.fills[0]?.type||'empty'} ${kind} inert=${inert}`);
      if(capable){item.props.onClick(event());assert.ok(inspections.has(h.calls.at(-1)[1].kind),'Only an inspection command is dispatched');}
    }
    for(const item of nodes.filter(item=>item.props?.['data-inspector-fill-field']))assert.equal(item.props['data-design-readonly-allowed'],undefined);
  }
  const css=readFileSync(new URL('./viewer.css',import.meta.url),'utf8');
  assert.match(css,/\.design-panel button:not\(\[data-design-readonly-allowed\]\)\s*\{\s*pointer-events: none/);
});

test('buttons isolate Enter/Space without preventing native click activation or duplicating commands', () => {
  const h = fixture(), button = action(rowLeaves(h), 'remove');
  for (const key of ['Enter', ' ']) {
    const input = event({ key });button.props.onKeyDown(input);
    assert.equal(input.stopped, 1);assert.equal(input.prevented, 0);assert.equal(h.calls.length, 0);
  }
  const global = event({ key: 'Enter', metaKey: true });button.props.onKeyDown(global);assert.equal(global.stopped, 0);
  const click = event();button.props.onClick(click);assert.equal(h.calls.length, 1);
  assert.deepEqual(h.calls[0][1], { kind: 'remove', target: { collection: 'fills', sourceIndex: 0 } });
  assert.equal(h.calls[0][2], click, 'owner receives the real anchor/focus event');
});

test('opacity pointer start uses only its handle, preserving text selection and accepted resource ownership', () => {
  for (const acceptPointer of [true, false]) {
    const h = fixture(undefined, { acceptPointer });
    const scrub = rowLeaves(h).find(node => node.props?.['data-inspector-fill-scrub']);
    scrub.props.onPointerDown(event({ button: 2 }));
    scrub.props.onPointerDown(event({ target: { closest: () => ({ tagName: 'INPUT' }) } }));
    assert.equal(h.calls.length, 0);
    const pointer = event();scrub.props.onPointerDown(pointer);
    assert.equal(h.calls[0][0], 'scrub');assert.equal(h.calls[0][2], pointer);
    assert.equal(pointer.prevented, acceptPointer ? 1 : 0);assert.equal(pointer.stopped, acceptPointer ? 1 : 0);
  }
});

test('Fill reorder hands native source indices and key/pointer intents to the scoped owner', () => {
  const h = fixture(shape([solid('#fff'), solid('#000')]));
  const nodes = rowLeaves(h, { dragging: true, dropPlacement: 'after' });
  const handle = nodes.find(node => node.props?.['data-inspector-fill-reorder']);
  assert.match(nodes[0].props.className, /is-fill-drag-source.*is-drop-target is-drop-after/);
  assert.match(handle.props.className, /is-dragging/);
  for (const key of ['ArrowUp', 'ArrowDown', 'Home', 'End']) {
    const ev = event({ key });handle.props.onKeyDown(ev);assert.equal(ev.prevented, 1);
  }
  handle.props.onKeyDown(event({ key: 'ArrowDown', ctrlKey: true }));assert.equal(h.calls.length, 4);
  handle.props.onPointerDown(event({ button: 2 }));assert.equal(h.calls.length, 4);
  handle.props.onPointerDown(event());assert.equal(h.calls.length, 5);
  h.calls.forEach(call => assert.deepEqual(call[1], { collection: 'fills', sourceIndex: 1 }));
});

test('mixed replacement and empty section retain exact native header/disclosure semantics', () => {
  const mixed = fixture(shape([solid()], { __mixedSelection: true, __mixedSelectionValues: { fills: { kind: 'mixed', compatible: true } } }));
  const html = mixed.html();
  assert.match(html, /design-fill-section--mixed/);assert.match(html, /Click \+ to replace mixed content/);
  for (const label of ['Style', 'Add fill']) assert.ok(html.includes(`aria-label="${label}"`));
  const nodes = leaves(api.createElement(api.InspectorFillSection, { snapshot: mixed.snapshot, callbacks: mixed.callbacks }));
  action(nodes, 'add').props.onClick(event());action(nodes, 'disclosure').props.onClick(event());
  assert.deepEqual(mixed.calls.map(call => call[1]), [{ kind: 'add', collection: 'fills', mode: 'replace' }, { kind: 'disclosure', open: false }]);
  assert.equal(nodes.some(node => node.type === 'h2'), false);
  const empty = fixture(shape()), emptyNodes = leaves(api.createElement(api.InspectorFillSection, { snapshot: empty.snapshot, callbacks: empty.callbacks, open: true }));
  assert.equal(emptyNodes[0].props['data-open'], 'false');assert.equal(emptyNodes.some(node => node.type === 'h2'), true);
  action(emptyNodes, 'disclosure').props.onClick(event());assert.equal(empty.calls.length, 0);
  action(emptyNodes, 'add').props.onClick(event());assert.equal(empty.calls[0][1].mode, 'append');
});

test('consumed style preserves native name and first-visible-source swatch, without individual row controls', () => {
  const h = fixture(shape([solid('#000', { visible: false }), solid('#fff')], { fillStyleRef: { id: 'style' }, fillStyleName: '  Paper / White  ' }), { ui: { libraryCollection: 'fills' } });
  const html = h.html();
  assert.match(html, /design-fill-section--consumed-style/);assert.match(html, /design-fill-consumed-style-title is-open/);
  for (const label of ['Paper / White', 'Remove']) assert.ok(html.includes(`aria-label="${label}"`));
  assert.match(html, /background:#fff/);assert.doesNotMatch(html, /data-inspector-fill-row=/);
  const nodes = leaves(api.createElement(api.InspectorFillSection, { snapshot: h.snapshot, callbacks: h.callbacks }));
  action(nodes, 'open-library').props.onClick(event());action(nodes, 'remove-style').props.onClick(event());
  assert.deepEqual(h.calls.map(call => call[1]), [{ kind: 'open-library', collection: 'fills' }, { kind: 'remove-style', collection: 'fills' }]);
});

test('export checkbox preserves native eligibility and commits the controlled checked value once', () => {
  const h = fixture(shape([solid()], { type: 'FRAME', backgroundVisible: false, exportSettings: [{}] }));
  const nodes = leaves(api.createElement(api.InspectorFillSection, { snapshot: h.snapshot, callbacks: h.callbacks }));
  const checkbox = action(nodes, 'export-visibility');assert.equal(checkbox.props.checked, false);
  checkbox.props.onChange(event({ currentTarget: { checked: true } }));
  assert.deepEqual(h.calls.map(call => call[1]), [{ kind: 'export-visibility', checked: true }]);
  assert.equal(h.node.backgroundVisible, false, 'only the command owner may mutate');
  assert.ok(h.html().includes('Show in exports'));assert.equal(h.snapshot.exportVisibility.enabled, true);
});

test('shared opacity uses the picker, and bound rows detach rather than exposing a numeric edit', () => {
  const shared = fixture(shape([solid('#fff', { opacity: .3456 })], { __mixedSelection: true, __mixedSelectionValues: { fills: { compatible: true, kind: 'shared' } } }));
  const nodes = rowLeaves(shared);assert.equal(field(nodes, 'opacity'), undefined);
  const button = action(nodes, 'opacity-picker');assert.equal(button.props['aria-label'], 'fill opacity 35%');
  button.props.onClick(event());assert.equal(shared.calls[0][1].kind, 'open-editor');
  const bound = fixture(shape([solid('#fff', { colorVariableId: 'color-variable' })]));const boundNodes = rowLeaves(bound);
  assert.equal(field(boundNodes, 'hex'), undefined);assert.equal(field(boundNodes, 'opacity'), undefined);
  action(boundNodes, 'detach-variable').props.onClick(event());assert.equal(bound.calls[0][1].kind, 'detach-variable');
});

test('autocomplete IDs remain explicit and active descendant clears when its owner closes', () => {
  const open = fixture(undefined, { ui: { autocomplete: { collection: 'fills', sourceIndex: 0 } } });
  const ui = { autocompleteId: 'private-list', activeOptionId: 'private-option' };
  const input = field(rowLeaves(open, ui), 'hex');
  assert.equal(input.props['aria-expanded'], true);assert.equal(input.props['aria-controls'], 'private-list');assert.equal(input.props['aria-activedescendant'], 'private-option');
  const closed = field(rowLeaves(fixture(), ui), 'hex');assert.equal(closed.props['aria-activedescendant'], undefined);
});

test('static Atomic icons retain the native authored path, fill/clip rules and media shapes', () => {
  for (const name of ['paintEye', 'paintEyeDisabled', 'fillStylesVariables', 'paintImage', 'paintVideo', 'plus', 'minus', 'caretDown']) {
    const html = render(api.InspectorPaintIcon, { name }), old = figmaIconMarkup(name);
    for (const attribute of ['d', 'viewBox', 'fill-rule', 'clip-rule']) assert.deepEqual(attributes(html, attribute), attributes(old, attribute), `${name} ${attribute}`);
  }
});

test('inactive sections render nothing and every active control avoids retired native dispatch attributes', () => {
  const h = fixture();assert.equal(render(api.InspectorFillSection, { snapshot: { ...h.snapshot, visible: false }, callbacks: h.callbacks }), '');
  for (const node of [shape(), shape([solid()]), shape([{ type: 'VIDEO' }]), shape([solid('#fff', { colorVariableId: 'color-variable' })]),
    shape([solid()], { fillStyleRef: {}, fillStyleName: 'A < B' }), shape([solid()], { type: 'FRAME', exportSettings: [{}] })]) {
    const html = fixture(node).html();
    assert.doesNotMatch(html, /data-(?:design-(?:action|add|menu-trigger|paint-|fill-|collection|index)|layer-(?:index|collection)|action=|section-id=)/);
    assert.doesNotMatch(html, /dangerouslySetInnerHTML/);
  }
  assert.match(fixture(shape([solid()], { fillStyleRef: {}, fillStyleName: 'A < B' })).html(), /A &lt; B/);
});
