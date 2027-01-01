import { documentStyleDescription } from '../viewer-app/document-style-metadata.js';

export function effectSettingsEscapeTransition(menuId) {
  const match = /^effect-settings-(type|blend)-(\d+)$/.exec(String(menuId || ''));
  return match ? {
    parentMenuId: `effect-settings-${match[2]}`,
    triggerKind: match[1],
  } : null;
}

export function createEffectsSectionRenderer(context) {
  const {
    state = {},
    utils,
    escapeHtml,
    figmaIconMarkup,
    designSectionMarkup,
    designFlyoutPosition,
    designFlyoutPositionBelow,
    designInspectorSidePopoverPosition,
    designMenuIsOpen,
    localStyleNodes,
    styleRefMatchesNode,
    effectKindLabel,
    effectTypeValue,
    effectOpacityValue,
    effectDefaultColorForType,
    effectSupportsOffset,
    effectSupportsSpread,
    effectSupportsColor,
    effectPrimaryMetricLabel,
    effectMenuId,
    effectMenuIsOpen,
    normalizeEffectRecord,
    colorHexToken,
    inspectorSectionMarkup,
    colorRowMarkup,
    formatColorToken,
    EFFECT_TYPE_OPTIONS,
    EFFECT_BLEND_MODE_GROUPS,
    canCreateEffectStyle = (node) => Array.isArray(node?.effects) && node.effects.length > 0,
  } = context;

  function effectChevronIconMarkup() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M9.146 11.146a.5.5 0 0 1 .708 0L12 13.293l2.146-2.147a.5.5 0 0 1 .708.708l-2.5 2.5a.5.5 0 0 1-.708 0l-2.5-2.5a.5.5 0 0 1 0-.708" clip-rule="evenodd"></path></svg>';
  }

  function designEffectIconMarkup(type) {
    const normalized = String(type || 'DROP_SHADOW').trim().toUpperCase();
    if (normalized === 'DROP_SHADOW') {
      return figmaIconMarkup('effectSettings');
    }
    if (normalized === 'INNER_SHADOW') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.204 6.01A2 2 0 0 1 18 8v8l-.01.204a2 2 0 0 1-1.786 1.785L16 18H8l-.204-.01a2 2 0 0 1-1.785-1.786L6 16V8a2 2 0 0 1 1.796-1.99L8 6h8zM8 7a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1z"></path><path fill="currentColor" opacity=".45" d="M16 7a1 1 0 0 1 1 1v3a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1V8a1 1 0 0 1 1-1z"></path></svg>';
    }
    if (normalized === 'LAYER_BLUR' || normalized === 'BACKGROUND_BLUR') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6.5 17a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1m2.75 0a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1M12 17a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1m2.75 0a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1m2.75 0a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1M12 11a1 1 0 1 1 0 2 1 1 0 0 1 0-2M9.25 8.25a.75.75 0 1 1 0 1.5.75.75 0 0 1 0-1.5m5.5 0a.75.75 0 1 1 0 1.5.75.75 0 0 1 0-1.5M6.5 6a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1m5.5 0a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1m5.5 0a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1"></path></svg>';
    }
    if (normalized === 'NOISE' || normalized === 'GRAIN') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M8 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2m1 2a.75.75 0 1 0 0 1.5A.75.75 0 0 0 9 8m3 2a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5m3-2a.75.75 0 1 0 0 1.5A.75.75 0 0 0 15 8m-6 6a.75.75 0 1 0 0 1.5A.75.75 0 0 0 9 14m6 0a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5" clip-rule="evenodd"></path></svg>';
    }
    if (normalized === 'GLASS') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 5a7 7 0 1 1 0 14 7 7 0 0 1 0-14m0 1a6 6 0 1 0 0 12 6 6 0 0 0 0-12m4.5 6c.276 0 .503.224.476.499a5 5 0 0 1-4.718 4.494.25.25 0 0 1-.258-.25v-.25c0-.272.222-.49.492-.523a4 4 0 0 0 3.503-3.764.21.21 0 0 1 .211-.206zm-4.999-4.976c.275-.027.499.2.499.476s-.225.497-.499.531a4 4 0 0 0-3.47 3.47c-.034.274-.255.499-.531.499s-.503-.224-.476-.499a5 5 0 0 1 4.477-4.477"></path></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 5.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13m0 1a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11m0 2.5a.5.5 0 0 1 .5.5v2h2a.5.5 0 0 1 0 1h-2v2a.5.5 0 0 1-1 0v-2h-2a.5.5 0 0 1 0-1h2v-2A.5.5 0 0 1 12 9"></path></svg>';
  }

  function designEffectsHeaderActionsMarkup() {
    const applyStylesOpen = designMenuIsOpen?.('effects-apply-styles') === true;
    return `
      <span class="design-section-actions">
        <span class="design-fill-header-icons">
          <button class="design-fill-header-action${applyStylesOpen ? ' is-open' : ''}" type="button" title="Apply styles" aria-label="Effects, Apply styles" data-design-menu-trigger="effects-apply-styles" aria-haspopup="dialog" aria-expanded="${applyStylesOpen ? 'true' : 'false'}">
            ${figmaIconMarkup('fillStylesVariables')}
          </button>
          <button class="design-fill-header-action" type="button" title="Add effect" aria-label="Add effect" data-design-add="effects">
            ${figmaIconMarkup('plus')}
          </button>
        </span>
      </span>
    `;
  }

  function designEffectStylePickerPopoverMarkup(node, anchorRect) {
    const candidates = typeof localStyleNodes === 'function' ? localStyleNodes('EFFECT') : [];
    const stylesByName = new Map();
    candidates.filter((style) => style?.isSoftDeleted !== true).forEach((style) => {
      const name = String(style?.name || '').trim();
      if (!name) return;
      const previous = stylesByName.get(name);
      if (!previous || (previous.isPublishable === false && style.isPublishable !== false)) {
        stylesByName.set(name, style);
      }
    });
    const searchValue = String(state.designEffectStyleSearch || '');
    const query = searchValue.trim().toLowerCase();
    const styles = Array.from(stylesByName.values()).filter((style) => !query || String(style?.name || '').toLowerCase().includes(query));
    const width = 216;
    // Size against the complete catalog so typing in Search cannot move the picker.
    const folders = new Set();
    stylesByName.forEach((style) => {
      const parts = String(style.name).split('/').map((part) => part.trim()).filter(Boolean);
      for (let depth = 1; depth < parts.length; depth += 1) folders.add(parts.slice(0, depth).join('/'));
    });
    const rowCount = stylesByName.size + folders.size;
    const height = rowCount ? Math.min(381, 96 + 32 * rowCount) : query ? 128 : 80;
    const position = typeof designInspectorSidePopoverPosition === 'function'
      ? designInspectorSidePopoverPosition(anchorRect, width, height, { bottomInset: 16 })
      : designFlyoutPosition(anchorRect, width, height, 'left');
    const compareStyles = (left, right) => {
      const leftSort = String(left?.sortPosition || '\uffff');
      const rightSort = String(right?.sortPosition || '\uffff');
      if (leftSort !== rightSort) return leftSort < rightSort ? -1 : 1;
      return String(left?.name || '').localeCompare(String(right?.name || ''));
    };
    const tree = { folders: new Map(), styles: [] };
    styles.forEach((style) => {
      const parts = String(style.name || '').split('/').map((part) => part.trim()).filter(Boolean);
      let branch = tree;
      parts.slice(0, -1).forEach((part) => {
        if (!branch.folders.has(part)) {
          branch.folders.set(part, { name: part, folders: new Map(), styles: [] });
        }
        branch = branch.folders.get(part);
      });
      branch.styles.push({ ...style, displayName: parts.at(-1) || style.name || 'Effect style' });
    });
    const styleRowMarkup = (style, depth) => {
      const active = typeof styleRefMatchesNode === 'function' && styleRefMatchesNode(node?.effectStyleRef, style);
      const description = documentStyleDescription(style).trim();
      const descriptionId = description
        ? `design-effect-style-description-${String(style.id || 'style').replace(/[^a-zA-Z0-9_-]+/g, '-')}`
        : '';
      const describedBy = description ? ` aria-describedby="${escapeHtml(descriptionId)}"` : '';
      return `
        <div class="design-effect-style-row${active ? ' is-active' : ''}" role="row" aria-selected="${active ? 'true' : 'false'}" style="--style-depth:${escapeHtml(depth)}" data-design-effect-style-id="${escapeHtml(style.id)}"${description ? ' data-effect-style-description-row="true"' : ''}>
          <button class="design-effect-style-row-main" type="button" role="rowheader" data-design-menu-option="true" data-design-action="apply-document-style" data-design-value="${escapeHtml(style.id)}"${describedBy}>
            <span class="design-style-picker-prefix" aria-hidden="true">${figmaIconMarkup('effectConsumedStyle')}</span>
            <span class="design-style-picker-name">${escapeHtml(style.displayName || style.name || 'Effect style')}</span>
          </button>
          <button class="design-effect-style-row-edit" type="button" aria-label="Edit style" title="Edit style" aria-haspopup="dialog" data-design-style-picker-action="edit-effect-style" data-design-style-id="${escapeHtml(style.id)}"${describedBy}>${figmaIconMarkup('sliders')}</button>
          ${description ? `<div class="design-effect-style-description-tooltip" id="${escapeHtml(descriptionId)}" role="tooltip" data-effect-style-description-tooltip="true">${escapeHtml(description)}</div>` : ''}
        </div>
      `;
    };
    const branchMarkup = (branch, depth = 0) => {
      const ownStyles = branch.styles.slice().sort(compareStyles).map((style) => styleRowMarkup(style, depth)).join('');
      const folders = Array.from(branch.folders.values())
        .sort((left, right) => left.name.localeCompare(right.name))
        .map((folder) => `
          <div class="design-effect-style-folder" style="--style-depth:${escapeHtml(depth)}">${escapeHtml(folder.name)}</div>
          ${branchMarkup(folder, depth + 1)}
        `).join('');
      return `${ownStyles}${folders}`;
    };
    return `
      <div class="design-flyout-popover design-dialog-popover design-text-styles-popover design-effect-styles-popover" style="left:${position.left}px;top:${position.top}px;width:${width}px;height:${height}px;" role="dialog" aria-label="Effect styles">
        <div class="design-popover-header">
          <h2 class="design-popover-title">Effect styles</h2>
          <div class="design-popover-header-actions">
            <button class="design-icon-button design-icon-button--ghost" type="button" aria-label="Team library" title="Team library" data-design-style-picker-action="team-library">${figmaIconMarkup('teamLibrary')}</button>
            <button class="design-icon-button design-icon-button--ghost" type="button" aria-label="Create style" title="Create style" ${canCreateEffectStyle(node) ? 'data-design-style-picker-action="create-effect-style"' : 'disabled aria-disabled="true"'}>${figmaIconMarkup('plus')}</button>
            <button class="design-icon-button design-icon-button--ghost" type="button" aria-label="Close" title="Close" data-design-style-picker-action="close-menu">${figmaIconMarkup('close')}</button>
          </div>
        </div>
        <div class="design-popover-body design-popover-body--tight">
          <div class="design-text-styles-search${searchValue ? ' is-populated' : ''}">
            <span class="design-text-styles-search-icon" aria-hidden="true">${figmaIconMarkup('search')}</span>
            <input type="search" role="searchbox" aria-label="Search" placeholder="Search" value="${escapeHtml(searchValue)}" data-design-effect-style-search autocomplete="off" spellcheck="false">
            <button class="design-text-styles-search-clear" type="button" tabindex="-1" aria-label="Clear search" data-design-style-picker-action="clear-effect-style-search">${figmaIconMarkup('clearSearch')}</button>
          </div>
          <div class="design-text-styles-grid design-effect-styles-grid" role="grid" aria-label="Effect styles">
            ${styles.length ? `<div class="design-style-picker-list">${branchMarkup(tree)}</div>` : query ? '<div class="design-text-styles-empty">No styles match this search.</div>' : ''}
          </div>
        </div>
      </div>
    `;
  }

  function designEffectTypeTriggerMarkup(effect, index, options = {}) {
    const type = effectTypeValue(effect);
    const label = effectKindLabel(effect);
    const isSettingsTrigger = options.context === 'settings';
    const expanded = isSettingsTrigger
      ? effectMenuIsOpen('settings-type', index)
      : effectMenuIsOpen('row-type', index);
    const attrs = isSettingsTrigger
      ? `data-design-effect-settings-submenu="type" data-design-index="${escapeHtml(index)}"`
      : `data-design-menu-trigger="${escapeHtml(effectMenuId('row-type', index))}"`;
    return `
      <button
        class="design-effect-type-button${isSettingsTrigger ? ' design-effect-type-button--settings' : ''}${expanded ? ' is-open' : ''}"
        type="button"
        aria-haspopup="${isSettingsTrigger ? 'menu' : 'dialog'}"
        aria-expanded="${expanded ? 'true' : 'false'}"
        aria-label="${isSettingsTrigger ? 'Effect settings' : `Effect settings: ${escapeHtml(label)}`}"
        data-design-effect-type="${escapeHtml(type)}"
        ${attrs}
      >
        <span class="design-effect-type-icon" aria-hidden="true">${designEffectIconMarkup(type)}</span>
        <span class="design-effect-type-label">${escapeHtml(label)}</span>
        ${isSettingsTrigger ? `<span class="design-effect-type-caret" aria-hidden="true">${effectChevronIconMarkup()}</span>` : ''}
      </button>
    `;
  }

  function designEffectBlendMenuOptionMarkup(option, activeValue, index, keepSettingsOpen = false) {
    const isActive = String(activeValue || '').trim().toUpperCase() === option.value;
    return `
      <li
        role="menuitemcheckbox"
        aria-checked="${isActive ? 'true' : 'false'}"
        aria-disabled="false"
        tabindex="${isActive ? '0' : '-1'}"
        class="menu__item__Tl2MO menu__selectItem__I9GzL"
        data-design-menu-option="true"
        data-design-action="set-effect-blend-mode"
        data-design-index="${escapeHtml(index)}"
        data-design-value="${escapeHtml(option.value)}"
        ${keepSettingsOpen ? 'data-design-keep-settings-open="true"' : ''}
      >
        <span class="menu__itemText__qcxtq menu__selectItemText__m9o3C">
          <span class="menu__selectIcon__zD-Q-" aria-hidden="true">${figmaIconMarkup('checkSmall')}</span>${escapeHtml(option.label)}
        </span>
      </li>
    `;
  }

  function designEffectTypeMenuOptionMarkup(option, activeValue, index, keepSettingsOpen = false) {
    const isActive = String(activeValue || '').trim().toUpperCase() === option.value;
    return `
      ${option.separatorBefore ? '<div class="design-effect-type-menu-separator" role="separator"></div>' : ''}
      <button
        class="design-effect-type-option${isActive ? ' is-active' : ''}"
        type="button"
        role="menuitemradio"
        aria-checked="${isActive ? 'true' : 'false'}"
        tabindex="${isActive ? '0' : '-1'}"
        data-design-menu-option="true"
        data-design-action="${option.value === 'SHADER' ? 'open-effect-shader' : 'set-effect-type'}"
        data-design-index="${escapeHtml(index)}"
        data-design-value="${escapeHtml(option.value)}"
        ${keepSettingsOpen ? 'data-design-keep-settings-open="true"' : ''}
      >
        <span class="design-effect-type-option-check" aria-hidden="true">${designEffectIconMarkup(option.value)}</span>
        <span class="design-effect-type-option-label">${escapeHtml(option.label)}</span>
      </button>
    `;
  }

  function designEffectTypeMenuListMarkup(effect, index, keepSettingsOpen = false) {
    return `
      <div class="design-effect-type-menu-list" role="menu" aria-label="Effect type">
        ${EFFECT_TYPE_OPTIONS.map((option) => designEffectTypeMenuOptionMarkup(option, effectTypeValue(effect), index, keepSettingsOpen)).join('')}
      </div>
    `;
  }

  function designEffectInlineTypeMenuMarkup(effect, index) {
    return `
      <div class="design-effect-inline-menu design-effect-inline-menu--select menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp" role="listbox" aria-label="Effect type" data-effect-settings-menu="${escapeHtml(effectMenuId('settings-type', index))}">
        ${designEffectTypeMenuListMarkup(effect, index, true)}
      </div>
    `;
  }

  function designEffectInlineBlendMenuMarkup(effect, index) {
    return `
      <div class="design-effect-inline-menu design-effect-inline-menu--blend menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp" role="presentation" data-effect-settings-menu="${escapeHtml(effectMenuId('settings-blend', index))}">
        <ul class="menu-primitive__list__i3VRn" tabindex="-1" role="menu" aria-label="Effect blend mode" aria-orientation="vertical">
          ${EFFECT_BLEND_MODE_GROUPS.map((group) => `
            <ul class="menu__group__KwU4I" role="none">
              ${group.map((option) => designEffectBlendMenuOptionMarkup(option, String(effect?.blendMode || 'NORMAL').trim().toUpperCase(), index, true)).join('')}
            </ul>
          `).join('')}
        </ul>
      </div>
    `;
  }

  function effectMetricIconMarkup(field) {
    if (field === 'radius') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 6.5h10M7 9h10M7 11.5h10M7 14h10M7 16.5h10" fill="none" stroke="currentColor" stroke-width="1" opacity=".65"/></svg>';
    if (field === 'spread') return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.5" fill="none" stroke="currentColor"/><path d="M11 5h2m3.25 2.25 1.5 1.5M18 12h2m-3.75 4.25 1.5 1.5M11 19h2m-6.75-2.75 1.5 1.5M4 12h2m.25-4.75 1.5 1.5" fill="none" stroke="currentColor" stroke-linecap="round"/></svg>';
    return '';
  }

  function designEffectSettingsInputMarkup(index, field, value, label = '', ariaLabel = '') {
    const displayValue = typeof value === 'string' && /^-?\d+(?:\.\d+)?%$/.test(value.trim())
      ? value.trim()
      : utils.formatMetric(value);
    return `
      <label class="design-effect-settings-input-shell">
        <span class="design-effect-settings-input-tag${label ? '' : ' is-icon'}">${label ? escapeHtml(label) : effectMetricIconMarkup(field)}</span>
        <input
          class="design-effect-settings-input"
          type="text"
          value="${escapeHtml(displayValue)}"
          aria-label="${escapeHtml(ariaLabel || field)}"
          data-design-effect-field="${escapeHtml(field)}"
          data-design-index="${escapeHtml(index)}"
        >
      </label>
    `;
  }

  function designEffectSettingsColorMarkup(effect, index) {
    const color = utils.parseColorString(effect?.color || effectDefaultColorForType(effectTypeValue(effect)), effectDefaultColorForType(effectTypeValue(effect)));
    const opacity = Math.round(effectOpacityValue(effect) * 100);
    const pickerActive = state.activeColorEditor?.collection === 'effects' && Number(state.activeColorEditor.index) === index;
    return `
      <div class="design-effect-settings-color-control${pickerActive ? ' is-active' : ''}">
        <button class="design-effect-settings-color-swatch" type="button" style="--effect-swatch-color:#${escapeHtml(colorHexToken(color))};--effect-swatch-opacity:${escapeHtml(String(opacity / 100))}" aria-label="Solid color hex: ${escapeHtml(colorHexToken(color))}" data-design-effect-color-open="${escapeHtml(index)}" data-design-collection="effects" data-design-index="${escapeHtml(index)}"></button>
        <input
          class="design-effect-settings-color-input"
          type="text"
          value="${escapeHtml(colorHexToken(color))}"
          aria-label="Effect color"
          data-design-effect-color-field="hex"
          data-design-index="${escapeHtml(index)}"
        >
        <label class="design-effect-settings-opacity-shell">
          <input
            class="design-effect-settings-opacity-input"
            type="text"
            value="${escapeHtml(String(opacity))}"
            aria-label="Effect opacity"
            data-design-effect-color-field="opacity"
            data-design-index="${escapeHtml(index)}"
          >
          <span class="design-effect-settings-input-tag">%</span>
        </label>
      </div>
    `;
  }

  function designEffectSettingsRowMarkup(label, control, className = '') {
    return `<div class="design-effect-settings-row${className ? ` ${className}` : ''}"><span class="design-effect-settings-label">${escapeHtml(label)}</span><div class="design-effect-settings-control">${control}</div></div>`;
  }

  function designEffectSegmentedMarkup(index, field, value, options) {
    const active = String(value || options[0]?.value || '').trim().toUpperCase();
    return `<div class="design-effect-settings-segmented" role="radiogroup" aria-label="${escapeHtml(field)}">${options.map((option) => {
      const selected = active === option.value;
      return `<button class="design-effect-settings-segment${selected ? ' is-active' : ''}" type="button" role="radio" aria-checked="${selected ? 'true' : 'false'}" data-design-effect-choice="${escapeHtml(field)}" data-design-effect-choice-value="${escapeHtml(option.value)}" data-design-index="${escapeHtml(index)}">${escapeHtml(option.label)}</button>`;
    }).join('')}</div>`;
  }

  function designEffectCheckboxMarkup(index, field, checked, label) {
    return `<label class="design-effect-settings-checkbox-row"><input type="checkbox" ${checked ? 'checked' : ''} data-design-effect-checkbox="${escapeHtml(field)}" data-design-index="${escapeHtml(index)}"><span>${escapeHtml(label)}</span></label>`;
  }

  function designShadowSettingsMarkup(effect, index) {
    return `
      <div class="design-effect-settings-rows design-effect-settings-rows--shadow">
        ${designEffectSettingsRowMarkup('Position', designEffectSettingsInputMarkup(index, 'offset.x', effect.offset?.x || 0, 'X', 'Position X'))}
        ${designEffectSettingsRowMarkup('', designEffectSettingsInputMarkup(index, 'offset.y', effect.offset?.y || 0, 'Y', 'Position Y'))}
        ${designEffectSettingsRowMarkup('Blur', designEffectSettingsInputMarkup(index, 'radius', effect.radius || 0, '', 'Blur radius'))}
        ${designEffectSettingsRowMarkup('Spread', designEffectSettingsInputMarkup(index, 'spread', effect.spread || 0, '', 'Spread'))}
        ${designEffectSettingsRowMarkup('Color', designEffectSettingsColorMarkup(effect, index), 'design-effect-settings-row--color')}
      </div>
      ${designEffectCheckboxMarkup(index, 'showShadowBehindNode', effect.showShadowBehindNode === true, 'Show behind transparent areas')}
    `;
  }

  function designBlurSettingsMarkup(effect, index) {
    const progressive = String(effect.blurType || 'NORMAL').toUpperCase() === 'PROGRESSIVE';
    return `
      <div class="design-effect-settings-rows design-effect-settings-rows--blur${progressive ? ' is-progressive' : ''}">
        <div class="design-effect-settings-segment-row design-effect-settings-segment-row--three"><span class="inspector-visually-hidden">Type</span>${designEffectSegmentedMarkup(index, 'blurType', effect.blurType || 'NORMAL', [{ value: 'NORMAL', label: 'Uniform' }, { value: 'PROGRESSIVE', label: 'Progressive' }])}</div>
        ${progressive
          ? `${designEffectSettingsRowMarkup('Start', designEffectSettingsInputMarkup(index, 'progressiveStart', effect.progressiveStart || 0, '', 'Start'))}${designEffectSettingsRowMarkup('End', designEffectSettingsInputMarkup(index, 'radius', effect.radius || 0, '', 'End'))}`
          : designEffectSettingsRowMarkup('Blur', designEffectSettingsInputMarkup(index, 'radius', effect.radius || 0, '', 'Blur radius'))}
      </div>
    `;
  }

  function designNoiseSettingsMarkup(effect, index) {
    const rawDensity = Number(effect.density);
    const densityValue = Number.isFinite(rawDensity)
      ? `${Math.round((rawDensity <= 1 ? rawDensity * 100 : rawDensity) * 100) / 100}%`
      : '100%';
    return `
      <div class="design-effect-settings-rows design-effect-settings-rows--noise">
        <div class="design-effect-settings-segment-row design-effect-settings-segment-row--three">${designEffectSegmentedMarkup(index, 'noiseType', effect.noiseType || 'MONOTONE', [{ value: 'MONOTONE', label: 'Mono' }, { value: 'DUOTONE', label: 'Duo' }, { value: 'MULTITONE', label: 'Multi' }])}</div>
        ${designEffectSettingsRowMarkup('Noise size', designEffectSettingsInputMarkup(index, 'noiseSize.x', effect.noiseSize?.x ?? 0.5, 'X', 'Noise size X'))}
        ${designEffectSettingsRowMarkup('', designEffectSettingsInputMarkup(index, 'noiseSize.y', effect.noiseSize?.y ?? 0.5, 'Y', 'Noise size Y'))}
        ${designEffectSettingsRowMarkup('Density', designEffectSettingsInputMarkup(index, 'density', densityValue, '', 'Density'))}
        ${designEffectSettingsRowMarkup('Color', designEffectSettingsColorMarkup(effect, index), 'design-effect-settings-row--color')}
      </div>
    `;
  }

  function designTextureSettingsMarkup(effect, index) {
    return `
      <div class="design-effect-settings-rows design-effect-settings-rows--texture">
        ${designEffectSettingsRowMarkup('Size', designEffectSettingsInputMarkup(index, 'textureSize.x', effect.textureSize?.x ?? 0.5, 'X', 'Size X'))}
        ${designEffectSettingsRowMarkup('', designEffectSettingsInputMarkup(index, 'textureSize.y', effect.textureSize?.y ?? 0.5, 'Y', 'Size Y'))}
        ${designEffectSettingsRowMarkup('Radius', designEffectSettingsInputMarkup(index, 'radius', effect.radius ?? 64, '', 'Radius'))}
      </div>
      ${designEffectCheckboxMarkup(index, 'clipToShape', effect.clipToShape === true, 'Clip to shape')}
    `;
  }

  function designGlassSliderMarkup(effect, index, field, label, fallback) {
    const value = Number.isFinite(Number(effect?.[field])) ? Number(effect[field]) : fallback;
    return `<div class="design-effect-glass-slider-row"><span>${escapeHtml(label)}</span><div class="design-effect-glass-slider" role="slider" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${escapeHtml(value)}"><span style="width:${escapeHtml(Math.max(0, Math.min(100, value)))}%"></span></div><label aria-label="${escapeHtml(label)}"><input type="text" value="${escapeHtml(value)}" data-design-effect-field="${escapeHtml(field)}" data-design-index="${escapeHtml(index)}"></label></div>`;
  }

  function designGlassSettingsMarkup(effect, index) {
    return `
      <div class="design-effect-glass-light-row"><span class="design-effect-glass-orb" aria-hidden="true"></span><span>Light</span><label aria-label="Angle"><input type="text" value="${escapeHtml(effect.lightAngle ?? '-45°')}" data-design-effect-field="lightAngle" data-design-index="${escapeHtml(index)}"></label><label aria-label="Intensity"><input type="text" value="${escapeHtml(effect.lightIntensity ?? '80%')}" data-design-effect-field="lightIntensity" data-design-index="${escapeHtml(index)}"></label></div>
      <div class="design-effect-glass-sliders">
        ${designGlassSliderMarkup(effect, index, 'refraction', 'Refraction', 80)}
        ${designGlassSliderMarkup(effect, index, 'depth', 'Depth', 20)}
        ${designGlassSliderMarkup(effect, index, 'dispersion', 'Dispersion', 50)}
        ${designGlassSliderMarkup(effect, index, 'frost', 'Frost', 64)}
        ${designGlassSliderMarkup(effect, index, 'splay', 'Splay', 0)}
      </div>
    `;
  }

  function designEffectSettingsPopoverMarkup(node, anchorRect, menuMeta) {
    const effects = (node.effects || []).filter(Boolean);
    const effect = effects[menuMeta.index];
    if (!effect) {
      return '';
    }
    const normalized = normalizeEffectRecord(effect);
    const type = effectTypeValue(normalized);
    const showBlend = type === 'DROP_SHADOW' || type === 'INNER_SHADOW' || type === 'NOISE';
    const childMenu = menuMeta.kind === 'settings-type'
      ? 'type'
      : (menuMeta.kind === 'settings-blend' ? 'blend' : '');
    const progressive = String(normalized.blurType || 'NORMAL').toUpperCase() === 'PROGRESSIVE';
    const height = type === 'GLASS'
      ? 313
      : type === 'GRAIN'
        ? 213
        : type === 'LAYER_BLUR' || type === 'BACKGROUND_BLUR'
          ? (progressive ? 156 : 124)
          : type === 'DROP_SHADOW' || type === 'INNER_SHADOW'
            ? 273
            : 224;
    const sidePosition = typeof designInspectorSidePopoverPosition === 'function'
      ? designInspectorSidePopoverPosition(anchorRect, 240, height, { bottomInset: 16 })
      : { left: Math.max(12, anchorRect.left - 257), top: anchorRect.top - 3 };
    const position = {
      left: Math.max(12, Number.isFinite(Number(state.activeEffectSettingsOrigin?.left))
        && state.activeEffectSettingsOrigin?.nodeId === node.id
        && state.activeEffectSettingsOrigin?.index === menuMeta.index
        ? Number(state.activeEffectSettingsOrigin.left)
        : sidePosition.left - 1),
      top: Math.max(12, Math.min(
        anchorRect.top - 3,
        window.innerHeight - height - 16,
        state.activeEffectSettingsOrigin?.nodeId === node.id
          && state.activeEffectSettingsOrigin?.index === menuMeta.index
          && Number.isFinite(Number(state.activeEffectSettingsOrigin?.top))
          ? Number(state.activeEffectSettingsOrigin.top)
          : Number.POSITIVE_INFINITY,
      )),
    };
    if (menuMeta.ownerRect) {
      position.left = Math.max(12, Number(menuMeta.ownerRect.left) - 240);
    }
    return `
      <div class="design-flyout-popover design-effect-settings-popover design-effect-settings-popover--${escapeHtml(type.toLowerCase().replaceAll('_', '-'))}" style="left:${position.left}px;top:${position.top}px;width:240px;height:${height}px;" role="dialog" aria-label="Effect settings" data-design-effect-settings-picker="true">
        <div class="design-effect-settings-header">
          <div class="design-effect-settings-type-wrap">
            ${designEffectTypeTriggerMarkup(normalized, menuMeta.index, { context: 'settings' })}
            ${childMenu === 'type' ? designEffectInlineTypeMenuMarkup(normalized, menuMeta.index) : ''}
          </div>
          ${showBlend ? `<div class="design-effect-settings-blend-wrap">
            <button
              class="design-effect-settings-blend-button${childMenu === 'blend' ? ' is-open' : ''}"
              type="button"
              aria-label="Blend mode"
              aria-haspopup="menu"
              aria-expanded="${childMenu === 'blend' ? 'true' : 'false'}"
              data-design-effect-settings-submenu="blend"
              data-design-index="${escapeHtml(menuMeta.index)}"
            >
              ${figmaIconMarkup('appearanceBlendMode')}
            </button>
            ${childMenu === 'blend' ? designEffectInlineBlendMenuMarkup(normalized, menuMeta.index) : ''}
          </div>` : ''}
          <button class="design-effect-settings-close" type="button" aria-label="Close" data-design-effect-settings-close="true">${figmaIconMarkup('close')}</button>
        </div>
        <div class="design-effect-settings-body">
          ${type === 'DROP_SHADOW' || type === 'INNER_SHADOW'
            ? designShadowSettingsMarkup(normalized, menuMeta.index)
            : type === 'LAYER_BLUR' || type === 'BACKGROUND_BLUR'
              ? designBlurSettingsMarkup(normalized, menuMeta.index)
              : type === 'NOISE'
                ? designNoiseSettingsMarkup(normalized, menuMeta.index)
                : type === 'GRAIN'
                  ? designTextureSettingsMarkup(normalized, menuMeta.index)
                  : type === 'GLASS'
                    ? designGlassSettingsMarkup(normalized, menuMeta.index)
                    : designNoiseSettingsMarkup(normalized, menuMeta.index)}
        </div>
      </div>
    `;
  }

  function designEffectRowTypeMenuMarkup(node, index, anchorRect) {
    const effects = (node.effects || []).filter(Boolean);
    const effect = effects[index];
    if (!effect) {
      return '';
    }
    const width = 140;
    const estimatedHeight = Math.max(56, EFFECT_TYPE_OPTIONS.length * 24 + 16);
    const position = designFlyoutPosition(anchorRect, width, estimatedHeight, 'left');
    return `
      <div class="design-flyout-popover design-effect-type-menu-popover menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp" style="left:${position.left}px;top:${position.top}px;width:${width}px;" role="presentation">
        ${designEffectTypeMenuListMarkup(effect, index, false)}
      </div>
    `;
  }

  function designEffectsSectionMarkup(node, options = {}) {
    const effects = (node.effects || []).filter(Boolean);
    const mixedNumericOnly = options.mixedNumericOnly === true;
    const consumedStyleName = node?.effectStyleRef ? String(node.effectStyleName || '').trim() : '';
    if (consumedStyleName) {
      const consumedStyleContent = `
        <div class="design-effect-consumed-style-row">
          <button class="design-effect-consumed-style-title" type="button" data-design-menu-trigger="effects-apply-styles" aria-haspopup="dialog" aria-expanded="${designMenuIsOpen?.('effects-apply-styles') === true ? 'true' : 'false'}" aria-label="${escapeHtml(consumedStyleName)}">
            <span class="design-effect-consumed-style-icon" aria-hidden="true">${figmaIconMarkup('effectConsumedStyle')}</span>
            <span class="design-effect-consumed-style-name">${escapeHtml(consumedStyleName)}</span>
          </button>
          <button class="design-effect-consumed-style-action design-effect-consumed-style-detach" type="button" title="Detach style" aria-label="Detach style" data-design-effect-style-detach="true">${figmaIconMarkup('effectDetachStyle')}</button>
          <button class="design-effect-consumed-style-action design-effect-consumed-style-remove" type="button" title="Remove" aria-label="Remove" data-design-effect-style-remove="true">${figmaIconMarkup('minus')}</button>
        </div>
      `;
      return designSectionMarkup('effects', 'Effects', '', consumedStyleContent, '', {
        defaultOpen: true,
        fixedOpen: true,
        semanticHeading: true,
        className: 'design-effects-section--consumed-style',
      });
    }
    const effectsContent = effects.length ? `
      <div class="design-effects-list">
        ${effects.map((effect, index) => ({ effect, index })).reverse().map(({ effect, index }) => `
          <div class="design-layer-card design-effect-card${!mixedNumericOnly && effects.length > 1 ? ' is-draggable' : ''}" ${!mixedNumericOnly && effects.length > 1 ? `draggable="true" data-layer-collection="effects" data-layer-index="${escapeHtml(index)}"` : ''}>
            <div class="design-effect-row${effect?.visible === false ? ' is-hidden' : ''}">
              <button
                class="design-effect-button"
                type="button"
                title="${escapeHtml(effectKindLabel(effect))}"
                aria-label="Effect settings: ${escapeHtml(effectKindLabel(effect))}"
                data-design-menu-trigger="${escapeHtml(effectMenuId('settings', index))}"
                aria-haspopup="dialog"
                aria-expanded="${effectMenuIsOpen('settings', index) || effectMenuIsOpen('settings-type', index) || effectMenuIsOpen('settings-blend', index) ? 'true' : 'false'}"
              >
                <span class="design-effect-button-icon" aria-hidden="true">${designEffectIconMarkup(effectTypeValue(effect))}</span>
                <span class="design-effect-button-label">${escapeHtml(effectKindLabel(effect))}</span>
              </button>
              ${mixedNumericOnly ? '' : `
              <button
                class="design-effect-action design-effect-action--visibility${effect?.visible === false ? ' is-off' : ''}"
                type="button"
                title="${escapeHtml(effect?.visible === false ? 'Show effect' : 'Hide effect')}"
                role="checkbox"
                aria-label="Toggle visibility"
                aria-checked="${effect?.visible === false ? 'false' : 'true'}"
                data-design-effect-visibility="${escapeHtml(index)}"
              >
                ${figmaIconMarkup(effect?.visible === false ? 'eyeDisabled' : 'eye')}
              </button>
              <button
                class="design-effect-action design-effect-action--remove"
                type="button"
                title="Remove"
                aria-label="Remove"
                data-design-effect-remove="${escapeHtml(index)}"
              >
                ${figmaIconMarkup('minus')}
              </button>
              `}
            </div>
          </div>
        `).join('')}
      </div>
    ` : '<!-- no effects -->';
    return designSectionMarkup(
      'effects',
      'Effects',
      '',
      effectsContent,
      options.headerActionsMarkup ?? designEffectsHeaderActionsMarkup(),
      {
      defaultOpen: effects.length > 0,
      fixedOpen: effects.length > 0,
      semanticHeading: true,
      },
    );
  }

  function inspectEffectsSectionMarkup(selectionTarget) {
    const effects = (selectionTarget.effects || []).filter(Boolean);
    return inspectorSectionMarkup('Effects', effects.length
      ? `<div class="inspector-stack">${effects.map((effect, index) => {
          const effectLabel = effects.length > 1 ? `${effectKindLabel(effect)} ${index + 1}` : effectKindLabel(effect);
          const noteParts = [];
          if (effect.offset && (effect.offset.x || effect.offset.y)) {
            noteParts.push(`Offset ${utils.formatMetric(effect.offset.x || 0)}, ${utils.formatMetric(effect.offset.y || 0)}`);
          }
          if (typeof effect.radius === 'number') {
            noteParts.push(`Blur ${utils.formatMetric(effect.radius)}`);
          }
          if (typeof effect.spread === 'number' && effect.spread !== 0) {
            noteParts.push(`Spread ${utils.formatMetric(effect.spread)}`);
          }
          if (effect.showShadowBehindNode === false) {
            noteParts.push('Inner');
          }
          return colorRowMarkup(
            effectLabel,
            effect.color || 'rgba(255,255,255,0.25)',
            formatColorToken(effect.color || 'rgba(255,255,255,0.25)'),
            noteParts.join(' · ')
          );
        }).join('')}</div>`
      : '<div class="inspector-note">No effects on this layer.</div>');
  }

  return {
    designEffectIconMarkup,
    designEffectStylePickerPopoverMarkup,
    designEffectsHeaderActionsMarkup,
    designEffectRowTypeMenuMarkup,
    designEffectSettingsPopoverMarkup,
    designEffectsSectionMarkup,
    inspectEffectsSectionMarkup,
  };
}
