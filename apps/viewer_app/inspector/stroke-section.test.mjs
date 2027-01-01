import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createDesignPencilStrokePreferences } from '../viewer-app/design-pencil-stroke-preferences.js';
import { createStrokeSectionRenderer } from './stroke-section.js';

const viewerCss = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const strokeSource = fs.readFileSync(new URL('./stroke-section.js', import.meta.url), 'utf8');

function renderer(overrides = {}) {
  return createStrokeSectionRenderer({
    state: {},
    utils: { formatMetric: (value) => String(value) },
    escapeHtml: (value) => String(value),
    figmaIconMarkup: (name) => `<i>${name}</i>`,
    designSectionMarkup: (_id, _title, _subtitle, body) => body,
    designControlDataAttrs: ({ property, min }) => `data-design-property="${property}" data-design-min="${min}"`,
    designMenuIsOpen: () => false,
    designFlyoutPosition: () => ({ left: 100, top: 120 }),
    strokeSettingsPopoverPosition: () => ({ left: 100, top: 120 }),
    getFillSectionRenderer: () => ({
      designFillRowMarkup: (_paint, _index, _collection, options) => `<span data-paint-mixed="${options?.node?.__mixedSelection === true}"></span>`,
      designAddOnlyHeaderActionMarkup: () => '',
      designFillHeaderActionsMarkup: () => '',
    }),
    strokeSideWeights: () => ({}),
    STROKE_ALIGN_OPTIONS: [],
    STROKE_ENDPOINT_OPTIONS: [
      { value: 'NONE', label: 'None', icon: 'strokeEndpointNone' },
      { value: 'ROUND', label: 'Round', icon: 'strokeEndpointRound' },
      { value: 'ARROW_LINES', label: 'Line arrow', icon: 'strokeEndpointArrowLines' },
    ],
    STROKE_JOIN_OPTIONS: [],
    STROKE_SIDE_OPTIONS: [],
    ...overrides,
  });
}

function strokeWeightField(markup) {
  return markup.match(/<label class="design-field design-field--stroke-weight"[\s\S]*?<\/label>/)?.[0] || '';
}

function strokeNode(overrides = {}) {
  return {
    id: 'stroke',
    strokes: [{ type: 'SOLID', color: '#9747ff', opacity: 1 }],
    strokeWeight: 1,
    ...overrides,
  };
}

