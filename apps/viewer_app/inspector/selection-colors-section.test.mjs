import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

import { createSelectionColorsSectionRenderer } from './selection-colors-section.js';
import { createSelectionColorsPresentation } from '../viewer-app/selection-colors-presentation.js';
import { viewerFunctionSource } from '../viewer-app/viewer-function-test-support.mjs';
import * as utils from '../core/utils.js';

const { outputFiles } = await build({ stdin: { contents: `
export {SelectionColorsSection} from './src/components/organisms/SelectionColorsSection';
export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`,
  resolveDir: fileURLToPath(new URL('..', import.meta.url)) }, bundle: true, write: false,
  platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const react = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nativeColor = { rgbaParts, utils };
for (const name of ['figmaColorChannelByte', 'rgbaToHex']) {
  nativeColor[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(nativeColor);
}
const callbacks = Object.freeze(Object.fromEntries(['disclose', 'command', 'field'].map(name => [name,
  () => assert.fail(`Static section rendering must not dispatch ${name}`)])));

function rgbaParts(value) {
  const match = String(value).match(/[\d.]+/g) || [];
  return {
    r: Number(match[0] ?? 255),
    g: Number(match[1] ?? 255),
    b: Number(match[2] ?? 255),
    a: Number(match[3] ?? 1),
  };
}

function renderer(nodes, childrenById = new Map(), overrides = {}) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const collector = createSelectionColorsSectionRenderer({
    childrenById,
    nodeById,
    designShowsSelectionUtilitySections: () => true,
    isComponentSetDesignSelection: (node) => node?.kind === 'COMPONENT_SET',
    normalizePaintList: (paints) => Array.isArray(paints) ? paints : [],
    styleNameForRef: () => '',
    paintDisplayColor: (paint, fallback) => paint?.color || fallback,
    rgbaParts,
    colorRelativeLuminance: (color) => {
      const { r, g, b } = rgbaParts(color);
      return ((r * 0.2126) + (g * 0.7152) + (b * 0.0722)) / 255;
    },
    ...overrides,
  });
  return { ...collector, html(node) {
    const model = collector.selectionColorsSectionModel(node);
    if (!model) return '';
    // Collector fixtures have no native capture, so the actual projector owns
    // their inert fallback rows. The Connector fixture supplies a primitive
    // capability for its current React opacity leaf; it is not a command ACK.
    const presentation = createSelectionColorsPresentation({ rgbaParts, rgbaToHex: nativeColor.rgbaToHex,
      resolveEntry: entry => model.connector && !entry.incompleteScope
        ? { carrier: true, editable: true, selectable: true } : null });
    return react.renderToStaticMarkup(react.createElement(react.SelectionColorsSection,
      { snapshot: presentation.read(model), callbacks }));
  } };
}

const variables = [
  ['4902:4094', 'Button State/Button-Color'],
  ['3160:6423', 'Buttons (Primary & Secondary)/Color/Text Color/Button-Primary-Text'],
  ['3160:4563', 'Colors/Container Colors/Container Background/Container-Surface-Primary'],
  ['3189:5793', 'Colors/Container Colors/Container Background/Container-Surface-Secondary'],
  ['3189:6590', 'Buttons (Tertiary)/Color/Contrast'],
  ['3160:5800', 'Colors/Container Colors/Container Text/Container-Subtitle'],
].map(([id, name]) => ({ id, type: 'VARIABLE', name }));

test('the native section model traces hidden and unpainted dependencies without changing palette grouping', () => {
  const root = { id: 'trace-root', type: 'FRAME', fills: [] };
  const empty = { id: 'trace-empty', type: 'RECTANGLE', fills: [] };
  const hidden = { id: 'trace-hidden', type: 'RECTANGLE', visible: false, fills: [{ color: 'rgba(1, 2, 3, 1)' }] };
  const visible = { id: 'trace-visible', type: 'RECTANGLE', fills: [{ color: 'rgba(18, 52, 86, 1)' }] };
  const children = new Map([[root.id, [empty.id, hidden.id, visible.id]]]);
  const target = renderer([root, empty, hidden, visible], children), traced = [];
  const model = target.selectionColorsSectionModel(root, (owner, id, record, childIds) => traced.push({ owner, id, record, childIds }));
  assert.deepEqual(traced.map(value => value.id).sort(), [root.id, empty.id, hidden.id, visible.id].sort());
  assert.ok(traced.every(value => value.owner === 'document'));
  assert.equal(traced.find(value => value.id === root.id).record, root);
  assert.equal(traced.find(value => value.id === root.id).childIds, children.get(root.id));
  assert.equal(model.entries.length, 1);
  assert.equal(model.entries[0].usages[0].nodeId, visible.id);
  assert.deepEqual(model.entries, target.designSelectionColorEntries(root));
  assert.equal(model.options.fixedOpen, true);
});

test('binding an ordinary mixed color keeps the remaining colors in their native palette order', () => {
  const nodes = [
    ['d', 'rgba(255, 226, 157, 1)'], ['c', 'rgba(175, 240, 208, 1)'],
    ['b', 'rgba(180, 202, 255, 1)'], ['a', 'rgba(255, 180, 180, 1)'],
  ].map(([id, color]) => ({ id, type: 'VECTOR', fills: [{ type: 'SOLID', color, ...(id === 'c' ? { colorVariableId: 'green' } : {}) }] }));
  const entries = renderer(nodes).designSelectionColorEntries({ id: 'mixed', __mixedSelection: true,
    __mixedSelectionEntries: nodes.map((record) => ({ record })) });
  assert.deepEqual(entries.map((entry) => entry.usages[0].nodeId), ['c', 'b', 'a', 'd']);
});

test('collection styles precede ordinary colors and contain their own variable-backed stack', () => {
  const style = { id: 'stack', type: 'STYLE', styleType: 'FILL', name: 'QA/Stack' };
  const variable = { id: 'green', type: 'VARIABLE', name: 'Inner green' };
  const green = { type: 'SOLID', color: 'rgba(175, 240, 208, 1)', colorVariableId: variable.id };
  const black = { type: 'SOLID', color: 'rgba(0, 0, 0, 1)', opacity: 0.2 };
  const ref = { nodeId: style.id };
  const nodes = [
    { id: 'd', fills: [{ color: 'rgba(255, 226, 157, 1)' }] },
    { id: 'c', fills: [green, black], fillStyleRef: ref },
    { id: 'b', fills: [{ color: 'rgba(180, 202, 255, 1)' }], strokes: [green, black], strokeStyleRef: ref },
    { id: 'a', fills: [{ color: 'rgba(255, 180, 180, 1)' }] },
  ].map((node) => ({ type: 'VECTOR', ...node }));
  const before = structuredClone(nodes);
  const entries = renderer([...nodes, style, variable]).designSelectionColorEntries({
    id: 'mixed', __mixedSelection: true, __mixedSelectionEntries: nodes.map((record) => ({ record })),
  });
  assert.deepEqual(entries.map((entry) => entry.usages[0].nodeId), ['c', 'b', 'a', 'd']);
  assert.equal(entries[0].variableId, '');
  assert.equal(entries[0].styleId, style.id);
  assert.deepEqual(entries[0].styleRef, ref);
  assert.equal(entries[0].usageCount, 2);
  assert.deepEqual(entries[0].usages.map(({ nodeId, collection, paintIndex }) => [nodeId, collection, paintIndex]), [
    ['c', 'fills', 0], ['c', 'fills', 1], ['b', 'strokes', 0], ['b', 'strokes', 1],
  ]);
  assert.deepEqual(nodes, before);
});

test('a large repeated palette retains every unique fill and stroke consumer without duplicate slots', () => {
  const paint = { type: 'SOLID', color: 'rgba(12, 34, 56, 1)' };
  const root = { id: 'large-root', type: 'FRAME' };
  const peers = Array.from({ length: 4096 }, (_, index) => ({
    id: `peer-${index}`, type: 'RECTANGLE', fills: [{ ...paint }], strokes: [{ ...paint }],
  }));
  const children = new Map([[root.id, peers.map((node) => node.id)]]);
  const target = renderer([root, ...peers], children);
  const entries = target.designSelectionColorEntries({
    id: '__mixed__', __mixedSelection: true,
    __mixedSelectionEntries: [{ record: root }, { record: peers[0] }],
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].usageCount, peers.length);
  assert.equal(entries[0].usages.length, peers.length * 2);
  assert.equal(new Set(entries[0].usages.map((usage) => usage.key)).size, peers.length * 2);
  assert.equal(entries[0].usages.at(-1).nodeId, peers.at(-1).id);
});

test('hitting a traversal budget marks every collected paint as an incomplete editing scope', () => {
  const paint = { type: 'SOLID', color: 'rgba(12, 34, 56, 1)' };
  const root = { id: 'root', type: 'FRAME', fills: [paint] };
  const omitted = { id: 'omitted', type: 'RECTANGLE', fills: [paint] };
  const visible = { id: 'visible', type: 'RECTANGLE', fills: [paint] };
  // Repeated edges exercise the pending-work ceiling without allocating
  // 100000 full node records. The first child lies beyond that bounded queue.
  const children = new Map([[root.id, [omitted.id, ...Array(100000).fill(visible.id)]]]);
  const entries = renderer([root, omitted, visible], children).designSelectionColorEntries(root);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].incompleteScope, true);
  assert.ok(entries[0].usages.every((usage) => usage.nodeId !== omitted.id));
});

