import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { inspectorFrameRoute } from './inspector-frame-react-adapter.js';
import { readDevModeInspectorPresentation } from './dev-mode-presentation.js';

import {
  devModeCodeText,
  devModeCssDeclarations,
  devModeSelectionColors,
} from './dev-mode-inspector.js';

// Actual canonical Atomic component + React SSR. This bounded ownership test
// exercises scalar projection/routing, not mounted native commands or a browser.
const { outputFiles } = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../src/components/organisms/', import.meta.url)),
    contents: `export { DevModeInspector } from './DevModeInspector';
      export { createElement } from 'react';
      export { renderToStaticMarkup } from 'react-dom/server';`,
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import { createRequire } from 'node:module';const require = createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
const { DevModeInspector, createElement, renderToStaticMarkup } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`,
);
const unexpectedCommand = () => { throw new Error('SSR must not acquire or dispatch native command authority'); };
const actions = Object.freeze({ begin: unexpectedCommand, cancel: unexpectedCommand, run: unexpectedCommand, changeUi: unexpectedCommand });
function renderDevMode(ui, target = node, page = null) {
  const route = inspectorFrameRoute(ui);
  assert.ok(['dev-inspect', 'dev-plugins'].includes(route), 'the actual canonical route must own Dev content');
  const inspector = readDevModeInspectorPresentation(ui, target, page, ui.devTab);
  const snapshot = Object.freeze({
    version: 1,
    context: Object.freeze({ scopeKey: 'fixture:actor', pageId: 'page', selectionKey: target?.id || '',
      available: true, inspectorVisible: true, readyVisible: false }),
    inspector,
    ready: Object.freeze({ visible: false, empty: null, rows: Object.freeze([]) }),
  });
  return { route, inspector, html: renderToStaticMarkup(createElement(DevModeInspector, {
    snapshot, ui, actions, pending: false,
  })) };
}

const node = {
  id: '41:2',
  name: 'Primary Button',
  type: 'FRAME',
  x: 24,
  y: 40,
  width: 160,
  height: 48,
  layoutMode: 'HORIZONTAL',
  itemSpacing: 8,
  paddingTop: 12,
  paddingRight: 16,
  paddingBottom: 12,
  paddingLeft: 16,
  primaryAxisAlignItems: 'CENTER',
  counterAxisAlignItems: 'CENTER',
  cornerRadius: 8,
  fills: [{ type: 'SOLID', color: 'rgba(13, 153, 255, 1)', visible: true }],
  strokes: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 0.2 }, visible: true }],
  strokeWeight: 1,
};

test('Dev Mode CSS declarations expose real layout and paint values', () => {
  const properties = Object.fromEntries(devModeCssDeclarations(node).map((entry) => [entry.property, entry.value]));
  assert.equal(properties.width, '160px');
  assert.equal(properties['flex-direction'], 'row');
  assert.equal(properties.padding, '12px 16px');
  assert.equal(properties.background, '#0D99FF');
  assert.equal(properties.border, '1px solid rgba(255, 255, 255, 0.2)');
  assert.equal(properties['border-radius'], '8px');
});

test('Dev Mode emits copyable CSS and structured JSON from the same declarations', () => {
  const css = devModeCodeText(node, 'css');
  assert.match(css, /^\.primary-button \{/);
  assert.match(css, /display: flex;/);
  assert.match(css, /background: #0D99FF;/);

  const json = JSON.parse(devModeCodeText(node, 'json'));
  assert.equal(json.id, '41:2');
  assert.equal(json.properties.Layout.width, '160px');
  assert.equal(json.properties.Colors.background, '#0D99FF');
});

test('Dev Mode emits native snippets for each documented platform language', () => {
  assert.match(devModeCodeText(node, 'css', 'rem'), /width: 10rem;/);
  assert.match(devModeCodeText(node, 'swiftui', 'pt'), /HStack\(spacing: 8\)/);
  assert.match(devModeCodeText(node, 'uikit', 'pt'), /UIView\(frame: CGRect/);
  assert.match(devModeCodeText(node, 'compose', 'dp'), /\.size\(width = 160\.dp, height = 48\.dp\)/);
  assert.match(devModeCodeText(node, 'xml', 'dp'), /android:layout_width="160dp"/);
});

test('selection colors are deduplicated and preserve effective alpha', () => {
  const colors = devModeSelectionColors({
    fills: [
      { type: 'SOLID', color: '#FF0000' },
      { type: 'SOLID', color: 'rgb(255, 0, 0)' },
    ],
    strokes: [{ type: 'SOLID', color: '#0000FF', opacity: 0.5 }],
  });
  assert.deepEqual(colors.map((color) => color.css), ['#FF0000', 'rgba(0, 0, 255, 0.5)']);
});

test('actual scalar and Atomic React owners expose canonical Inspect and filtered Plugins surfaces', () => {
  const inspect = renderDevMode({ activeToolbarMode: 'handoff', tab: 'prototype', devTab: 'inspect',
    view: 'code', language: 'css', unit: 'px', query: '' });
  assert.equal(inspect.route, 'dev-inspect');
  assert.equal(inspect.inspector.tab, 'inspect');
  assert.ok(Object.isFrozen(inspect.inspector));
  assert.match(inspect.html, /data-dev-react-owner="inspect"/);
  assert.match(inspect.html, /Layer properties/);
  assert.match(inspect.html, /data-dev-copy-code/);
  assert.match(inspect.html, /data-dev-code-view="list"/);
  assert.match(inspect.html, /width: 160px;/);

  const plugins = renderDevMode({ activeToolbarMode: 'handoff', tab: 'prototype', devTab: 'plugins',
    view: 'code', language: 'css', unit: 'px', query: 'lint' });
  assert.equal(plugins.route, 'dev-plugins');
  assert.equal(plugins.inspector.tab, 'plugins');
  assert.deepEqual(plugins.inspector.plugins.map(plugin => plugin.id), ['design-lint']);
  assert.match(plugins.html, /data-dev-react-owner="plugins"/);
  assert.match(plugins.html, /Design Lint/);
  assert.doesNotMatch(plugins.html, /Figmig to Code/);
  assert.match(plugins.html, /data-dev-plugin-search/);
  assert.match(plugins.html, /value="lint"/);
  assert.match(plugins.html, /data-dev-plugin-run="design-lint"/);
  assert.doesNotMatch(plugins.html, /data-dev-copy-code=/);
});

test('canonical Dev tab and UI scalars route actual React without reading retired native UI properties', () => {
  const ui = { activeToolbarMode: 'handoff', tab: 'prototype', devTab: 'plugins',
    view: 'code', language: 'css', unit: 'px', query: 'lint' };
  for (const field of ['devModeInspectorTab', 'devModeCodeView', 'devModeLanguage', 'devModeUnit',
    'devModePluginQuery', 'devModePluginResult']) {
    Object.defineProperty(ui, field, { get() { throw Error(`Retired native UI read: ${field}`); } });
  }
  const plugins = renderDevMode(ui);
  assert.equal(plugins.route, 'dev-plugins');
  assert.match(plugins.html, /data-dev-plugin-search/);
  assert.doesNotMatch(plugins.html, /data-dev-copy-code=/);
  ui.devTab = 'inspect';
  const inspect = renderDevMode(ui);
  assert.equal(inspect.route, 'dev-inspect');
  assert.match(inspect.html, /data-dev-copy-code/);
  assert.doesNotMatch(inspect.html, /data-dev-plugin-search/);
  // Preserve the actual canonical Comments precedence rather than making a
  // local replacement route from mode/devTab alone.
  ui.tab = 'comments';
  assert.equal(inspectorFrameRoute(ui), 'comments');
});
