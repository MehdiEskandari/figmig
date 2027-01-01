import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const start = source.indexOf('function sceneDocumentDirectHardShadowEffects(');
const end = source.indexOf('function sceneDocumentVectorVisualPaintOffset(', start);
assert.ok(start >= 0 && end > start);

const solid = (color = 'rgba(255,255,255,1)') => ({ type: 'SOLID', color, opacity: 1 });
const shadow = (extra = {}) => ({ type: 'DROP_SHADOW', color: 'rgba(0,0,0,0.3)', radius: 0, spread: 0, offset: { x: 0, y: 1 }, ...extra });
const key = (extra = {}) => ({
  id: 'key', type: 'SYMBOL', width: 32, height: 42, x: 80, y: 20,
  cornerRadius: 4.6, cornerSmoothing: 0.6, fills: [solid()], effects: [shadow()],
  vectorPaths: [{ svgPath: 'M0 7 C0 0 4 0 7 0 L25 0 C32 0 32 4 32 7 L32 35 C32 42 28 42 25 42 L7 42 C0 42 0 38 0 35 Z', windingRule: 'NONZERO' }],
  ...extra,
});

function harness() {
  const filterCalls = [], shapeCalls = [];
  const paints = values => (values || []).filter(p => p && p.visible !== false);
  const c = {
    state: { pageId: 'page' },
    normalizedPaintBlendMode: value => value?.blendMode && value.blendMode !== 'PASS_THROUGH' ? value.blendMode : 'NORMAL',
    visibleRenderablePaints: paints, paintStackRenderLayers: paints,
    rgbaParts: value => ({ a: Number(value.match(/,\s*([\d.]+)\)$/)?.[1] ?? 0) }),
    utils: { clampUnitOpacity: (value, fallback) => value == null ? fallback : Math.max(0, Math.min(1, Number(value))) },
    vectorPathOwnsPaintOverride: path => !!path?.paintOverride,
    hasAuthoredStrokePathGeometry: node => !!node.authoredStroke,
    sceneDocumentRenderVisibleRect: node => ({ x: node.x, y: node.y, width: node.width, height: node.height }),
    sceneDocumentNodeLocalWidth: node => node.width, sceneDocumentNodeLocalHeight: node => node.height,
    sceneDocumentNodeRenderOrigin: node => ({ x: node.x, y: node.y }),
    sceneOffsetX: value => value, sceneOffsetY: value => value,
    gpuPaintedShapeKind: node => node.shapeKind || 'rect',
    figmaCornerRadiiValues: node => node.cornerRadius,
    sceneDocumentLocalClipRect: node => node.clipRect || null,
    isFigmaNativeLineNode: () => false,
    hasVectorData: node => !!node.vectorPaths?.some(p => p?.svgPath),
    nodeHasExplicitCornerGeometry: () => true,
    authoredVectorPathMatchesCurrentBox: node => !node.stalePath,
    sanitizeSvgId: value => value.replace(/[^a-zA-Z0-9_-]/g, '_'),
    sceneDocumentAncestorClipShape: node => node.ancestorClip || null,
    sceneDocumentOwnRoundedClipShape: node => node.ownClip || null,
    nodeHasVisibleBackdropSurface: () => false,
    renderPaintedPaths: (node, paths, fills) => ({ defsMarkup: '', bodyMarkup: paths.filter(p => p?.svgPath).map(p => `<path d="${p.svgPath}" fill="${fills[0].color}" fill-rule="nonzero"></path>`).join('') }),
    fallbackVectorColor: () => 'rgba(0,0,0,1)',
    isMediaAssetPaint: () => false,
    buildPaintStyle: (node, paint) => ({ fillValue: paint.color, attrs: '', defsMarkup: '' }),
    sceneDocumentShapeMarkupForNodeAt: (node, kind, x, y, width, height, radius, attrs) => {
      shapeCalls.push({ node, kind, x, y, width, height, radius });
      return `<path d="generated-${kind}-${width}-${height}-${node.cornerSmoothing}"${attrs}></path>`;
    },
    visibleSolidPaint: () => null,
    paintedBoxRenderableLocalBounds: node => ({ x: 0, y: 0, width: node.width + 5, height: node.height + 5 }),
    visibleShadowEffects: node => (node.effects || []).filter(e => e.visible !== false),
    sceneDocumentFilterMarkup: node => { filterCalls.push(node); return { defsMarkup: '<filter id="fallback"></filter>', filterAttr: ' filter="url(#fallback)"' }; },
    sceneDocumentClipPathMarkup: id => `<clipPath id="${id}"><path d="clip"></path></clipPath>`,
    sceneDocumentNodeUsesDecodedLocalSize: () => false,
    sceneDocumentNodeRotationCenter: node => ({ x: node.x, y: node.y }),
    sceneDocumentNodeBlendStyleAttr: () => '',
    sceneDocumentNodeHasFlip: node => !!node.flip,
    sceneDocumentNodeFlipTransformAttr: () => 'matrix(-1 0 0 1 32 0)',
    svgFillRule: rule => rule === 'EVENODD' ? 'evenodd' : 'nonzero',
    escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;'),
    roundMetric: value => Math.round(value * 100) / 100,
  };
  vm.createContext(c); vm.runInContext(source.slice(start, end), c);
  return { c, filterCalls, shapeCalls };
}