test('mixed component-set selection expands seven Figma-ordered colors and preserves white variable aliases', () => {
  const roots = [
    {
      id: 'button-set', kind: 'COMPONENT_SET', type: 'FRAME',
      strokes: [{ type: 'SOLID', color: 'rgba(151, 71, 255, 1)' }],
    },
    { id: 'button', type: 'SYMBOL', fills: [{ type: 'SOLID', color: 'rgba(255, 79, 110, 1)', colorVariableId: '4902:4094' }] },
    { id: 'primary-text', type: 'TEXT', fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)', colorVariableId: '3160:6423' }] },
    {
      id: 'toggle-set', kind: 'COMPONENT_SET', type: 'FRAME',
      fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)', colorVariableId: '3160:4563' }],
      strokes: [{ type: 'SOLID', color: 'rgba(151, 71, 255, 1)' }],
    },
    { id: 'secondary', type: 'SYMBOL', fills: [{ type: 'SOLID', color: 'rgba(247, 246, 246, 1)', colorVariableId: '3189:5793' }] },
    { id: 'button-repeat', type: 'FRAME', fills: [{ type: 'SOLID', color: 'rgba(255, 79, 110, 1)', colorVariableId: '4902:4094' }] },
    { id: 'tertiary-text', type: 'TEXT', fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)', colorVariableId: '3189:6590' }] },
    { id: 'subtitle', type: 'TEXT', fills: [{ type: 'SOLID', color: 'rgba(120, 105, 111, 1)', colorVariableId: '3160:5800' }] },
    ...variables,
  ];
  const children = new Map([
    ['button-set', ['button', 'primary-text']],
    ['toggle-set', ['secondary', 'button-repeat', 'tertiary-text', 'subtitle']],
  ]);
  const targetRenderer = renderer(roots, children);
  const aggregate = {
    id: '__mixed__',
    kind: 'COMPONENT_SET',
    __mixedSelection: true,
    __mixedSelectionEntries: [
      { record: roots[0] },
      { record: roots[3] },
    ],
  };

  const entries = targetRenderer.designSelectionColorEntries(aggregate);
  assert.equal(entries.length, 7);
  assert.deepEqual(entries.map((entry) => entry.variableId), [
    '4902:4094',
    '3160:5800',
    '3189:5793',
    '3189:6590',
    '3160:6423',
    '3160:4563',
    '',
  ]);
  assert.equal(entries.filter((entry) => entry.color === 'rgba(255, 255, 255, 1)').length, 3);

  const markup = targetRenderer.html(aggregate);
  assert.equal((markup.match(/class="design-selection-color-row"/g) || []).length, 7);
  assert.equal((markup.match(/data-color-variable-id=/g) || []).length, 6);
  assert.match(markup, /Button State\/Button-Color/);
  assert.match(markup, /Colors\/Container Colors\/Container Text\/Container-Subtitle/);
  assert.match(markup, /Buttons \(Tertiary\)\/Color\/Contrast/);
  assert.match(markup, /aria-label="Solid color hex: 9747FF"/);
});

