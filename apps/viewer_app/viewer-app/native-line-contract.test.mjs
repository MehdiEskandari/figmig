import { viewerFactoryPortSource, viewerFunctionSource } from './viewer-function-test-support.mjs';
import { headerHarness, renderHeader } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import postcss from 'postcss';

import { createSelectionController } from '../state/selection-controller.js';
import { MASK_TYPE_OPTIONS, STROKE_ENDPOINT_OPTIONS } from './inspector-options-data.js';
import { layerTreeDisplayOrder, layerTreeSceneOrder } from './layer-tree-order-utils.js';
import { nativeLineGeometryFromEndpoints } from './native-line-geometry-utils.js';
import {
  applyNativeNodeStableDefaults,
  NATIVE_NODE_DEFAULT_COLORS,
} from './native-node-default-utils.js';
import { createParentResolutionUtils } from './parent-resolution-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const cssRules = postcss.parse(viewerCss);
const headerHost = await readFile(new URL('../src/components/organisms/SelectionHeaderHost.tsx', import.meta.url), 'utf8');
const headerPort = name => viewerFactoryPortSource(viewerSource, 'createSelectionHeaderNativeAdapter', name);
const linePorts = { route: () => 'line', primitiveFamily: () => 'line', primitiveTitle: () => 'Line' };
const trigger = { isConnected: true, closest: () => null,
  getBoundingClientRect: () => ({ left: 20, right: 80, top: 100, bottom: 128 }) };
const menuCommands = {
  closeNativeMenus() {},
  menuLayout: (kind, rect) => ({ left: rect.left, top: rect.bottom, width: kind === 'mask-type' ? 232 : 151.34375 }),
};

function cssDeclarations(selector) {
  const matches = [];
  cssRules.walkRules(rule => {
    if (rule.parent.type === 'root' && rule.selectors.includes(selector)) matches.push(rule);
  });
  assert.ok(matches.length, `Missing exact CSS selector ${selector}`);
  const declarations = {};
  for (const rule of matches) rule.walkDecls(declaration => { declarations[declaration.prop] = declaration.value; });
  return declarations;
}
function assertDarkCommandMenu(selector, geometry) {
  const menu = cssDeclarations(selector);
  for (const [property, value] of Object.entries(geometry)) assert.equal(menu[property], value, `${selector} ${property}`);
  assert.equal(menu.background, 'var(--ui-surface, #1e1e1e)');
  let palette;
  cssRules.walkRules(rule => {
    if (!rule.selector.startsWith(':where(') || !rule.selector.endsWith(')')) return;
    if (!rule.selector.slice(7, -1).split(',').map(value => value.trim()).includes(selector)) return;
    assert.equal(palette, undefined, 'A single explicit dark-palette owner must match the menu');
    palette = Object.fromEntries(rule.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value]));
  });
  assert.ok(palette, `Missing inherited dark-palette reset for ${selector}`);
  for (const token of ['--ui-surface', '--ui-text', '--ui-border', '--ui-neutral-channel']) assert.equal(palette[token], 'initial');
  const root = cssDeclarations(':root'), light = cssDeclarations(':root[data-resolved-theme="light"]');
  assert.equal(light['--ui-surface'], '#fff');assert.equal(light['--ui-border'], '#e6e6e6');
  assert.equal(light['--ui-neutral-channel'], '0, 0, 0');
  // Evaluate only these literal var() declarations. The custom-property
  // initial value is guaranteed-invalid, selecting the authored dark fallback;
  // this is a stylesheet contract, not a browser computed-style claim.
  const resolve = (value, inherited) => value.replace(/var\((--[\w-]+),\s*([^()]*)\)/g, (_match, token, fallback) =>
    inherited[token] === undefined || inherited[token] === 'initial' ? fallback : inherited[token]);
  for (const theme of [root, { ...root, ...light }]) {
    const inherited = { ...theme, ...palette };
    assert.equal(resolve(menu.background, inherited), '#1e1e1e');
    assert.equal(resolve('var(--ui-text, #fff)', inherited), '#fff');
    assert.equal(resolve('rgba(var(--ui-neutral-channel, 255, 255, 255), 0.4)', inherited), 'rgba(255, 255, 255, 0.4)');
  }
  assert.equal(palette['--ui-elevation-400'], undefined, 'Dark menus retain the surrounding theme elevation');
  assert.equal(light['--ui-elevation-400'], '0 2px 5px rgba(0, 0, 0, .15), 0 10px 16px rgba(0, 0, 0, .12), 0 0 .5px rgba(0, 0, 0, .12)');
  assert.ok(menu['box-shadow'].startsWith('var(--ui-elevation-400,'));
  return { resolve, inherited: { ...root, ...light, ...palette } };
}

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('mirrored diagonal line-family geometry is start-relative length by zero with signed Figma rotation', () => {
  assert.deepEqual(nativeLineGeometryFromEndpoints(320, 240, 440, 330), {
    x: 320,
    y: 240,
    width: 150,
    height: 0,
    rotation: -36.869898,
    localStartX: 0,
    localStartY: 0,
    localEndX: 150,
    localEndY: 0,
    bounds: { x: 320, y: 240, width: 120, height: 90 },
  });
  assert.deepEqual(nativeLineGeometryFromEndpoints(440, 330, 320, 240), {
    x: 440,
    y: 330,
    width: 150,
    height: 0,
    rotation: 143.130102,
    localStartX: 0,
    localStartY: 0,
    localEndX: 150,
    localEndY: 0,
    bounds: { x: 320, y: 240, width: 120, height: 90 },
  });

  const lineCreation = sourceBetween(
    'function nativeDocumentNodeFromDraft(draft)',
    'function nativeDocumentNodeRecord(options = {})',
  );
  assert.match(lineCreation, /if \(kind === 'line' \|\| kind === 'arrow'\)/);
  assert.match(
    lineCreation,
    /const metrics = nativeLineGeometryFromEndpoints\(segment\.startX, segment\.startY, segment\.endX, segment\.endY\)/,
  );
  assert.match(lineCreation, /x:\s*metrics\.x/);
  assert.match(lineCreation, /y:\s*metrics\.y/);
  assert.match(lineCreation, /width:\s*metrics\.width/);
  assert.match(lineCreation, /height:\s*0/);
  assert.match(lineCreation, /rotation:\s*metrics\.rotation/);
  assert.match(lineCreation, /localLineStartX:\s*metrics\.localStartX/);
  assert.match(lineCreation, /localLineStartY:\s*metrics\.localStartY/);

  const lineRecord = sourceBetween(
    'function nativeDocumentNodeRecord(options = {})',
    'function createNativeDocumentNodeFromDraft(draft, options = {})',
  );
  assert.match(lineRecord, /const allowsZeroHeight = options\.type === 'LINE' && \(options\.kind === 'line' \|\| options\.kind === 'arrow'\)/);
  assert.match(lineRecord, /allowsZeroHeight \? Math\.max\(Number\(options\.height\) \|\| 0, 0\)/);
  assert.match(lineRecord, /const rotation = roundMetric\(Number\(options\.rotation\) \|\| 0\)/);
  assert.match(lineRecord, /\n\s+rotation,/);
});