test('opaque key shadows reuse the decoded smoothed path, with the fill above the shadow', () => {
  const { c, filterCalls } = harness();
  const node = key({ opacity: 0.5 });
  const markup = c.renderPaintedBoxSvgNode(node, {});
  assert.equal(filterCalls.length, 0);
  assert.doesNotMatch(markup, /<filter| filter=/);
  assert.equal(markup.split(node.vectorPaths[0].svgPath).length - 1, 2);
  assert.match(markup, /opacity="0.5"/);
  assert.match(markup, /translate\(0 1\)/);
  assert.ok(markup.indexOf('fill="rgba(0,0,0,0.3)"') < markup.indexOf('fill="rgba(255,255,255,1)"'));
});

test('offsets move the clipped and flipped source, preserving the SourceAlpha filter order', () => {
  const { c } = harness();
  const markup = c.renderPaintedBoxSvgNode(key({
    effects: [shadow({ offset: { x: -2.5, y: 1.25 } })],
    clipRect: { x: 1, y: 0, width: 25, height: 40 }, ancestorClip: {}, ownClip: {}, flip: true,
  }), {});
  assert.match(markup, /translate\(-2.5 1.25\)"\><g transform="matrix\(-1 0 0 1 32 0\)"><g clip-path="url\(#scene-doc-page-key-ancestor-clip\)"><g clip-path="url\(#scene-doc-page-key-clip\)"><g clip-path="url\(#scene-doc-page-key-own-rounded-clip\)"><path/);
});

test('multiple hard shadows keep the first authored effect on top without mutating the effects', () => {
  const { c } = harness();
  const a = shadow({ color: 'rgba(255,0,0,0.5)' }), b = shadow({ color: 'rgba(0,0,255,0.5)' });
  const node = key({ effects: [a, b] });
  const markup = c.renderPaintedBoxSvgNode(node, {});
  assert.ok(markup.indexOf(b.color) < markup.indexOf(a.color));
  assert.equal(node.effects[0], a);
});

test('generated geometry and edited dimensions own both the fill and its hard shadow', () => {
  const { c, shapeCalls } = harness();
  for (const shapeKind of ['rect', 'ellipse']) {
    const markup = c.renderPaintedBoxSvgNode(key({ shapeKind, stalePath: true, width: 70 }), {});
    assert.equal(markup.split(`generated-${shapeKind}-70-42-0.6`).length - 1, 2);
    assert.equal(shapeCalls.at(-1).x, 0);
  }
});

test('a blank vector entry does not replace the one visible authored path', () => {
  const { c } = harness(); const node = key(); node.vectorPaths.unshift({});
  assert.match(c.renderPaintedBoxSvgNode(node, {}), /d="M0 7/);
});

test('non-opaque or composite sources retain their SVG filter', () => {
  const { c } = harness();
  const cases = [
    { fills: [] }, { fills: [solid('rgba(255,255,255,0.5)')] },
    { fills: [{ ...solid(), opacity: 0.5 }] }, { fills: [solid(), solid()] },
    { fills: [{ type: 'IMAGE', color: 'rgba(255,255,255,1)' }] },
    { fills: [{ ...solid(), blendMode: 'MULTIPLY' }] }, { blendMode: 'MULTIPLY' },
    { strokes: [solid()] }, { authoredStroke: true },
    { vectorPaths: [{ svgPath: 'M0 0Z', paintOverride: true }] },
    { vectorPaths: [{ svgPath: 'M0 0Z' }, { svgPath: 'M1 1Z' }] },
  ];
  for (const patch of cases) assert.equal(c.sceneDocumentDirectHardShadowEffects(key(patch)).length, 0, JSON.stringify(patch));
  assert.equal(c.sceneDocumentDirectHardShadowEffects(key(), { suppressFillPaints: true }).length, 0);
  assert.equal(c.sceneDocumentDirectHardShadowEffects(key({ strokes: [solid()], authoredStroke: true }), { suppressStrokePaints: true }).length, 1);
});

test('blur, spread, inner and backdrop effects retain filters, including a live change after a hard shadow', () => {
  const { c, filterCalls } = harness(); const node = key();
  c.renderPaintedBoxSvgNode(node, {});
  node.effects[0].radius = 4;
  assert.match(c.renderPaintedBoxSvgNode(node, {}), /filter="url\(#fallback\)"/);
  assert.equal(filterCalls.length, 1);
  for (const extra of [{ radius: 0.02 }, { spread: -2 }, { type: 'INNER_SHADOW' }, { type: 'BACKGROUND_BLUR' }, { type: 'LAYER_BLUR' }, { type: 'GLASS' }, { blendMode: 'MULTIPLY' }, { radius: Infinity }, { offset: { x: NaN, y: 0 } }]) {
    assert.equal(c.sceneDocumentDirectHardShadowEffects(key({ effects: [shadow(extra)] })).length, 0, JSON.stringify(extra));
  }
  assert.equal(c.sceneDocumentDirectHardShadowEffects(key({ effects: [shadow(), shadow({ type: 'LAYER_BLUR', radius: 10, visible: false })] })).length, 1);
});