test('mixed text Selection colors follow the live reverse text-paint order', () => {
  const nodes = [
    { id: 'title', type: 'TEXT', fills: [{ type: 'SOLID', color: 'rgba(70, 59, 64, 1)', colorVariableId: 'title-color' }] },
    { id: 'subtitle', type: 'TEXT', fills: [{ type: 'SOLID', color: 'rgba(120, 105, 111, 1)', colorVariableId: 'subtitle-color' }] },
    { id: 'subtitle-repeat', type: 'TEXT', fills: [{ type: 'SOLID', color: 'rgba(120, 105, 111, 1)', colorVariableId: 'subtitle-color' }] },
    { id: 'title-color', type: 'VARIABLE', name: 'Colors/Surface Text/Title' },
    { id: 'subtitle-color', type: 'VARIABLE', name: 'Colors/Surface Text/Subtitle' },
  ];
  const aggregate = {
    id: '__mixed-text__',
    __mixedSelection: true,
    __mixedTextSelection: true,
    __mixedSelectionEntries: nodes.slice(0, 3).map((record) => ({ record })),
  };

  const entries = renderer(nodes).designSelectionColorEntries(aggregate);
  assert.deepEqual(entries.map((entry) => entry.variableId), ['subtitle-color', 'title-color']);
});

test('ordinary component sets retain a collapsed summary that expands through the shared section owner', () => {
  const componentSet = { id: 'single-set', kind: 'COMPONENT_SET', type: 'FRAME' };
  const markup = renderer([componentSet]).html(componentSet);
  assert.match(markup, /Selection colors/);
  assert.match(markup, /data-open="false"/);
  assert.match(markup, /data-inspector-selection-colors-action="disclosure"/);
  assert.match(markup, /design-selection-colors-list/);
});

test('Connector exposes its resolved stroke as one fixed-open Selection color', () => {
  const connector = {
    id: 'connector',
    type: 'CONNECTOR',
    strokes: [{ type: 'SOLID', color: 'rgba(179, 179, 179, 1)', opacity: 1 }],
  };
  const markup = renderer([connector]).html(connector);

  assert.match(markup, /data-design-section="selectionColors"/);
  assert.match(markup, /data-open="true"/);
  assert.equal((markup.match(/class="design-selection-color-usage-row"/g) || []).length, 1);
  assert.match(markup, /aria-label="Solid color hex: B3B3B3"/);
  assert.match(markup, /design-selection-colors-section--connector/);
  assert.match(markup, /aria-label="Selection color opacity"[^>]*data-inspector-selection-colors-field="opacity"/);
  const entry = renderer([connector]).selectionColorsSectionModel(connector).entries[0];
  assert.deepEqual(entry.usages.map(({ nodeId, collection, paintIndex }) => [nodeId, collection, paintIndex]),
    [[connector.id, 'strokes', 0]]);
  assert.match(markup, /value="100"/);
});