test('line draft modifiers share one preview and commit geometry path', () => {
  const updateSource = sourceBetween(
    'function updateDraft(event)',
    'function finishDocumentTextDraft(',
  );

  assert.match(updateSource, /nativeLineDraftEndpoints\(anchorX, anchorY, point\.worldX, point\.worldY/);
  assert.match(updateSource, /keepAspect:\s*event\.shiftKey/);
  assert.match(updateSource, /fromCenter:\s*event\.altKey/);
});

test('mirrored line resolves under the containing Cover frame', () => {
  const cover = {
    id: 'cover-frame',
    pageId: 'page:cover',
    type: 'FRAME',
    name: 'Cover',
    x: 100,
    y: 100,
    width: 1600,
    height: 960,
  };
  const resolver = createParentResolutionUtils({
    state: { localObjects: [] },
    nodeById: new Map([[cover.id, cover]]),
    pageNodeIds: new Map([['page:cover', [cover.id]]]),
    normalizedInteractionRect: (rect) => ({
      x: Number(rect.x) || 0,
      y: Number(rect.y) || 0,
      w: Number(rect.width) || 0,
      h: Number(rect.height) || 0,
    }),
    rectContainsRect: (outer, inner) => (
      inner.x >= outer.x
      && inner.y >= outer.y
      && inner.x + inner.width <= outer.x + outer.width
      && inner.y + inner.height <= outer.y + outer.height
    ),
    rectArea: (rect) => rect.width * rect.height,
    worldRectForItem: (item) => item,
    displayRectForNode: (node) => node,
    localObjectLookupForPage: () => new Map(),
    localObjectAcceptsChildren: () => false,
    localObjectEffectivelyVisible: () => true,
    localObjectContainerDepth: () => 0,
    documentNodeAcceptsLocalChildren: (node) => node.type === 'FRAME',
    nodeEffectivelyVisible: (node) => node.visible !== false,
    nodeDepth: () => 1,
  });

  assert.equal(
    resolver.bestDocumentParentIdForRect('page:cover', { x: 320, y: 240, width: 120, height: 90 }),
    cover.id,
  );
});

test('a created line is appended topmost in Cover Layers order', () => {
  const sceneOrder = layerTreeSceneOrder(['Labels', 'Benefits', 'Title', 'Components Frame', 'Figma']);
  sceneOrder.push('Line 1');

  assert.deepEqual(layerTreeDisplayOrder(sceneOrder), [
    'Line 1',
    'Figma',
    'Components Frame',
    'Title',
    'Benefits',
    'Labels',
  ]);

  const creationSource = sourceBetween(
    'function createNativeDocumentNodeFromDraft(draft, options = {})',
    'function nativeVectorPathRecord(',
  );
  assert.match(creationSource, /siblingIds\.push\(nextNode\.id\)/);
  assert.match(creationSource, /childrenById\.set\(parentId, siblingIds\)/);
  assert.match(creationSource, /normalizeSiblingOrder\(parentId\)/);
});

test('created line names are one-based and scoped to the containing frame', () => {
  const namingSource = sourceBetween(
    'function nextDocumentNodeName(',
    'function addNodeToPageIndex(',
  );
  const resolveName = Function(
    'nodes',
    `'use strict'; ${namingSource}; return nextDocumentNodeName;`,
  )([
    { id: 'cover', parentId: 'page:cover', name: 'Cover' },
    { id: 'other-line', parentId: 'other-frame', name: 'Line 7' },
    { id: 'cover-line-1', parentId: 'cover', name: 'Line 1' },
    { id: 'cover-line-2', parentId: 'cover', name: 'Line 2' },
  ]);

  assert.equal(resolveName('Line', 'empty-frame'), 'Line 1');
  assert.equal(resolveName('Line', 'cover'), 'Line 3');

  const lineRecord = sourceBetween(
    'function nativeDocumentNodeRecord(options = {})',
    'function createNativeDocumentNodeFromDraft(draft, options = {})',
  );
  assert.match(
    lineRecord,
    /name:\s*nextDocumentNodeName\(localObjectKindLabel\(options\.kind\), options\.parentId\)/,
  );
});

test('line keeps a black stable fallback with a centered one-pixel stroke and no fill', () => {
  const node = applyNativeNodeStableDefaults({
    fills: [{ type: 'SOLID', color: '#FF0000' }],
    strokes: [{ type: 'SOLID', color: '#00FF00' }],
  }, 'line');

  assert.deepEqual(node.fills, []);
  assert.equal(node.strokes.length, 1);
  assert.equal(node.strokes[0].color, '#000000');
  assert.equal(node.strokeWeight, 1);
  assert.equal(node.strokeAlign, 'CENTER');
  assert.equal(node.strokeCap, 'NONE');
  assert.equal(node.strokeJoin, 'MITER');
  assert.equal(NATIVE_NODE_DEFAULT_COLORS.lineStroke, '#000000');
});

test('line creation promotes out of Auto Layout, adapts ink, and shares the live precision cursor', () => {
  const lineCreation = sourceBetween(
    'function nativeDocumentNodeFromDraft(draft)',
    'function nativeDocumentNodeRecord(options = {})',
  );
  const headerSource = renderHeader({ ports: linePorts });

  assert.match(lineCreation, /nativeLineCreationParentId\(/);
  assert.match(lineCreation, /isAutoLayout:\s*\(node\) => !!autoLayoutInfo\(node\)/);
  assert.match(lineCreation, /nextLine\.strokes = \[localSolidPaint\(nativeLineInkColorForParent\(parentId, page\)\)\]/);
  assert.match(viewerCss, /\.viewport\.is-tool-shape\.is-shape-line\s*\{[^}]*cursor:\s*var\(--figma-cursor-frame\)/s);
  assert.match(headerSource, /data-design-primitive-type="line"/);
  assert.doesNotMatch(headerSource, /title="Select matching layers"/);
  assert.match(headerSource, /title="Use as mask" aria-label="Use as mask" role="checkbox" aria-checked="false"/);
  assert.match(headerSource, /data-design-menu-trigger="boolean-operations"/);
});

test('line Boolean operations use the current menu shell, icons, shortcuts, and commands', async t => {
  const calls = [];
  const h = headerHarness({ ports: linePorts, commands: { ...menuCommands,
    booleanOperation(_node, operation) { calls.push(operation); },
    flatten() { calls.push('FLATTEN'); return true; },
  } });
  t.after(h.disconnect);
  assert.match(headerPort('menuLayout'), /designFlyoutPositionBelow\(rect, 151\.34375, 136, 'right', 4, 0, 8, true\)/);
  assert.match(h.markup(), /aria-haspopup="menu" aria-expanded="false" data-design-menu-trigger="boolean-operations"/);
  assert.equal(h.state().openMenu('boolean-operations', trigger, h.state().version), true);
  assert.equal(h.state().menu.index, -1);
  const menuSource = h.markup();
  assert.match(menuSource, /aria-expanded="true" aria-controls="design-select-menu-boolean-operations"/);
  assert.match(menuSource, /role="menu" aria-label="Boolean operations"/);
  assert.equal((menuSource.match(/role="menuitem"/g) || []).length, 5);
  for (const key of ['U', 'S', 'I', 'E', 'F']) {
    assert.ok(menuSource.includes('aria-keyshortcuts="Alt+Shift+' + key + '"'));
    assert.ok(menuSource.includes('⌥⇧' + key));
  }
  assert.match(menuSource, /M14 7H7v7h3v3h7v-7h-3z/);
  assert.match(menuSource, /M10 15v2h7v-7h-2v4a1 1 0 0 1-1 1z/);
  assert.match(menuSource, /M14 10v4h-4v-4z/);
  assert.match(menuSource, /M7 7h7v2h-4a1 1 0 0 0-1 1v4H7zm3 8v2h7v-7h-2v4a1 1 0 0 1-1 1z/);
  assert.match(menuSource, /M15\.6 17\.01a\.5\.5 0 0 1 0 \.98/);
  assert.match(menuSource, /data-design-action="apply-boolean-operation" data-design-value="UNION"/);
  assert.match(menuSource, /data-design-action="flatten-selection" data-design-value="FLATTEN"/);
  assert.match(headerPort('booleanOperation'), /createBooleanOperationSelection\(operation\)/);
  assert.match(headerPort('flatten'), /flattenNodeSelection\(/);
  assert.match(headerHost, /\['ArrowDown','ArrowUp','Home','End'\]\.includes\(event\.key\)/);
  assert.match(headerHost, /event\.key==='ArrowUp'\?options\.length-1:0/);
  assert.match(headerHost, /event\.key==='Escape'[\s\S]*?closeMenu\(true\)/);
  h.state().roving(4);
  assert.match(h.markup(), /tabindex="0" data-header-menu-row="4"/);
  assert.equal(await h.state().run({ kind: 'flatten' }, h.state().version), true);
  assert.equal(await h.state().run({ kind: 'boolean', operation: 'UNION' }, h.state().version), true);
  assert.deepEqual(calls, ['FLATTEN', 'UNION']);

  const palette = assertDarkCommandMenu('.design-boolean-operations-menu.design-select-menu-popover', {
    'min-width': '151.34375px', padding: '8px 0', 'border-radius': '13px',
  });
  assert.match(viewerCss, /\.design-boolean-operations-menu \.design-select-menu-option[\s\S]*height:\s*24px;[\s\S]*display:\s*block;[\s\S]*padding:\s*0 8px;/);
  assert.match(viewerCss, /\.design-boolean-operations-menu \.design-select-menu-option-content\s*\{[^}]*height:\s*24px;[^}]*padding:\s*4px 8px;[^}]*border-radius:\s*5px;/s);
  const tertiary = cssDeclarations('.design-boolean-operations-menu .design-boolean-operation-icon-tertiary');
  assert.equal(tertiary.fill, 'rgba(var(--ui-neutral-channel, 255, 255, 255), 0.4)');
  assert.equal(palette.resolve(tertiary.fill, palette.inherited), 'rgba(255, 255, 255, 0.4)');
});

test('arrow uses Figma black with a two-pixel inside stroke and an open line-arrow endpoint', () => {
  const node = applyNativeNodeStableDefaults({
    fills: [{ type: 'SOLID', color: '#FF0000' }],
    strokes: [{ type: 'SOLID', color: '#00FF00' }],
  }, 'arrow');

  assert.equal(node.type, 'LINE');
  assert.equal(node.shapeType, 'ARROW');
  assert.deepEqual(node.fills, []);
  assert.equal(node.strokes[0].color, '#000000');
  assert.equal(node.strokeWeight, 2);
  assert.equal(node.strokeAlign, 'INSIDE');
  assert.equal(node.strokeStartCap, 'NONE');
  assert.equal(node.strokeEndCap, 'ARROW_LINES');

  const pathSource = sourceBetween(
    'function nativeLineStrokeVectorPaths(',
    'function nativeLineMetricsFromBox(',
  );
  assert.match(pathSource, /const paths = \[\]/);
  assert.match(pathSource, /const addStrokeSegment = \(/);
  assert.match(pathSource, /const headSides = \[/);
  assert.match(pathSource, /headSides\.forEach\(\(armEnd\) => addStrokeSegment\(point, armEnd\)\)/);
  assert.doesNotMatch(pathSource, /headWidth \* 0\.5/);
});

test('native dashed lines render a centerline stroke with dash caps and separate endpoints', () => {
  const centerlineSource = sourceBetween(
    'function nativeLineCenterlineVectorPaths(',
    'function nativeLineMetricsFromBox(',
  );
  const vectorRendererSource = sourceBetween(
    'function renderVectorSvgNode(',
    'function sceneDocumentWrappedTextLines(',
  );

  assert.match(centerlineSource, /nativeLineMetricsFromBox\(node\)/);
  assert.match(centerlineSource, /M \$\{roundMetric\(metrics\.localStartX\)\}/);
  assert.match(vectorRendererSource, /const nativeLineUsesDashStroke = isFigmaNativeLineNode\(node\)/);
  assert.match(vectorRendererSource, /strokeCap: node\.strokeDashCap \|\| 'NONE'/);
  assert.match(vectorRendererSource, /nativeLineCenterlineVectorPaths\(node\)/);
  assert.match(vectorRendererSource, /strokeVectorPaths\.slice\(1\)/);
  assert.match(vectorRendererSource, /centerlineBundle\.bodyMarkup/);
  assert.match(vectorRendererSource, /endpointBundle\.bodyMarkup/);
});

test('native solid lines render non-uniform width profiles through the shared vector owner', () => {
  const widthProfileSource = sourceBetween(
    'function nativeLineWidthProfileVectorPaths(',
    'function nativeLineMetricsFromBox(',
  );
  const vectorRendererSource = sourceBetween(
    'function renderVectorSvgNode(',
    'function sceneDocumentWrappedTextLines(',
  );

  assert.match(widthProfileSource, /nativeLineWidthProfileOutlinePoints/);
  assert.match(widthProfileSource, /strokeWidthProfileFlipped === true/);
  assert.match(widthProfileSource, /renderableStrokeVectorPaths\(node\)\.slice\(1\)/);
  assert.match(vectorRendererSource, /const nativeLineUsesWidthProfile = isFigmaNativeLineNode\(node\)/);
  assert.match(vectorRendererSource, /nativeLineWidthProfileVectorPaths\(node\) : strokeVectorPaths/);
});

test('native Dynamic lines derive render bounds and painted geometry from one outline', () => {
  const dynamicSource = sourceBetween(
    'function nativeLineDynamicStrokeVectorPaths(',
    'function nativeLineMetricsFromBox(',
  );
  const boundsSource = sourceBetween(
    'function vectorRenderableLocalBounds(',
    'function exitIconCenteredVectorViewBoxBounds(',
  );
  const vectorRendererSource = sourceBetween(
    'function renderVectorSvgNode(',
    'function sceneDocumentWrappedTextLines(',
  );

  assert.match(dynamicSource, /nativeLineDynamicStrokeOutlinePoints/);
  assert.match(dynamicSource, /strokeDynamicFrequency/);
  assert.match(dynamicSource, /strokeDynamicWiggle/);
  assert.match(dynamicSource, /strokeDynamicSmoothen/);
  assert.match(boundsSource, /nativeLineDynamicStrokeVectorPaths\(node\)/);
  assert.match(vectorRendererSource, /const nativeLineUsesDynamicStroke = isFigmaNativeLineNode\(node\)/);
  assert.match(vectorRendererSource, /nativeLineDynamicStrokeVectorPaths\(node\)/);
  assert.match(vectorRendererSource, /stroke-dynamic/);
});

test('native Brush lines share bounded procedural geometry for bounds and painted pixels', () => {
  const brushSource = sourceBetween(
    'function nativeLineBrushStrokeVectorPaths(',
    'function nativeLineMetricsFromBox(',
  );
  const boundsSource = sourceBetween(
    'function vectorRenderableLocalBounds(',
    'function exitIconCenteredVectorViewBoxBounds(',
  );
  const vectorRendererSource = sourceBetween(
    'function renderVectorSvgNode(',
    'function sceneDocumentWrappedTextLines(',
  );

  assert.match(brushSource, /nativeLineBrushStrokeGeometry/);
  assert.match(brushSource, /nativeLineBrushStrokeVectorPathCache\.get\(node\)/);
  assert.match(brushSource, /nativeLineBrushStrokeVectorPathCache\.set\(node/);
  assert.match(brushSource, /strokeBrushDirection/);
  assert.match(brushSource, /strokeWidthProfileFlipped === true/);
  assert.match(brushSource, /geometry\.dots\.forEach/);
  assert.match(boundsSource, /nativeLineBrushStrokeVectorPaths\(node\)/);
  assert.match(vectorRendererSource, /const nativeLineUsesBrushStroke = isFigmaNativeLineNode\(node\)/);
  assert.match(vectorRendererSource, /nativeLineBrushStrokeVectorPaths\(node\)/);
  assert.match(vectorRendererSource, /stroke-brush/);
  assert.match(vectorRendererSource, /const clipRequired = !isFigmaNativeLineNode\(node\) && clipRect/);
});

test('arrow inspector owns the primitive header and exact Figma endpoint list', () => {
  const titleSource = sourceBetween(
    'function primitiveShapeTitle(',
    'function primitiveShapeHasVariantMultiEdit(',
  );
  const routeSource = sourceBetween(
    "if (firstSectionRoute === 'line')",
    "if (firstSectionRoute === 'local-frame')",
  );
  const menuSource = sourceBetween(
    "if (activeMenu.menuId === 'stroke-startpoint' || activeMenu.menuId === 'stroke-endpoint')",
    "if (activeMenu.menuId === 'stroke-advanced')",
  );
  const headerSource = renderHeader({ ports: { ...linePorts, primitiveTitle: () => 'Arrow' } });
  const endpointFocusSource = viewerFunctionSource(viewerSource, 'focusStrokeEndpointMenu');
  const endpointKeyboardSource = sourceBetween(
    "const strokeEndpointMenu = event.target.closest('.design-stroke-endpoint-menu')",
    "const strokeSettingsMenu = event.target.closest('.design-stroke-settings-menu')",
  );
  assert.match(titleSource, /nativeLineInspectorTitle\(node\)/);
  assert.match(routeSource, /designPrimitiveShapeSectionMarkup\(designTarget\)/);
  assert.doesNotMatch(routeSource, /figmaSelectionPanelMarkup/);
  assert.match(headerSource, /data-design-primitive-type="line"[\s\S]*?>Arrow<\/h1>/);
  assert.match(headerSource, /title="Use as mask" aria-label="Use as mask" role="checkbox"/);
  assert.match(headerSource, /data-design-menu-trigger="boolean-operations"/);
  assert.match(menuSource, /width:\s*188\.33/);
  assert.match(menuSource, /className:\s*'design-stroke-endpoint-menu'/);
  assert.match(menuSource, /menuId:\s*activeMenu\.menuId/);
  assert.match(menuSource, /placement:\s*startPoint \? 'active-option-left' : 'active-option-right'/);
  assert.match(menuSource, /offsetX:\s*startPoint \? -8 : 8/);
  assert.match(menuSource, /dividerHeight:\s*15/);
  assert.match(menuSource, /clipToViewportHeight:\s*true/);
  assert.match(menuSource, /clipEdgeInset:\s*12/);
  assert.match(menuSource, /flipAboveOnViewportOverflow:\s*true/);
  assert.match(menuSource, /flipGap:\s*4/);
  assert.match(menuSource, /snapPositionToPixel:\s*true/);
  assert.match(endpointFocusSource, /aria-selected'\) === 'true'/);
  assert.match(endpointFocusSource, /option\.tabIndex = index === nextIndex \? 0 : -1/);
  assert.match(endpointFocusSource, /options\[nextIndex\]\?\.focus/);
  assert.match(endpointKeyboardSource, /\['ArrowDown', 'ArrowUp', 'Home', 'End'\]/);
  assert.match(endpointKeyboardSource, /utils\.clamp\(currentIndex \+ \(event\.key === 'ArrowDown' \? 1 : -1\), 0, options\.length - 1\)/);
  assert.match(endpointKeyboardSource, /options\[currentIndex\]\?\.click/);
  assert.match(endpointKeyboardSource, /window\.requestAnimationFrame\(\(\) => focusCanvasApplicationTarget\(\)\)/);
  assert.match(viewerSource, /strokeEndpointTrigger && \(event\.key === 'ArrowDown' \|\| event\.key === 'ArrowUp'\)[\s\S]*setActiveDesignMenu\(menuId/);
  assert.match(viewerSource, /willOpen && \(menuId === 'stroke-startpoint' \|\| menuId === 'stroke-endpoint'\)[\s\S]*focusStrokeEndpointMenu\(menuId\)/);
  assert.match(viewerSource, /strokeEndpointTriggerId[\s\S]*renderInspectorForDiscreteLiveMutation\(\)[\s\S]*renderDesignFlyouts\(\)[\s\S]*data-design-menu-trigger="\$\{strokeEndpointTriggerId\}"[\s\S]*focus/);
  const palette = assertDarkCommandMenu('.design-stroke-endpoint-menu.design-select-menu-popover', {
    'min-width': '188.33px', padding: '8px 0', 'border-radius': '13px',
    'max-height': '223px', 'overflow-y': 'auto',
  });
  assert.match(viewerCss, /\.design-stroke-endpoint-menu \.design-select-menu-option\.is-active::before\s*\{[\s\S]*?inset:\s*0 8px;[\s\S]*?background:\s*#0c8ce9;/);
  const divider = cssDeclarations('.design-stroke-endpoint-menu .design-select-menu-divider');
  assert.equal(divider.height, '0');assert.equal(divider.margin, '7px 0 0');assert.equal(divider.padding, '7px 0 0');
  assert.equal(divider['border-top'], '1px solid var(--ui-border, #444)');
  assert.equal(palette.resolve(divider['border-top'], palette.inherited), '1px solid #444');
  assert.match(viewerCss, /\.design-section\[data-design-section="stroke"\] \.design-stroke-endpoints-row\s*\{[\s\S]*?height:\s*32px;/);
  assert.deepEqual(STROKE_ENDPOINT_OPTIONS.map((option) => option.divider ? '---' : option.label), [
    'None',
    'Round',
    'Square',
    '---',
    'Line arrow',
    'Triangle arrow',
    'Reversed triangle',
    'Circle arrow',
    'Diamond arrow',
  ]);

  const endpointActionSource = sourceBetween(
    "if (action === 'set-stroke-start-cap' || action === 'set-stroke-end-cap')",
    "if (action === 'set-stroke-join')",
  );
  assert.match(endpointActionSource, /isFigmaNativeLineNode\(nextNode\)/);
  assert.match(endpointActionSource, /const startCap = action === 'set-stroke-start-cap' \? cap : currentStartCap/);
  assert.match(endpointActionSource, /const endCap = action === 'set-stroke-end-cap' \? cap : currentEndCap/);
  assert.doesNotMatch(endpointActionSource, /endpointsLinked/);
  assert.match(endpointActionSource, /normalizedNativeToolGeometryNode\(nextNode\)/);
  assert.match(endpointActionSource, /strokeEndpointCustomized:\s*node\.strokeEndpointCustomized === true/);
  assert.doesNotMatch(endpointActionSource, /nativeLineConvertedToVector:/);
  assert.match(viewerSource, /separateHistoryStep:\s*action === 'set-stroke-start-cap'[\s\S]*action === 'set-stroke-end-cap'[\s\S]*action === 'swap-stroke-endpoints'/);

  const swapActionSource = sourceBetween(
    "if (action === 'swap-stroke-endpoints')",
    "if (action === 'set-stroke-start-cap' || action === 'set-stroke-end-cap')",
  );
  assert.match(swapActionSource, /strokeStartCap:\s*endCap/);
  assert.match(swapActionSource, /strokeEndCap:\s*startCap/);
});

test('masked Line exposes the mask type section and committed picker path', async t => {
  const calls = [];
  const h = headerHarness({
    node: { mask: true }, scope: { maskActive: true },
    ports: { ...linePorts, maskValue: () => 'VECTOR', maskLabel: () => 'Vector', maskOptions: () => MASK_TYPE_OPTIONS },
    commands: { ...menuCommands, maskType: value => calls.push(value) },
  });
  t.after(h.disconnect);
  assert.equal(h.state().openMenu('mask-type', trigger, h.state().version), true);
  assert.equal(h.state().menu.index, 1);
  const maskSectionSource = h.markup();
  const choiceSource = sourceBetween(
    "if (action === 'toggle-mask-selection')",
    "if (action === 'set-layout-mode')",
  );
  const maskSelectionInkSource = sourceBetween(
    'function documentTextMaskSelectionInkMarkup(node, width, height)',
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
  );
  const maskCreationSource = sourceBetween(
    'function createDocumentMaskSelection(ids = selectedDocumentCommandIds())',
    'function toggleDocumentMaskSelection(ids = selectedDocumentCommandIds())',
  );

  assert.deepEqual(MASK_TYPE_OPTIONS.map((option) => option.label), [
    'Alpha (use transparency)',
    'Vector (use shape outlines)',
    'Luminance (use brightness)',
  ]);
  assert.match(maskSectionSource, /data-design-section="mask"/);
  assert.match(maskSectionSource, /role="combobox"/);
  assert.match(maskSectionSource, /data-design-menu-trigger="mask-type"/);
  assert.match(maskSectionSource, /title="Remove mask" aria-label="Remove mask" role="checkbox" aria-checked="true"/);
  assert.match(maskSectionSource, /title="Select matching layers"/);
  assert.doesNotMatch(maskSectionSource, /data-design-menu-trigger="boolean-operations"/);
  assert.match(maskSectionSource, /role="listbox" aria-label="Mask"/);
  assert.match(maskSectionSource, /role="option" aria-selected="true"[^>]*tabindex="0"[^>]*data-design-action="set-mask-type" data-design-value="VECTOR"/);
  assert.match(headerPort('menuLayout'), /activeRowOffset: 8 \+ index \* 24[\s\S]*?width: 232/);
  assert.match(headerPort('maskType'), /setNodeChoice\('set-mask-type', '', value\); focusCanvasApplicationTarget\(\)/);
  assert.match(choiceSource, /maskType:\s*normalizedMaskType\(node\)/);
  assert.match(choiceSource, /action === 'set-mask-type'/);
  h.state().roving(0);
  assert.match(h.markup(), /tabindex="0" data-header-menu-row="0"/);
  assert.equal(await h.state().run({ kind: 'mask-type', value: 'ALPHA' }, h.state().version), true);
  assert.equal(h.state().menu, null);
  assert.deepEqual(calls, ['ALPHA']);
  assert.match(maskSelectionInkSource, /nodeActsAsRenderMask\(node\)/);
  assert.match(maskSelectionInkSource, /sceneTextDecodedGlyphEntries\(node\)/);
  assert.match(maskSelectionInkSource, /fill="var\(--document-selection-color, #0d99ff\)"/);
  assert.match(viewerSource, /documentTextMaskSelectionInkMarkup\(chromeNode, width, height\)/);
  assert.match(maskCreationSource, /const defaultMaskTypeIds = maskPlan\.maskNodeIds\.filter/);
  assert.match(maskCreationSource, /!MASK_TYPE_OPTIONS\.some\(\(option\) => option\.value === explicitMaskType\)/);
  assert.match(maskCreationSource, /pushLocalHistorySnapshot\('set mask type', \{ historyDomain: 'inspector-appearance' \}\)/);
  assert.match(maskCreationSource, /maskType:\s*normalizedMaskType\(maskNode\)/);
  assert.match(viewerCss, /\.design-mask-section-header\s*\{[\s\S]*?height:\s*32px;/);
  assert.match(viewerCss, /\.design-mask-control-row\s*\{[\s\S]*?height:\s*32px;/);
  assert.match(viewerCss, /\.design-mask-type-trigger\s*\{[\s\S]*?height:\s*24px;/);
  assert.match(viewerCss, /\.design-mask-type-menu\.design-select-menu-popover\s*\{[\s\S]*?min-width:\s*232px;[\s\S]*?padding:\s*8px 0;/);
  assert.match(viewerCss, /\.document-text-mask-selection-ink\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?pointer-events:\s*none;/);
});

test('masking partitions multi-edit by parent and isolates only the selections that need a Mask group', () => {
  const maskSource = sourceBetween(
    'function documentMaskSelectionPlan(ids = selectedDocumentCommandIds())',
    'function canSetNodeAsThumbnail(node)',
  );

  assert.match(maskSource, /planDocumentGroupSelection\(\{ nodeById, childrenById, selectedIds: rootIds \}\)/);
  assert.match(maskSource, /planDocumentMaskSelection\(\{/);
  assert.match(maskSource, /pageParentIds/);
  assert.match(maskSource, /displayOrderParentIds/);
  assert.match(maskSource, /partition\.requiresWrapper/);
  assert.match(maskSource, /partition\.sceneMemberIds\.forEach/);
  assert.match(maskSource, /nextSiblingIds\.splice\(partition\.wrapperInsertionIndex, 0, wrapperId\)/);
  assert.match(maskSource, /document\.documentElement\.dataset\.viewerMaskGroupAudit/);
  assert.match(maskSource, /naturalScopeIds: partition\.naturalScopeIds/);
  assert.match(maskSource, /name: 'Mask group'/);
  assert.match(maskSource, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(maskSource, /finalizeDocumentMaskSelection\(maskPlan\.maskNodeIds, maskPlan, wrapperIds\)/);
  assert.match(maskSource, /isMaskGroup: false/);
  assert.match(maskSource, /setDocumentCommandSelection\(orderedMaskIds/);
  assert.match(viewerSource, /function activeMaskNodes\(node\)[\s\S]*for \(let index = cursorIndex - 1; index >= 0; index -= 1\)[\s\S]*nodeStopsMaskScope\(sibling\)/);
  assert.match(viewerSource, /function activeMaskNode\(node\)[\s\S]*activeMaskNodes\(node\)\[0\]/);
});

test('mixed hierarchy mutations persist page roots in Layers display order', () => {
  const persistenceSource = sourceBetween(
    "function documentChildIdsForMixedParent(mutation, parentKey = '')",
    'function applyMixedHierarchyMutationRecords(',
  );

  assert.match(persistenceSource, /const childKeys = mutation\.childKeys\(parentKey\)/);
  assert.match(persistenceSource, /parentKey \? childKeys : childKeys\.slice\(\)\.reverse\(\)/);
  assert.match(persistenceSource, /parsed\?\.owner === 'document'/);
});

test('native line normalization keeps inspector-authored height and diagonal endpoint metrics', () => {
  const metricsSource = sourceBetween('function nativeLineMetricsFromBox(node)', 'function nativeLineInkColorForParent(');
  const normalizationSource = sourceBetween('function normalizedNativeToolGeometryNode(node, options = {})', 'function selectedDocumentDragRootIdsForNode(');
  const resizeSource = sourceBetween('function resizedNodeWithAspectLock(node, property, nextValue)', 'function nodeWithoutLayoutVariableBindings(');
  const inspectorPositionSource = sourceBetween('function designInspectorDisplayRectForPosition(node)', 'function designInspectorRotationValue(node)');

  assert.match(metricsSource, /const height = Math\.max\(Number\(node\.height\) \|\| 0, 0\)/);
  assert.match(metricsSource, /localEndY:\s*height/);
  assert.match(normalizationSource, /isFigmaNativeLineNode\(nextNode\)[\s\S]*?Math\.max\(Number\(nextNode\.height\) \|\| 0, 0\)/);
  assert.match(resizeSource, /height: property === 'height' \? Math\.max\(Number\(nextValue\) \|\| 0, 0\) : node\.height/);
  assert.match(inspectorPositionSource, /const endpoints = nativeLineWorldEndpoints\(node\)/);
  assert.match(inspectorPositionSource, /Math\.min\(endpoints\.start\.x, endpoints\.end\.x\)/);
  assert.match(inspectorPositionSource, /Math\.min\(endpoints\.start\.y, endpoints\.end\.y\)/);
});

test('native line inspector transforms preserve the segment center and bake world-axis flips', () => {
  const rotationSource = sourceBetween('function rotatedNodeRecord(node, rotation)', 'function startNodeRotate(');
  const flipSource = sourceBetween('function flippedNode(node, direction)', 'function flipSelectedNode(');

  assert.match(rotationSource, /isFigmaNativeLineNode\(node\)/);
  assert.match(rotationSource, /rotateNativeLineRecord\(node, nextRotation\)/);
  assert.match(rotationSource, /normalizedNativeToolGeometryNode\(nextLine/);
  assert.match(flipSource, /isFigmaNativeLineNode\(node\)/);
  assert.match(flipSource, /flipNativeLineRecord\(node, direction\)/);
  assert.match(flipSource, /normalizedNativeToolGeometryNode\(nextLine/);
});

test('native line stable templates stay context independent before creation resolves adaptive ink', () => {
  const templateApplication = sourceBetween(
    'function applyImportedNodeSchemaTemplate(',
    'function nativeStarPoints(',
  );

  assert.match(templateApplication, /applyNativeNodeStableDefaults\(node, kind\)/);
  assert.doesNotMatch(templateApplication, /nativeLineInkColorForParent|lineStrokeColor|node\.strokes/);
});

test('created line has no fill, effects, export settings, or reactions', () => {
  const node = applyNativeNodeStableDefaults({
    fills: [{ type: 'SOLID', color: '#FF0000' }],
    effects: [{ type: 'DROP_SHADOW' }],
    exportSettings: [{ format: 'PNG' }],
    reactions: [{ action: 'NAVIGATE' }],
  }, 'line');

  assert.deepEqual(node.fills, []);
  assert.deepEqual(node.effects, []);
  assert.deepEqual(node.exportSettings, []);
  assert.deepEqual(node.reactions, []);
});

test('line creation converges canvas, Layers, and inspector through one selection pipeline', () => {
  const creationSource = sourceBetween(
    'function createNativeDocumentNodeFromDraft(draft, options = {})',
    'function nativeVectorPathRecord(',
  );
  const finalizeSource = sourceBetween(
    'function structuralMutationFinalize(selectedId, options = {})',
    'function wrapNodeSelection(',
  );
  const focusSource = sourceBetween(
    'function focusDocumentSelection(nodeId, options = {})',
    'function selectCurrentPageForInspector(options = {})',
  );

  assert.match(creationSource, /structuralMutationFinalize\(nextNode\.id/);
  assert.match(finalizeSource, /focusDocumentSelection\(selectedId/);
  assert.match(focusSource, /selectionController\.commit\(\{/);
  assert.match(focusSource, /syncSelectionSurfaces\(\{/);

  const state = {
    selectedId: null,
    selectedLayerTreeId: null,
    selectedLayerTreeIds: [],
    layerSelectionAnchorId: null,
    activeLocalObjectId: null,
    activeCommentId: null,
    pendingScrollNodeId: null,
    pendingCenterNodeId: null,
    layerKeyboardNavigationActive: false,
  };
  createSelectionController(state).commit({
    targetKind: 'doc',
    selectedId: 'line:1',
    pendingScrollNodeId: 'line:1',
  });

  assert.equal(state.selectedId, 'line:1');
  assert.equal(state.selectedLayerTreeId, 'line:1');
  assert.deepEqual(state.selectedLayerTreeIds, ['line:1']);
  assert.equal(state.layerSelectionAnchorId, 'line:1');
  assert.equal(state.activeLocalObjectId, null);
});

test('a zero-length Line click restores the previous selection without an inspector jump', () => {
  const draftSource = sourceBetween(
    'function startDraft(event)',
    'function updateDraft(event)',
  );
  const finishSource = sourceBetween(
    'function finishDraft(event)',
    'function cancelDraftInteraction(',
  );

  assert.match(draftSource, /const selectionBeforeDraft = \{/);
  assert.match(draftSource, /selectionBeforeDraft,/);
  assert.match(draftSource, /selectedLayerTreeIds:\s*Array\.isArray\(state\.selectedLayerTreeIds\)/);
  assert.match(finishSource, /!nativeNode && !nextObject && restoreDraftSelection\(draft\)/);
  assert.match(finishSource, /syncSelectionSurfaces\(\{[\s\S]*forceInspector:\s*true/);
});

test('native Line DOM chrome publishes the zero-height Figma size pill', () => {
  assert.match(viewerSource, /const domSelectionChrome = selectedNodeUsesDomSelectionChrome\(chromeNode, page\)/);
  assert.match(viewerSource, /const showSizePill = \([\s\S]*!canvasOwnsSelectionLabels[\s\S]*domSelectionChrome/);
  assert.match(viewerSource, /const sizePillHeight = nativeLinePlacement[\s\S]*?Number\(chromeNode\.height\)/);
  assert.match(viewerSource, /localFrameSizePillMarkup\(sizePillWidth, sizePillHeight, \{[\s\S]*?precise: !!nativeLinePlacement,[\s\S]*?text: selectionSizeText\(selected\),[\s\S]*?\}\)/);
  assert.match(viewerSource, /nativeLinePlacement[\s\S]*?formatLineMeasure\(width\)[\s\S]*?formatLineMeasure\(height\)/);
});