test('single-selection stroke weight scrubs from its icon and keeps its typed editor text-owned', () => {
  const field = strokeWeightField(renderer().designStrokeSectionMarkup(strokeNode()));

  assert.match(field, /design-input--stroke-weight"/);
  assert.doesNotMatch(field, /design-input--stroke-weight is-scrubbable/);
  assert.match(field, /design-stroke-control-icon is-scrubbable/);
  assert.match(field, /<strong>1<\/strong>/);
  assert.match(field, /class="design-inline-editor"[^>]*value="1"/);
});

test('ordinary closed nodes keep Figma Position and Weight labels above Stroke controls', () => {
  const markup = renderer().designStrokeSectionMarkup(strokeNode({
    type: 'FRAME',
    strokeAlign: 'INSIDE',
    dashPattern: [10, 5],
  }));

  assert.match(markup, /design-stroke-labeled-control"><span class="design-stroke-control-label">Position<\/span>[\s\S]*aria-label="Stroke align: Inside"/);
  assert.match(markup, /design-stroke-labeled-control"><span class="design-stroke-control-label">Weight<\/span>[\s\S]*aria-label="Stroke weight"/);
  assert.doesNotMatch(markup, /design-stroke-controls-row--connector/);
});

test('Stroke mirrors Figma first-paint color and populated header action label', () => {
  let headerArgs = null;
  const render = renderer({
    getFillSectionRenderer: () => ({
      designFillRowMarkup: () => '',
      designFillHeaderActionsMarkup: (...args) => {
        headerArgs = args;
        return '';
      },
    }),
  });

  render.designStrokeSectionMarkup(strokeNode());

  assert.deepEqual(headerArgs, ['strokes', 'stroke', { addLabel: 'stroke fill' }]);
  assert.match(viewerSource, /color: collection === 'strokes' \? 'rgba\(0,0,0,1\)'/);
  assert.match(viewerSource, /addingFirstStroke = collection === 'strokes' && paints\.length === 0/);
  assert.match(viewerSource, /addingFirstStroke \? \{ strokeWeight: Math\.max\(Number\(node\.strokeWeight\) \|\| 0, 1\) \}/);
});

test('mixed shared stroke weight keeps typed editing but disables live scrubbing', () => {
  const node = strokeNode({
    id: '__mixed__',
    __mixedSelection: true,
    __mixedSelectionEntries: [
      { inspectorNode: { strokeWeight: 1 } },
      { node: { strokeWeight: 1.0005 } },
    ],
  });
  const markup = renderer().designStrokeSectionMarkup(node);
  const field = strokeWeightField(markup);

  assert.doesNotMatch(field, /is-scrubbable/);
  assert.match(field, /<strong>1<\/strong>/);
  assert.match(field, /class="design-inline-editor"[^>]*value="1"/);
  assert.match(markup, /data-paint-mixed="true"/, 'stroke paint rows receive the aggregate owner');
});

test('mixed stroke weights expose a Mixed typed field without a primary-only value', () => {
  const node = strokeNode({
    id: '__mixed__',
    __mixedSelection: true,
    __mixedSelectionEntries: [
      { inspectorNode: { strokeWeight: 1 } },
      { record: { strokeWeight: 3 } },
    ],
  });
  const field = strokeWeightField(renderer().designStrokeSectionMarkup(node));

  assert.doesNotMatch(field, /is-scrubbable/);
  assert.match(field, /<strong>Mixed<\/strong>/);
  assert.match(field, /value="" placeholder="Mixed"/);
});

test('separate start and end point controls are limited to open paths and omitted for mixed frames', () => {
  const render = renderer();
  const line = render.designStrokeSectionMarkup(strokeNode({ type: 'LINE' }));
  const arrow = render.designStrokeSectionMarkup(strokeNode({ type: 'LINE', strokeStartCap: 'NONE', strokeEndCap: 'ARROW_LINES' }));
  const frame = render.designStrokeSectionMarkup(strokeNode({ type: 'FRAME' }));
  const mixed = render.designStrokeSectionMarkup(strokeNode({
    type: 'FRAME',
    __mixedSelection: true,
    __mixedSelectionEntries: [{ inspectorNode: { strokeWeight: 1 } }, { inspectorNode: { strokeWeight: 1 } }],
  }));

  assert.match(line, /aria-label="Start point: None"[^>]*data-design-menu-trigger="stroke-startpoint"/);
  assert.match(line, /aria-label="End point: None"[^>]*data-design-menu-trigger="stroke-endpoint"/);
  assert.match(line, /width="200" height="24" fill="none" viewBox="0 0 200 24"/);
  assert.doesNotMatch(line, /aria-label="Swap start and end points"/);
  assert.match(arrow, /aria-label="Swap start and end points"[^>]*data-design-action="swap-stroke-endpoints"/);
  assert.doesNotMatch(line, /aria-label="Individual strokes"/);
  assert.doesNotMatch(arrow, /aria-label="Individual strokes"/);
  assert.match(frame, /aria-label="Individual strokes"/);
  assert.doesNotMatch(frame, /aria-label="(?:Start|End) point:/);
  assert.doesNotMatch(mixed, /aria-label="(?:Start|End) point:/);
});

test('Connector exposes endpoint controls while keeping Figma disabled Stroke align semantics', () => {
  const markup = renderer().designStrokeSectionMarkup(strokeNode({
    type: 'CONNECTOR',
    strokeStartCap: 'ROUND',
    strokeEndCap: 'ARROW_LINES',
    strokeAlign: 'CENTER',
  }));

  assert.match(markup, /role="combobox" data-design-menu-trigger="stroke-align"[^>]*aria-disabled="true"/);
  assert.match(markup, /design-stroke-control-label">Position</);
  assert.match(markup, /design-stroke-control-label">Weight</);
  assert.match(markup, /design-stroke-control-label">Start point</);
  assert.match(markup, /design-stroke-control-label">End point</);
  assert.match(markup, /aria-label="Start point: Round"[^>]*data-design-menu-trigger="stroke-startpoint"/);
  assert.match(markup, /aria-label="End point: Line arrow"[^>]*data-design-menu-trigger="stroke-endpoint"/);
  assert.match(markup, /aria-label="Swap start and end points"/);
  assert.doesNotMatch(markup, /aria-label="Individual strokes:/);
  assert.match(viewerCss, /\.design-stroke-select\[aria-disabled="true"\]\s*\{[^}]*color:\s*rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.4\);[^}]*cursor:\s*default;/s);
  assert.match(viewerSource, /menuTrigger\.getAttribute\('aria-disabled'\) === 'true'/);
  assert.match(viewerCss, /\.design-stroke-endpoints-row--connector\s*\{[^}]*height:\s*50px;[^}]*align-items:\s*flex-end;/s);
});

test('an active multi-point Pen draft exposes Figma single End point control', () => {
  const render = renderer({
    state: {
      draftObject: {
        tool: 'pen',
        localObjectId: 'pen-local',
        points: [{ x: 0, y: 0 }, { x: 24, y: 0 }],
      },
    },
  });
  const markup = render.designStrokeSectionMarkup(strokeNode({
    sourceLocalObjectId: 'pen-local',
    kind: 'pen',
    strokeCap: 'NONE',
    strokeStartCap: 'NONE',
    strokeEndCap: 'NONE',
  }));

  assert.match(markup, /design-stroke-active-endpoint-row/);
  assert.match(markup, /aria-label="End point"[^>]*role="combobox"[^>]*data-design-menu-trigger="stroke-endpoint"/);
  assert.doesNotMatch(markup, /aria-label="Start point:/);
  assert.doesNotMatch(markup, /aria-label="Individual strokes:/);
  assert.match(viewerCss, /\.design-stroke-active-endpoint-row\s*\{[^}]*width:\s*144px/s);
});

test('Stroke uses Figma measured row height, control widths, and gaps', () => {
  assert.match(viewerCss, /data-design-section="stroke"\] \.design-stroke-controls-row\s*\{[^}]*height:\s*50px;[^}]*display:\s*flex;/s);
  assert.match(viewerCss, /data-design-section="stroke"\] \.design-stroke-select\s*\{[^}]*width:\s*76px;[^}]*height:\s*24px;/s);
  assert.match(viewerCss, /data-design-section="stroke"\] \.design-field--stroke-weight\s*\{[^}]*width:\s*72px;[^}]*margin-left:\s*8px;/s);
  assert.match(viewerCss, /design-stroke-icon-button \+ \.design-stroke-icon-button\s*\{[^}]*margin-left:\s*4px;/s);
  assert.match(viewerCss, /\.design-stroke-endpoints-row\s*\{[^}]*grid-template-columns:\s*76px 72px 24px;[^}]*gap:\s*8px;/s);
  assert.match(viewerSource, /className: 'design-stroke-align-menu'[\s\S]*?placement: 'active-option-left'[\s\S]*?rowHeight: 24[\s\S]*?verticalPadding: 16[\s\S]*?offsetX: -8/);
  assert.match(viewerCss, /\.design-stroke-align-menu\.design-select-menu-popover\s*\{[^}]*min-width:\s*105px;[^}]*padding:\s*8px 0;[^}]*border-radius:\s*13px;[^}]*background:\s*var\(--ui-surface, #1e1e1e\);/s);
  assert.match(viewerCss, /\.design-stroke-align-menu \.design-select-menu-option:not\(\.has-icon\)\s*\{[^}]*grid-template-columns:\s*16px minmax\(0, 1fr\);[^}]*gap:\s*4px;[^}]*padding:\s*0 32px 0 12px;/s);
});

