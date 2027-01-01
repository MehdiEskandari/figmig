import { STROKE_BRUSH_FIELD_ICONS } from './stroke-brush-field-icons.js';
import {
  NATIVE_LINE_BRUSH_GROUPS,
  nativeLineBrushIsScatter,
  nativeLineBrushPreset,
  nativeLineBrushPreviewUrl,
} from '../viewer-app/native-line-brush-presets.js';
import { strokeEndpointPreviewSvg } from './stroke-endpoint-preview-icons.js';
import { STROKE_SIDE_ICON_PATHS } from './stroke-side-icon-paths.js';

export function createStrokeSectionRenderer(context) {
  const {
    state = {},
    utils,
    escapeHtml,
    figmaIconMarkup,
    designSectionMarkup,
    designControlDataAttrs,
    designFlyoutPosition,
    strokeSettingsPopoverPosition,
    designSelectMenuOptionMarkup,
    designMenuIsOpen,
    getFillSectionRenderer,
    strokeSideWeights,
    STROKE_ALIGN_OPTIONS,
    STROKE_ENDPOINT_OPTIONS,
    STROKE_JOIN_OPTIONS,
    STROKE_SIDE_OPTIONS,
    normalizePaintList,
    inspectorSectionMarkup,
    rowMarkup,
    paintDisplayColor,
    paintKindLabel,
    colorRowMarkup,
    formatColorToken,
    shortType,
  } = context;

  const STROKE_STYLE_OPTIONS = [
    { value: 'SOLID', label: 'Solid' },
    { value: 'DASHED', label: 'Dashed' },
    { divider: true },
    { value: 'CUSTOM', label: 'Custom' },
  ];
  const STROKE_WIDTH_PROFILE_OPTIONS = [
    { value: 'UNIFORM', label: 'Uniform' },
    { value: 'WEDGE', label: 'Wedge' },
    { value: 'TAPER', label: 'Taper' },
    { value: 'QUARTER_TAPER', label: 'Quarter taper' },
    { value: 'EYE', label: 'Eye' },
    { value: 'MIRRORED_TAPER', label: 'Mirrored taper' },
  ];
  function fillSectionRenderer() {
    return typeof getFillSectionRenderer === 'function' ? getFillSectionRenderer() : null;
  }

  function strokeOptionLabel(options, value, fallback) {
    const normalized = String(value || fallback || '').trim().toUpperCase();
    return options.find((option) => option.value === normalized)?.label || fallback || '';
  }

  function designStrokeAlignLabel(value) {
    return strokeOptionLabel(STROKE_ALIGN_OPTIONS, value, 'Inside');
  }

  function designStrokeEndpointIconName(value) {
    const normalized = String(value || 'NONE').trim().toUpperCase();
    return STROKE_ENDPOINT_OPTIONS.find((option) => option.value === normalized)?.icon || 'strokeEndpointNone';
  }

  function designStrokeEndpointLabel(value) {
    return strokeOptionLabel(STROKE_ENDPOINT_OPTIONS, value, 'None');
  }

  function designStrokeEndpointPreviewMarkup(value) {
    const normalized = String(value || 'NONE').trim().toUpperCase();
    return strokeEndpointPreviewSvg(normalized);
  }

  function strokeEndpointControlsAvailable(node) {
    if (node?.__mixedSelection === true) {
      return false;
    }
    const type = String(node?.type || node?.kind || '').trim().toUpperCase();
    if (type === 'LINE' || type === 'ARROW' || type === 'CONNECTOR') {
      return true;
    }
    if (
      String(node?.kind || '').trim().toUpperCase() === 'PEN'
      && node?.closed !== true
      && Array.isArray(node?.points)
      && node.points.length >= 2
    ) {
      return true;
    }
    return Array.isArray(node?.vectorPaths) && node.vectorPaths.some((path) => path?.closed === false);
  }

  function activePenDraftEndpointControlAvailable(node) {
    return !!(
      node?.sourceLocalObjectId
      && state.draftObject?.tool === 'pen'
      && state.draftObject.freehand !== true
      && state.draftObject.localObjectId === node.sourceLocalObjectId
      && Array.isArray(state.draftObject.points)
      && state.draftObject.points.length >= 2
    );
  }

  function strokeIndividualMode(node) {
    const explicitMode = String(node?.strokeSideMode || '').trim().toUpperCase();
    if (['ALL', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT', 'CUSTOM'].includes(explicitMode)) {
      return explicitMode;
    }
    const weights = strokeSideWeights(node);
    if (!weights.usesIndividual) return 'ALL';
    const enabled = ['top', 'bottom', 'left', 'right'].filter((side) => weights[side] > 0);
    return enabled.length === 1 ? enabled[0].toUpperCase() : 'CUSTOM';
  }

  function strokeSideIconMarkup(value) {
    const normalized = String(value || 'ALL').toUpperCase();
    if (normalized === 'CUSTOM') return figmaIconMarkup('strokeAdvanced');
    if (normalized === 'ALL') return figmaIconMarkup('strokeIndividual');
    const pathBySide = STROKE_SIDE_ICON_PATHS;
    return `<svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${pathBySide[normalized] || pathBySide.TOP}" clip-rule="evenodd"></path></svg>`;
  }

  function designStrokeSideWeightFieldMarkup(node, side, label) {
    const property = `stroke${label}Weight`;
    const value = strokeSideWeights(node)[side];
    const dataAttrs = designControlDataAttrs({ property, min: 0 });
    return `<label class="design-field design-field--stroke-side-weight" ${dataAttrs}>
      <div class="design-input design-input--stroke-side-weight" title="Drag to adjust. Shift = coarse, Alt = fine." ${dataAttrs}>
        <span class="design-stroke-side-field-icon is-scrubbable" ${dataAttrs}>${strokeSideIconMarkup(label.toUpperCase())}</span>
        <strong>${escapeHtml(utils.formatMetric(value))}</strong>
      </div>
      <input class="design-inline-editor" type="text" value="${escapeHtml(String(value))}" aria-label="${escapeHtml(label)} stroke weight">
    </label>`;
  }

  function formatDashPatternInput(value) {
    return Array.isArray(value) && value.length ? value.join(', ') : '';
  }

  function strokeSettingsMode(node) {
    const value = String(node?.strokeType || 'BASIC').trim().toUpperCase();
    return ['BASIC', 'DYNAMIC', 'BRUSH'].includes(value) ? value : 'BASIC';
  }

  function strokeSettingsStyle(node) {
    const explicit = String(node?.strokeStyleMode || '').trim().toUpperCase();
    if (['SOLID', 'DASHED', 'CUSTOM'].includes(explicit)) return explicit;
    const dashCount = Array.isArray(node?.dashPattern) ? node.dashPattern.length : 0;
    if (!dashCount) return 'SOLID';
    return dashCount <= 2 ? 'DASHED' : 'CUSTOM';
  }

  function strokeWidthProfile(node) {
    return String(node?.strokeWidthProfile || 'UNIFORM').trim().toUpperCase() || 'UNIFORM';
  }

  function strokeWidthProfileLabel(value) {
    return STROKE_WIDTH_PROFILE_OPTIONS.find((option) => option.value === value)?.label || 'Uniform';
  }

  function strokeSettingsRadio(value, label, activeValue, action, ariaLabel = label, options = {}) {
    const disabled = options.disabled === true;
    const selected = !disabled && value === activeValue;
    const joinPaths = {
      MITER: 'M6.5 6a.5.5 0 0 0 0 1H17v10.5a.5.5 0 0 0 1 0v-11a.5.5 0 0 0-.5-.5z',
      BEVEL: 'M6.5 6a.5.5 0 0 0 0 1h5.793L17 11.707V17.5a.5.5 0 0 0 1 0v-6a.5.5 0 0 0-.146-.354l-5-5A.5.5 0 0 0 12.5 6z',
      ROUND: 'M6.5 6a.5.5 0 0 0 0 1h5a5.5 5.5 0 0 1 5.5 5.5v5a.5.5 0 0 0 1 0v-5A6.5 6.5 0 0 0 11.5 6z',
    };
    const directionPaths = {
      REVERSE: 'M16.5 11.5a.5.5 0 0 1-.5.5H9.207l3.147 3.146a.5.5 0 0 1-.708.708l-4-4a.5.5 0 0 1 0-.708l4-4a.5.5 0 0 1 .708.708L9.207 11H16a.5.5 0 0 1 .5.5',
      FORWARD: 'M7.5 11.5A.5.5 0 0 1 8 11h6.793l-3.147-3.146a.5.5 0 0 1 .708-.708l4 4a.5.5 0 0 1 0 .708l-4 4a.5.5 0 0 1-.708-.708L14.793 12H8a.5.5 0 0 1-.5-.5',
    };
    const icon = action === 'set-stroke-join'
      ? `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${joinPaths[value] || joinPaths.MITER}"></path><path fill="currentColor" opacity=".45" d="M6 11h6v1H6zm5 1h1v6h-1z"></path></svg>`
      : action === 'set-stroke-dash-cap'
        ? `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 11.5h14v1H5z"></path>${value === 'SQUARE' ? '<path fill="currentColor" d="M5 9h1v6H5zm13 0h1v6h-1z"></path>' : value === 'ROUND' ? '<circle cx="5.5" cy="12" r="1.5" fill="currentColor"></circle><circle cx="18.5" cy="12" r="1.5" fill="currentColor"></circle>' : ''}</svg>`
        : action === 'set-stroke-brush-direction'
          ? `<svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${directionPaths[value] || directionPaths.FORWARD}" clip-rule="evenodd"></path></svg>`
          : '';
    const visuallyHiddenLabel = !label || action === 'set-stroke-brush-direction';
    return `<button type="button" role="radio" aria-label="${escapeHtml(ariaLabel)}" aria-checked="${selected ? 'true' : 'false'}" tabindex="${selected ? '0' : '-1'}"${disabled ? ' disabled aria-disabled="true"' : ''} class="design-stroke-settings-radio${selected ? ' is-active' : ''}" data-design-menu-option="true" data-design-action="${escapeHtml(action)}" data-design-value="${escapeHtml(value)}" data-design-keep-open="true">${icon}<span${visuallyHiddenLabel ? ' class="inspector-visually-hidden"' : ''}>${escapeHtml(label || ariaLabel)}</span></button>`;
  }

  function strokeSettingsSelect(label, value, submenu, options = {}) {
    const open = state.strokeSettingsSubmenu === submenu;
    const listboxId = `design-stroke-settings-${submenu}-menu`;
    const iconlessClass = !options.icon && !options.hideLabel ? ' is-iconless' : '';
    return `<button type="button" role="combobox" aria-label="${escapeHtml(label)}" aria-controls="${escapeHtml(listboxId)}" aria-haspopup="listbox" aria-expanded="${open ? 'true' : 'false'}"${options.disabled ? ' disabled aria-disabled="true"' : ''} class="design-stroke-settings-select${open ? ' is-open' : ''}${options.compact ? ' is-compact' : ''}${options.profile ? ' is-profile' : ''}${iconlessClass}" data-design-stroke-settings-submenu="${escapeHtml(submenu)}">${options.icon || ''}${options.hideLabel ? '' : `<span class="design-stroke-settings-select-label">${escapeHtml(value)}</span>`}${figmaIconMarkup('caretDown')}</button>`;
  }

  function strokeSettingsStyleIcon(value) {
    const normalized = String(value || '').trim().toUpperCase();
    const paths = {
      SOLID: 'M5 11.5a.5.5 0 0 1 .5-.5h13a.5.5 0 0 1 0 1h-13a.5.5 0 0 1-.5-.5',
      DASHED: 'M5 11.5a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 0 1h-2a.5.5 0 0 1-.5-.5m5.5 0a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 0 1h-2a.5.5 0 0 1-.5-.5m6-.5a.5.5 0 0 0 0 1h2a.5.5 0 0 0 0-1z',
    };
    return paths[normalized]
      ? `<svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${paths[normalized]}" clip-rule="evenodd"></path></svg>`
      : '';
  }

  function strokeSettingsOptionList(options, activeValue, action, className = '') {
    return `<div class="design-stroke-settings-menu ${escapeHtml(className)}" role="listbox">${options.map((option) => {
      if (option.divider) return '<div class="design-stroke-settings-menu-divider" role="separator"></div>';
      const selected = option.value === activeValue;
      const optionContent = action === 'set-stroke-style'
        ? `<span class="design-stroke-settings-style-option-content">${strokeSettingsStyleIcon(option.value)}<span>${escapeHtml(option.label)}</span></span>`
        : action === 'set-stroke-start-cap' || action === 'set-stroke-end-cap'
          ? `<span class="design-stroke-settings-endpoint-option-content">${figmaIconMarkup(designStrokeEndpointIconName(option.value))}<span>${escapeHtml(option.label)}</span></span>`
        : `<span>${escapeHtml(option.label)}</span>`;
      return `<button type="button" role="option" aria-selected="${selected ? 'true' : 'false'}" tabindex="${selected ? '0' : '-1'}" class="design-stroke-settings-menu-option${selected ? ' is-active' : ''}" data-design-menu-option="true" data-design-action="${escapeHtml(action)}" data-design-value="${escapeHtml(option.value)}" data-design-keep-open="true">${figmaIconMarkup('checkSmall')}${optionContent}</button>`;
    }).join('')}</div>`;
  }

  function strokeSettingsEndpointSelect(label, value, submenu) {
    const open = state.strokeSettingsSubmenu === submenu;
    return `<button type="button" role="combobox" aria-label="${escapeHtml(label)}" aria-haspopup="listbox" aria-expanded="${open ? 'true' : 'false'}" class="design-stroke-settings-endpoint${open ? ' is-open' : ''}" data-design-stroke-settings-submenu="${escapeHtml(submenu)}"><span role="img" aria-label="${escapeHtml(designStrokeEndpointLabel(value))}">${designStrokeEndpointPreviewMarkup(value)}</span>${figmaIconMarkup('caretDown')}</button>`;
  }

  function strokeSettingsEndpointMenu(value, startPoint) {
    const normalized = String(value || 'NONE').trim().toUpperCase();
    const endpointClass = normalized.toLowerCase().replaceAll('_', '-');
    const action = startPoint ? 'set-stroke-start-cap' : 'set-stroke-end-cap';
    return strokeSettingsOptionList(
      STROKE_ENDPOINT_OPTIONS,
      normalized,
      action,
      `design-stroke-settings-endpoint-menu design-stroke-settings-endpoint-menu--${startPoint ? 'start' : 'end'} design-stroke-settings-endpoint-menu--${endpointClass}`,
    );
  }

  function strokeSettingsWidthProfilePreview(value, options = {}) {
    const normalized = STROKE_WIDTH_PROFILE_OPTIONS.some((option) => option.value === value)
      ? value
      : 'UNIFORM';
    const optionClass = options.option ? ' is-option' : '';
    return `<div role="img" aria-label="${escapeHtml(strokeWidthProfileLabel(normalized))}" class="design-stroke-width-profile-preview design-stroke-width-profile-preview--${escapeHtml(normalized.toLowerCase().replaceAll('_', '-'))}${optionClass}"></div>`;
  }

  function strokeSettingsWidthProfileMenu(activeValue) {
    const listboxId = 'design-stroke-settings-width-profile-menu';
    return `<div id="${listboxId}" class="design-stroke-settings-menu design-stroke-settings-width-menu" role="listbox">${STROKE_WIDTH_PROFILE_OPTIONS.map((option) => {
      if (option.divider) return '<div class="design-stroke-settings-menu-divider" role="separator"></div>';
      const selected = option.value === activeValue;
      const content = option.value === 'EDIT'
        ? `<span>${escapeHtml(option.label)}</span>`
        : `<span class="design-stroke-width-profile-option-carrier">${strokeSettingsWidthProfilePreview(option.value, { option: true })}</span>`;
      return `<button type="button" role="option" aria-label="${escapeHtml(option.label)}" aria-selected="${selected ? 'true' : 'false'}" tabindex="${selected ? '0' : '-1'}" class="design-stroke-settings-menu-option${selected ? ' is-active' : ''}" data-design-menu-option="true" data-design-action="set-stroke-width-profile" data-design-value="${escapeHtml(option.value)}" data-design-keep-open="true">${figmaIconMarkup('checkSmall')}${content}</button>`;
    }).join('')}</div>`;
  }

  function strokeSettingsBrushDialog(node, popoverPosition = null, popoverHeight = 221) {
    if (state.strokeSettingsSubmenu !== 'brush') return '';
    const selectedBrush = String(node?.strokeBrush || 'Heist');
    const dialogLeft = Number.isFinite(popoverPosition?.left)
      ? Math.max(8, popoverPosition.left - 240)
      : null;
    const dialogTop = Number.isFinite(popoverPosition?.top)
      ? Math.max(8, popoverPosition.top + popoverHeight - 510)
      : null;
    const positionStyle = Number.isFinite(dialogLeft) && Number.isFinite(dialogTop)
      ? ` tabindex="-1" style="position:fixed;left:${Math.round(dialogLeft)}px;top:${Math.round(dialogTop)}px;right:auto;bottom:auto;"`
      : ' tabindex="-1"';
    return `<div class="design-stroke-brush-dialog" role="dialog" aria-label="Brushes"${positionStyle}><div class="design-stroke-brush-header"><h2>Brushes</h2><button type="button" aria-label="Close" data-design-stroke-settings-submenu="">${figmaIconMarkup('close')}</button></div><div class="design-stroke-brush-grid" role="grid">${NATIVE_LINE_BRUSH_GROUPS.map(([heading, brushes]) => `<h3>${escapeHtml(heading)}</h3>${brushes.map((brush) => { const label = `${selectedBrush === brush ? 'selected ' : ''}${brush}`; return `<div class="design-stroke-brush-row" role="row" aria-label="${escapeHtml(label)}"><div role="gridcell" aria-label="${escapeHtml(label)}"><button type="button" aria-label="${escapeHtml(label)}" class="design-stroke-brush-option${selectedBrush === brush ? ' is-active' : ''}" data-design-menu-option="true" data-design-action="set-stroke-brush" data-design-value="${escapeHtml(brush)}" data-design-keep-open="true"><span class="design-stroke-brush-label-row"><span class="design-stroke-brush-check">${selectedBrush === brush ? figmaIconMarkup('checkSmall') : ''}</span><span>${escapeHtml(brush)}</span><span></span></span><img class="design-stroke-brush-preview" src="${escapeHtml(nativeLineBrushPreviewUrl(brush))}" alt="${escapeHtml(brush)}" aria-hidden="true"></button></div></div>`; }).join('')}`).join('')}</div></div>`;
  }

  function strokeBrushFieldIcon(name) {
    const icon = STROKE_BRUSH_FIELD_ICONS[name] || STROKE_BRUSH_FIELD_ICONS.rotation;
    return `<svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor"${icon.evenOdd ? ' fill-rule="evenodd"' : ''} d="${icon.path}"${icon.evenOdd ? ' clip-rule="evenodd"' : ''}></path></svg>`;
  }

  function strokeBrushScatterField(label, field, value, unit, icon) {
    return `<div class="design-stroke-settings-row"><span>${escapeHtml(label)}</span><label class="design-stroke-settings-scatter-field" title="${escapeHtml(label)}"><span class="design-stroke-settings-scatter-icon">${strokeBrushFieldIcon(icon)}</span><input type="text" value="${escapeHtml(String(value))}${escapeHtml(unit)}" aria-label="${escapeHtml(label)}" data-design-stroke-field="${escapeHtml(field)}"></label></div>`;
  }

  function designStrokeSelectMarkup(value, options = {}) {
    const endpointPreview = options.endpointValue
      ? `<span class="design-stroke-endpoint-preview">${designStrokeEndpointPreviewMarkup(options.endpointValue)}</span>`
      : '';
    const iconMarkup = !endpointPreview && options.icon
      ? `<span class="design-stroke-control-icon">${figmaIconMarkup(options.icon)}</span>`
      : '';
    const className = options.endpointValue
      ? 'design-stroke-endpoint'
      : options.icon
        ? 'design-stroke-endpoint design-stroke-endpoint--labeled'
        : 'design-stroke-select';
    const ariaLabel = options.ariaLabel || options.title || value;
    const disabled = options.disabled === true;
    const expanded = options.menuId ? designMenuIsOpen(options.menuId) : false;
    const menuAttrs = options.menuId
      ? ` role="combobox" data-design-menu-trigger="${escapeHtml(options.menuId)}" aria-controls="${escapeHtml(`design-select-menu-${options.menuId}`)}" aria-haspopup="${escapeHtml(options.popupRole || 'listbox')}" aria-expanded="${expanded ? 'true' : 'false'}"${disabled ? ' aria-disabled="true"' : ''}`
      : '';
    return `
      <button class="${className} design-stroke-control${expanded ? ' is-open' : ''}" type="button" title="${escapeHtml(options.title || value)}" aria-label="${escapeHtml(ariaLabel)}"${menuAttrs}>
        ${endpointPreview}
        ${iconMarkup}
        ${endpointPreview ? '' : `<span class="design-stroke-select-value">${escapeHtml(value)}</span>`}
        <span class="design-stroke-select-caret">${figmaIconMarkup('caretDown')}</span>
      </button>
    `;
  }

  function designStrokeWeightFieldMarkup(node) {
    const multiSelection = node?.__mixedSelection === true;
    const selectedWeights = multiSelection
      ? (node.__mixedSelectionEntries || []).map((entry) => {
          const selectedNode = entry?.inspectorNode || entry?.node || entry?.record || entry;
          return typeof selectedNode?.strokeWeight === 'number' && Number.isFinite(selectedNode.strokeWeight)
            ? Math.max(selectedNode.strokeWeight, 0)
            : 0;
        })
      : [];
    const fallbackValue = typeof node?.strokeWeight === 'number' && Number.isFinite(node.strokeWeight) ? node.strokeWeight : 0;
    const firstValue = selectedWeights.length ? selectedWeights[0] : fallbackValue;
    const mixedValue = selectedWeights.some((value) => Math.abs(value - firstValue) >= 0.001);
    const value = mixedValue ? '' : firstValue;
    const displayValue = mixedValue ? 'Mixed' : utils.formatMetric(value);
    const dataAttrs = designControlDataAttrs({
      property: 'strokeWeight',
      min: 0,
    });
    return `
      <label class="design-field design-field--stroke-weight" ${dataAttrs}>
        <div class="design-input design-input--stroke-weight" title="${escapeHtml(multiSelection ? 'Click to edit' : 'Drag to adjust. Shift = coarse, Alt = fine.')}" ${dataAttrs}>
          <span class="design-stroke-control-icon${multiSelection ? '' : ' is-scrubbable'}" ${multiSelection ? '' : dataAttrs}>${figmaIconMarkup('strokeWeightField')}</span>
          <strong>${escapeHtml(displayValue)}</strong>
        </div>
        <input class="design-inline-editor" type="text" value="${escapeHtml(String(value))}"${mixedValue ? ' placeholder="Mixed"' : ''} aria-label="Stroke weight">
      </label>
    `;
  }

  function designStrokeAdvancedPopoverMarkup(node, anchorRect) {
    const pencilToolPanel = node?.__pencilToolPanel === true;
    const mode = strokeSettingsMode(node);
    const style = strokeSettingsStyle(node);
    const widthProfile = strokeWidthProfile(node);
    const startCap = node?.strokeStartCap || node?.strokeCap || 'NONE';
    const endCap = node?.strokeEndCap || node?.strokeCap || 'NONE';
    const joinValue = String(node?.strokeJoin || 'MITER').trim().toUpperCase();
    const brushName = String(node?.strokeBrush || 'Heist');
    const scatterBrush = nativeLineBrushIsScatter(brushName);
    const activePenDraftEndpoint = activePenDraftEndpointControlAvailable(node);
    const endpointControlsAvailable = strokeEndpointControlsAvailable(node) || activePenDraftEndpoint;
    const joinControlsDisabled = activePenDraftEndpoint;
    const basicStyleExtraHeight = style === 'DASHED' ? 96 : style === 'CUSTOM' ? 64 : 0;
    const basicEndpointExtraHeight = endpointControlsAvailable ? 66 : 0;
    const basicJoinExtraHeight = !joinControlsDisabled && joinValue === 'MITER' ? 32 : 0;
    const expectedHeight = mode === 'DYNAMIC'
      ? (endpointControlsAvailable ? 258 : 192)
      : mode === 'BRUSH'
        ? (scatterBrush ? 349 : 221)
        : pencilToolPanel
          ? style === 'DASHED'
            ? 224
            : style === 'CUSTOM'
              ? 192
              : 160
        : 192 + basicEndpointExtraHeight + basicJoinExtraHeight + basicStyleExtraHeight;
    const position = typeof strokeSettingsPopoverPosition === 'function'
      ? strokeSettingsPopoverPosition(anchorRect, 240, expectedHeight)
      : designFlyoutPosition(anchorRect, 240, expectedHeight, 'right');
    const miterLimit = Math.max(Number(node?.miterLimit) || 4, 1.0001);
    const miterAngle = utils.formatMetric((2 * Math.asin(1 / miterLimit) * 180) / Math.PI);
    const styleLabel = STROKE_STYLE_OPTIONS.find((option) => option.value === style)?.label || 'Solid';
    const styleMenu = state.strokeSettingsSubmenu === 'style'
      ? strokeSettingsOptionList(STROKE_STYLE_OPTIONS, style, 'set-stroke-style', `design-stroke-settings-style-menu design-stroke-settings-style-menu--${style.toLowerCase()}`)
      : '';
    const widthProfileMenu = state.strokeSettingsSubmenu === 'width-profile'
      ? strokeSettingsWidthProfileMenu(widthProfile)
      : '';
    const startPointMenu = state.strokeSettingsSubmenu === 'stroke-settings-startpoint'
      ? strokeSettingsEndpointMenu(startCap, true)
      : '';
    const endPointMenu = state.strokeSettingsSubmenu === 'stroke-settings-endpoint'
      ? strokeSettingsEndpointMenu(endCap, false)
      : '';
    const widthProfileDisabled = style !== 'SOLID' || pencilToolPanel;
    const widthProfileRow = `<div class="design-stroke-settings-row"><span>Width profile</span><div class="design-stroke-settings-control-group">${strokeSettingsSelect('Width profile', strokeWidthProfileLabel(widthProfile), 'width-profile', { disabled: widthProfileDisabled, hideLabel: true, profile: true, icon: strokeSettingsWidthProfilePreview(widthProfile) })}<button type="button" class="design-stroke-settings-icon-button" aria-label="Flip width points"${widthProfile === 'UNIFORM' || widthProfileDisabled ? ' disabled aria-disabled="true"' : ''} data-design-menu-option="true" data-design-action="flip-stroke-width-profile" data-design-value="flip" data-design-keep-open="true"><svg width="24" height="24" fill="none" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12 6.5a.5.5 0 0 0-1 0v11a.5.5 0 0 0 1 0zM6 9.604a.75.75 0 0 1 1.28-.53l2.22 2.219a1 1 0 0 1 0 1.414l-2.22 2.22a.75.75 0 0 1-1.28-.53zm1 4.189L8.793 12 7 10.207zm10-4.19a.75.75 0 0 0-1.28-.53l-2.22 2.22a1 1 0 0 0 0 1.414l2.22 2.22a.75.75 0 0 0 1.28-.53zm-1 4.19L14.207 12 16 10.207z" clip-rule="evenodd"></path></svg></button>${widthProfileMenu}</div></div>`;
    const endpointsMarkup = `<div class="design-stroke-settings-divider" role="separator"></div><div class="design-stroke-settings-row design-stroke-settings-row--endpoints"><span>End points</span><div class="design-stroke-settings-endpoint-group"><span class="inspector-visually-hidden">Start point</span>${strokeSettingsEndpointSelect('Start point', startCap, 'stroke-settings-startpoint')}${startPointMenu}<span class="inspector-visually-hidden">End point</span>${strokeSettingsEndpointSelect('End point', endCap, 'stroke-settings-endpoint')}${endPointMenu}</div></div><div class="design-stroke-settings-endpoint-gap" aria-hidden="true"></div><div class="design-stroke-settings-divider" role="separator"></div>`;
    const basicStyleMarkup = `<div class="design-stroke-settings-row"><span>Style</span><div class="design-stroke-settings-control-group">${strokeSettingsSelect('Style', styleLabel, 'style', { icon: strokeSettingsStyleIcon(style) })}${styleMenu}</div></div>`;
    const pencilDashMarkup = style === 'DASHED'
      ? `<div class="design-stroke-settings-row"><span>Dash</span><label class="design-stroke-settings-pencil-dash-field"><input type="text" value="${escapeHtml(String(node?.dashPattern?.[0] ?? 4))}" aria-label="Dash" data-design-stroke-field="dashLength"></label></div><div class="design-stroke-settings-row"><span>Gap</span><label class="design-stroke-settings-pencil-dash-field"><input type="text" value="${escapeHtml(node?.dashPattern?.[1] !== undefined ? String(node.dashPattern[1]) : '')}" placeholder="${escapeHtml(String(node?.dashPattern?.[0] ?? 4))}" aria-label="Gap" data-design-stroke-field="dashGap"></label></div>`
      : style === 'CUSTOM'
        ? `<div class="design-stroke-settings-row"><span>Dashes</span><label class="design-stroke-settings-pencil-dash-field is-custom"><input type="text" role="spinbutton" value="${escapeHtml(formatDashPatternInput(node?.dashPattern) || '4, 8, 12, 16')}" placeholder="Dash, gap…" aria-label="Dashes" data-design-stroke-field="dashPattern"></label></div>`
        : '';
    const basicMarkup = pencilToolPanel
      ? `${basicStyleMarkup}${pencilDashMarkup}${widthProfileRow}`
      : `${basicStyleMarkup}${style === 'DASHED' ? `<div class="design-stroke-settings-row"><span>Dash</span><input class="design-stroke-settings-text-field is-dashed-value" type="text" value="${escapeHtml(String(node?.dashPattern?.[0] ?? 2))}" aria-label="Dash" data-design-stroke-field="dashLength"></div><div class="design-stroke-settings-row"><span>Gap</span><input class="design-stroke-settings-text-field is-dashed-value" type="text" value="${escapeHtml(node?.dashPattern?.[1] !== undefined ? String(node.dashPattern[1]) : '')}" placeholder="${escapeHtml(String(node?.dashPattern?.[0] ?? 2))}" aria-label="Gap" data-design-stroke-field="dashGap"></div><div class="design-stroke-settings-row"><span>Dash cap</span><div class="design-stroke-settings-radio-group" role="radiogroup" aria-label="Dash cap">${strokeSettingsRadio('NONE', '', String(node?.strokeDashCap || 'NONE').toUpperCase(), 'set-stroke-dash-cap', 'No dash cap')}${strokeSettingsRadio('SQUARE', '', String(node?.strokeDashCap || 'NONE').toUpperCase(), 'set-stroke-dash-cap', 'Dash cap square')}${strokeSettingsRadio('ROUND', '', String(node?.strokeDashCap || 'NONE').toUpperCase(), 'set-stroke-dash-cap', 'Dash cap round')}</div></div>` : style === 'CUSTOM' ? `<div class="design-stroke-settings-row"><span>Dashes</span><input class="design-stroke-settings-text-field" type="text" role="spinbutton" value="${escapeHtml(formatDashPatternInput(node?.dashPattern) || '2, 4, 6, 8')}" aria-label="Dashes" data-design-stroke-field="dashPattern"></div><div class="design-stroke-settings-row"><span>Dash cap</span><div class="design-stroke-settings-radio-group" role="radiogroup" aria-label="Dash cap">${strokeSettingsRadio('NONE', '', String(node?.strokeDashCap || 'NONE').toUpperCase(), 'set-stroke-dash-cap', 'No dash cap')}${strokeSettingsRadio('SQUARE', '', String(node?.strokeDashCap || 'NONE').toUpperCase(), 'set-stroke-dash-cap', 'Dash cap square')}${strokeSettingsRadio('ROUND', '', String(node?.strokeDashCap || 'NONE').toUpperCase(), 'set-stroke-dash-cap', 'Dash cap round')}</div></div>` : ''}${widthProfileRow}${endpointControlsAvailable ? endpointsMarkup : ''}<div class="design-stroke-settings-row"><span>Join</span><div class="design-stroke-settings-radio-group" role="radiogroup" aria-label="Join"${joinControlsDisabled ? ' aria-disabled="true"' : ''}><span class="inspector-visually-hidden">Join</span>${strokeSettingsRadio('MITER', '', joinValue, 'set-stroke-join', 'Miter', { disabled: joinControlsDisabled })}${strokeSettingsRadio('BEVEL', '', joinValue, 'set-stroke-join', 'Bevel', { disabled: joinControlsDisabled })}${strokeSettingsRadio('ROUND', '', joinValue, 'set-stroke-join', 'Round', { disabled: joinControlsDisabled })}</div></div>${!joinControlsDisabled && joinValue === 'MITER' ? `<div class="design-stroke-settings-row"><span>Miter angle</span><label class="design-stroke-settings-angle"><svg width="24" height="24" viewBox="0 0 24 24"><path fill="currentColor" d="M9 8.5a.5.5 0 0 0-1 0v7a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 0-1H13a4 4 0 0 0-4-4zM9 12v3h3a3 3 0 0 0-3-3"></path></svg><input type="text" value="${escapeHtml(miterAngle)}°" aria-label="Miter angle" data-design-stroke-field="miterAngle"></label></div>` : ''}`;
    const dynamicMarkup = `${strokeBrushScatterField('Frequency', 'dynamicFrequency', node?.strokeDynamicFrequency ?? 75, '%', 'frequency')}${strokeBrushScatterField('Wiggle', 'dynamicWiggle', node?.strokeDynamicWiggle ?? 30, '%', 'wiggle')}${strokeBrushScatterField('Smoothen', 'dynamicSmoothen', node?.strokeDynamicSmoothen ?? 50, '%', 'smoothen')}${endpointControlsAvailable ? endpointsMarkup : ''}`;
    const brushDirection = String(node?.strokeBrushDirection || 'FORWARD').toUpperCase();
    const brushPreset = nativeLineBrushPreset(brushName);
    const brushControlsMarkup = scatterBrush
      ? `${strokeBrushScatterField('Gap', 'brushGap', node?.strokeBrushGap ?? brushPreset.gap, '%', 'gap')}${strokeBrushScatterField('Wiggle', 'brushWiggle', node?.strokeBrushWiggle ?? brushPreset.wiggle, '%', 'wiggle')}${strokeBrushScatterField('Size jitter', 'brushSizeJitter', node?.strokeBrushSizeJitter ?? brushPreset.sizeJitter, '%', 'sizeJitter')}${strokeBrushScatterField('Angular jitter', 'brushAngularJitter', node?.strokeBrushAngularJitter ?? brushPreset.angularJitter, '°', 'angularJitter')}${strokeBrushScatterField('Rotation', 'brushRotation', node?.strokeBrushRotation ?? brushPreset.rotation, '°', 'rotation')}`
      : `<div class="design-stroke-settings-row"><span>Direction</span><div class="design-stroke-settings-radio-group design-stroke-settings-radio-group--direction" role="radiogroup" aria-label="Direction">${strokeSettingsRadio('REVERSE', 'Backward', brushDirection, 'set-stroke-brush-direction', 'Backward')}${strokeSettingsRadio('FORWARD', 'Forward', brushDirection, 'set-stroke-brush-direction', 'Forward')}</div></div>`;
    const brushMarkup = `<div class="design-stroke-settings-row design-stroke-settings-row--brush"><div class="design-stroke-settings-control-group">${strokeSettingsSelect('Brush', brushName, 'brush', { hideLabel: true, icon: `<img class="design-stroke-brush-sample" src="${escapeHtml(nativeLineBrushPreviewUrl(brushName))}" alt="${escapeHtml(brushName)}">` })}</div>${strokeSettingsBrushDialog(node, position, expectedHeight)}</div>${brushControlsMarkup}<div class="design-stroke-settings-divider design-stroke-settings-divider--brush"></div>${widthProfileRow}`;
    const brushModeClass = mode === 'BRUSH'
      ? (scatterBrush ? ' design-stroke-settings-popover--brush-scatter' : ' design-stroke-settings-popover--brush-stretch')
      : '';
    const modeClass = ` design-stroke-settings-popover--${mode.toLowerCase()}`;
    return `
      <div class="design-flyout-popover design-stroke-settings-popover${brushModeClass}${modeClass}" style="left:${position.left}px;top:${position.top}px;" role="dialog" aria-label="Stroke settings" tabindex="-1" data-stroke-settings-popover="true">
        <div class="design-stroke-settings-header" data-stroke-settings-drag-handle="true"><h2>Stroke settings</h2><button type="button" aria-label="Close" data-design-stroke-settings-close="true">${figmaIconMarkup('close')}</button></div>
        <div class="design-stroke-settings-body">
          <div class="design-stroke-settings-modes" role="radiogroup" aria-label="Stroke Type">${strokeSettingsRadio('BASIC', 'Basic', mode, 'set-stroke-type')}${strokeSettingsRadio('DYNAMIC', 'Dynamic', mode, 'set-stroke-type')}${strokeSettingsRadio('BRUSH', 'Brush', mode, 'set-stroke-type')}</div>
          ${mode === 'DYNAMIC' ? dynamicMarkup : mode === 'BRUSH' ? brushMarkup : basicMarkup}
        </div>
      </div>
    `;
  }

  function designStrokeIndividualPopoverMarkup(node, anchorRect) {
    const mode = strokeIndividualMode(node);
    const width = 116.890625;
    const height = 159;
    const left = Math.floor(Math.max(12, Math.min(anchorRect.right - width, window.innerWidth - width - 8)));
    const preferredTop = mode === 'CUSTOM' ? anchorRect.bottom - 1 : anchorRect.top - 90;
    const top = Math.max(8, Math.min(preferredTop, window.innerHeight - height - 8));
    const options = [
      ['ALL', 'All'],
      ['TOP', 'Top'],
      ['BOTTOM', 'Bottom'],
      ['LEFT', 'Left'],
      ['RIGHT', 'Right'],
      ['CUSTOM', 'Custom'],
    ];
    return `
      <div class="design-flyout-popover design-stroke-individual-menu" style="left:${left}px;top:${top}px;" role="menu" aria-label="Individual strokes">
        <span class="inspector-visually-hidden">Individual strokes</span>
        ${options.map(([value, label], index) => `${index === 5 ? '<div class="design-stroke-individual-separator" role="separator"></div>' : ''}<button class="design-stroke-individual-option${mode === value ? ' is-active' : ''}" type="button" role="menuitemradio" aria-checked="${mode === value ? 'true' : 'false'}" data-design-menu-option="true" data-design-action="set-stroke-sides" data-design-value="${value}">
          <span class="design-stroke-individual-check">${figmaIconMarkup('checkSmall')}</span>
          <span class="design-stroke-individual-icon">${strokeSideIconMarkup(value)}</span>
          <span>${label}</span>
        </button>`).join('')}
      </div>
    `;
  }

  function designStrokeSectionMarkup(node) {
    const strokes = Array.isArray(node.strokes) ? node.strokes : [];
    const hasStrokeControls = strokes.length > 0;
    const strokeAlign = designStrokeAlignLabel(node.strokeAlign);
    const startCap = node?.strokeStartCap || node?.strokeCap || 'NONE';
    const endCap = node?.strokeEndCap || node?.strokeCap || 'NONE';
    const showSwapEndpoints = String(startCap).trim().toUpperCase() !== String(endCap).trim().toUpperCase();
    const activePenDraftEndpoint = activePenDraftEndpointControlAvailable(node);
    const endpointControlsAvailable = strokeEndpointControlsAvailable(node) || activePenDraftEndpoint;
    const openAdvanced = designMenuIsOpen('stroke-advanced');
    const openIndividual = designMenuIsOpen('stroke-individual');
    const individualMode = strokeIndividualMode(node);
    const connectorSelection = String(node?.type || '').trim().toUpperCase() === 'CONNECTOR';
    const fillRenderer = fillSectionRenderer();
    const strokeAlignControl = designStrokeSelectMarkup(strokeAlign, {
      title: 'Stroke align',
      ariaLabel: `Stroke align: ${strokeAlign}`,
      menuId: 'stroke-align',
      disabled: connectorSelection,
    });
    const strokeWeightControl = designStrokeWeightFieldMarkup(node);
    return designSectionMarkup('stroke', 'Stroke', '', `
      <div class="design-stroke-panel">
        <div class="design-fill">
          ${strokes.length ? strokes.map((paint, index) => fillRenderer.designFillRowMarkup(paint, index, 'strokes', { node })).join('') : '<div class="design-paint-empty">Add a stroke for borders and outlines.</div>'}
        </div>
        ${hasStrokeControls ? `
          <div class="design-stroke-controls-row${connectorSelection ? ' design-stroke-controls-row--connector' : ''}">
            <div class="design-stroke-labeled-control"><span class="design-stroke-control-label">Position</span>${strokeAlignControl}</div>
            <div class="design-stroke-labeled-control"><span class="design-stroke-control-label">Weight</span>${strokeWeightControl}</div>
            <button class="design-stroke-icon-button${openAdvanced ? ' is-open' : ''}" type="button" title="Advanced stroke settings" aria-label="Advanced stroke settings" data-design-menu-trigger="stroke-advanced" aria-haspopup="dialog" aria-expanded="${openAdvanced ? 'true' : 'false'}">
              ${figmaIconMarkup('strokeAdvanced')}
            </button>
            ${endpointControlsAvailable ? '' : `<button class="design-stroke-icon-button${openIndividual ? ' is-open' : ''}" type="button" aria-label="Individual strokes" data-design-menu-trigger="stroke-individual" aria-haspopup="menu" aria-expanded="${openIndividual ? 'true' : 'false'}">
              ${figmaIconMarkup('strokeIndividual')}
            </button>`}
          </div>
          ${individualMode === 'CUSTOM' && !endpointControlsAvailable ? `<div class="design-stroke-side-fields">
            ${designStrokeSideWeightFieldMarkup(node, 'left', 'Left')}
            ${designStrokeSideWeightFieldMarkup(node, 'top', 'Top')}
            ${designStrokeSideWeightFieldMarkup(node, 'right', 'Right')}
            ${designStrokeSideWeightFieldMarkup(node, 'bottom', 'Bottom')}
          </div>` : ''}
          ${activePenDraftEndpoint ? `
            <div class="design-stroke-active-endpoint-row">
              ${designStrokeSelectMarkup(designStrokeEndpointLabel(endCap), {
                title: 'End point',
                ariaLabel: 'End point',
                icon: designStrokeEndpointIconName(endCap),
                menuId: 'stroke-endpoint',
              })}
            </div>
          ` : endpointControlsAvailable ? `
            <div class="design-stroke-endpoints-row${connectorSelection ? ' design-stroke-endpoints-row--connector' : ''}">
              ${connectorSelection ? '<div class="design-stroke-labeled-control"><span class="design-stroke-control-label">Start point</span>' : ''}${designStrokeSelectMarkup(designStrokeEndpointLabel(startCap), {
                title: 'Start point',
                ariaLabel: `Start point: ${designStrokeEndpointLabel(startCap)}`,
                icon: designStrokeEndpointIconName(startCap),
                endpointValue: startCap,
                menuId: 'stroke-startpoint',
              })}${connectorSelection ? '</div>' : ''}
              ${connectorSelection ? '<div class="design-stroke-labeled-control"><span class="design-stroke-control-label">End point</span>' : ''}${designStrokeSelectMarkup(designStrokeEndpointLabel(endCap), {
                title: 'End point',
                ariaLabel: `End point: ${designStrokeEndpointLabel(endCap)}`,
                icon: designStrokeEndpointIconName(endCap),
                endpointValue: endCap,
                menuId: 'stroke-endpoint',
              })}${connectorSelection ? '</div>' : ''}
              ${showSwapEndpoints ? `<button class="design-stroke-swap-endpoints" type="button" aria-label="Swap start and end points" data-design-action="swap-stroke-endpoints" data-design-value="swap">
                ${figmaIconMarkup('strokeSwapEndpoints')}
              </button>` : ''}
            </div>
          ` : ''}
        ` : ''}
      </div>
    `, fillRenderer.designFillHeaderActionsMarkup('strokes', 'stroke', {
      addLabel: strokes.length ? 'stroke fill' : 'stroke',
    }), {
      defaultOpen: strokes.length > 0,
      fixedOpen: strokes.length > 0,
      semanticHeading: true,
    });
  }

  function inspectStrokeSectionMarkup(selectionTarget) {
    const strokes = typeof normalizePaintList === 'function'
      ? normalizePaintList(selectionTarget?.strokes || [])
      : (Array.isArray(selectionTarget?.strokes) ? selectionTarget.strokes : []);
    return inspectorSectionMarkup('Stroke', strokes.length || selectionTarget?.strokeWeight
      ? `<div class="inspector-stack">
          ${rowMarkup('Weight', `${utils.formatMetric(selectionTarget?.strokeWeight || 0)} px`, selectionTarget?.strokeAlign ? `Align ${String(selectionTarget.strokeAlign).toLowerCase()}` : '')}
          ${strokes.map((paint, index) => {
            const color = paintDisplayColor(paint, 'rgba(255, 255, 255, 1)');
            return colorRowMarkup(
              strokes.length > 1 ? `${paintKindLabel(paint)} ${index + 1}` : paintKindLabel(paint),
              color,
              formatColorToken(color),
              paint.blendMode && paint.blendMode !== 'NORMAL' ? shortType(paint.blendMode) : ''
            );
          }).join('')}
        </div>`
      : '<div class="inspector-note">No stroke applied.</div>');
  }

  return {
    designStrokeAdvancedPopoverMarkup,
    designStrokeIndividualPopoverMarkup,
    designStrokeSectionMarkup,
    inspectStrokeSectionMarkup,
  };
}
