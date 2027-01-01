import { TYPOGRAPHY_ICON_PATHS as typographyFigmaIconPaths } from '../data/typography-icon-catalog.js';
import { createInspectorTypographyPresentation, typographyVerticalAlignment } from '../viewer-app/inspector-typography-presentation.js';
import { createTypographySettingsPresentation } from '../viewer-app/inspector-typography-settings.js';
import { readTypographyStyleCatalog } from '../viewer-app/inspector-typography-styles.js';
import { TYPOGRAPHY_NUMBER_VARIABLE_PROPERTIES, TYPOGRAPHY_NUMBER_VARIABLE_SETS, readTypographyFontStyleVariables } from '../viewer-app/inspector-typography-variables.js';
import { typographyMetricDisplayValue } from '../viewer-app/typography-mutation-utils.js';
import { textTruncationEnabled } from '../viewer-app/text-truncation.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { variableDefinitionAvailableForBinding } from '../data/variable-lifecycle.js';
import {
  typographyVariableBindingForProperty,
  typographyVariableFieldsForProperty,
  typographyVariableMenuIdForProperty,
} from './typography-variable-binding-utils.js';

export function createTypographySectionRenderer(context) {
  const {
    state,
    activeTextStyleEditorId = () => null,
    utils,
    escapeHtml,
    figmaIconMarkup,
    designSectionMarkup,
    designControlDataAttrs,
    designMenuIsOpen,
    designSelectMenuPopoverMarkup,
    designInspectorSidePopoverPosition,
    isTextDesignSelection,
    primaryFontFamily,
    fontFamilyCssValue,
    fontAvailability,
    lineHeightCss,
    letterSpacingCss,
    textFontWeight,
    textRangeTypographySummary,
    styleNameForRef,
    styleRefLookupKey,
    resolveStyleNode,
    localStyleNodes,
    variables = [],
    variableById,
    variableCollectionById,
    nodeById,
    variablePickerPopoverPosition,
    variableResolvedType,
    designVariableDisplayName,
    designVariableLeafName,
    designVariableCollectionName,
    designVariableValueLabel,
    designDimensionVariableValueLabel,
    rgbaToHex,
    TEXT_STYLE_PRESETS,
  } = context;

  const fontFamilyStacks = context.fontFamilyStacks || {};
  const installedFontFamilies = Array.isArray(context.installedFontFamilies) ? context.installedFontFamilies : [];
  const embeddedFontFamilies = Array.isArray(context.embeddedFontFamilies) ? context.embeddedFontFamilies : [];

  const typographyPresentation = createInspectorTypographyPresentation({
    isText: isTextDesignSelection, primaryFamily: primaryFontFamily,
    formatMetric: utils.formatMetric, fontAvailability,
    installedFamilies: installedFontFamilies, embeddedFamilies: embeddedFontFamilies,
    familyStacks: fontFamilyStacks, styleNameForRef, resolveStyle: resolveStyleNode,
    rangeSummary: textRangeTypographySummary, variableById, nodeById,
    variableDisplayName: designVariableDisplayName,
  });
  const settingsPresentation = createTypographySettingsPresentation({
    isText: isTextDesignSelection, linked: designTypographyUsesStyleRef, format: utils.formatMetric,
    decoration: designTextDecorationValue, textCase: designTextCaseValue, listStyle: designTextListStyleValue,
    verticalTrim: designTextVerticalTrimValue, truncation: designTextTruncationValue, position: designTextPositionValue,
    underlineStyle: designUnderlineStyleValue, underlineColor: designUnderlineColorPresentation,
    family: fontFamilyCssValue, weight: textFontWeight, lineHeight: lineHeightCss, spacing: letterSpacingCss,
  });

  function typographyFigmaIconMarkup(name, options = {}) {
    const path = typographyFigmaIconPaths[name];
    if (!path) {
      return figmaIconMarkup(name);
    }
    const size = options.size === 16 ? 16 : 24;
    const fillRule = ['textLeft', 'textCenter', 'textRight', 'textJustify', 'decorationNone', 'decorationUnderline', 'underlineDotted', 'underlineWavy', 'back'].includes(name)
      ? ' fill-rule="evenodd" clip-rule="evenodd"'
      : '';
    return `<svg width="${size}" height="${size}" fill="none" viewBox="0 0 ${size} ${size}" data-fpl-icon-size="${size}" aria-hidden="true"><path fill="var(--fpl-icon-color, var(--color-icon))"${fillRule} d="${path}"></path></svg>`;
  }


  function designTypographyFilteredFontFamilies() {
    return typographyPresentation.fontFamilies({ query: state.designFontFamilySearch,
      dirty: state.designFontFamilySearchDirty, fontSet: state.designFontSet });
  }

  function designTypographyHasMissingFont(node) { return typographyPresentation.missingFont(node); }

  function designTypographyMetricLabel(value, unit, fallback = '0') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return fallback;
    }
    return `${utils.formatMetric(value)}${unit === 'PERCENT' ? '%' : ''}`;
  }

  function designTypographyLineHeightLabel(node) {
    return typographyMetricDisplayValue(node, 'lineHeight');
  }


  function designTypographyStyleLabel(node) { return typographyPresentation.styleLabel(node); }

  function designTypographyStylePresentationLabel(node) { return typographyPresentation.fontStyleLabel(node); }


  function designTypographyStyleRefName(node) { return typographyPresentation.styleName(node); }

  function designTypographyUsesStyleRef(node) {
    return !!designTypographyStyleRefName(node);
  }

  function designTypographyStyleOptions(node) { return typographyPresentation.fontStyles(node); }

  function designChoiceButtonMarkup(item, options = {}) {
    const normalize = (value) => String(value || '').trim().toUpperCase();
    const activeValue = normalize(options.activeValue);
    const value = String(item?.value || item?.label || '').trim();
    const isActive = activeValue === normalize(value);
    const attrs = [
      'data-design-menu-option="true"',
      `data-design-action="${escapeHtml(options.action || '')}"`,
      `data-design-value="${escapeHtml(value)}"`,
      'data-design-keep-open="true"',
    ];
    if (options.disabled) {
      attrs.push('disabled');
    }
    if (options.property) {
      attrs.push(`data-design-property="${escapeHtml(options.property)}"`);
    }
    if (typeof options.index === 'number') {
      attrs.push(`data-design-index="${escapeHtml(options.index)}"`);
    }
    if (options.role) {
      attrs.push(`role="${escapeHtml(options.role)}"`);
      if (options.role === 'radio') {
        attrs.push(`aria-checked="${isActive ? 'true' : 'false'}"`);
      }
    }
    const iconMarkup = item?.icon ? typographyFigmaIconMarkup(item.icon) : '';
    return `
        <button class="design-choice-button${isActive ? ' is-active' : ''}" type="button" title="${escapeHtml(item?.title || item?.label || value)}" ${attrs.join(' ')}>
          ${iconMarkup}
          ${item?.label ? `<span>${escapeHtml(item.label)}</span>` : ''}
        </button>
      `;
  }

  function designTypographySelectFieldMarkup(value, editorValue, options = {}) {
    const dataAttrs = designControlDataAttrs({
      property: options.property,
      min: options.min,
      step: options.step,
    });
    const ariaLabel = `${options.ariaLabel || options.property || 'Value'}: ${value} px`;
    const variableButton = designTypographyMetricVariableButtonMarkup(options.property, options.node);
    return `
        <label class="design-field design-field--persistent-editor design-typography-font-size-field" ${dataAttrs} role="listbox" aria-label="${escapeHtml(ariaLabel)}">
          <span class="inspector-visually-hidden">${escapeHtml(options.ariaLabel || 'Font size')}</span>
          <div class="design-input" ${dataAttrs}>
            <input class="design-inline-editor" type="text" value="${escapeHtml(String(editorValue ?? ''))}" aria-label="${escapeHtml(ariaLabel)}" role="combobox" aria-haspopup="listbox" aria-expanded="false" autocomplete="off" spellcheck="false">
            <span class="design-typography-font-size-caret" aria-hidden="true">${figmaIconMarkup('caretDown')}</span>
            ${variableButton}
          </div>
        </label>
      `;
  }

  function designTypographyCompactFieldMarkup(value, editorValue, options = {}) {
    const dataAttrs = designControlDataAttrs({
      property: options.property,
      min: options.min,
      step: options.step,
    });
    const variableButton = designTypographyMetricVariableButtonMarkup(options.property, options.node);
    return `
        <div class="design-field design-field--persistent-editor design-typography-compact-field" ${dataAttrs}>
          <span class="inspector-visually-hidden">${escapeHtml(options.ariaLabel || options.property || 'Value')}</span>
          <div class="design-input" ${dataAttrs}>
            <span class="design-typography-input-icon is-scrubbable" aria-hidden="true" ${dataAttrs}>${figmaIconMarkup(options.icon)}</span>
            <input class="design-inline-editor" type="text" value="${escapeHtml(String(editorValue ?? ''))}" aria-label="${escapeHtml(options.ariaLabel || options.property || 'Value')}" autocomplete="off" spellcheck="false">
            ${variableButton}
          </div>
        </div>
      `;
  }

  function designTypographyMetricVariableOptions(query = '', property = '') {
    const normalizedQuery = String(query || '').trim().toLowerCase();
    const acceptedScope = {
      fontSize: 'FONT_SIZE',
      fontWeight: 'FONT_WEIGHT',
      lineHeight: 'LINE_HEIGHT',
      letterSpacing: 'LETTER_SPACING',
      paragraphSpacing: 'PARAGRAPH_SPACING',
      paragraphIndent: 'PARAGRAPH_INDENT',
    }[property] || '';
    return variables
      .filter((variable) => ['FLOAT', 'NUMBER'].includes(variableResolvedType(variable)))
      // Publishing visibility only controls library distribution. Local
      // variables remain applicable inside their source file even when hidden
      // from publishing; only deleted definitions leave the picker.
      .filter((variable) => variableDefinitionAvailableForBinding(variable, variableCollectionById))
      .filter((variable) => {
        const scopes = Array.isArray(variable?.scopes)
          ? variable.scopes.map((scope) => String(scope || '').trim().toUpperCase())
          : [];
        return !scopes.length || scopes.includes('ALL_SCOPES') || (acceptedScope && scopes.includes(acceptedScope));
      })
      .filter((variable) => !normalizedQuery || [
        designVariableDisplayName(variable),
        designVariableCollectionName(variable),
        designVariableValueLabel(variable),
      ].join(' ').toLowerCase().includes(normalizedQuery))
      .sort((left, right) => {
        const leftPosition = String(left?.sortPosition || '');
        const rightPosition = String(right?.sortPosition || '');
        if (leftPosition === rightPosition) return 0;
        if (!leftPosition) return 1;
        if (!rightPosition) return -1;
        return leftPosition < rightPosition ? -1 : 1;
      })
      .slice(0, 96);
  }

  function designTypographyMetricVariableButtonMarkup(property, node) {
    const binding = typographyPresentation.metricBinding(node, property);
    if (!binding) return '';
    const menuId = binding.menuId;
    const expanded = designMenuIsOpen(menuId);
    const active = binding.active;
    return `
      <button class="design-typography-metric-variable-button${active ? ' is-bound' : ''}${expanded ? ' is-open' : ''}" type="button" data-design-menu-trigger="${escapeHtml(menuId)}" aria-label="Apply variable" aria-haspopup="dialog" aria-expanded="${expanded ? 'true' : 'false'}" tabindex="-1">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="m2 3.693 4-2.31 4 2.31v4.619l-4 2.31-4-2.31zM6 .23l5 2.887V8.89l-5 2.887L1 8.89V3.116zM7 6c0 .553-.448 1-1 1-.552 0-1-.447-1-1 0-.552.448-1 1-1 .552 0 1 .448 1 1"/></svg>
      </button>
    `;
  }

  function designTypographyMetricVariableRowMarkup(variable, property, activeVariableId, node) {
    const valueLabel = designDimensionVariableValueLabel(variable, node) || designVariableValueLabel(variable);
    const collectionName = designVariableCollectionName(variable);
    const isActive = String(activeVariableId || '') === String(variable.id || '');
    return `
      <button class="design-layout-guide-variable-row${isActive ? ' is-active' : ''}" type="button" role="option" aria-selected="${isActive ? 'true' : 'false'}" data-design-menu-option="true" data-design-action="set-typography-metric-variable" data-design-property="${escapeHtml(property)}" data-design-value="${escapeHtml(variable.id)}">
        <span class="design-layout-guide-variable-token">${figmaIconMarkup('variableNumber')}</span>
        <span class="design-layout-guide-variable-name" title="${escapeHtml(designVariableDisplayName(variable))}">${escapeHtml(designVariableLeafName(variable))}</span>
        <span class="design-layout-guide-variable-meta" title="${escapeHtml([collectionName, valueLabel].filter(Boolean).join(' · '))}">${escapeHtml(valueLabel || collectionName)}</span>
        <span class="design-layout-guide-variable-check">${isActive ? figmaIconMarkup('checkSmall') : ''}</span>
      </button>
    `;
  }

  function readTypographyNumberVariables(node, { property, query = '', set = 'ALL_LIBRARIES' } = {}) {
    if (!TYPOGRAPHY_NUMBER_VARIABLE_PROPERTIES.includes(property)) return null;
    const activeId = typographyVariableBindingForProperty(node, property)?.aliasId || '';
    const options = set.startsWith('LIBRARY_') ? [] : designTypographyMetricVariableOptions(query, property);
    return Object.freeze({ sets: TYPOGRAPHY_NUMBER_VARIABLE_SETS, activeId, rows: Object.freeze(options.map(variable => Object.freeze({
      id: String(variable.id), name: designVariableDisplayName(variable), leaf: designVariableLeafName(variable),
      collection: designVariableCollectionName(variable),
      value: designDimensionVariableValueLabel(variable, node) || designVariableValueLabel(variable),
      selected: String(variable.id) === activeId,
    }))) });
  }

  function designTypographyMetricVariableMenuMarkup(anchorRect, node, property) {
    if (!anchorRect || !typographyVariableFieldsForProperty(property).length) {
      return '';
    }
    const propertyLabel = {
      fontSize: 'Font size',
      fontWeight: 'Font weight',
      lineHeight: 'Line height',
      letterSpacing: 'Letter spacing',
      paragraphSpacing: 'Paragraph spacing',
      paragraphIndent: 'Paragraph indent',
    }[property] || 'Typography';
    const width = 216;
    const height = Math.min(387, Math.max(220, window.innerHeight - 24));
    const menuId = typographyVariableMenuIdForProperty(property);
    const position = variablePickerPopoverPosition(menuId, anchorRect, width, height);
    if (!state.variablePickerPopoverPositions?.[menuId]) {
      position.left = utils.clamp(anchorRect.right - width - 1, 12, Math.max(12, window.innerWidth - width - 12));
      position.top = utils.clamp(window.innerHeight - height - 16, 12, Math.max(12, window.innerHeight - height - 12));
    }
    const query = String(state.designVariableSearch || '');
    const variableSetFilter = String(state.designVariableSetFilter || 'ALL_LIBRARIES');
    const activeVariableId = typographyVariableBindingForProperty(node, property)?.aliasId || '';
    const options = variableSetFilter.startsWith('LIBRARY_')
      ? []
      : designTypographyMetricVariableOptions(query, property);
    const groups = [];
    const byCollection = new Map();
    options.forEach((variable) => {
      const collectionName = designVariableCollectionName(variable);
      if (!byCollection.has(collectionName)) {
        byCollection.set(collectionName, []);
        groups.push(collectionName);
      }
      byCollection.get(collectionName).push(variable);
    });
    const rows = options.length
      ? groups.map((collectionName) => `
          <div class="design-layout-guide-variable-group">${escapeHtml(collectionName)}</div>
          ${byCollection.get(collectionName).map((variable) => designTypographyMetricVariableRowMarkup(variable, property, activeVariableId, node)).join('')}
        `).join('')
      : '<div class="design-layout-guide-variable-empty">No matching number variables</div>';
    const variableSetOptions = [
      { value: 'ALL_LIBRARIES', label: 'All libraries' },
      { separator: true },
      { value: 'CREATED_IN_FILE', label: 'Created in this file' },
      { separator: true },
      { value: 'LIBRARY_IOS_27', label: 'iOS and iPadOS 27', library: true },
      { value: 'LIBRARY_MATERIAL_3', label: 'Material 3 Design Kit', library: true },
      { value: 'LIBRARY_SIMPLE_SYSTEM', label: 'Simple Design System', library: true },
    ];
    const variableSetLabel = variableSetOptions.find((option) => option.value === variableSetFilter)?.label || 'All libraries';
    const variableSetMenu = state.designVariableSetMenuOpen
      ? `
          <div class="design-variable-set-menu" id="${escapeHtml(`${menuId}-variable-set-menu`)}" role="listbox" aria-label="Variable set options">
            ${variableSetOptions.map((option) => {
              if (option.separator) return '<div class="design-variable-set-menu-separator" role="separator"></div>';
              const selected = option.value === variableSetFilter;
              return `
                <button class="design-variable-set-menu-option${selected ? ' is-selected' : ''}" type="button" role="option" aria-selected="${selected ? 'true' : 'false'}" data-design-variable-set-option="${escapeHtml(option.value)}">
                  <span class="design-variable-set-menu-check">${figmaIconMarkup('checkSmall')}</span>
                  <span class="design-variable-set-menu-label">${escapeHtml(option.label)}${option.library ? '<svg class="design-variable-set-menu-library-icon" width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M12.01 5.694a.75.75 0 0 1 .991.71v4.287c0 .379-.215.724-.553.894l-4.723 2.362a.5.5 0 0 1-.448 0l-4.723-2.362a1 1 0 0 1-.555-.894V6.404c0-.522.518-.873.993-.71l.094.04L7.5 7.94l4.414-2.207zM3 10.691l4 2V8.808l-4-2zm5-1.882v3.881l4-1.999V6.81zM7.501 2a2 2 0 1 1-.002 4.002A2 2 0 0 1 7.501 2m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2"/></svg>' : ''}</span>
                </button>
              `;
            }).join('')}
          </div>
        `
      : '';
    return `
      <div class="design-flyout-popover design-layout-guide-variable-menu design-layout-dimension-variable-menu design-typography-metric-variable-menu" style="left:${position.left}px;top:${position.top}px;width:${width}px;height:${height}px;" role="dialog" aria-label="${escapeHtml(propertyLabel)} variable menu" tabindex="-1" data-variable-picker-popover="${escapeHtml(menuId)}">
        <div class="design-layout-guide-variable-head" data-variable-picker-drag-handle="${escapeHtml(menuId)}">
          <button class="design-layout-guide-variable-close" type="button" title="Close" aria-label="Close" data-design-variable-picker-close="true">${figmaIconMarkup('close')}</button>
        </div>
        <label class="design-layout-guide-variable-search">
          ${figmaIconMarkup('searchSmall')}
          <input class="design-layout-guide-variable-search-input" type="text" value="${escapeHtml(query)}" placeholder="Search" aria-label="Search" data-design-variable-search="true" autocomplete="off" spellcheck="false">
        </label>
        <div class="design-layout-guide-variable-set">
          <div class="design-layout-guide-variable-set-field">
            <div class="design-layout-guide-variable-set-label">Variable set</div>
            <button class="design-layout-guide-variable-set-trigger" type="button" role="combobox" aria-label="Variable set" aria-haspopup="listbox" aria-controls="${escapeHtml(`${menuId}-variable-set-menu`)}" aria-expanded="${state.designVariableSetMenuOpen ? 'true' : 'false'}" data-design-variable-set-trigger="true"><span>${escapeHtml(variableSetLabel)}</span>${figmaIconMarkup('caretDown')}</button>
          </div>
          <div class="design-layout-guide-variable-set-actions">
            <button class="design-layout-guide-variable-set-new" type="button" title="New variable" aria-label="New variable" data-design-menu-option="true" data-design-action="set-typography-metric-variable" data-design-property="${escapeHtml(property)}" data-design-value="create">${figmaIconMarkup('plus')}</button>
          </div>
        </div>
        ${variableSetMenu}
        <div class="design-layout-guide-variable-list" role="listbox" aria-label="${escapeHtml(propertyLabel)} variables">${rows}</div>
      </div>
    `;
  }

  function activeTextStylePresetId(node) {
    const fontSize = Number(node?.fontSize) || 0;
    const lineHeight = typeof node?.lineHeight === 'number'
      ? Number(node.lineHeight)
      : Math.round(Math.max(fontSize, 1) * 1.4);
    const fontStyle = designTypographyStyleLabel(node).toUpperCase();
    return TEXT_STYLE_PRESETS.find((preset) =>
      preset.fontSize === fontSize &&
      preset.lineHeight === lineHeight &&
      String(preset.fontStyle || '').trim().toUpperCase() === fontStyle
    )?.id || '';
  }

  function designTextDecorationValue(node) {
    const token = String(node?.textDecoration || 'NONE').trim().toUpperCase();
    return token === 'UNDERLINE' || token === 'STRIKETHROUGH' ? token : 'NONE';
  }

  function designTextCaseValue(node) {
    const token = String(node?.textCase || 'ORIGINAL').trim().toUpperCase();
    return ['UPPER', 'LOWER', 'TITLE', 'SMALL_CAPS'].includes(token) ? token : 'ORIGINAL';
  }

  function designTextListStyleValue(node) {
    const token = String(node?.textListStyle || node?.listStyle || 'NONE').trim().toUpperCase();
    return ['BULLETED', 'NUMBERED'].includes(token) ? token : 'NONE';
  }

  function designTextVerticalTrimValue(node) {
    const token = String(node?.textVerticalTrim || 'OFF').trim().toUpperCase();
    return token === 'TRIM' || token === 'CAP_HEIGHT' ? 'TRIM' : 'OFF';
  }

  function designTextTruncationValue(node) {
    return textTruncationEnabled(node) ? 'TRUNCATE' : 'NONE';
  }

  function designTextDirectionValue(node) {
    const token = String(node?.paragraphDirection || node?.textDirection || node?.direction || '').trim().toUpperCase();
    return token === 'RTL' || token === 'RIGHT_TO_LEFT' ? 'RTL' : 'LTR';
  }

  function designTextVerticalAlignValue(node) { return typographyVerticalAlignment(node); }

  function designTypographyPreviewText() {
    return 'Preview';
  }

  function designTextPositionValue(node) {
    const token = String(node?.textPosition || node?.baselineShift || 'NORMAL').trim().toUpperCase();
    if (token === 'SUB' || token === 'SUBSCRIPT') {
      return 'SUBSCRIPT';
    }
    if (token === 'SUPER' || token === 'SUPERSCRIPT') {
      return 'SUPERSCRIPT';
    }
    return 'NORMAL';
  }

  function designTypeSettingsChoiceMarkup(item, options = {}) {
    const normalize = (value) => String(value || '').trim().toUpperCase();
    const value = String(item?.value || '').trim();
    const isDisabled = options.disabled || item?.disabled;
    const isActive = (
      !isDisabled
      || options.preserveDisabledSelection === true
    ) && normalize(value) === normalize(options.activeValue);
    const attrs = [
      'data-design-menu-option="true"',
      `data-design-action="${escapeHtml(options.action || '')}"`,
      `data-design-value="${escapeHtml(value)}"`,
      'data-design-keep-open="true"',
    ];
    if (isDisabled) {
      attrs.push('aria-readonly="true"', 'aria-disabled="true"', 'disabled');
    }
    if (options.property) {
      attrs.push(`data-design-property="${escapeHtml(options.property)}"`);
    }
    return `
        <button class="design-type-settings-choice${isActive ? ' is-active' : ''}" type="button" role="radio" aria-checked="${isActive ? 'true' : 'false'}" aria-label="${escapeHtml(item.label)}" title="${escapeHtml(item.label)}" ${attrs.join(' ')}>
          ${typographyFigmaIconMarkup(item.icon)}
        </button>
      `;
  }

  function designTypeSettingsRowMarkup(label, items, options = {}) {
    return `
        <div class="design-type-settings-row${options.trailingMarkup ? ' has-trailing' : ''}${options.rowClass ? ` ${escapeHtml(options.rowClass)}` : ''}">
          <span class="design-type-settings-label">${escapeHtml(label)}</span>
          <div class="design-type-settings-control" role="radiogroup" aria-label="${escapeHtml(label)}" ${options.disabled ? 'aria-readonly="true" aria-disabled="true"' : ''}>
            ${items.map((item) => designTypeSettingsChoiceMarkup(item, options)).join('')}
          </div>
          ${options.trailingMarkup || ''}
        </div>
      `;
  }

  function designTypeSettingsParagraphSpacingMarkup(node) {
    return `
        <label class="design-type-settings-row design-type-settings-row--field">
          <span class="design-type-settings-label">Paragraph spacing</span>
          <span class="design-type-settings-field-shell">
            <input class="design-type-settings-field" type="text" value="${escapeHtml(utils.formatMetric(Number(node?.paragraphSpacing) || 0))}" data-design-typography-field="paragraphSpacing" aria-label="Paragraph spacing">
          </span>
        </label>
      `;
  }

  function designTypeSettingsTextChoiceMarkup(item, options = {}) {
    const normalize = (value) => String(value || '').trim().toUpperCase();
    const value = String(item?.value || '').trim();
    const isActive = normalize(value) === normalize(options.activeValue);
    return `
        <button class="design-type-settings-text-choice${isActive ? ' is-active' : ''}" type="button" role="radio" aria-checked="${isActive ? 'true' : 'false'}" data-design-menu-option="true" data-design-action="${escapeHtml(options.action || '')}" data-design-value="${escapeHtml(value)}" data-design-keep-open="true">
          ${escapeHtml(item.label || value)}
        </button>
      `;
  }

  function designTypeSettingsFieldMarkup(label, value, property) {
    return `
        <label class="design-type-settings-field-row">
          <span class="design-type-settings-label">${escapeHtml(label)}</span>
          <input class="design-type-settings-field" type="text" value="${escapeHtml(String(value ?? ''))}" data-design-typography-field="${escapeHtml(property)}" aria-label="${escapeHtml(label)}">
        </label>
      `;
  }

  function designTypographyDetachedBasicsMarkup(node) {
    return `
        <div class="design-type-settings-tabpanel design-type-settings-tabpanel--basics" role="tabpanel" aria-label="Basics">
          <div class="design-type-settings-panel">
            ${designTypeSettingsRowMarkup('Alignment', [
              { value: 'LEFT', icon: 'textLeft', label: 'Text align left' },
              { value: 'CENTER', icon: 'textCenter', label: 'Text align center' },
              { value: 'RIGHT', icon: 'textRight', label: 'Text align right' },
              { value: 'JUSTIFY', icon: 'textJustify', label: 'Text align justified' },
            ], { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: String(node?.textAlignHorizontal || 'LEFT').toUpperCase() })}
            ${designTypeSettingsRowMarkup('Decoration', [
              { value: 'NONE', icon: 'decorationNone', label: 'None' },
              { value: 'UNDERLINE', icon: 'decorationUnderline', label: 'Underline' },
              { value: 'STRIKETHROUGH', icon: 'decorationStrikethrough', label: 'Strikethrough' },
            ], {
              action: 'set-text-decoration',
              activeValue: designTextDecorationValue(node),
              trailingMarkup: `<button class="design-type-settings-drill-in" type="button" title="Underline details" aria-label="Underline details" data-design-type-settings-action="underline-details">${typographyFigmaIconMarkup('caretRight', { size: 16 })}</button>`,
            })}
            ${designTypeSettingsRowMarkup('Case', [
              { value: 'ORIGINAL', icon: 'caseAsTyped', label: 'As typed' },
              { value: 'UPPER', icon: 'caseUpper', label: 'Uppercase' },
              { value: 'LOWER', icon: 'caseLower', label: 'Lowercase' },
              { value: 'TITLE', icon: 'caseTitle', label: 'Title case' },
              { value: 'SMALL_CAPS', icon: 'caseSmallCaps', label: 'Font doesn\'t support small caps', disabled: true },
            ], { action: 'set-text-case', activeValue: designTextCaseValue(node) })}
          </div>
          <div class="design-type-settings-panel design-type-settings-panel--spaced">
            ${designTypeSettingsRowMarkup('Vertical trim', [
              { value: 'OFF', icon: 'verticalTrimStandard', label: 'Standard' },
              { value: 'TRIM', icon: 'verticalTrimCap', label: 'Cap height to baseline' },
            ], { action: 'set-text-vertical-trim', activeValue: designTextVerticalTrimValue(node) })}
            ${designTypeSettingsRowMarkup('List style', [
              { value: 'NONE', icon: 'decorationNone', label: 'No list' },
              { value: 'BULLETED', icon: 'listBulleted', label: 'Bulleted list' },
              { value: 'NUMBERED', icon: 'listNumbered', label: 'Numbered list' },
            ], { action: 'set-text-list-style', activeValue: designTextListStyleValue(node) })}
            ${designTypeSettingsParagraphSpacingMarkup(node)}
            ${designTypeSettingsRowMarkup('Truncate text', [
              { value: 'NONE', icon: 'decorationNone', label: 'No truncation' },
              { value: 'TRUNCATE', icon: 'truncateEnd', label: 'Truncation enabled' },
            ], { action: 'set-text-truncation', activeValue: designTextTruncationValue(node) })}
          </div>
        </div>
      `;
  }

  function designTypographyStyleDefinitionBasicsMarkup(node) {
    return `
        <div class="design-type-settings-tabpanel design-type-settings-tabpanel--basics" role="tabpanel" aria-label="Basics">
          <div class="design-type-settings-panel">
            ${designTypeSettingsRowMarkup('Decoration', [
              { value: 'NONE', icon: 'decorationNone', label: 'None' },
              { value: 'UNDERLINE', icon: 'decorationUnderline', label: 'Underline' },
              { value: 'STRIKETHROUGH', icon: 'decorationStrikethrough', label: 'Strikethrough' },
            ], {
              action: 'set-text-decoration',
              activeValue: designTextDecorationValue(node),
              trailingMarkup: `<button class="design-type-settings-drill-in" type="button" title="Underline details" aria-label="Underline details" data-design-type-settings-action="underline-details">${typographyFigmaIconMarkup('caretRight', { size: 16 })}</button>`,
            })}
            ${designTypeSettingsRowMarkup('Case', [
              { value: 'ORIGINAL', icon: 'caseAsTyped', label: 'As typed' },
              { value: 'UPPER', icon: 'caseUpper', label: 'Uppercase' },
              { value: 'LOWER', icon: 'caseLower', label: 'Lowercase' },
              { value: 'TITLE', icon: 'caseTitle', label: 'Title case' },
              { value: 'SMALL_CAPS', icon: 'caseSmallCaps', label: 'Font doesn\'t support small caps', disabled: true },
            ], { action: 'set-text-case', activeValue: designTextCaseValue(node) })}
          </div>
          <div class="design-type-settings-panel design-type-settings-panel--spaced">
            ${designTypeSettingsRowMarkup('Vertical trim', [
              { value: 'OFF', icon: 'verticalTrimStandard', label: 'Standard' },
              { value: 'TRIM', icon: 'verticalTrimCap', label: 'Cap height to baseline' },
            ], { action: 'set-text-vertical-trim', activeValue: designTextVerticalTrimValue(node) })}
            ${designTypeSettingsFieldMarkup('List spacing', utils.formatMetric(Number(node?.listSpacing) || 0), 'listSpacing')}
            ${designTypeSettingsParagraphSpacingMarkup(node)}
          </div>
        </div>
      `;
  }

  function designTypographyDetachedDetailsMarkup(node) {
    const featureValue = (key, fallback = false) => {
      const features = node?.textFeatures || node?.fontFeatures || node?.fontFeatureSettings || {};
      return Object.prototype.hasOwnProperty.call(features, key) ? features[key] !== false : fallback;
    };
    const toggleRow = (label, property, enabled, action = 'set-text-feature') => designTypeSettingsRowMarkup(label, [
      { value: 'DISABLED', icon: 'decorationNone', label: 'Disabled' },
      { value: 'ENABLED', icon: 'featureEnabled', label: 'Enabled' },
    ], {
      action,
      property,
      activeValue: enabled ? 'ENABLED' : 'DISABLED',
      rowClass: `design-type-settings-row--feature-toggle${label === 'Disambiguation without slashed zero' ? ' is-multiline' : ''}`,
    });
    const featureSection = (label, rows) => `
        <fieldset class="design-type-settings-feature-section" aria-label="${escapeHtml(label)}">
          <legend class="design-type-settings-feature-title">${escapeHtml(label)}</legend>
          ${rows.join('')}
        </fieldset>
      `;
    const stylisticSets = [
      ['Stylistic alternates', 'salt'],
      ['Open digits', 'ss01'],
      ['Disambiguation', 'ss02'],
      ['r curves into round neighbors', 'ss03'],
      ['Disambiguation without slashed zero', 'ss04'],
    ];
    const characterVariants = [
      ['Alternate one', 'cv01'],
      ['Open four', 'cv02'],
      ['Open six', 'cv03'],
      ['Open nine', 'cv04'],
      ['Lower-case L with tail', 'cv05'],
      ['r with curved tail', 'cv06'],
      ['Alternate German double s', 'cv07'],
      ['Upper-case i with serif', 'cv08'],
      ['Flat-top three', 'cv09'],
      ['Captital G with spur', 'cv10'],
      ['Single-storey a', 'cv11'],
    ];
    return `
        <div class="design-type-settings-tabpanel design-type-settings-tabpanel--details" role="tabpanel" aria-label="Details">
          ${featureSection('Indentation', [
            toggleRow('Hanging punctuation', 'hangingPunctuation', node?.hangingPunctuation === true, 'set-text-toggle'),
            toggleRow('Hanging lists', 'hangingList', node?.hangingList === true, 'set-text-toggle'),
            `<label class="design-type-settings-row design-type-settings-row--field">
              <span class="design-type-settings-label">Paragraph indent</span>
              <span class="design-type-settings-field-shell"><input class="design-type-settings-field" type="text" value="${escapeHtml(typeof node?.paragraphIndent === 'number' ? utils.formatMetric(node.paragraphIndent) : '0')}" data-design-typography-field="paragraphIndent" aria-label="Paragraph indent"></span>
            </label>`,
          ])}
          ${featureSection('Letter case', [
            designTypeSettingsRowMarkup('Case', [
              { value: 'ORIGINAL', icon: 'caseAsTyped', label: 'As typed' },
              { value: 'UPPER', icon: 'caseUpper', label: 'Uppercase' },
              { value: 'LOWER', icon: 'caseLower', label: 'Lowercase' },
              { value: 'TITLE', icon: 'caseTitle', label: 'Title case' },
              { value: 'SMALL_CAPS', icon: 'caseSmallCaps', label: 'Font doesn\'t support small caps', disabled: true },
            ], { action: 'set-text-case', activeValue: designTextCaseValue(node) }),
            toggleRow('Case-sensitive forms', 'case', featureValue('case')),
            toggleRow('Capital spacing', 'cpsp', featureValue('cpsp')),
          ])}
          ${featureSection('Numbers', [
            designTypeSettingsRowMarkup('Style', [
              { value: 'DEFAULT', icon: 'decorationNone', label: 'Font default' },
              { value: 'PROPORTIONAL_LINING', icon: 'numberProportional', label: 'Proportional uppercase/lining' },
              { value: 'TABULAR_LINING', icon: 'numberTabular', label: 'Monospace uppercase/lining' },
            ], { action: 'set-text-number-style', activeValue: String(node?.textNumberStyle || 'DEFAULT').toUpperCase() }),
            designTypeSettingsRowMarkup('Position', [
              { value: 'SUBSCRIPT', icon: 'positionSubscript', label: 'Subscript' },
              { value: 'NORMAL', icon: 'positionNormal', label: 'Normal' },
              { value: 'SUPERSCRIPT', icon: 'positionSuperscript', label: 'Superscript' },
            ], { action: 'set-text-position', activeValue: designTextPositionValue(node) }),
            toggleRow('Fractions', 'frac', featureValue('frac')),
            toggleRow('Slashed zero', 'zero', featureValue('zero')),
          ])}
          ${featureSection('Letterforms', [
            toggleRow('Rare ligatures', 'dlig', featureValue('dlig')),
            toggleRow('Contextual alternates', 'calt', featureValue('calt', true)),
            toggleRow('Ordinals', 'ordn', featureValue('ordn')),
          ])}
          ${featureSection('Stylistic sets', stylisticSets.map(([label, tag]) => toggleRow(label, tag, featureValue(tag))))}
          ${featureSection('Character variants', characterVariants.map(([label, tag]) => toggleRow(label, tag, featureValue(tag))))}
          ${featureSection('Horizontal spacing', [toggleRow('Kerning pairs', 'kern', featureValue('kern', true))])}
          ${featureSection('More features', [
            toggleRow('Fraction denominators', 'dnom', featureValue('dnom')),
            toggleRow('Fraction numerators', 'numr', featureValue('numr')),
            toggleRow('Scientific inferiors', 'sinf', featureValue('sinf')),
          ])}
          ${node?.paragraphSpacingUpgradeAvailable === true ? `
            <div class="design-type-settings-update-banner">
              <span>Update for improved paragraph spacing options.</span>
              <button type="button" data-design-type-settings-action="update-paragraph-spacing">Update</button>
            </div>
          ` : ''}
        </div>
      `;
  }

  function designTypographyDetachedVariableMarkup(node) {
    const slant = Math.min(Math.max(Number(node?.fontSlant) || 0, -10), 0);
    const weight = Math.min(Math.max(Number(node?.fontWeight) || Number(textFontWeight(node)) || 400, 100), 900);
    const axisRow = ({ label, tag, value, min, max, step, ticks = [] }) => {
      const progress = ((value - min) / Math.max(max - min, 1)) * 100;
      return `
          <div class="design-variable-axis">
            <label class="design-variable-axis-header">
              <span class="design-variable-axis-label">${escapeHtml(label)}</span>
              <span class="design-variable-axis-field-shell"><input class="design-variable-axis-field" type="text" value="${escapeHtml(utils.formatMetric(value))}" data-design-typography-field="${escapeHtml(tag === 'slnt' ? 'fontSlant' : 'fontWeight')}" aria-label="${escapeHtml(label)}"></span>
            </label>
            <div class="design-variable-axis-range-row">
              <span class="design-variable-axis-range-shell" style="--design-variable-axis-progress:${progress}%;--design-variable-axis-fill:${16 + (progress * 2)}px;--design-variable-axis-thumb-left:${8 + (progress * 2)}px">
                <input class="design-variable-axis-range" type="range" min="${min}" max="${max}" step="${step}" value="${escapeHtml(value)}" data-design-typography-axis-range="${escapeHtml(tag)}" aria-label="${escapeHtml(label)}">
                ${ticks.map((tick, index) => `<span class="design-variable-axis-tick${index === 3 ? ' is-default' : ''}" style="left:${((tick - min) / Math.max(max - min, 1)) * 100}%" aria-hidden="true"></span>`).join('')}
                <span class="design-variable-axis-thumb" aria-hidden="true"></span>
              </span>
            </div>
          </div>
        `;
    };
    return `
        <div class="design-type-settings-tabpanel design-type-settings-tabpanel--variable" role="tabpanel" aria-label="Variable">
          ${axisRow({ label: 'Slant', tag: 'slnt', value: slant, min: -10, max: 0, step: 0.1 })}
          ${axisRow({ label: 'Weight', tag: 'wght', value: weight, min: 100, max: 900, step: 1, ticks: [100, 200, 300, 400, 500, 600, 700, 800, 900] })}
        </div>
      `;
  }

  function designUnderlineStyleValue(node) {
    const token = String(node?.textDecorationStyle || 'SOLID').trim().toUpperCase();
    return token === 'DOTTED' || token === 'WAVY' ? token : 'SOLID';
  }

  function designUnderlineMetricValue(node, property, fallback) {
    const value = Number(node?.[property]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  }

  function designUnderlineMetricLabel(node, property) {
    const value = Number(node?.[property]);
    return Number.isFinite(value) && value >= 0 ? utils.formatMetric(value) : 'Auto';
  }

  function designUnderlineColorValue(node) {
    const value = String(node?.textDecorationColor || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(value)) {
      return value;
    }
    const fill = (Array.isArray(node?.fills) ? node.fills : []).find((paint) => paint?.visible !== false && paint?.type === 'SOLID');
    const fillHex = typeof rgbaToHex === 'function' ? rgbaToHex(fill?.color || '') : '';
    return /^#[0-9a-f]{6}$/i.test(fillHex) ? fillHex : '#ffffff';
  }

  function designUnderlineColorPresentation(node) {
    const fills = Array.isArray(node?.fills) ? node.fills : [];
    const fill = fills.find((paint) => paint?.visible !== false && paint?.type === 'SOLID') || null;
    const explicitColor = String(node?.textDecorationColor || '').trim();
    const color = designUnderlineColorValue(node);
    const variableId = paintColorVariableId(fill);
    const variable = !explicitColor && variableId && variableById?.get
      ? variableById.get(variableId)
      : null;
    const variableName = variable && typeof designVariableDisplayName === 'function'
      ? designVariableDisplayName(variable)
      : String(variable?.name || '').trim();
    const opacity = Math.round(Math.min(Math.max(Number(fill?.opacity ?? 1), 0), 1) * 100);
    const upperHex = color.toUpperCase();
    const compactHex = /^#([0-9A-F])\1([0-9A-F])\2([0-9A-F])\3$/.test(upperHex)
      ? `#${upperHex[1]}${upperHex[3]}${upperHex[5]}`
      : upperHex;
    return {
      color,
      label: variableName || (explicitColor ? compactHex : 'Auto'),
      title: variableName || compactHex,
      ariaLabel: variableName
        ? `Color Variable ${variableName} with value ${compactHex} · ${opacity}%`
        : `Underline color ${compactHex} · ${opacity}%`,
    };
  }

  function designTypographyUnderlineDetailsMarkup(node) {
    const decoration = designTextDecorationValue(node);
    const advancedDisabled = decoration !== 'UNDERLINE';
    const underlineStyle = designUnderlineStyleValue(node);
    const thickness = designUnderlineMetricValue(node, 'textDecorationThickness', 3.3);
    const offset = designUnderlineMetricValue(node, 'textDecorationOffset', 7.8);
    const skipInk = node?.textDecorationSkipInk !== false;
    const colorPresentation = designUnderlineColorPresentation(node);
    return `
        <div class="design-type-settings-tabpanel design-type-settings-tabpanel--underline" role="tabpanel" aria-label="Underline">
          <div class="design-type-settings-panel design-type-settings-underline-panel">
            ${designTypeSettingsRowMarkup('Decoration', [
              { value: 'NONE', icon: 'decorationNone', label: 'None' },
              { value: 'UNDERLINE', icon: 'decorationUnderline', label: 'Underline' },
              { value: 'STRIKETHROUGH', icon: 'decorationStrikethrough', label: 'Strikethrough' },
            ], { action: 'set-text-decoration', activeValue: decoration })}
            ${designTypeSettingsRowMarkup('Style', [
              { value: 'SOLID', icon: 'decorationUnderline', label: 'Solid' },
              { value: 'DOTTED', icon: 'underlineDotted', label: 'Dotted' },
              { value: 'WAVY', icon: 'underlineWavy', label: 'Wavy' },
            ], { action: 'set-text-decoration-style', activeValue: underlineStyle, disabled: advancedDisabled })}
            <label class="design-underline-metric-row${advancedDisabled ? ' is-disabled' : ''}">
              <span class="design-type-settings-label">Thickness</span>
              <span class="design-type-settings-field-shell">
                <input class="design-type-settings-field" type="text" value="${advancedDisabled ? '0%' : escapeHtml(designUnderlineMetricLabel(node, 'textDecorationThickness'))}" placeholder="6.82%" data-design-typography-field="textDecorationThickness" aria-label="Thickness" ${advancedDisabled ? 'disabled' : ''}>
              </span>
            </label>
            <div class="design-underline-range-row">
              <span class="design-underline-range-shell" style="--design-underline-range-progress:${advancedDisabled ? '0' : Math.min(Math.max(thickness, 0), 10) * 10}%">
                <input class="design-underline-range" type="range" min="0" max="10" step="0.1" value="${advancedDisabled ? '0' : escapeHtml(thickness)}" data-design-typography-underline-range="textDecorationThickness" aria-label="Thickness" ${advancedDisabled ? 'disabled' : ''}>
              </span>
            </div>
            <label class="design-underline-metric-row${advancedDisabled ? ' is-disabled' : ''}">
              <span class="design-type-settings-label">Offset</span>
              <span class="design-type-settings-field-shell">
                <input class="design-type-settings-field" type="text" value="${advancedDisabled ? '0%' : escapeHtml(designUnderlineMetricLabel(node, 'textDecorationOffset'))}" placeholder="19.89%" data-design-typography-field="textDecorationOffset" aria-label="Underline offset" ${advancedDisabled ? 'disabled' : ''}>
              </span>
            </label>
            <div class="design-underline-range-row">
              <span class="design-underline-range-shell" style="--design-underline-range-progress:${advancedDisabled ? '0' : Math.min(Math.max(offset, 0), 10) * 10}%">
                <input class="design-underline-range" type="range" min="0" max="10" step="0.1" value="${advancedDisabled ? '0' : escapeHtml(offset)}" data-design-typography-underline-range="textDecorationOffset" aria-label="Underline offset" ${advancedDisabled ? 'disabled' : ''}>
              </span>
            </div>
            <div class="design-underline-skip-row${advancedDisabled ? ' is-disabled' : ''}">
              <span class="design-type-settings-label">Skip ink</span>
              <div class="design-underline-skip-control" role="radiogroup" aria-label="Skip ink" ${advancedDisabled ? 'aria-disabled="true"' : ''}>
                <button class="design-underline-skip-choice${!advancedDisabled && !skipInk ? ' is-active' : ''}" type="button" role="radio" aria-checked="${!advancedDisabled && !skipInk ? 'true' : 'false'}" aria-label="Skip ink off" data-design-menu-option="true" data-design-action="set-text-decoration-skip-ink" data-design-value="OFF" data-design-keep-open="true" ${advancedDisabled ? 'disabled' : ''}>${typographyFigmaIconMarkup('skipInkOff')}</button>
                <button class="design-underline-skip-choice${!advancedDisabled && skipInk ? ' is-active' : ''}" type="button" role="radio" aria-checked="${!advancedDisabled && skipInk ? 'true' : 'false'}" aria-label="Skip ink on" data-design-menu-option="true" data-design-action="set-text-decoration-skip-ink" data-design-value="ON" data-design-keep-open="true" ${advancedDisabled ? 'disabled' : ''}>${typographyFigmaIconMarkup('skipInkOn')}</button>
              </div>
            </div>
            <div class="design-underline-color-block${advancedDisabled ? ' is-disabled' : ''}">
              <div class="design-underline-color-label-row"><span class="design-type-settings-label">Color</span></div>
              <button class="design-underline-color-control" type="button" title="${escapeHtml(colorPresentation.title)}" aria-label="${escapeHtml(colorPresentation.ariaLabel)}" data-design-typography-underline-color-trigger ${advancedDisabled ? 'disabled' : ''}>
                <span class="design-underline-color-swatch" style="background:${escapeHtml(colorPresentation.color)}" aria-hidden="true"></span>
                <span class="design-underline-color-label">${escapeHtml(colorPresentation.label)}</span>
              </button>
              <input class="design-underline-color-input" type="color" value="${escapeHtml(colorPresentation.color)}" data-design-typography-underline-color tabindex="-1" aria-hidden="true" ${advancedDisabled ? 'disabled' : ''}>
            </div>
          </div>
        </div>
      `;
  }

  function readTypographyStyles(node, { query = '' } = {}) {
    return readTypographyStyleCatalog({ styles: localStyleNodes('TEXT'), presets: TEXT_STYLE_PRESETS, query,
      activeStyleKey: styleRefLookupKey(node?.textStyleRef), activePresetId: activeTextStylePresetId(node), formatMetric: utils.formatMetric });
  }

  function designTypographyStylePickerPopoverMarkup(node, anchorRect) {
    const width = 216;
    const height = 381;
    const position = designInspectorSidePopoverPosition(anchorRect, width, height);
    const searchValue = String(state.designTextStyleSearch || '');
    const catalog = readTypographyStyles(node, { query: searchValue });
    const groups = new Map();
    const visiblePresets = [];
    catalog.rows.forEach((row) => {
      if (row.kind === 'preset') { visiblePresets.push(row); return; }
      if (!groups.has(row.group)) groups.set(row.group, []);
      groups.get(row.group).push(row);
    });
    const styleRowMarkup = ({ id, name, metric, active, kind }) => {
      const editorOpen = activeTextStyleEditorId() === id;
      return `
        <div class="design-text-style-row${active ? ' is-active' : ''}" role="row" aria-selected="${active ? 'true' : 'false'}" data-design-text-style-id="${escapeHtml(id)}">
          <button class="design-text-style-row-main" type="button" role="rowheader" data-design-menu-option="true" data-design-action="${kind === 'preset' ? 'apply-text-style' : 'apply-document-style'}" data-design-value="${escapeHtml(id)}">
            <span class="design-text-style-row-preview" aria-hidden="true">Ag</span>
            <span class="design-text-style-row-name">${escapeHtml(name)}</span>
            <span class="design-text-style-row-metric">&middot; ${escapeHtml(metric)}</span>
          </button>
          <button class="design-text-style-row-edit${editorOpen ? ' is-open' : ''}" type="button" aria-label="Edit style" title="Edit style" aria-haspopup="dialog" aria-expanded="${editorOpen ? 'true' : 'false'}" data-design-style-picker-action="edit-text-style" data-design-style-id="${escapeHtml(id)}">${figmaIconMarkup('more')}</button>
        </div>
      `;
    };
    const groupedStylesMarkup = Array.from(groups.entries()).map(([group, rows]) => `
      <div class="design-text-style-group" role="rowgroup" data-design-text-style-group="${escapeHtml(group)}">
        <div class="design-text-style-group-row" role="row">
          <div class="design-text-style-group-label" role="columnheader">${escapeHtml(group)}</div>
        </div>
        ${rows.map(styleRowMarkup).join('')}
      </div>
    `).join('');
    return `
        <div class="design-flyout-popover design-dialog-popover design-text-styles-popover" style="left:${position.left}px;top:${Math.max(12, position.top - 4)}px;width:${width}px;height:${height}px;" role="dialog" aria-label="Text styles" data-design-menu-popover="typography-text-styles">
          <div class="design-popover-header">
            <h2 class="design-popover-title">Text styles</h2>
            <div class="design-popover-header-actions">
              <button class="design-icon-button design-icon-button--ghost" type="button" aria-label="Team library" title="Team library" data-design-style-picker-action="team-library">${figmaIconMarkup('teamLibrary')}</button>
              <button class="design-icon-button design-icon-button--ghost" type="button" aria-label="Create style" title="Create style" data-design-style-picker-action="create-text-style">${figmaIconMarkup('plus')}</button>
              <button class="design-icon-button design-icon-button--ghost" type="button" aria-label="Close" title="Close" data-design-style-picker-action="close-menu">${typographyFigmaIconMarkup('close')}</button>
            </div>
          </div>
          <div class="design-popover-body design-popover-body--tight">
            <div class="design-text-styles-search${searchValue ? ' is-populated' : ''}">
              <span class="design-text-styles-search-icon" aria-hidden="true">${figmaIconMarkup('search')}</span>
              <input type="search" role="searchbox" aria-label="Search" placeholder="Search" value="${escapeHtml(searchValue)}" data-design-text-style-search autocomplete="off" spellcheck="false">
              <button class="design-text-styles-search-clear" type="button" tabindex="-1" aria-label="Clear search" data-design-style-picker-action="clear-text-style-search">${figmaIconMarkup('clearSearch')}</button>
            </div>
            <div class="design-text-styles-grid" role="grid" aria-label="Text styles">
              ${groupedStylesMarkup}
              ${visiblePresets.length ? `
                <div class="design-text-style-group" role="rowgroup" data-design-text-style-group="Typography presets">
                  <div class="design-text-style-group-row" role="row"><div class="design-text-style-group-label" role="columnheader">Typography presets</div></div>
                  ${visiblePresets.map(styleRowMarkup).join('')}
                </div>
              ` : ''}
              ${!groupedStylesMarkup && !visiblePresets.length ? '<div class="design-text-styles-empty">No styles found</div>' : ''}
            </div>
          </div>
        </div>
      `;
  }

  function designTypographyFontStyleMenuMarkup(node, anchorRect) {
    const width = 167.453125;
    const height = 419;
    const viewportWidth = Number(globalThis.innerWidth) || Number(anchorRect?.right) || 1440;
    const viewportHeight = Number(globalThis.innerHeight) || (Number(anchorRect?.bottom) + height + 12) || 800;
    const left = Math.max(12, Math.min(Number(anchorRect?.left || 12) - 8, viewportWidth - width - 12));
    const top = Math.max(12, Math.min(Number(anchorRect?.top || 12) - 8, viewportHeight - height - 12));
    const activeStyle = designTypographyStyleLabel(node).toUpperCase();
    const styles = designTypographyStyleOptions(node);
    return `
        <div class="design-flyout-popover design-select-menu-popover design-typography-font-style-popover" style="left:${left}px;top:${top}px;width:${width}px;height:${height}px;" role="listbox" aria-label="Font style" data-design-menu-popover="typography-font-style">
          <div class="design-typography-font-style-list">
            ${styles.map((style, index) => {
              const isActive = style.value.toUpperCase() === activeStyle;
              return `
                ${index === 9 ? '<div class="design-typography-font-style-divider" role="separator"></div>' : ''}
                <button class="design-typography-font-style-option${isActive ? ' is-active' : ''}" type="button" role="option" aria-selected="${isActive ? 'true' : 'false'}" data-design-menu-option="true" data-design-action="set-font-style" data-design-value="${escapeHtml(style.value)}">
                  ${typographyFigmaIconMarkup('checkSmall16', { size: 16 })}
                  <span class="design-typography-font-style-label">${escapeHtml(style.label)}</span>
                </button>
              `;
            }).join('')}
            <div class="design-typography-font-style-divider" role="separator"></div>
            <button class="design-typography-font-style-option" type="button" role="option" aria-selected="false" data-design-font-style-action="variable-axes">
              ${typographyFigmaIconMarkup('checkSmall16', { size: 16 })}
              <span class="design-typography-font-style-label">Variable font axes&hellip;</span>
            </button>
            <div class="design-typography-font-style-divider" role="separator"></div>
            <button class="design-typography-font-style-option" type="button" role="option" aria-selected="false" data-design-font-style-action="apply-variable">
              ${typographyFigmaIconMarkup('variableApply16', { size: 16 })}
              <span class="design-typography-font-style-label">Apply variable&hellip;</span>
            </button>
          </div>
        </div>
      `;
  }

  function designTypographyStyledSummaryMarkup(node, options = {}) {
    const stylePickerOpen = options.stylePickerOpen === true;
    const summary = options.presentation?.style || typographyPresentation.styleSummary(node);
    const styleName = summary.name || 'Text style';
    const styleMetric = summary.metric;
    const rangeSummary = summary.range;
    return `
        <div class="design-typography-row design-typography-row--style-ref">
          <button class="design-typography-style-ref-button${stylePickerOpen ? ' is-open' : ''}" type="button" title="${escapeHtml(styleName)}" data-design-menu-trigger="typography-style-pill" aria-haspopup="dialog" aria-expanded="${stylePickerOpen ? 'true' : 'false'}">
            <span class="design-typography-style-ref-icon" role="img" aria-label="${escapeHtml(styleName)}"><span class="design-typography-style-ref-preview">Ag</span></span>
            <span class="design-typography-style-ref-name">${escapeHtml(styleName)}</span>
            <span class="design-typography-style-ref-metric">&middot; ${escapeHtml(styleMetric)}${rangeSummary ? ` (${escapeHtml(rangeSummary)})` : ''}</span>
          </button>
          <button class="design-typography-detach-style" type="button" title="Detach style" aria-label="Detach style" data-design-action="detach-text-style">
            ${typographyFigmaIconMarkup('detachStyle')}
          </button>
        </div>
      `;
  }

  function designTypographyTypeSettingsPopoverMarkup(node, anchorRect) {
    const width = 240;
    const height = 506;
    const measuredPosition = designInspectorSidePopoverPosition(anchorRect, width, height);
    const position = { ...measuredPosition, top: Math.max(12, measuredPosition.top - 4) };
    const usesStyleRef = designTypographyUsesStyleRef(node);
    const isUnderlinePath = String(state.designTypeSettingsPath || 'root').trim().toLowerCase() === 'underline';
    const requestedTab = String(state.designTypeSettingsTab || 'basics').trim().toLowerCase();
    const tab = requestedTab === 'details' || requestedTab === 'variable' ? requestedTab : 'basics';
    const previewStyle = isUnderlinePath ? [
      `font-family:${escapeHtml(fontFamilyCssValue(node?.fontFamily))}`,
      `font-size:${escapeHtml(String(Math.max(Number(node?.fontSize) || 24, 1)))}px`,
      `line-height:${escapeHtml(lineHeightCss(node))}`,
      `font-weight:${escapeHtml(String(textFontWeight(node) || 400))}`,
      `letter-spacing:${escapeHtml(letterSpacingCss(node))}`,
      `text-align:${escapeHtml(String(node?.textAlignHorizontal || 'LEFT').toLowerCase().replace('justified', 'justify'))}`,
      `text-decoration:${designTextDecorationValue(node) === 'STRIKETHROUGH' ? 'line-through' : designTextDecorationValue(node) === 'UNDERLINE' ? 'underline' : 'none'}`,
      `text-decoration-style:${designUnderlineStyleValue(node).toLowerCase()}`,
      `text-decoration-thickness:${Number.isFinite(Number(node?.textDecorationThickness)) ? `${Number(node.textDecorationThickness)}px` : 'auto'}`,
      `text-underline-offset:${Number.isFinite(Number(node?.textDecorationOffset)) ? `${Number(node.textDecorationOffset)}px` : 'auto'}`,
      `text-decoration-skip-ink:${node?.textDecorationSkipInk === false ? 'none' : 'auto'}`,
      `text-decoration-color:${escapeHtml(String(node?.textDecorationColor || 'currentColor'))}`,
    ].join(';') : '';
    return `
        <div class="design-flyout-popover design-dialog-popover design-type-settings-popover${usesStyleRef ? ' is-linked' : ' is-detached'}${isUnderlinePath ? ' is-underline' : ''}" style="left:${position.left}px;top:${position.top}px;width:${width}px;height:${height}px;" role="dialog" tabindex="-1" aria-label="${isUnderlinePath ? 'Basics/Underline' : 'Type settings'}" data-design-menu-popover="typography-type-settings" data-design-type-settings-mode="${usesStyleRef ? 'linked' : 'detached'}" data-design-type-settings-path="${isUnderlinePath ? 'underline' : 'root'}">
          <div class="design-popover-header design-type-settings-header">
            ${isUnderlinePath ? `
              <button class="design-type-settings-back" type="button" aria-label="Back" title="Back" data-design-type-settings-action="back">${typographyFigmaIconMarkup('back')}</button>
              <h2 class="design-type-settings-breadcrumb"><span>Basics</span><span>/</span><strong>Underline</strong></h2>
            ` : usesStyleRef ? '<h2 class="design-popover-title">Type settings</h2>' : `
              <h2 class="inspector-visually-hidden">Type settings</h2>
              <div class="design-type-settings-tabs" role="tablist" aria-label="Type settings tabs">
                ${['basics', 'details', 'variable'].map((tabName) => `
                  <button class="design-type-settings-tab${tab === tabName ? ' is-active' : ''}" type="button" role="tab" aria-selected="${tab === tabName ? 'true' : 'false'}" data-design-typography-tab="${tabName}">${tabName[0].toUpperCase()}${tabName.slice(1)}</button>
                `).join('')}
              </div>
            `}
            <button class="design-type-settings-close" type="button" aria-label="Close" title="Close" data-design-style-picker-action="close-menu">
              ${typographyFigmaIconMarkup('close')}
            </button>
          </div>
          <div class="design-type-settings-body">
            <div class="design-type-settings-preview${isUnderlinePath ? ' design-type-settings-preview--underline' : ''}" style="${previewStyle}" aria-hidden="true">
              ${isUnderlinePath
                ? '<img class="design-type-settings-preview-svg" src="./assets/typography-underline-preview.svg" alt="">'
                : `<span>${escapeHtml(designTypographyPreviewText())}</span>`}
            </div>
            ${isUnderlinePath ? designTypographyUnderlineDetailsMarkup(node) : usesStyleRef ? `
              <div class="design-type-settings-tabpanel design-type-settings-tabpanel--linked" role="tabpanel">
                <div class="design-type-settings-panel">
                  ${designTypeSettingsRowMarkup('Alignment', [
                    { value: 'LEFT', icon: 'textLeft', label: 'Text align left' },
                    { value: 'CENTER', icon: 'textCenter', label: 'Text align center' },
                    { value: 'RIGHT', icon: 'textRight', label: 'Text align right' },
                    { value: 'JUSTIFY', icon: 'textJustify', label: 'Text align justified' },
                  ], { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: String(node?.textAlignHorizontal || 'LEFT').toUpperCase() })}
                  ${designTypeSettingsRowMarkup('Decoration', [
                    { value: 'NONE', icon: 'decorationNone', label: 'None' },
                    { value: 'UNDERLINE', icon: 'decorationUnderline', label: 'Underline' },
                    { value: 'STRIKETHROUGH', icon: 'decorationStrikethrough', label: 'Strikethrough' },
                  ], {
                    action: 'set-text-decoration',
                    activeValue: designTextDecorationValue(node),
                    disabled: true,
                    preserveDisabledSelection: true,
                    trailingMarkup: `<button class="design-type-settings-drill-in" type="button" title="Underline details" aria-label="Underline details" data-design-type-settings-action="underline-details">${typographyFigmaIconMarkup('caretRight', { size: 16 })}</button>`,
                  })}
                </div>
                <div class="design-type-settings-panel design-type-settings-panel--spaced">
                  ${designTypeSettingsRowMarkup('List style', [
                    { value: 'NONE', icon: 'decorationNone', label: 'No list' },
                    { value: 'BULLETED', icon: 'listBulleted', label: 'Bulleted list' },
                    { value: 'NUMBERED', icon: 'listNumbered', label: 'Numbered list' },
                  ], {
                    action: 'set-text-list-style',
                    activeValue: designTextListStyleValue(node),
                    disabled: true,
                    preserveDisabledSelection: true,
                  })}
                  ${designTypeSettingsRowMarkup('Truncate text', [
                    { value: 'NONE', icon: 'decorationNone', label: 'No truncation' },
                    { value: 'TRUNCATE', icon: 'truncateEnd', label: 'Truncation enabled' },
                  ], {
                    action: 'set-text-truncation',
                    activeValue: designTextTruncationValue(node),
                    disabled: true,
                    preserveDisabledSelection: true,
                  })}
                </div>
                <div class="design-type-settings-panel design-type-settings-panel--position">
                  ${designTypeSettingsRowMarkup('Position', [
                    { value: 'SUBSCRIPT', icon: 'positionSubscript', label: 'Subscript' },
                    { value: 'NORMAL', icon: 'positionNormal', label: 'Normal' },
                    { value: 'SUPERSCRIPT', icon: 'positionSuperscript', label: 'Superscript' },
                  ], {
                    action: 'set-text-position',
                    activeValue: designTextPositionValue(node),
                    disabled: true,
                    preserveDisabledSelection: true,
                  })}
                </div>
              </div>
            ` : (tab === 'details'
              ? designTypographyDetachedDetailsMarkup(node)
              : tab === 'variable'
                ? designTypographyDetachedVariableMarkup(node)
                : designTypographyDetachedBasicsMarkup(node))}
          </div>
        </div>
      `;
  }

  function designTypographyStyleDefinitionTypeSettingsPopoverMarkup(node, anchorRect) {
    const width = 240;
    const height = 506;
    const measuredPosition = designInspectorSidePopoverPosition(anchorRect, width, height);
    const position = { ...measuredPosition, top: Math.max(12, measuredPosition.top - 4) };
    const isUnderlinePath = String(state.designTypeSettingsPath || 'root').trim().toLowerCase() === 'underline';
    const requestedTab = String(state.designTypeSettingsTab || 'basics').trim().toLowerCase();
    const tab = requestedTab === 'details' || requestedTab === 'variable' ? requestedTab : 'basics';
    const previewStyle = isUnderlinePath ? [
      `font-family:${escapeHtml(fontFamilyCssValue(node?.fontFamily))}`,
      `font-size:${escapeHtml(String(Math.max(Number(node?.fontSize) || 24, 1)))}px`,
      `line-height:${escapeHtml(lineHeightCss(node))}`,
      `font-weight:${escapeHtml(String(textFontWeight(node) || 400))}`,
      `letter-spacing:${escapeHtml(letterSpacingCss(node))}`,
      `text-decoration:${designTextDecorationValue(node) === 'STRIKETHROUGH' ? 'line-through' : designTextDecorationValue(node) === 'UNDERLINE' ? 'underline' : 'none'}`,
      `text-decoration-style:${designUnderlineStyleValue(node).toLowerCase()}`,
      `text-decoration-thickness:${Number.isFinite(Number(node?.textDecorationThickness)) ? `${Number(node.textDecorationThickness)}px` : 'auto'}`,
      `text-underline-offset:${Number.isFinite(Number(node?.textDecorationOffset)) ? `${Number(node.textDecorationOffset)}px` : 'auto'}`,
      `text-decoration-skip-ink:${node?.textDecorationSkipInk === false ? 'none' : 'auto'}`,
      `text-decoration-color:${escapeHtml(String(node?.textDecorationColor || 'currentColor'))}`,
    ].join(';') : '';
    return `
        <div class="design-flyout-popover design-dialog-popover design-type-settings-popover is-detached${isUnderlinePath ? ' is-underline' : ''}" style="left:${position.left}px;top:${position.top}px;width:${width}px;height:${height}px;" role="dialog" tabindex="-1" aria-label="${isUnderlinePath ? 'Basics/Underline' : 'Type settings'}" data-design-menu-popover="typography-type-settings" data-design-type-settings-mode="style-definition" data-design-type-settings-path="${isUnderlinePath ? 'underline' : 'root'}">
          <div class="design-popover-header design-type-settings-header">
            ${isUnderlinePath ? `
              <button class="design-type-settings-back" type="button" aria-label="Back" title="Back" data-design-type-settings-action="back">${typographyFigmaIconMarkup('back')}</button>
              <h2 class="design-type-settings-breadcrumb"><span>Basics</span><span>/</span><strong>Underline</strong></h2>
            ` : `
              <h2 class="inspector-visually-hidden">Type settings</h2>
              <div class="design-type-settings-tabs" role="tablist" aria-label="Type settings tabs">
                ${['basics', 'details', 'variable'].map((tabName) => `
                  <button class="design-type-settings-tab${tab === tabName ? ' is-active' : ''}" type="button" role="tab" aria-selected="${tab === tabName ? 'true' : 'false'}" data-design-typography-tab="${tabName}">${tabName[0].toUpperCase()}${tabName.slice(1)}</button>
                `).join('')}
              </div>
            `}
            <button class="design-type-settings-close" type="button" aria-label="Close" title="Close" data-design-style-picker-action="close-menu">
              ${typographyFigmaIconMarkup('close')}
            </button>
          </div>
          <div class="design-type-settings-body">
            <div class="design-type-settings-preview${isUnderlinePath ? ' design-type-settings-preview--underline' : ''}" style="${previewStyle}" aria-hidden="true">
              ${isUnderlinePath
                ? '<img class="design-type-settings-preview-svg" src="./assets/typography-underline-preview.svg" alt="">'
                : `<span>${escapeHtml(designTypographyPreviewText())}</span>`}
            </div>
            ${isUnderlinePath
              ? designTypographyUnderlineDetailsMarkup(node)
              : tab === 'details'
                ? designTypographyDetachedDetailsMarkup(node)
                : tab === 'variable'
                  ? designTypographyDetachedVariableMarkup(node)
                  : designTypographyStyleDefinitionBasicsMarkup(node)}
          </div>
        </div>
      `;
  }

  function designTypographyFontSetMenuMarkup(anchorRect) {
    const options = [
      { value: 'ALL', label: 'All fonts' },
      { divider: true },
      { value: 'THIS_FILE', label: 'In this file' },
      { divider: true },
      { value: 'POPULAR', label: 'Popular fonts' },
      { value: 'GOOGLE', label: 'Google fonts' },
      { value: 'VARIABLE', label: 'Variable fonts' },
      { divider: true },
      { value: 'INSTALLED', label: 'Installed by you' },
    ];
    return designSelectMenuPopoverMarkup(anchorRect, options, {
      action: 'set-font-set',
      activeValue: String(state.designFontSet || 'ALL').trim().toUpperCase(),
      ariaLabel: 'Font set',
      width: 224,
      placement: 'over-anchor-left',
      rowHeight: 24,
      verticalPadding: 16,
      className: 'design-typography-font-set-popover',
    });
  }

  function designTypographyFontFamilyMenuMarkup(node, anchorRect, options = {}) {
    const width = 240;
    const height = 469;
    const measuredPosition = designInspectorSidePopoverPosition(anchorRect, width, height);
    const position = { ...measuredPosition, top: Math.max(12, measuredPosition.top - 4) };
    const searchValue = String(state.designFontFamilySearch || '');
    const families = designTypographyFilteredFontFamilies(node);
    const activeFamily = String(primaryFontFamily(node?.fontFamily) || 'System').trim().toLowerCase();
    const fontSetLabels = {
      ALL: 'All fonts',
      THIS_FILE: 'In this file',
      POPULAR: 'Popular fonts',
      GOOGLE: 'Google fonts',
      VARIABLE: 'Variable fonts',
      INSTALLED: 'Installed by you',
    };
    const fontSetLabel = fontSetLabels[String(state.designFontSet || 'ALL').trim().toUpperCase()] || fontSetLabels.ALL;
    const fontSetOpen = Object.prototype.hasOwnProperty.call(options, 'fontSetOpen')
      ? options.fontSetOpen === true
      : designMenuIsOpen('typography-font-set');
    const resultCountLabel = `${families.length} result${families.length === 1 ? '' : 's'} found`;
    return `
        <div class="design-flyout-popover design-dialog-popover design-typography-font-family-popover${state.designFontFamilySearchDirty ? ' is-searching' : ''}" style="left:${position.left}px;top:${position.top}px;width:${width}px;height:${height}px;" role="dialog" aria-label="Fonts" data-design-menu-popover="typography-font-family">
          <div class="design-typography-font-modal-header">
            <h2 class="design-typography-font-modal-title">Fonts</h2>
            <div class="design-popover-header-actions">
              <button class="design-icon-button design-icon-button--ghost" type="button" aria-label="Apply variable" title="Apply variable" data-design-style-picker-action="apply-variable">${figmaIconMarkup('applyVariable')}</button>
              <button class="design-icon-button design-icon-button--ghost" type="button" aria-label="Close" title="Close" data-design-style-picker-action="close-menu">${figmaIconMarkup('close')}</button>
            </div>
          </div>
          <div class="design-typography-font-modal-search-row">
            <label class="design-typography-font-search-shell">
              <span class="design-typography-font-search-icon" aria-hidden="true">${figmaIconMarkup('search')}</span>
              <input class="design-typography-font-search-input" data-design-font-family-search type="search" role="searchbox" placeholder="Search fonts" autocomplete="off" spellcheck="false" value="${escapeHtml(searchValue)}">
              ${searchValue
                ? `<button class="design-typography-font-search-clear" type="button" aria-label="Clear search" title="Clear search" data-design-style-picker-action="clear-font-search">${figmaIconMarkup('clearSearch')}</button>`
                : '<span class="design-typography-font-search-clear" aria-hidden="true"></span>'}
            </label>
          </div>
          ${state.designFontFamilySearchDirty ? '' : `
            <div class="design-typography-font-modal-set-row">
              <button class="design-typography-font-set-button" type="button" role="combobox" data-design-menu-trigger="typography-font-set" aria-label="Font set" aria-haspopup="listbox" aria-expanded="${fontSetOpen ? 'true' : 'false'}" title="Font set">
                <span class="design-typography-font-set-button-label">${escapeHtml(fontSetLabel)}</span>
                <span class="design-typography-font-set-button-caret" aria-hidden="true">${figmaIconMarkup('caretDown')}</span>
              </button>
            </div>
          `}
          <div class="design-typography-font-result-count inspector-visually-hidden">${escapeHtml(resultCountLabel)}</div>
          <div class="design-typography-font-modal-list" role="listbox" aria-label="Font family">
            ${families.length
              ? families.map((family, index) => `
                <button class="design-typography-font-menu-option${String(family).trim().toLowerCase() === activeFamily ? ' is-active' : ''}" type="button" role="option" aria-label="${escapeHtml(family)}" aria-selected="${String(family).trim().toLowerCase() === activeFamily ? 'true' : 'false'}" aria-posinset="${index + 1}" aria-setsize="${families.length}" tabindex="-1" data-family-name="${escapeHtml(family)}" data-design-menu-option="true" data-design-action="set-font-family" data-design-value="${escapeHtml(family)}">
                  <span class="design-typography-font-menu-preview" style="font-family:${escapeHtml(fontFamilyCssValue(family))};">${escapeHtml(family)}</span>
                </button>
              `).join('')
              : '<div class="design-typography-font-menu-empty">No fonts found</div>'}
          </div>
        </div>
      `;
  }

  function designTypographySectionMarkup(node) {
    const presentation = typographyPresentation.read(node);
    if (!presentation) return '';
    const applyStylesOpen = designMenuIsOpen('typography-apply-styles') || designMenuIsOpen('typography-style-pill');
    const fontFamilyOpen = designMenuIsOpen('typography-font-family');
    const fontStyleOpen = designMenuIsOpen('typography-font-style') || designMenuIsOpen('typography-font-style-variable');
    const hasBoundFontStyleVariable = !!presentation.fontStyleBindingId;
    const hasMissingFont = presentation.missingFont;
    const typeSettingsOpen = designMenuIsOpen('typography-type-settings');
    const usesStyleRef = !!presentation.style;
    const textOnPath = presentation.textOnPath;
    const horizontalAlign = presentation.horizontal;
    const verticalAlign = presentation.vertical;
    const typeSettingsButton = `
      <button class="design-icon-button design-icon-button--ghost${typeSettingsOpen ? ' is-open' : ''}" type="button" title="Type settings" aria-label="Type settings" data-design-menu-trigger="typography-type-settings" aria-haspopup="dialog" aria-expanded="${typeSettingsOpen ? 'true' : 'false'}">
        ${typographyFigmaIconMarkup('typeSettings')}
      </button>
    `;
    return designSectionMarkup('typography', 'Typography', '', `
        <div class="design-typography">
          ${usesStyleRef ? designTypographyStyledSummaryMarkup(node, { stylePickerOpen: applyStylesOpen, presentation }) : `
            <div class="design-typography-row design-typography-row--font">
              <button class="design-typography-font-button${fontFamilyOpen ? ' is-open' : ''}${hasMissingFont ? ' is-missing-font' : ''}" type="button" role="combobox" title="Font family" aria-label="Font family" data-design-menu-trigger="typography-font-family" aria-haspopup="dialog" aria-expanded="${fontFamilyOpen ? 'true' : 'false'}">
                <span class="design-typography-font-input${hasMissingFont ? ' has-font-badge' : ''}">
                  ${hasMissingFont ? `<span class="design-typography-font-badge" aria-hidden="true">${figmaIconMarkup('fontFamilyPicker')}</span>` : ''}
                  <span class="design-typography-font-text">${escapeHtml(presentation.family)}</span>
                  <span class="design-typography-font-caret" aria-hidden="true">${figmaIconMarkup('caretDown')}</span>
                </span>
              </button>
              <span class="design-typography-row-spacer" aria-hidden="true"></span>
            </div>
            <div class="design-typography-row design-typography-row--style">
              <button class="design-typography-style-button${fontStyleOpen ? ' is-open' : ''}" type="button" role="combobox" title="Font style" aria-label="${hasMissingFont ? 'Font style' : escapeHtml(presentation.fontStyle)}"${hasMissingFont ? ' aria-disabled="true"' : ` data-design-menu-trigger="typography-font-style"${hasBoundFontStyleVariable ? ' data-design-menu-id="typography-font-style-variable" data-design-font-style-variable-trigger="true"' : ''}`} aria-haspopup="${hasBoundFontStyleVariable ? 'dialog' : 'listbox'}" aria-expanded="${fontStyleOpen ? 'true' : 'false'}">
                <span class="design-typography-style-text">${escapeHtml(presentation.fontStyle)}</span>
                <span class="design-typography-font-caret" aria-hidden="true">${figmaIconMarkup('caretDown')}</span>
              </button>
              ${designTypographySelectFieldMarkup(presentation.fields.fontSize.display, presentation.fields.fontSize.editorValue, { property: 'fontSize', min: 1, ariaLabel: 'Font size', node })}
              <span class="design-typography-row-spacer" aria-hidden="true"></span>
            </div>
            <div class="design-typography-row design-typography-row--metrics">
              ${designTypographyCompactFieldMarkup(presentation.fields.lineHeight.display, presentation.fields.lineHeight.editorValue, { property: 'lineHeight', min: 0, icon: 'typeLineHeight', ariaLabel: 'Line height', node })}
              ${designTypographyCompactFieldMarkup(presentation.fields.letterSpacing.display, presentation.fields.letterSpacing.editorValue, { property: 'letterSpacing', icon: 'typeLetterSpacing', ariaLabel: 'Letter spacing', node })}
              <span class="design-typography-row-spacer" aria-hidden="true"></span>
            </div>
          `}
          ${textOnPath ? `
          <div class="design-typography-row design-typography-row--alignment design-typography-row--path-alignment" role="group" aria-label="Horizontal alignment">
            <div class="design-typography-segment-group design-typography-segment-group--path-horizontal" role="radiogroup" aria-label="Horizontal">
              ${designChoiceButtonMarkup({ value: 'LEFT', title: 'Align left', icon: 'textLeft' }, { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: horizontalAlign, role: 'radio' })}
              ${designChoiceButtonMarkup({ value: 'CENTER', title: 'Align center', icon: 'textCenter' }, { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: horizontalAlign, role: 'radio' })}
              ${designChoiceButtonMarkup({ value: 'RIGHT', title: 'Align right', icon: 'textRight' }, { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: horizontalAlign, role: 'radio' })}
              ${designChoiceButtonMarkup({ value: 'JUSTIFIED', title: 'Align justified', icon: 'textJustify' }, { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: horizontalAlign, role: 'radio' })}
            </div>
            <button class="design-icon-button design-icon-button--ghost${node?.textPathFlipped === true ? ' is-active' : ''}" type="button" title="Flip text orientation" aria-label="Flip text orientation" aria-pressed="${node?.textPathFlipped === true ? 'true' : 'false'}" data-design-action="toggle-text-path-orientation" data-design-value="TOGGLE">
              ${typographyFigmaIconMarkup('textPathFlip')}
            </button>
          </div>
          <div class="design-typography-row design-typography-row--alignment design-typography-row--path-alignment" role="group" aria-label="Vertical alignment">
            <div class="design-typography-segment-group design-typography-segment-group--path-vertical" role="radiogroup" aria-label="Vertical">
              ${designChoiceButtonMarkup({ value: 'TOP', title: 'Align top', icon: 'textAlignTop' }, { action: 'set-text-align', property: 'textAlignVertical', activeValue: verticalAlign, role: 'radio' })}
              ${designChoiceButtonMarkup({ value: 'CENTER', title: 'Align middle', icon: 'textAlignMiddle' }, { action: 'set-text-align', property: 'textAlignVertical', activeValue: verticalAlign, role: 'radio' })}
              ${designChoiceButtonMarkup({ value: 'BOTTOM', title: 'Align bottom', icon: 'textAlignBottom' }, { action: 'set-text-align', property: 'textAlignVertical', activeValue: verticalAlign, role: 'radio' })}
            </div>
            ${typeSettingsButton}
          </div>
          ` : `<div class="design-typography-row design-typography-row--alignment" role="group" aria-label="Alignment">
            <div class="design-typography-segment-group" role="radiogroup" aria-label="Horizontal">
              ${designChoiceButtonMarkup({ value: 'LEFT', title: 'Align left', icon: 'textLeft' }, { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: horizontalAlign, role: 'radio' })}
              ${designChoiceButtonMarkup({ value: 'CENTER', title: 'Align center', icon: 'textCenter' }, { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: horizontalAlign, role: 'radio' })}
              ${designChoiceButtonMarkup({ value: 'RIGHT', title: 'Align right', icon: 'textRight' }, { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: horizontalAlign, role: 'radio' })}
            </div>
            <div class="design-typography-segment-group" role="radiogroup" aria-label="Vertical">
              ${designChoiceButtonMarkup({ value: 'TOP', title: 'Align top', icon: 'textAlignTop' }, { action: 'set-text-align', property: 'textAlignVertical', activeValue: verticalAlign, role: 'radio' })}
              ${designChoiceButtonMarkup({ value: 'CENTER', title: 'Align middle', icon: 'textAlignMiddle' }, { action: 'set-text-align', property: 'textAlignVertical', activeValue: verticalAlign, role: 'radio' })}
              ${designChoiceButtonMarkup({ value: 'BOTTOM', title: 'Align bottom', icon: 'textAlignBottom' }, { action: 'set-text-align', property: 'textAlignVertical', activeValue: verticalAlign, role: 'radio' })}
            </div>
            ${typeSettingsButton}
          </div>`}
        </div>
      `, usesStyleRef ? '' : `
        <span class="design-section-actions">
          <button class="design-fill-header-action${applyStylesOpen ? ' is-open' : ''}" type="button" title="Apply styles" aria-label="Typography, Apply styles" data-design-menu-trigger="typography-apply-styles" aria-haspopup="dialog" aria-expanded="${applyStylesOpen ? 'true' : 'false'}">
            ${figmaIconMarkup('fillStylesVariables')}
          </button>
        </span>
      `, { semanticHeading: true, fixedOpen: true });
  }


  function designMixedTextTypographySectionMarkup(nodes) {
    const presentation = typographyPresentation.readMixed(nodes);
    if (!presentation) return '';
    const lineHeight = presentation.fields.lineHeight.display;
    const letterSpacing = presentation.fields.letterSpacing.display;
    const horizontal = presentation.horizontal;
    const vertical = presentation.vertical;
    const typeSettingsOpen = designMenuIsOpen('typography-type-settings');
    const applyStylesOpen = designMenuIsOpen('typography-apply-styles');
    return designSectionMarkup('typography', 'Typography', '', `
      <div class="design-typography design-typography--mixed-text">
        <div class="design-typography-mixed-helper">Click + to replace mixed content</div>
        <div class="design-typography-row design-typography-row--metrics">
          ${designTypographyCompactFieldMarkup(lineHeight, lineHeight, { property: 'lineHeight', min: 0, icon: 'typeLineHeight', ariaLabel: 'Line height' })}
          ${designTypographyCompactFieldMarkup(letterSpacing, letterSpacing, { property: 'letterSpacing', icon: 'typeLetterSpacing', ariaLabel: 'Letter spacing' })}
          <span class="design-typography-row-spacer" aria-hidden="true"></span>
        </div>
        <div class="design-typography-row design-typography-row--alignment" role="group" aria-label="Alignment">
          <div class="design-typography-segment-group" role="radiogroup" aria-label="Horizontal">
            ${designChoiceButtonMarkup({ value: 'LEFT', title: 'Align left', icon: 'textLeft' }, { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: horizontal, role: 'radio' })}
            ${designChoiceButtonMarkup({ value: 'CENTER', title: 'Align center', icon: 'textCenter' }, { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: horizontal, role: 'radio' })}
            ${designChoiceButtonMarkup({ value: 'RIGHT', title: 'Align right', icon: 'textRight' }, { action: 'set-text-align', property: 'textAlignHorizontal', activeValue: horizontal, role: 'radio' })}
          </div>
          <div class="design-typography-segment-group" role="radiogroup" aria-label="Vertical">
            ${designChoiceButtonMarkup({ value: 'TOP', title: 'Align top', icon: 'textAlignTop' }, { action: 'set-text-align', property: 'textAlignVertical', activeValue: vertical, role: 'radio' })}
            ${designChoiceButtonMarkup({ value: 'CENTER', title: 'Align middle', icon: 'textAlignMiddle' }, { action: 'set-text-align', property: 'textAlignVertical', activeValue: vertical, role: 'radio' })}
            ${designChoiceButtonMarkup({ value: 'BOTTOM', title: 'Align bottom', icon: 'textAlignBottom' }, { action: 'set-text-align', property: 'textAlignVertical', activeValue: vertical, role: 'radio' })}
          </div>
          <button class="design-icon-button design-icon-button--ghost${typeSettingsOpen ? ' is-open' : ''}" type="button" title="Type settings" aria-label="Type settings" data-design-menu-trigger="typography-type-settings" aria-haspopup="dialog" aria-expanded="${typeSettingsOpen ? 'true' : 'false'}">
            ${typographyFigmaIconMarkup('typeSettings')}
          </button>
        </div>
      </div>
    `, `
      <span class="design-section-actions">
        <button class="design-fill-header-action${applyStylesOpen ? ' is-open' : ''}" type="button" title="Apply styles" aria-label="Typography, Apply styles" data-design-menu-trigger="typography-apply-styles" aria-haspopup="dialog" aria-expanded="${applyStylesOpen ? 'true' : 'false'}">${figmaIconMarkup('fillStylesVariables')}</button>
        <button class="design-icon-button design-icon-button--ghost" type="button" title="Add" aria-label="Add" data-design-action="replace-mixed-typography">${figmaIconMarkup('plus')}</button>
      </span>
    `, { semanticHeading: true, fixedOpen: true });
  }

  return {
    readTypographyPresentation: typographyPresentation.read,
    readMixedTypographyPresentation: typographyPresentation.readMixed,
    readTypographyFontFamilies: typographyPresentation.fontFamilies,
    readTypographyFontStyles: typographyPresentation.fontStyles,
    readTypographyFontStyleLabel: typographyPresentation.styleLabel,
    readTypographySettings: settingsPresentation.read,
    readTypographyNumberVariables,
    readTypographyFontStyleVariables: (node, query) => readTypographyFontStyleVariables(node, variables, [...(variableCollectionById?.values?.() || [])], query),
    designTextDirectionValue,
    designTextVerticalAlignValue,
    designTypographyFilteredFontFamilies,
    designTypographyFontFamilyMenuMarkup,
    designTypographyFontSetMenuMarkup,
    designTypographyFontStyleMenuMarkup,
    designTypographyHasMissingFont,
    designTypographyLineHeightLabel,
    designTypographyMetricVariableMenuMarkup,
    designTypographyMetricLabel,
    designTypographySectionMarkup,
    designMixedTextTypographySectionMarkup,
    readTypographyStyles,
    designTypographyStylePickerPopoverMarkup,
    designTypographyStyleDefinitionTypeSettingsPopoverMarkup,
    designTypographyTypeSettingsPopoverMarkup,
  };
}