test('Individual strokes uses Figma compact presets and exposes custom side fields', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1510, innerHeight: 808 };
  try {
    const allMenu = renderer({
      strokeSideWeights: () => ({ top: 1, right: 1, bottom: 1, left: 1, usesIndividual: false }),
    }).designStrokeIndividualPopoverMarkup(strokeNode(), { left: 1478, right: 1502, top: 571, bottom: 595 });
    const customRenderer = renderer({
      strokeSideWeights: () => ({ top: 1, right: 1, bottom: 1, left: 1, usesIndividual: true }),
    });
    const customMenu = customRenderer.designStrokeIndividualPopoverMarkup(strokeNode({ strokeSideMode: 'CUSTOM' }), { left: 1478, right: 1502, top: 445, bottom: 469 });
    const customSection = customRenderer.designStrokeSectionMarkup(strokeNode({ type: 'FRAME', strokeSideMode: 'CUSTOM' }));

    assert.match(allMenu, /left:1385px;top:481px/);
    assert.equal((allMenu.match(/role="menuitemradio"/g) || []).length, 6);
    assert.match(allMenu, /aria-checked="true"[^>]*data-design-value="ALL"/);
    assert.match(customMenu, /left:1385px;top:468px/);
    assert.match(customMenu, /aria-checked="true"[^>]*data-design-value="CUSTOM"/);
    assert.equal((customSection.match(/design-field--stroke-side-weight/g) || []).length, 4);
    assert.match(customSection, /data-design-property="strokeLeftWeight"/);
    assert.match(customSection, /data-design-property="strokeBottomWeight"/);
  } finally {
    globalThis.window = previousWindow;
  }
  assert.match(viewerCss, /\.design-stroke-individual-menu\s*\{[^}]*width:\s*116\.890625px;[^}]*height:\s*159px;/s);
  assert.match(viewerSource, /action === 'set-stroke-sides'/);
});

test('Individual strokes exposes a menu trigger and restores it after Escape', () => {
  const markup = renderer().designStrokeSectionMarkup(strokeNode({
    type: 'FRAME',
    strokeAlign: 'INSIDE',
  }));

  assert.match(
    markup,
    /aria-label="Individual strokes"[^>]*data-design-menu-trigger="stroke-individual"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"/,
  );
  assert.doesNotMatch(markup, /aria-label="Individual strokes:/);
  assert.match(
    viewerSource,
    /activeMenuId === 'stroke-advanced' \|\| activeMenuId === 'stroke-individual'[\s\S]*setActiveDesignMenu\(null\)/,
  );
  assert.match(
    viewerSource,
    /previousMenuId === 'stroke-advanced' \|\| previousMenuId === 'stroke-individual'[\s\S]*focusDesignMenuTrigger\(previousMenuId\)/,
  );
});

test('Stroke variable picker uses Figma scope compatibility and inspector-side placement', () => {
  assert.match(viewerSource, /activeEditor\.collection === 'strokes'\) return new Set\(\['ALL_SCOPES', 'STROKE'\]\)/);
  assert.match(viewerSource, /activeEditor\.collection === 'strokes' && !scopes\.length[\s\S]*entry\?\.value\?\.type[\s\S]*=== 'ALIAS'/);
  assert.doesNotMatch(viewerSource, /variableResolvedType\(variable\) !== 'COLOR' \|\| variable\.isPublishable === false/);
  assert.match(viewerSource, /collection\.id !== 'unassigned' && collection\.isSoftDeleted !== true/);
  assert.match(viewerSource, /variableResolvedType\(variable\) !== 'COLOR' \|\| variable\.isSoftDeleted === true/);
  assert.match(viewerSource, /positionOverride: inspectorSideColorPickerPopoverPosition\(`\$\{collection\}-0`, 240, 427\)/);
});