test('component-set summaries include subtree paints and expose the remaining count', () => {
  const nodes = [
    { id: 'exit-icon', kind: 'COMPONENT_SET', type: 'FRAME', strokes: [{ color: 'rgba(151, 71, 255, 1)' }] },
    { id: 'small', type: 'SYMBOL', fills: [{ color: 'rgba(255, 255, 255, 1)' }], strokes: [{ color: 'rgba(202, 195, 198, 1)' }] },
    { id: 'large', type: 'SYMBOL', fills: [{ color: 'rgba(255, 255, 255, 1)' }], strokes: [{ color: 'rgba(202, 195, 198, 1)' }] },
    { id: 'inner-icon', type: 'VECTOR', fills: [{ color: 'rgba(76, 64, 69, 1)' }] },
  ];
  const markup = renderer(nodes, new Map([
    ['exit-icon', ['small', 'large']],
    ['large', ['inner-icon']],
  ])).html(nodes[0]);

  assert.match(markup, /design-selection-colors-summary/);
  assert.equal((markup.match(/design-selection-colors-summary-swatch/g) || []).length, 3);
  assert.match(markup, /design-selection-colors-summary-more">\+1</);
  assert.match(markup, /aria-label="Solid color hex: 4C4045"/);
});

test('three-color component sets use Figma fixed-open reverse paint order', () => {
  const nodes = [
    { id: 'button-cost', kind: 'COMPONENT_SET', type: 'FRAME', strokes: [{ color: 'rgba(151, 71, 255, 1)' }] },
    { id: 'button', type: 'SYMBOL', fills: [{ color: 'rgba(255, 79, 110, 1)', colorVariableId: 'button-color' }] },
    { id: 'label', type: 'TEXT', fills: [{ color: 'rgba(255, 255, 255, 1)', colorVariableId: 'text-color' }] },
    { id: 'button-color', type: 'VARIABLE', name: 'Button State/Button-Color' },
    { id: 'text-color', type: 'VARIABLE', name: 'Button Text' },
  ];
  const markup = renderer(nodes, new Map([
    ['button-cost', ['button']],
    ['button', ['label']],
  ])).html(nodes[0]);

  assert.match(markup, /data-open="true"/);
  const whiteIndex = markup.indexOf('Button Text');
  const pinkIndex = markup.indexOf('Button State/Button-Color');
  const purpleIndex = markup.indexOf('Solid color hex: 9747FF');
  assert.ok(whiteIndex < pinkIndex && pinkIndex < purpleIndex);
  assert.doesNotMatch(markup, /design-selection-colors-summary/);
});

test('component variants keep four Selection colors fixed open in reverse subtree order', () => {
  const colorVariables = [
    { id: 'background', type: 'VARIABLE', name: 'Container-Surface-Primary' },
    { id: 'border', type: 'VARIABLE', name: 'Container-Border-Primary' },
    { id: 'icon', type: 'VARIABLE', name: 'Container-Icon-Dark' },
    { id: 'title', type: 'VARIABLE', name: 'Container-Title' },
  ];
  const variant = {
    id: 'variant',
    type: 'SYMBOL',
    fills: [{ color: 'rgba(255, 255, 255, 1)', colorVariableId: 'background' }],
    strokes: [{ color: 'rgba(202, 195, 198, 1)', colorVariableId: 'border' }],
  };
  const icon = { id: 'icon-node', type: 'VECTOR', fills: [{ color: 'rgba(76, 64, 69, 1)', colorVariableId: 'icon' }] };
  const title = { id: 'title-node', type: 'TEXT', fills: [{ color: 'rgba(70, 59, 64, 1)', colorVariableId: 'title' }] };
  const markup = renderer(
    [variant, icon, title, ...colorVariables],
    new Map([[variant.id, [icon.id, title.id]]]),
  ).html(variant);

  assert.match(markup, /data-open="true"/);
  assert.doesNotMatch(markup, /design-selection-colors-summary/);
  assert.equal((markup.match(/data-color-variable-id=/g) || []).length, 4);
  const titleIndex = markup.indexOf('Container-Title');
  const iconIndex = markup.indexOf('Container-Icon-Dark');
  const borderIndex = markup.indexOf('Container-Border-Primary');
  const backgroundIndex = markup.indexOf('Container-Surface-Primary');
  assert.ok(titleIndex < iconIndex && iconIndex < borderIndex && borderIndex < backgroundIndex);
});

test('variable-backed component sets stay open while large unbound palettes keep their summary', () => {
  const root = { id: 'set', kind: 'COMPONENT_SET', type: 'FRAME', strokes: [{ color: 'rgba(151, 71, 255, 1)' }] };
  const variableNodes = ['one', 'two', 'three', 'four'].map((id, index) => ({
    id: `paint-${id}`,
    fills: [{ color: `rgba(${index + 1}, ${index + 2}, ${index + 3}, 1)`, colorVariableId: id }],
  }));
  const variableDefinitions = ['one', 'two', 'three', 'four'].map((id) => ({ id, type: 'VARIABLE', name: id }));
  const targetRenderer = renderer(
    [root, ...variableNodes, ...variableDefinitions],
    new Map([[root.id, variableNodes.map((node) => node.id)]]),
  );
  const markup = targetRenderer.html(root);

  assert.match(markup, /data-open="true"/);
  assert.doesNotMatch(markup, /design-selection-colors-summary/);
  assert.equal((markup.match(/data-color-variable-id=/g) || []).length, 4);
});

test('ordinary selection-color rows preserve variable aliases in the expanded state', () => {
  const variable = { id: 'button-color', type: 'VARIABLE', name: 'Button State/Button-Color' };
  const componentSet = { id: 'button-set', kind: 'COMPONENT_SET', type: 'FRAME' };
  const child = {
    id: 'button',
    type: 'SYMBOL',
    fills: [{ color: 'rgba(255, 79, 110, 1)', colorVariableId: variable.id }],
  };
  const markup = renderer(
    [componentSet, child, variable],
    new Map([[componentSet.id, [child.id]]]),
  ).html(componentSet);

  assert.match(markup, /data-color-variable-id="button-color"/);
  assert.match(markup, /aria-label="Color Variable Button State\/Button-Color with value #FF4F6E · 100%"/);
});

test('selection colors resolve stale baked descendant variable paints before display', () => {
  const variable = { id: 'icon-dark', type: 'VARIABLE', name: 'Container-Icon-Dark' };
  const root = { id: 'frame', type: 'FRAME' };
  const icon = {
    id: 'icon',
    type: 'VECTOR',
    fills: [{ color: 'rgba(66, 56, 60, 1)', colorVariableId: variable.id }],
  };
  const markup = renderer(
    [root, icon, variable],
    new Map([[root.id, [icon.id]]]),
    {
      resolveSelectionColorNode: (node) => node.id === icon.id
        ? { ...node, fills: [{ ...node.fills[0], color: 'rgba(76, 64, 69, 1)' }] }
        : node,
    },
  ).html(root);

  assert.match(markup, /Container-Icon-Dark with value #4C4045/);
  assert.doesNotMatch(markup, /#42383C/);
});

test('selection colors deduplicate one variable alias across descendant resolved values', () => {
  const variable = { id: 'button-color', type: 'VARIABLE', name: 'Button State/Button-Color' };
  const root = { id: 'set', kind: 'COMPONENT_SET', type: 'FRAME' };
  const first = { id: 'first', fills: [{ color: 'rgba(255, 79, 110, 1)', colorVariableId: variable.id }] };
  const second = { id: 'second', fills: [{ color: 'rgba(254, 255, 255, 1)', colorVariableId: variable.id }] };
  const markup = renderer(
    [root, first, second, variable],
    new Map([[root.id, [first.id, second.id]]]),
  ).html(root);

  assert.equal((markup.match(/data-color-variable-id="button-color"/g) || []).length, 1);
  assert.match(markup, /#FF4F6E/);
  assert.doesNotMatch(markup, /Button-Color with value #FEFFFF/);
});

test('instance paint overrides replace master variables and keep Figma component-set row order', () => {
  const nodes = [
    { id: 'button-set', kind: 'COMPONENT_SET', type: 'FRAME', strokes: [{ color: 'rgba(151, 71, 255, 1)' }] },
    { id: 'button', type: 'SYMBOL', fills: [{ color: 'rgba(255, 79, 110, 1)', colorVariableId: 'button-color' }] },
    { id: 'label', type: 'TEXT', fills: [{ color: 'rgba(255, 255, 255, 1)', colorVariableId: 'text-color' }] },
    {
      id: 'icon-instance',
      type: 'INSTANCE',
      symbolId: 'icon-master',
      instanceOverrides: [{ pathKey: 'icon-vector', fillStyleRef: { nodeId: 'light-style' } }],
    },
    { id: 'icon-master', type: 'SYMBOL' },
    { id: 'icon-vector', type: 'VECTOR', fills: [{ color: 'rgba(76, 64, 69, 1)', colorVariableId: 'dark-icon' }] },
    { id: 'light-style', type: 'ROUNDED_RECTANGLE', fills: [{ color: 'rgba(254, 255, 255, 1)' }] },
    { id: 'button-color', type: 'VARIABLE', name: 'Button State/Button-Color' },
    { id: 'text-color', type: 'VARIABLE', name: 'Button Text' },
    { id: 'dark-icon', type: 'VARIABLE', name: 'Icon-Surface-Dark' },
  ];
  const markup = renderer(nodes, new Map([
    ['button-set', ['button']],
    ['button', ['label', 'icon-instance']],
    ['icon-master', ['icon-vector']],
  ])).html(nodes[0]);

  assert.doesNotMatch(markup, /Icon-Surface-Dark/);
  assert.match(markup, /aria-label="Solid color hex: FEFFFF"/);
  const buttonIndex = markup.indexOf('Button State/Button-Color');
  const textIndex = markup.indexOf('Button Text');
  const lightIndex = markup.indexOf('Solid color hex: FEFFFF');
  const borderIndex = markup.indexOf('Solid color hex: 9747FF');
  assert.ok(buttonIndex < textIndex && textIndex < lightIndex && lightIndex < borderIndex);
});

test('component-set variables follow Figma scope order before instance and root paints', () => {
  const nodes = [
    { id: 'calendar-set', kind: 'COMPONENT_SET', type: 'FRAME', strokes: [{ color: 'rgba(151, 71, 255, 1)' }] },
    {
      id: 'variant',
      type: 'SYMBOL',
      fills: [{ color: 'rgba(255, 255, 255, 1)', colorVariableId: 'background' }],
      strokes: [{ color: 'rgba(202, 195, 198, 1)', colorVariableId: 'border' }],
    },
    { id: 'icon', type: 'VECTOR', fills: [{ color: 'rgba(76, 64, 69, 1)', colorVariableId: 'icon-color' }] },
    { id: 'label', type: 'TEXT', fills: [{ color: 'rgba(70, 59, 64, 1)', colorVariableId: 'text-color' }] },
    { id: 'background', type: 'VARIABLE', name: 'Container-Surface-Primary', variableScopes: ['FRAME_FILL'] },
    { id: 'border', type: 'VARIABLE', name: 'Container-Border-Primary', variableScopes: ['STROKE'] },
    { id: 'icon-color', type: 'VARIABLE', name: 'Container-Icon-Dark', variableScopes: ['SHAPE_FILL'] },
    { id: 'text-color', type: 'VARIABLE', name: 'Container-Title', variableScopes: ['TEXT_FILL'] },
  ];
  const markup = renderer(nodes, new Map([
    ['calendar-set', ['variant']],
    ['variant', ['icon', 'label']],
  ])).html(nodes[0]);

  const textIndex = markup.indexOf('Container-Title');
  const borderIndex = markup.indexOf('Container-Border-Primary');
  const backgroundIndex = markup.indexOf('Container-Surface-Primary');
  const iconIndex = markup.indexOf('Container-Icon-Dark');
  const rootIndex = markup.indexOf('Solid color hex: 9747FF');
  assert.ok(textIndex < borderIndex && borderIndex < backgroundIndex && backgroundIndex < iconIndex && iconIndex < rootIndex);
});

test('ordinary selection colors recursively materialize nested instance styles and suppress Boolean operands', () => {
  const nodes = [
    { id: 'root', type: 'FRAME' },
    { id: 'outer-instance', type: 'INSTANCE', symbolId: 'outer-master' },
    { id: 'outer-master', type: 'SYMBOL' },
    {
      id: 'nested-instance',
      type: 'INSTANCE',
      symbolId: 'nested-master',
      instanceOverrides: [
        { pathKey: 'styled-text', fillStyleRef: { nodeId: 'red-style' } },
      ],
      instanceDerived: [
        { pathKey: 'hidden-separator', vectorPaths: [{ svgPath: 'M0 0H1V1Z' }] },
      ],
    },
    { id: 'nested-master', type: 'SYMBOL' },
    {
      id: 'styled-text',
      type: 'TEXT',
      fills: [{ type: 'SOLID', color: 'rgba(0, 0, 0, 1)' }],
      fillStyleRef: { nodeId: 'primary-style' },
    },
    {
      id: 'style-backed-stroke',
      type: 'FRAME',
      strokeStyleRef: { nodeId: 'separator-style' },
    },
    {
      id: 'hidden-separator',
      type: 'INSTANCE',
      visible: false,
      symbolId: 'separator-master',
    },
    {
      id: 'separator-master',
      type: 'SYMBOL',
      fills: [
        { type: 'SOLID', color: 'rgba(255, 255, 255, 1)', opacity: 0.7 },
        { type: 'SOLID', color: 'rgba(20, 20, 20, 1)', opacity: 0.15 },
      ],
    },
    {
      id: 'boolean-result',
      type: 'BOOLEAN_OPERATION',
      vectorPaths: [{ svgPath: 'M0 0H1V1Z' }],
      fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)', blendMode: 'OVERLAY' }],
    },
    {
      id: 'boolean-operand',
      type: 'VECTOR',
      fills: [{ type: 'SOLID', color: 'rgba(218, 218, 218, 1)' }],
    },
    {
      id: 'image-only',
      type: 'RECTANGLE',
      fills: [{ type: 'IMAGE', imageRef: 'image-1' }],
    },
    {
      id: 'primary-style',
      type: 'STYLE',
      styleType: 'FILL',
      name: 'Label Color/Light/Primary',
      fills: [{ type: 'SOLID', color: 'rgba(0, 0, 0, 1)' }],
    },
    {
      id: 'red-style',
      type: 'STYLE',
      styleType: 'FILL',
      name: 'Default/SystemRed/Light',
      fills: [{ type: 'SOLID', color: 'rgba(255, 59, 48, 1)' }],
    },
    {
      id: 'separator-style',
      type: 'STYLE',
      styleType: 'FILL',
      name: 'Separator Color/Light/With Transparency',
      fills: [{ type: 'SOLID', color: 'rgba(60, 60, 67, 1)', opacity: 0.36 }],
    },
  ];
  const targetRenderer = renderer(nodes, new Map([
    ['root', ['outer-instance']],
    ['outer-master', ['nested-instance']],
    ['nested-master', ['styled-text', 'style-backed-stroke', 'hidden-separator', 'boolean-result', 'image-only']],
    ['boolean-result', ['boolean-operand']],
  ]), {
    styleNameForRef: (styleRef) => nodes.find((node) => node.id === styleRef?.nodeId)?.name || '',
  });

  const entries = targetRenderer.designSelectionColorEntries(nodes[0]);
  assert.deepEqual(entries.filter((entry) => entry.styleId).map((entry) => entry.label), [
    'Default/SystemRed/Light',
    'Separator Color/Light/With Transparency',
  ]);
  assert.ok(entries.some((entry) => entry.color === 'rgba(255, 255, 255, 0.7)'));
  assert.ok(entries.some((entry) => entry.color === 'rgba(20, 20, 20, 0.15)'));
  assert.ok(entries.some((entry) => entry.blendMode === 'OVERLAY'));
  assert.ok(!entries.some((entry) => entry.color.includes('218, 218, 218')));
  assert.ok(!entries.some((entry) => entry.paintType === 'IMAGE'));

  const markup = targetRenderer.html(nodes[0]);
  assert.match(markup, /aria-label="Color Style Default\/SystemRed\/Light"/);
  assert.match(markup, /aria-label="Color Style Separator Color\/Light\/With Transparency"/);
});

test('Lockscreen-sized palettes retain style, opacity, blend, and gradient identities as 30 groups', () => {
  const styleNames = [
    'Label Color/Light/Primary',
    'Label Color/Dark/Primary',
    'System Background/Dark Base/Primary',
    'Separator Color/Light/With Transparency',
    'Label Color / Light / Primary',
    'System Background/Light/Primary',
    'Label Color/Light/Secondary',
    'Label Color/Light/Tertiary',
    'Default/SystemRed/Light',
  ];
  const rawPaints = [
    { type: 'SOLID', color: 'rgba(255, 255, 255, 1)', opacity: 0.35, blendMode: 'SOFT_LIGHT' },
    { type: 'SOLID', color: 'rgba(255, 255, 255, 1)', blendMode: 'OVERLAY' },
    {
      type: 'GRADIENT_LINEAR',
      opacity: 0.35,
      blendMode: 'OVERLAY',
      stops: [
        { position: 0, color: 'rgba(255, 255, 255, 1)' },
        { position: 1, color: 'rgba(255, 255, 255, 0)' },
      ],
    },
    { type: 'SOLID', color: 'rgba(0, 0, 0, 1)' },
    { type: 'SOLID', color: 'rgba(237, 237, 237, 1)', opacity: 0.8 },
    { type: 'SOLID', color: 'rgba(21, 21, 21, 1)', opacity: 0.35 },
    { type: 'SOLID', color: 'rgba(255, 255, 255, 1)', opacity: 0.2, blendMode: 'OVERLAY' },
    {
      type: 'GRADIENT_LINEAR',
      opacity: 0.6,
      blendMode: 'OVERLAY',
      stops: [
        { position: 0, color: 'rgba(255, 255, 255, 1)' },
        { position: 1, color: 'rgba(255, 255, 255, 0)' },
      ],
    },
    { type: 'SOLID', color: 'rgba(255, 255, 255, 1)', opacity: 0.3, blendMode: 'SOFT_LIGHT' },
    { type: 'SOLID', color: 'rgba(0, 0, 0, 1)', opacity: 0.5 },
    { type: 'SOLID', color: 'rgba(245, 245, 254, 1)' },
    { type: 'SOLID', color: 'rgba(255, 255, 255, 1)' },
    { type: 'SOLID', color: 'rgba(255, 255, 255, 1)', opacity: 0.01 },
    { type: 'SOLID', color: 'rgba(151, 71, 255, 1)' },
    { type: 'SOLID', color: 'rgba(245, 245, 245, 1)', opacity: 0.5 },
    { type: 'SOLID', color: 'rgba(20, 20, 20, 1)', opacity: 0.15 },
    { type: 'SOLID', color: 'rgba(242, 242, 247, 1)' },
    { type: 'SOLID', color: 'rgba(245, 245, 245, 1)', opacity: 0.6 },
    { type: 'SOLID', color: 'rgba(245, 245, 245, 1)', opacity: 0.4 },
    { type: 'SOLID', color: 'rgba(251, 251, 253, 1)' },
    { type: 'SOLID', color: 'rgba(255, 255, 255, 1)', opacity: 0.7 },
  ];
  const styleNodes = styleNames.map((name, index) => ({
    id: `style-${index}`,
    type: 'STYLE',
    styleType: 'FILL',
    name,
    fills: [{ type: 'SOLID', color: `rgba(${index}, ${index}, ${index}, 1)` }],
  }));
  const styleConsumers = styleNodes.flatMap((styleNode, index) => (
    Array.from({ length: styleNodes.length - index }, (_, usageIndex) => ({
      id: `style-consumer-${index}-${usageIndex}`,
      type: 'TEXT',
      fills: styleNode.fills,
      fillStyleRef: { nodeId: styleNode.id },
    }))
  ));
  const rawConsumers = rawPaints.map((paint, index) => ({
    id: `raw-${index}`,
    type: 'RECTANGLE',
    fills: [paint],
  }));
  const root = { id: 'lockscreen', type: 'FRAME' };
  const nodes = [root, ...styleNodes, ...styleConsumers, ...rawConsumers];
  const targetRenderer = renderer(nodes, new Map([
    [root.id, [...styleConsumers, ...rawConsumers].map((node) => node.id)],
  ]), {
    styleNameForRef: (styleRef) => nodes.find((node) => node.id === styleRef?.nodeId)?.name || '',
    paintDisplayColor: (paint, fallback) => (
      paint?.color || paint?.stops?.[0]?.color || fallback
    ),
  });

  const entries = targetRenderer.designSelectionColorEntries(root);
  assert.equal(entries.length, 30);
  assert.equal(entries.filter((entry) => entry.styleId).length, 9);
  assert.equal(entries.filter((entry) => !entry.styleId && !entry.variableId).length, 21);

  const markup = targetRenderer.html(root);
  assert.equal((markup.match(/class="design-selection-color-row"/g) || []).length, 30);
  assert.match(markup, /design-selection-colors-summary-more">\+27</);
  assert.match(markup, /aria-label="Color Style Label Color\/Light\/Primary"/);
  assert.match(markup, /aria-label="Linear gradient · 35%"/);
  assert.match(markup, /linear-gradient\(90deg/);
  assert.match(markup, /aria-label="Solid color hex: FFFFFF · 35%"/);
});


test('ordinary mixed colors group equal effective paints and order by consumer count then hex', () => {
  const nodes = ['rgba(255, 180, 180, 1)', 'rgba(180,202,255,1)', 'rgba(175, 240, 208, 1)', 'rgba(180, 202, 255, 1)']
    .map((color, index) => ({ id: String(index), type: 'VECTOR', fills: [{ type: 'SOLID', color }] }));
  const aggregate = { id: 'mixed', __mixedSelection: true, __mixedSelectionEntries: nodes.map((record) => ({ record })) };
  const entries = renderer(nodes).designSelectionColorEntries(aggregate);
  assert.equal(entries.length, 3);
  assert.deepEqual(entries.map((entry) => entry.usageCount), [2, 1, 1]);
  assert.deepEqual(entries[0].usages.map((usage) => usage.nodeId), ['1', '3']);
  assert.deepEqual(entries.slice(1).map((entry) => entry.usages[0].nodeId), ['2', '0']);
});

test('mixed collection retains more than twelve groups, excludes images and hidden/Boolean descendants', () => {
  const nodes = Array.from({ length: 16 }, (_, index) => ({ id: `color-${index}`, fills: [{ color: `rgba(${index}, 30, 40, 1)` }] }));
  nodes.push({ id: 'image', fills: [{ type: 'IMAGE', color: 'rgba(240, 1, 2, 1)' }] },
    { id: 'hidden', visible: false }, { id: 'hidden-child', fills: [{ color: 'rgba(242, 1, 2, 1)' }] },
    { id: 'boolean', type: 'BOOLEAN_OPERATION', fills: [{ color: 'rgba(243, 1, 2, 1)' }] },
    { id: 'operand', fills: [{ color: 'rgba(244, 1, 2, 1)' }] });
  const target = renderer(nodes, new Map([['hidden', ['hidden-child']], ['boolean', ['operand']], ['color-0', ['color-0']]]));
  const aggregate = { id: 'mixed', __mixedSelection: true, __mixedSelectionEntries: nodes.filter((node) => !['hidden-child', 'operand'].includes(node.id)).map((record) => ({ record })) };
  const entries = target.designSelectionColorEntries(aggregate);
  assert.equal(entries.length, 17);
  assert.equal(entries.flatMap((entry) => entry.usages).filter((usage) => ['image', 'hidden-child', 'operand'].includes(usage.nodeId)).length, 0);
});

test('mixed local roots keep local ownership and never borrow an equal-id document subtree', () => {
  const documentNode = { id: 'same', fills: [{ color: 'rgba(10, 20, 30, 1)' }] };
  const localNode = { id: 'local-view:same', fills: [{ color: 'rgba(10, 20, 30, 1)' }] };
  const unrelated = { id: 'unrelated', fills: [{ color: 'rgba(90, 80, 70, 1)' }] };
  const observed = [];
  const entries = renderer([documentNode, unrelated], new Map([['same', ['unrelated']], ['local-view:same', ['unrelated']]])).designSelectionColorEntries({
    id: 'mixed', __mixedSelection: true, __mixedSelectionEntries: [
      { owner: 'local', sourceId: 'same', inspectorNode: localNode },
      { owner: 'document', record: { ...documentNode, id: 'selected-document' } },
    ],
  }, (owner, id) => observed.push({ owner, id }));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].usageCount, 2);
  assert.deepEqual(entries[0].usages.map(({ owner, nodeId }) => ({ owner, nodeId })), [
    { owner: 'local', nodeId: 'same' }, { owner: 'document', nodeId: 'selected-document' },
  ]);
  assert.deepEqual(observed, [
    { owner: 'local', id: 'same' }, { owner: 'document', id: 'selected-document' },
  ]);
});

test('mixed instances preserve override colors and mark source occurrences as virtual edit destinations', () => {
  const master = { id: 'master', type: 'SYMBOL' };
  const child = { id: 'child', type: 'VECTOR', fills: [{ color: 'rgba(10, 20, 30, 1)' }] };
  const instance = { id: 'instance', type: 'INSTANCE', symbolId: 'master', instanceOverrides: [{ path: ['child'], fills: [{ color: 'rgba(40, 50, 60, 1)' }] }] };
  const entries = renderer([master, child, instance], new Map([['master', ['child']]])).designSelectionColorEntries({
    id: 'mixed', __mixedSelection: true, __mixedSelectionEntries: [{ record: instance }],
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].color, 'rgba(40, 50, 60, 1)');
  assert.equal(entries[0].usages[0].virtual, true);
  assert.equal(entries[0].usages[0].sourceNodeId, 'child');
  assert.equal(entries[0].usages[0].originInstanceId, 'instance');
});

test('ordinary mixed paints expose a collapsed three-swatch summary and share fixed-open groups after merging', () => {
  const nodes = Array.from({ length: 4 }, (_, index) => ({ id: String(index), type: 'VECTOR', fills: [{ color: `rgba(${index}, 20, 30, 1)` }] }));
  const aggregate = { id: 'mixed', __mixedSelection: true, __mixedSelectionValues: { fills: { kind: 'mixed' } }, __mixedSelectionEntries: nodes.map((record) => ({ record })) };
  const target = renderer(nodes, new Map(), { designShowsSelectionUtilitySections: () => false });
  const markup = target.html(aggregate);
  assert.match(markup, /data-open="false"/);
  assert.match(markup, /summary-more">\+1</);
  nodes[3].fills = structuredClone(nodes[1].fills);
  const merged = target.html(aggregate);
  assert.doesNotMatch(merged, /summary-more/);
  assert.match(merged, /data-open="true"/);
});


test('deep mixed hierarchies use bounded iterative traversal instead of the JavaScript call stack', () => {
  const nodes = Array.from({ length: 6000 }, (_, index) => ({ id: String(index), type: 'GROUP' }));
  nodes.at(-1).fills = [{ color: 'rgba(1, 2, 3, 1)' }];
  const children = new Map(nodes.slice(0, -1).map((node, index) => [node.id, [String(index + 1)]]));
  children.set(nodes.at(-1).id, ['0']);
  const entries = renderer(nodes, children).designSelectionColorEntries({
    id: 'mixed', __mixedSelection: true, __mixedSelectionEntries: [{ record: nodes[0] }],
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].usages[0].nodeId, '5999');
});