test('advanced Stroke settings mirrors Figma Basic, Dynamic, and Brush surfaces', () => {
  const render = renderer();
  const basic = render.designStrokeAdvancedPopoverMarkup(strokeNode({
    type: 'LINE',
    strokeJoin: 'MITER',
    strokeStartCap: 'NONE',
    strokeEndCap: 'NONE',
  }), {});
  const dynamic = render.designStrokeAdvancedPopoverMarkup(strokeNode({ type: 'LINE', strokeType: 'DYNAMIC' }), {});
  const frameDynamic = render.designStrokeAdvancedPopoverMarkup(strokeNode({ type: 'FRAME', strokeType: 'DYNAMIC' }), {});
  const brush = render.designStrokeAdvancedPopoverMarkup(strokeNode({ type: 'LINE', strokeType: 'BRUSH' }), {});
  const scatterBrush = render.designStrokeAdvancedPopoverMarkup(strokeNode({ type: 'LINE', strokeType: 'BRUSH', strokeBrush: 'Witch house' }), {});
  const closedShape = render.designStrokeAdvancedPopoverMarkup(strokeNode({ type: 'RECTANGLE' }), {});

  assert.match(basic, /role="dialog" aria-label="Stroke settings"/);
  assert.match(basic, /role="dialog" aria-label="Stroke settings" tabindex="-1"/);
  assert.match(basic, /<h2>Stroke settings<\/h2>/);
  assert.match(basic, /role="radiogroup" aria-label="Stroke Type"/);
  assert.match(basic, /role="combobox" aria-label="Style"/);
  assert.match(basic, /role="combobox" aria-label="Width profile"/);
  assert.match(basic, /role="combobox" aria-label="Start point"/);
  assert.match(basic, /design-stroke-settings-row design-stroke-settings-row--endpoints"><span>End points<\/span>/);
  assert.doesNotMatch(basic, /design-stroke-settings-subheading/);
  assert.match(basic, /role="combobox" aria-label="End point"/);
  assert.match(basic, /role="radiogroup" aria-label="Join"(?![^>]*aria-disabled)/);
  assert.doesNotMatch(basic, /role="radio" aria-label="Miter"[^>]*disabled aria-disabled="true"/);
  assert.match(basic, /role="radio" aria-label="Miter" aria-checked="true"/);
  assert.match(basic, /aria-label="Miter angle"/);
  assert.equal((basic.match(/role="separator"/g) || []).length, 2);
  assert.match(dynamic, /role="combobox" aria-label="Start point"/);
  assert.match(dynamic, /role="combobox" aria-label="End point"/);
  assert.doesNotMatch(frameDynamic, /role="combobox" aria-label="(?:Start|End) point"/);
  assert.match(frameDynamic, /design-stroke-settings-popover--dynamic/);
  assert.match(closedShape, /role="radiogroup" aria-label="Join"(?![^>]*aria-disabled)/);
  assert.match(closedShape, /aria-label="Miter angle"/);
  assert.doesNotMatch(closedShape, /End points/);
  assert.match(strokeSource, /192 \+ basicEndpointExtraHeight \+ basicJoinExtraHeight \+ basicStyleExtraHeight/);
  assert.match(strokeSource, /basicEndpointExtraHeight = endpointControlsAvailable \? 66 : 0/);
  assert.match(strokeSource, /basicStyleExtraHeight = style === 'DASHED' \? 96 : style === 'CUSTOM' \? 64 : 0/);
  assert.match(viewerSource, /strokeStyleMode === 'DASHED'[\s\S]*?currentPattern\.length >= 1 && currentPattern\.length <= 2 \? currentPattern : \[2\]/);
  assert.match(dynamic, /aria-label="Frequency"[^>]*data-design-stroke-field="dynamicFrequency"/);
  assert.match(dynamic, /aria-label="Wiggle"[^>]*data-design-stroke-field="dynamicWiggle"/);
  assert.match(dynamic, /aria-label="Smoothen"[^>]*data-design-stroke-field="dynamicSmoothen"/);
  assert.match(brush, /role="combobox" aria-label="Brush"/);
  assert.match(brush, /role="radiogroup" aria-label="Direction"/);
  assert.doesNotMatch(scatterBrush, /role="radiogroup" aria-label="Direction"/);
  assert.match(scatterBrush, /aria-label="Gap"[^>]*data-design-stroke-field="brushGap"/);
  assert.match(scatterBrush, /value="39%"/);
  assert.match(scatterBrush, /aria-label="Wiggle"[^>]*data-design-stroke-field="brushWiggle"/);
  assert.match(scatterBrush, /aria-label="Size jitter"[^>]*data-design-stroke-field="brushSizeJitter"/);
  assert.match(scatterBrush, /aria-label="Angular jitter"[^>]*data-design-stroke-field="brushAngularJitter"/);
  assert.match(scatterBrush, /aria-label="Rotation"[^>]*data-design-stroke-field="brushRotation"/);
});

test('decoded two-value dash patterns infer Figma Dashed without overriding explicit style modes', () => {
  const render = renderer();
  const decodedFixture = render.designStrokeAdvancedPopoverMarkup(strokeNode({
    type: 'FRAME',
    dashPattern: [10, 5],
  }), {});
  const decodedCustom = render.designStrokeAdvancedPopoverMarkup(strokeNode({
    type: 'FRAME',
    dashPattern: [2, 4, 6, 8],
  }), {});
  const explicitCustom = render.designStrokeAdvancedPopoverMarkup(strokeNode({
    type: 'FRAME',
    strokeStyleMode: 'CUSTOM',
    dashPattern: [10, 5],
  }), {});

  assert.match(decodedFixture, /role="combobox" aria-label="Style"[\s\S]*design-stroke-settings-select-label">Dashed<\/span>/);
  assert.match(decodedFixture, /value="10"[^>]*aria-label="Dash"/);
  assert.match(decodedFixture, /value="5"[^>]*aria-label="Gap"/);
  assert.doesNotMatch(decodedFixture, /aria-label="Dashes"/);
  assert.match(decodedCustom, /design-stroke-settings-select-label">Custom<\/span>/);
  assert.match(decodedCustom, /value="2, 4, 6, 8"[^>]*aria-label="Dashes"/);
  assert.match(explicitCustom, /design-stroke-settings-select-label">Custom<\/span>/);
});

test('Stroke settings nested choices and mutations are owned by the shared flyout pipeline', () => {
  const openStyle = renderer({ state: { strokeSettingsSubmenu: 'style' } })
    .designStrokeAdvancedPopoverMarkup(strokeNode({ type: 'LINE' }), {});
  const openWidth = renderer({ state: { strokeSettingsSubmenu: 'width-profile' } })
    .designStrokeAdvancedPopoverMarkup(strokeNode({ type: 'LINE' }), {});
  const openBrushes = renderer({ state: { strokeSettingsSubmenu: 'brush' } })
    .designStrokeAdvancedPopoverMarkup(strokeNode({ type: 'LINE', strokeType: 'BRUSH' }), {});

  assert.match(openStyle, /role="option"[^>]*data-design-action="set-stroke-style"/);
  assert.match(openStyle, /role="option" aria-selected="true" tabindex="0"/);
  assert.match(openStyle, /role="option" aria-selected="false" tabindex="-1"/);
  assert.equal((openStyle.match(/figma-icon|<i>checkSmall<\/i>/g) || []).length >= 3, true);
  assert.match(openStyle, />Dashed<|>Custom</);
  assert.match(openWidth, /data-design-action="set-stroke-width-profile"/);
  assert.match(openWidth, /role="img" aria-label="Taper" class="design-stroke-width-profile-preview design-stroke-width-profile-preview--taper is-option"/);
  assert.match(openWidth, /role="img" aria-label="Mirrored taper" class="design-stroke-width-profile-preview design-stroke-width-profile-preview--mirrored-taper is-option"/);
  assert.equal((openWidth.match(/design-stroke-width-profile-option-carrier/g) || []).length, 6);
  assert.doesNotMatch(openWidth, />Taper</, 'profile presets use Figma icon-only option paint');
  assert.doesNotMatch(openWidth, />Edit width profile</);
  assert.match(openBrushes, /role="dialog" aria-label="Brushes"/);
  assert.match(openBrushes, /style="position:fixed;left:8px;top:8px;right:auto;bottom:auto;"/);
  assert.match(openBrushes, /Stretch brushes/);
  assert.match(openBrushes, /Scatter brushes/);
  assert.match(viewerSource, /action === 'set-stroke-type'/);
  assert.match(viewerSource, /action === 'set-stroke-style'/);
  assert.match(viewerSource, /action === 'set-stroke-width-profile'/);
  assert.match(viewerSource, /field === 'miterAngle'/);
  assert.match(viewerSource, /field === 'dynamicFrequency'/);
  assert.match(viewerSource, /field === 'brushGap'/);
});

test('Stroke settings shell uses the measured Figma dialog geometry and paint', () => {
  assert.match(viewerCss, /\.design-stroke-settings-popover\s*\{[^}]*width:\s*240px;[^}]*border-radius:\s*13px;[^}]*background:\s*var\(--ui-surface, #2c2c2c\);/s);
  assert.match(viewerCss, /\.design-stroke-settings-endpoint\s*\{[^}]*padding:\s*0 0 0 8px;[^}]*border:\s*1px solid var\(--ui-border, #444\);[^}]*box-shadow:\s*none;/s);
  assert.match(viewerCss, /\.design-stroke-settings-endpoint > span\s*\{[^}]*width:\s*26px;[^}]*transform:\s*translateY\(-0\.5px\);/s);
  assert.match(viewerCss, /stroke-settings-endpoint"\] > span > svg\s*\{[^}]*transform:\s*translateX\(-174px\);/s);
  assert.match(viewerCss, /\.design-stroke-endpoint\s*\{[^}]*gap:\s*0;[^}]*padding-left:\s*8px;[^}]*border:\s*1px solid var\(--ui-border, #444\);/s);
  assert.match(viewerCss, /stroke-endpoint"\] \.design-stroke-endpoint-preview > svg\s*\{[^}]*transform:\s*translateX\(-162px\);/s);
  assert.match(viewerCss, /\.design-stroke-settings-header\s*\{[^}]*height:\s*40px;/s);
  assert.match(viewerCss, /\.design-stroke-settings-modes\s*\{[^}]*height:\s*24px;[^}]*grid-template-columns:\s*repeat\(3,/s);
  assert.match(viewerCss, /\.design-stroke-settings-select\s*\{[^}]*width:\s*128px;/s);
  assert.match(viewerCss, /\.design-stroke-settings-endpoint-group\s*\{[^}]*grid-template-columns:\s*60px 60px;[^}]*gap:\s*8px;/s);
  assert.match(viewerCss, /\.design-stroke-settings-menu-option\s*\{[^}]*grid-template-columns:\s*16px minmax\(0, 1fr\);[^}]*gap:\s*4px;[^}]*padding:\s*0 32px 0 12px;/s);
  assert.match(viewerCss, /\.design-stroke-settings-style-menu\s*\{[^}]*width:\s*144px;/s);
  assert.match(viewerCss, /\.design-stroke-settings-style-menu \.design-stroke-settings-menu-divider\s*\{[^}]*height:\s*15px;/s);
  assert.match(viewerCss, /\.design-stroke-settings-width-menu\s*\{[^}]*width:\s*144px;/s);
  assert.match(viewerCss, /\.design-stroke-settings-select\.is-profile\s*\{[^}]*grid-template-columns:\s*62px 24px;[^}]*padding:\s*0 0 0 8px;/s);
  assert.match(viewerCss, /\.design-stroke-settings-select\.is-profile > \*\s*\{[^}]*top:\s*-1\.5px;/s);
  assert.match(viewerCss, /\.design-stroke-width-profile-preview\.is-option\s*\{[^}]*width:\s*100%;/s);
  assert.match(viewerCss, /\.design-stroke-width-profile-preview--taper\s*\{[^}]*border-image:\s*url\("data:image\/png;base64,/s);
});

test('Stroke settings close, Escape, and trigger-toggle restore the Advanced trigger', () => {
  assert.match(viewerSource, /function focusDesignMenuTrigger\(menuId\)[\s\S]*data-design-menu-trigger=[\s\S]*focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(viewerSource, /previousMenuId === 'stroke-advanced'[\s\S]*state\.strokeSettingsSubmenu = ''[\s\S]*focusDesignMenuTrigger\(previousMenuId\)/);
  assert.match(viewerSource, /activeMenuId === 'stroke-advanced'[\s\S]*setActiveDesignMenu\(null\)/);
  assert.match(viewerSource, /const strokeSettingsClose = event\.target\.closest\('\[data-design-stroke-settings-close\]'\)[\s\S]*setActiveDesignMenu\(null\)/);
});

test('Stroke settings submenus own Figma roving focus and staged Escape', () => {
  assert.match(viewerSource, /function positionStrokeSettingsSubmenu\(submenu\)[\s\S]*selectedOption\.offsetTop[\s\S]*window\.innerHeight - top - 12[\s\S]*menu\.style\.position = 'fixed'[\s\S]*menu\.style\.maxHeight[\s\S]*menu\.style\.overflowY = 'auto'/);
  assert.match(viewerSource, /function focusStrokeSettingsSubmenuOption\(submenu\)[\s\S]*positionStrokeSettingsSubmenu\(normalizedSubmenu\)[\s\S]*aria-selected[\s\S]*focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(viewerSource, /function closeStrokeSettingsSubmenuAndRestoreFocus\(\)[\s\S]*renderDesignFlyouts\(\)[\s\S]*focusStrokeSettingsSubmenuTrigger\(submenu\)/);
  assert.match(viewerSource, /function focusStrokeSettingsBrushDialog\(\)[\s\S]*design-stroke-brush-dialog[\s\S]*focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(viewerSource, /const currentSubmenu = String\(state\.strokeSettingsSubmenu \|\| ''\)[\s\S]*submenu === 'brush'[\s\S]*focusStrokeSettingsBrushDialog\(\)[\s\S]*focusStrokeSettingsSubmenuTrigger\(currentSubmenu \|\| submenu\)/);
  assert.match(viewerSource, /const strokeSettingsMenu = event\.target\.closest\('\.design-stroke-settings-menu'\)[\s\S]*event\.key === 'ArrowDown'[\s\S]*event\.key === 'Home'[\s\S]*event\.key === 'Escape'[\s\S]*closeStrokeSettingsSubmenuAndRestoreFocus\(\)/);
  assert.match(viewerSource, /const strokeSettingsSubmenuId = menuOption\.closest\('\.design-stroke-settings-menu'\)[\s\S]*focusStrokeSettingsSubmenuTrigger\(strokeSettingsSubmenuId\)/);
  assert.match(viewerSource, /const preserveOpenStrokeSettingsInspector = state\.activeDesignMenu\?\.menuId === 'stroke-advanced'[\s\S]*skipInspector: preserveOpenStrokeSettingsInspector/);
  assert.match(viewerSource, /setNodeChoice\(menuOption\.dataset\.designAction[\s\S]*if \(strokeSettingsSubmenuId\) \{[\s\S]*renderDesignFlyouts\(\)/);
  assert.match(viewerCss, /\.design-stroke-settings-menu-option:focus:not\(\.is-active\)\s*\{[^}]*background:\s*var\(--ui-surface-secondary, #383838\);/s);
});

test('Stroke Style selection restores Figma mode-specific focus', () => {
  assert.match(viewerSource, /function focusStrokeSettingsAfterStyleSelection\(style, options = \{\}\)[\s\S]*keyboardActivation && \(normalizedStyle === 'DASHED' \|\| normalizedStyle === 'CUSTOM'\)[\s\S]*dashPattern[\s\S]*dashLength[\s\S]*select\?\.\(\)[\s\S]*!keyboardActivation && normalizedStyle === 'DASHED'[\s\S]*data-design-stroke-settings-submenu=[\s\S]*popover\?\.focus/);
  assert.match(viewerSource, /const strokeSettingsKeyboardActivation = strokeSettingsSubmenuId !== '' && event\.detail === 0[\s\S]*strokeSettingsSubmenuId === 'style'[\s\S]*keyboardActivation: strokeSettingsKeyboardActivation/);
  assert.match(viewerSource, /if \(action === 'set-stroke-style'\)[\s\S]*strokeWidthProfile: strokeStyleMode === 'SOLID'[\s\S]*: 'UNIFORM'[\s\S]*strokeWidthProfileFlipped: strokeStyleMode === 'SOLID'/);
});

test('Stroke type selection resets incompatible width profiles and restores native focus', () => {
  assert.match(viewerSource, /if \(action === 'set-stroke-type'\)[\s\S]*strokeWidthProfile: strokeType === 'BASIC'[\s\S]*: 'UNIFORM'[\s\S]*strokeWidthProfileFlipped: strokeType === 'BASIC'/);
  assert.match(viewerSource, /function focusStrokeSettingsAfterTypeSelection\(type\)[\s\S]*normalizedType === 'DYNAMIC'[\s\S]*data-design-action=[\s\S]*set-stroke-type[\s\S]*popover\?\.focus/);
  assert.match(viewerSource, /const strokeSettingsPopoverAction = !!menuOption\.closest\('\.design-stroke-settings-popover'\)[\s\S]*if \(strokeSettingsPopoverAction\) \{[\s\S]*renderDesignFlyouts\(\)[\s\S]*focusStrokeSettingsAfterTypeSelection/);
});

test('Stroke width profile trigger preserves Figma preview while width points are flipped', () => {
  const markup = renderer().designStrokeAdvancedPopoverMarkup(strokeNode({
    type: 'RECTANGLE',
    strokeWidthProfile: 'TAPER',
    strokeWidthProfileFlipped: true,
  }), {});

  assert.match(markup, /role="combobox" aria-label="Width profile" aria-controls="design-stroke-settings-width-profile-menu"/);
  assert.match(markup, /role="img" aria-label="Taper" class="design-stroke-width-profile-preview design-stroke-width-profile-preview--taper"/);
  assert.doesNotMatch(markup, /is-flipped/);
  assert.match(markup, /aria-label="Flip width points"/);
  assert.match(viewerSource, /function exitStrokeWidthProfileEditMode\(options = \{\}\)[\s\S]*renderCanvas\(false[\s\S]*requestAnimationFrame\(\(\) => focusCanvasApplicationTarget\(\)\)/);
});

test('Pencil Basic settings reuse Stroke settings without document-path join and endpoint controls', () => {
  const markup = renderer().designStrokeAdvancedPopoverMarkup(strokeNode({
    __pencilToolPanel: true,
    type: 'VECTOR',
    strokeType: 'BASIC',
    strokeStyleMode: 'SOLID',
    strokeWidthProfile: 'UNIFORM',
  }), {});
  const dashed = renderer().designStrokeAdvancedPopoverMarkup(strokeNode({
    __pencilToolPanel: true,
    type: 'VECTOR',
    strokeType: 'BASIC',
    strokeStyleMode: 'DASHED',
    dashPattern: [4],
  }), {});
  const custom = renderer().designStrokeAdvancedPopoverMarkup(strokeNode({
    __pencilToolPanel: true,
    type: 'VECTOR',
    strokeType: 'BASIC',
    strokeStyleMode: 'CUSTOM',
    dashPattern: [4, 8, 12, 16],
  }), {});

  assert.match(markup, /role="dialog" aria-label="Stroke settings"/);
  assert.match(markup, /role="radiogroup" aria-label="Stroke Type"/);
  assert.match(markup, /role="combobox" aria-label="Style"/);
  assert.match(markup, /role="combobox" aria-label="Width profile"[^>]*aria-disabled="true"/);
  assert.doesNotMatch(markup, /aria-label="(?:Start|End) point"/);
  assert.doesNotMatch(markup, /role="radiogroup" aria-label="Join"/);
  assert.doesNotMatch(markup, /aria-label="Miter angle"/);
  assert.match(dashed, /aria-label="Dash"[^>]*data-design-stroke-field="dashLength"/);
  assert.match(dashed, /aria-label="Gap"[^>]*data-design-stroke-field="dashGap"/);
  assert.doesNotMatch(dashed, /aria-label="Dash cap"/);
  assert.match(custom, /role="spinbutton" value="4, 8, 12, 16"[^>]*aria-label="Dashes"/);
  assert.match(strokeSource, /pencilToolPanel[\s\S]*?style === 'DASHED'[\s\S]*?224[\s\S]*?style === 'CUSTOM'[\s\S]*?192[\s\S]*?160/);
  const preferences = createDesignPencilStrokePreferences({
    clamp: (value, min, max) => Math.min(max, Math.max(min, value)),
    normalizedDrawStrokeSize: Math.round,
  });
  const style = (mode) => preferences.choice('set-stroke-style', mode, {}).designPencilDashPattern;
  assert.deepEqual(style('DASHED'), [4]);
  assert.deepEqual(style('CUSTOM'), [4, 8, 12, 16]);
  const change = (field, input) => preferences.field(field, input, {}).patch;
  assert.deepEqual(change('dashPattern', '3, 5, 6'), { designPencilDashPattern: [3, 5, 6] });
  assert.deepEqual(change('dynamicFrequency', '0'), { designPencilDynamicFrequency: 1 });
  assert.deepEqual(change('dynamicWiggle', '-1'), { designPencilDynamicWiggle: 0 });
  assert.deepEqual(change('dynamicSmoothen', '222'), { designPencilDynamicSmoothen: 100 });
  assert.deepEqual(change('brushGap', '5'), { designPencilBrushGap: 25 });
  assert.deepEqual(change('brushSizeJitter', '325'), { designPencilBrushSizeJitter: 300 });
  assert.deepEqual(preferences.field('brushRotation', '75', { designPencilBrushRotation: 90 }),
    { patch: {}, formatted: '90°', readonly: true });
});

test('Pencil paint collection supports multiple paints, library search, binding, and detach', () => {
  const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  const adapter = read('../viewer-app/inspector-pencil-react-adapter.js');
  const commands = read('../viewer-app/paint-editor-pencil-commands.js');
  const row = read('../src/features/inspector-pencil/components/molecules/PencilPaintRow.tsx');
  assert.match(adapter, /command\.kind === 'add'[\s\S]*?opacity: \.2,[\s\S]*?color: 'rgba\(0,0,0,1\)'[\s\S]*?\.\.\.section\.source\.paints\.map/);
  assert.match(viewerSource, /data-color-picker-library-search="true"/);
  assert.match(viewerSource, /librarySearchQuery[\s\S]*?designVariableDisplayName\(variable\)/);
  assert.match(commands, /binding && target\.entrance === 'apply-style'[\s\S]*?colorVariableId: variable\.id[\s\S]*?if \(header\)[\s\S]*?nextRecord = \[native\.clonePaint\(paint\)\]/);
  assert.match(row, /data-design-pencil-bound-variable-open/);
  assert.match(row, /className="design-pencil-variable-detach"[\s\S]*?kind: 'detach'/);
  assert.match(adapter, /command\.kind === 'detach' \? native\.detachPaint/);
  assert.match(viewerSource, /paintWithoutColorVariableBinding\(paint, resolved\)/);
  assert.match(viewerSource, /collection: 'designPencilStrokes', index, entrance/);
  assert.match(viewerCss, /\.design-pencil-color-grid-row\.is-variable-paint\s*\{[^}]*width:\s*184px;/s);
  assert.match(viewerCss, /\.design-color-picker-libraries-panel\s*\{[^}]*grid-template-rows:\s*41px 42px minmax\(0, 1fr\);/s);
});
