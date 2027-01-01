// Immutable pre-retirement Appearance renderer reference for comparative tests only.
// Original: apps/viewer_app/inspector/appearance-section.js
// Original SHA256: d31af4d5be1a0c08b4e5f16026ddee023f78c3202538fa84e5ae7210e4bdd6e1
// Only relative import paths are adjusted for this testfixtures directory.
import {
  nativeCountableShapeKind,
  nativeStarRatioValue,
} from '../../viewer-app/native-shape-tool-utils.js';
import { paintColorVariableId } from '../../data/paint-variable-bindings.js';
import { appearanceVariableBindingForProperty } from '../appearance-variable-binding-utils.js';

export function createAppearanceSectionRenderer(context) {
  const {
    state,
    childrenById,
    nodeById,
    variableCollections = [],
    variableCollectionById,
    variableById = new Map(),
    utils,
    escapeHtml,
    figmaIconMarkup,
    designSectionMarkup,
    designControlDataAttrs,
    designFlyoutPositionBelow,
    designInspectorSidePopoverPosition,
    designMenuIsOpen,
    figmaCornerRadiiValues,
    designSelectionHasVariantOwner,
    designVariableDisplayName,
    activeVariableModesForNode,
    inheritedVariableModesForNode,
    variableBindingRevision,
    APPEARANCE_BLEND_MODE_GROUPS,
  } = context;

  let boundVariablesRevision;
  let boundVariablesByNode = new WeakMap();

  function designAppearanceVariableModeEntries(node) {
    const explicitModes = new Map(
      (Array.isArray(node?.variableModeBySet) ? node.variableModeBySet : [])
        .map((entry) => [String(entry?.setId || ''), String(entry?.modeId || '')]),
    );
    const activeModes = typeof activeVariableModesForNode === 'function'
      ? activeVariableModesForNode(node)
      : explicitModes;
    const inheritedModes = typeof inheritedVariableModesForNode === 'function'
      ? inheritedVariableModesForNode(node)
      : new Map();
    return designAppearanceConsumedVariableCollections(node, {
      includeDescendants: false,
      includeUnavailable: true,
    })
      .map((collection) => {
        const setId = String(collection?.id || '');
        const modes = Array.isArray(collection?.modes) ? collection.modes : [];
        const defaultMode = modes.find((mode) => String(mode?.id || '') === String(collection?.defaultModeId || ''))
          || modes[0]
          || null;
        const requestedExplicitModeId = explicitModes.get(setId) || '';
        const explicitModeId = modes.some((mode) => String(mode?.id || '') === requestedExplicitModeId)
          ? requestedExplicitModeId
          : '';
        const modeId = String(activeModes?.get?.(setId) || explicitModeId || defaultMode?.id || '');
        const inheritedModeId = String(inheritedModes?.get?.(setId) || defaultMode?.id || '');
        const mode = modes.find((candidate) => String(candidate?.id || '') === modeId) || defaultMode;
        const inheritedMode = modes.find((candidate) => String(candidate?.id || '') === inheritedModeId) || defaultMode;
        if (!setId || !mode) return null;
        if (!explicitModeId && String(inheritedMode?.id || '') === String(defaultMode?.id || '')) {
          return null;
        }
        return {
          setId,
          modeId,
          collection,
          mode,
          inheritedMode,
          isExplicit: !!explicitModeId,
          label: explicitModeId ? (mode.name || '') : `Auto (${inheritedMode?.name || 'Default'})`,
        };
      })
      .filter(Boolean);
  }

  function designAppearanceVariableModeRowsMarkup(node) {
    const entries = designAppearanceVariableModeEntries(node);
    if (!entries.length) return '';
    return `<div class="design-appearance-variable-mode-rows">
      ${entries.map((entry) => {
        const menuId = `appearance-variable-mode:${entry.setId}`;
        const expanded = designMenuIsOpen(menuId);
        return `<fieldset class="design-appearance-variable-mode-row">
          <span class="design-appearance-variable-mode-label" title="${escapeHtml(entry.collection.name || '')}">${escapeHtml(entry.collection.name || '')}</span>
          <button class="design-appearance-variable-mode-select" type="button" role="combobox" title="${escapeHtml(entry.label)}" aria-label="${escapeHtml(entry.label || `${entry.collection.name || 'Variable set'} mode`)}" aria-haspopup="listbox" aria-expanded="${expanded ? 'true' : 'false'}" data-design-menu-trigger="${escapeHtml(menuId)}" data-design-variable-set-id="${escapeHtml(entry.setId)}">
            <span>${escapeHtml(entry.label)}</span>${figmaIconMarkup('caretDown')}
          </button>
          ${entry.isExplicit ? `<button class="design-appearance-variable-mode-remove" type="button" aria-label="Remove" title="Remove" data-design-action="remove-appearance-variable-mode" data-design-property="${escapeHtml(entry.setId)}" data-design-value="INHERIT">${figmaIconMarkup('minus')}</button>` : '<span class="design-appearance-variable-mode-remove" aria-hidden="true"></span>'}
        </fieldset>`;
      }).join('')}
    </div>`;
  }

  function designAppearanceVariableModeSelectMenuMarkup(node, setId, anchorRect, options = {}) {
    const collection = variableCollectionById.get(String(setId || '')) || null;
    if (!collection || !anchorRect) return '';
    const modes = Array.isArray(collection.modes) ? collection.modes : [];
    const explicit = (Array.isArray(node?.variableModeBySet) ? node.variableModeBySet : [])
      .find((entry) => String(entry?.setId || '') === String(setId || '')) || null;
    const explicitModeId = String(explicit?.modeId || '');
    const defaultMode = modes.find((mode) => String(mode?.id || '') === String(collection.defaultModeId || ''))
      || modes[0]
      || null;
    const inheritedModeId = String(
      (typeof inheritedVariableModesForNode === 'function'
        ? inheritedVariableModesForNode(node)?.get?.(String(setId || ''))
        : '')
      || defaultMode?.id
      || '',
    );
    const activeModeId = explicitModeId || inheritedModeId;
    const inheritedMode = modes.find((mode) => String(mode?.id || '') === inheritedModeId) || defaultMode;
    const activeIndex = Math.max(0, modes.findIndex((mode) => String(mode.id) === activeModeId));
    const width = options.fromMainMenu ? 216 : 127;
    const height = 81 + modes.length * 24;
    const activeOffset = 73 + activeIndex * 24;
    const viewportWidth = typeof window === 'undefined' ? 1536 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 856 : window.innerHeight;
    let left;
    let top;
    if (options.fromMainMenu) {
      const mainWidth = Number(options.mainWidth) || 200;
      const mainRight = Math.max(8, Math.round(viewportWidth - anchorRect.right - 57));
      const mainLeft = viewportWidth - mainRight - mainWidth;
      left = utils.clamp(Math.round(mainLeft - width - 4), 8, Math.max(8, viewportWidth - width - 8));
      top = utils.clamp(Math.round(anchorRect.bottom + 30), 8, Math.max(8, viewportHeight - height - 8));
    } else {
      left = utils.clamp(Math.round(anchorRect.right + 8 - width), 8, Math.max(8, viewportWidth - width - 8));
      top = utils.clamp(Math.round(anchorRect.top - activeOffset), 8, Math.max(8, viewportHeight - height - 8));
    }
    const optionMarkup = (label, value, selected) => `<button class="design-appearance-variable-mode-option${selected ? ' is-selected' : ''}" type="button" tabindex="${options.fromMainMenu ? '-1' : (selected ? '0' : '-1')}" role="${options.fromMainMenu ? 'menuitemcheckbox' : 'option'}" ${options.fromMainMenu ? `aria-checked="${selected ? 'true' : 'false'}"` : `aria-selected="${selected ? 'true' : 'false'}"`} data-design-menu-option="true" data-design-action="set-appearance-variable-mode" data-design-property="${escapeHtml(String(setId || ''))}" data-design-value="${escapeHtml(value)}">
      <span class="design-appearance-variable-mode-check">${figmaIconMarkup('checkSmall')}</span><span>${escapeHtml(label)}</span>
    </button>`;
    const modeOptionsMarkup = modes.map((mode) => optionMarkup(mode.name || '', mode.id || '', String(mode.id) === explicitModeId)).join('');
    return `<div class="design-appearance-variable-mode-select-menu${options.fromMainMenu ? ' design-appearance-variable-mode-main-select-menu' : ''}" style="left:${left}px;top:${top}px;width:${width}px;height:${height}px;" role="${options.fromMainMenu ? 'menu' : 'listbox'}" aria-label="${escapeHtml(options.fromMainMenu ? (collection.name || 'Variable set') : `${collection.name || 'Variable set'} modes`)}" data-design-menu-popover="appearance-variable-mode:${escapeHtml(String(setId || ''))}">
      ${optionMarkup(`Auto (${inheritedMode?.name || 'Default'})`, 'INHERIT', !explicitModeId)}
      ${options.fromMainMenu
        ? `<div class="design-appearance-variable-mode-option-group" role="presentation"><div class="design-appearance-variable-mode-option-title" role="menuitemcheckbox" aria-checked="false" aria-disabled="true" tabindex="-1">Mode</div>${modeOptionsMarkup}</div>`
        : `<div class="design-appearance-variable-mode-option-group" role="group" aria-label="Mode"><div class="design-appearance-variable-mode-option-title">Mode</div>${modeOptionsMarkup}</div>`}
    </div>`;
  }

  function designAppearanceBlendModeValue(node) {
    const mixedState = node?.__mixedSelectionValues?.blendMode;
    if (mixedState?.kind === 'shared') {
      return String(mixedState.value || '').trim().toUpperCase();
    }
    if (mixedState?.kind === 'mixed') {
      return 'MIXED';
    }
    const explicitValue = String(node?.blendMode || '').trim().toUpperCase();
    if (explicitValue) {
      return explicitValue;
    }
    if (String(node?.type || node?.kind || '').trim().toUpperCase() === 'FRAME') {
      return 'PASS_THROUGH';
    }
    return node?.id && (childrenById.get(node.id) || []).length ? 'PASS_THROUGH' : 'NORMAL';
  }

  function designAppearanceBlendModeIsApplied(node) {
    if (node?.blendModeApplied === true) {
      return true;
    }
    return !['NORMAL', 'PASS_THROUGH'].includes(designAppearanceBlendModeValue(node));
  }

  function designAppearanceBlendModeLabel(node) {
    const value = designAppearanceBlendModeValue(node);
    for (const group of APPEARANCE_BLEND_MODE_GROUPS) {
      const option = group.find((entry) => entry.value === value);
      if (option) {
        return option.label;
      }
    }
    return value.toLowerCase().replace(/(^|_)([a-z])/g, (_match, prefix, letter) => `${prefix ? ' ' : ''}${letter.toUpperCase()}`);
  }

  function designAppearanceHeaderActionsMarkup(node) {
    const blendMenuOpen = designMenuIsOpen('appearance-blend-mode');
    const blendModeApplied = designAppearanceBlendModeIsApplied(node);
    const variableMenuOpen = designMenuIsOpen('appearance-variable-mode');
    const visibilityVariableMenuOpen = designMenuIsOpen('appearance-visibility-variable');
    const visibilityBinding = appearanceVariableBindingForProperty(node, 'visibility');
    const visibilityVariable = visibilityBinding
      ? variableById.get(String(visibilityBinding.aliasId || ''))
      : null;
    const visibilityVariableName = visibilityVariable && typeof designVariableDisplayName === 'function'
      ? designVariableDisplayName(visibilityVariable)
      : visibilityBinding?.aliasId || '';
    const visibilityState = node?.__mixedSelectionValues?.visible || null;
    const visibilityMixed = visibilityState?.kind === 'mixed';
    const visible = visibilityState?.kind === 'shared'
      ? visibilityState.value !== false
      : node?.visible !== false;
    const visibilityActionLabel = visibilityMixed
      ? 'Toggle visibility for selected layers'
      : (visible ? 'Hide' : 'Show');
    const nodeType = String(node?.type || node?.shapeType || '').trim().toUpperCase();
    const variableModeAvailable = designAppearanceVariableModeAvailable(node);
    const variablePropertyAvailable = !variableModeAvailable
      && (node?.__mixedSelection !== true || node?.__mixedTextSelection === true)
      && (
        nodeType === 'TEXT'
        || designSelectionHasVariantOwner?.(node) === true
      );
    const variablePropertyButtonMarkup = variablePropertyAvailable
      ? `<button class="design-appearance-header-icon design-appearance-header-button" type="button" title="Apply variable/property" aria-label="Apply variable/property" data-design-style-picker-action="apply-variable">${figmaIconMarkup('appearanceVariableMode')}</button>`
      : '';
    const variableButtonMarkup = variableModeAvailable
      ? `<button class="design-appearance-header-icon design-appearance-header-button design-appearance-header-trigger" type="button" title="Apply variable mode" aria-label="Apply variable mode" data-design-menu-trigger="appearance-variable-mode" aria-haspopup="dialog" aria-expanded="${variableMenuOpen ? 'true' : 'false'}">${figmaIconMarkup('appearanceVariableMode')}</button>`
      : '';
    return `
      <span class="design-section-actions">
        <span class="design-appearance-header-icons">
          ${variableButtonMarkup}
          <span class="design-appearance-visibility-slot"><button class="design-appearance-header-icon design-appearance-header-button${visible ? '' : ' is-off'}${visibilityMixed ? ' is-mixed' : ''}${visibilityBinding ? ' is-variable-bound' : ''}" type="button" role="checkbox" title="${escapeHtml(visibilityBinding ? `${visibilityVariableName} · Right-click to change variable` : visibilityActionLabel)}" aria-label="${escapeHtml(visibilityBinding ? `${visible ? 'Hide' : 'Show'} · Bound to ${visibilityVariableName}` : visibilityActionLabel)}" aria-checked="${visibilityMixed ? 'mixed' : (visible ? 'false' : 'true')}" data-design-action="toggle-appearance-visibility" data-design-menu-trigger="appearance-visibility-variable" data-design-appearance-visibility-variable="true" aria-haspopup="dialog" aria-expanded="${visibilityVariableMenuOpen ? 'true' : 'false'}"${visibilityBinding ? ` data-design-appearance-visibility-variable-id="${escapeHtml(visibilityBinding.aliasId)}"` : ''}>${figmaIconMarkup(visible ? 'paintEye' : 'paintEyeDisabled')}</button></span>
          ${variablePropertyButtonMarkup}
          ${blendModeApplied
            ? `<button class="design-appearance-header-icon design-appearance-header-button" type="button" title="Remove blend mode" aria-label="Remove blend mode" data-design-action="remove-blend-mode">${figmaIconMarkup('appearanceBlendModeRemove')}</button>`
            : `<button class="design-appearance-header-icon design-appearance-header-button design-appearance-header-trigger" type="button" title="Apply blend mode" aria-label="Apply blend mode" data-design-menu-trigger="appearance-blend-mode" data-design-menu-source="appearance-blend-header" aria-haspopup="menu" aria-expanded="${blendMenuOpen ? 'true' : 'false'}">${figmaIconMarkup('appearanceBlendMode')}</button>`}
        </span>
      </span>
    `;
  }

  function variableAliasIdFromCarrier(value) {
    if (typeof value === 'string') return value.trim();
    if (!value || typeof value !== 'object') return '';
    const type = String(value.type || '').trim().toUpperCase();
    const direct = String(
      value.aliasId
      || value.variableId
      || value.variableAliasId
      || value.boundVariableId
      || (type.includes('ALIAS') ? value.id : '')
      || '',
    ).trim();
    return direct || variableAliasIdFromCarrier(value.value);
  }

  function designAppearanceBoundVariableIds(node, options = {}) {
    const includeDescendants = options.includeDescendants !== false;
    const cacheable = includeDescendants && node && typeof node === 'object'
      && typeof variableBindingRevision === 'function';
    if (cacheable) {
      const revision = variableBindingRevision();
      if (revision !== boundVariablesRevision) {
        boundVariablesRevision = revision;
        boundVariablesByNode = new WeakMap();
      }
      const cached = boundVariablesByNode.get(node);
      if (cached) return cached;
    }
    const variableIds = [];
    const includedVariableIds = new Set();
    const visitedNodes = new WeakSet();
    const includeVariable = (carrier) => {
      if (Array.isArray(carrier)) {
        carrier.forEach(includeVariable);
        return;
      }
      const variableId = variableAliasIdFromCarrier(carrier);
      if (variableId && !includedVariableIds.has(variableId)) {
        includedVariableIds.add(variableId);
        variableIds.push(variableId);
      }
    };
    const includePaint = (paint) => {
      includeVariable(paintColorVariableId(paint));
      const gradientStops = Array.isArray(paint?.gradientStops) ? paint.gradientStops : [];
      const stops = Array.isArray(paint?.stops) ? paint.stops : [];
      for (const stop of [...gradientStops, ...stops]) {
        includeVariable(paintColorVariableId(stop));
      }
    };
    const inspectNode = (candidate) => {
      (Array.isArray(candidate?.variableBindings) ? candidate.variableBindings : [])
        .forEach((binding) => includeVariable(binding?.value || binding));
      for (const field of [
        'textVariableId',
        'stringVariableId',
        'boundTextVariableId',
        'fontStyleVariableId',
        'boundFontStyleVariableId',
      ]) {
        includeVariable(candidate?.[field]);
      }
      for (const mapName of ['boundVariables', 'variableConsumptionMap']) {
        Object.values(candidate?.[mapName] || {}).forEach(includeVariable);
      }
      for (const paintCollection of ['fills', 'strokes', 'backgrounds', 'backgroundPaints']) {
        (Array.isArray(candidate?.[paintCollection]) ? candidate[paintCollection] : []).forEach(includePaint);
      }
      (Array.isArray(candidate?.effects) ? candidate.effects : []).forEach(includePaint);
    };

    const queue = [];
    const enqueue = (candidate) => {
      if (!candidate || typeof candidate !== 'object' || visitedNodes.has(candidate)) return;
      visitedNodes.add(candidate);
      queue.push(candidate);
    };
    enqueue(node);
    // Removing the first array element for every descendant makes wide
    // imported branches quadratic. Preserve breadth-first order with a cursor
    // and enqueue individually so large child lists cannot overflow arguments.
    for (let index = 0; index < queue.length; index += 1) {
      const candidate = queue[index];
      inspectNode(candidate);
      if (includeDescendants && candidate.id) {
        for (const child of childrenById.get(candidate.id) || []) {
          enqueue(typeof child === 'string' ? nodeById?.get(child) : child);
        }
        if (candidate.symbolId) {
          enqueue(nodeById?.get(String(candidate.symbolId)));
        }
      }
    }
    if (cacheable) boundVariablesByNode.set(node, variableIds);
    return variableIds;
  }

  function variableAliasChildren(variable) {
    const sources = [];
    const appendValues = (values) => {
      if (Array.isArray(values)) {
        sources.push(...values);
      } else if (values && typeof values === 'object') {
        sources.push(...Object.values(values));
      }
    };
    appendValues(variable?.values);
    appendValues(variable?.valuesByMode);
    sources.push(variable?.value, variable?.defaultValue);
    return sources.map(variableAliasIdFromCarrier).filter(Boolean);
  }

  function designAppearanceConsumedVariableCollections(node, options = {}) {
    const collectionIds = [];
    const includedCollectionIds = new Set();
    const visitedVariableIds = new Set();
    const variableQueue = options.boundVariableIds
      ? options.boundVariableIds.slice()
      : designAppearanceBoundVariableIds(node, options);
    for (let index = 0; index < variableQueue.length; index += 1) {
      const variableId = String(variableQueue[index] || '');
      if (!variableId || visitedVariableIds.has(variableId)) continue;
      visitedVariableIds.add(variableId);
      const variable = variableById.get(variableId) || null;
      const collectionId = String(variable?.collectionId || '');
      if (collectionId && !includedCollectionIds.has(collectionId) && variableCollectionById.get(collectionId)) {
        includedCollectionIds.add(collectionId);
        collectionIds.push(collectionId);
      }
      variableAliasChildren(variable).forEach((aliasId) => {
        if (!visitedVariableIds.has(aliasId)) variableQueue.push(aliasId);
      });
    }

    for (const entry of Array.isArray(node?.variableModeBySet) ? node.variableModeBySet : []) {
      const collectionId = String(entry?.setId || '');
      const collection = variableCollectionById.get(collectionId) || null;
      const validMode = collection?.modes?.some((mode) => String(mode?.id || '') === String(entry?.modeId || ''));
      if (collectionId && validMode && !includedCollectionIds.has(collectionId)) {
        includedCollectionIds.add(collectionId);
        collectionIds.push(collectionId);
      }
    }
    return collectionIds
      .map((collectionId) => variableCollectionById.get(collectionId))
      .filter((collection) => (
        collection
        && (
          options.includeUnavailable === true
          || collection.isSoftDeleted !== true
        )
      ))
      .map((collection, index) => ({ collection, index }))
      .sort((left, right) => {
        const leftPriority = /^Mapped\b/i.test(left.collection?.name || '') ? 0 : 1;
        const rightPriority = /^Mapped\b/i.test(right.collection?.name || '') ? 0 : 1;
        return leftPriority - rightPriority
          || String(left.collection?.name || '').localeCompare(String(right.collection?.name || ''))
          || left.index - right.index;
      })
      .map(({ collection }) => collection);
  }

  function designAppearanceVariableModeMenuMarkup(node, anchorRect) {
    const collections = designAppearanceConsumedVariableCollections(node)
      .filter((collection) => (collection?.modes || []).length > 1);
    const appliedCollectionIds = new Set(
      (Array.isArray(node?.variableModeBySet) ? node.variableModeBySet : [])
        .map((entry) => String(entry?.setId || ''))
        .filter(Boolean),
    );
    const height = 16 + (collections.length + 1) * 24;
    const viewportWidth = typeof window === 'undefined' ? 1510 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 808 : window.innerHeight;
    const position = {
      right: Math.max(8, Math.round(viewportWidth - anchorRect.right - 57)),
      top: Math.max(8, Math.min(viewportHeight - height - 8, Math.round(anchorRect.bottom + 6))),
    };
    return `
      <div class="design-appearance-variable-menu design-appearance-variable-mode-menu" style="right:${position.right}px;top:${position.top}px;height:${height}px;" role="menu" data-design-menu-popover="appearance-variable-mode">
        <div class="design-appearance-variable-menu-item is-disabled" role="menuitemcheckbox" aria-checked="false" aria-disabled="true" tabindex="-1">
          <span class="design-appearance-variable-menu-label">Created in this file</span>
        </div>
        ${collections.map((collection, index) => {
          const collectionId = String(collection?.id || '');
          const isApplied = appliedCollectionIds.has(collectionId);
          const submenuExpanded = designMenuIsOpen(`appearance-variable-mode:${collectionId}`);
          return `<button class="design-appearance-variable-menu-item design-appearance-variable-mode-collection" type="button" role="menuitemcheckbox" aria-checked="${isApplied ? 'true' : 'false'}" aria-disabled="false" aria-haspopup="menu" aria-expanded="${submenuExpanded ? 'true' : 'false'}" tabindex="${index === 0 ? '0' : '-1'}" data-design-appearance-variable-collection="${escapeHtml(collectionId)}">
            <span class="design-appearance-variable-menu-label">${escapeHtml(collection?.name || 'Variables')}</span>
            <span class="design-appearance-variable-menu-check design-appearance-variable-mode-chevron" aria-hidden="true">${figmaIconMarkup('caretRight')}</span>
          </button>`;
        }).join('')}
      </div>
    `;
  }

  function designAppearanceCornerSmoothingPercent(node) {
    const value = Number(node?.cornerSmoothing ?? 0);
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(100, value <= 1 ? value * 100 : value));
  }

  function designAppearanceCornerSmoothingPopoverMarkup(node, anchorRect) {
    const width = 240;
    const height = 92;
    const percent = designAppearanceCornerSmoothingPercent(node);
    const sidePosition = designInspectorSidePopoverPosition?.(anchorRect, width, height) || {
      left: Math.max(12, Math.round(anchorRect.left - width)),
    };
    const viewportHeight = typeof window === 'undefined' ? 808 : window.innerHeight;
    const position = {
      left: Math.round(sidePosition.left),
      top: Math.max(12, Math.min(viewportHeight - height - 12, Math.round(anchorRect.top - 4))),
    };
    return `<div class="design-corner-smoothing-dialog" role="dialog" aria-label="Corner smoothing" tabindex="-1" data-design-menu-popover="appearance-corner-smoothing" style="left:${position.left}px;top:${position.top}px;width:${width}px;height:${height}px;">
      <div class="design-corner-smoothing-surface">
        <div class="design-corner-smoothing-header">
          <h2>Corner smoothing</h2>
          <button class="design-corner-smoothing-close" type="button" aria-label="Close" data-design-corner-smoothing-close>${figmaIconMarkup('close')}</button>
        </div>
        <div class="design-corner-smoothing-body" role="none">
          <div class="design-corner-smoothing-control" style="--corner-smoothing-progress:${percent / 100};">
            <div class="design-corner-smoothing-slider-shell">
              <span class="design-corner-smoothing-track" aria-hidden="true"></span>
              <span class="design-corner-smoothing-fill" aria-hidden="true"></span>
              <span class="design-corner-smoothing-ios-marker" aria-hidden="true"></span>
              <span class="design-corner-smoothing-thumb" aria-hidden="true"></span>
              <input class="design-corner-smoothing-range" type="range" min="0" max="100" step="1" value="${escapeHtml(percent)}" aria-label="Corner smoothing" aria-valuetext="${escapeHtml(percent)}" data-design-corner-smoothing-range>
              <span class="design-corner-smoothing-ios-label">iOS</span>
            </div>
            <input class="design-corner-smoothing-input" type="text" value="${escapeHtml(utils.formatMetric(percent))}%" aria-label="Corner smoothing percentage" data-design-corner-smoothing-input>
          </div>
        </div>
      </div>
    </div>`;
  }

  function designAppearanceBlendMenuOptionMarkup(option, activeValue) {
    const isActive = String(activeValue || '').trim().toUpperCase() === option.value;
    return `
      <li
        role="menuitemcheckbox"
        aria-checked="${isActive ? 'true' : 'false'}"
        aria-disabled="false"
        tabindex="-1"
        class="menu__item__Tl2MO menu__selectItem__I9GzL"
        data-design-menu-option="true"
        data-design-action="set-blend-mode"
        data-design-value="${escapeHtml(option.value)}"
      >
        <span class="menu__itemText__qcxtq menu__selectItemText__m9o3C">
          <span class="menu__selectIcon__zD-Q-" aria-hidden="true">${figmaIconMarkup('checkSmall')}</span>${escapeHtml(option.label)}
        </span>
      </li>
    `;
  }

  function designAppearanceBlendMenuMarkup(node, anchorRect) {
    const width = 118;
    const anchorGap = 4;
    const anchorOffsetX = 0;
    const viewportEdge = 12;
    const fullMenuHeight = 571;
    const availableHeight = Math.min(
      fullMenuHeight,
      Math.max(1, anchorRect.top - anchorGap - viewportEdge),
    );
    const position = {
      left: Math.max(8, Math.round((anchorRect.right - width + anchorOffsetX) * 2) / 2),
      top: Math.max(
        viewportEdge,
        Math.round((anchorRect.top - anchorGap - availableHeight) * 2) / 2,
      ),
    };
    const activeValue = designAppearanceBlendModeValue(node);
    return `
      <div class="design-appearance-blend-menu menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp" style="left:${position.left}px;top:${position.top}px;max-height:${availableHeight}px;" role="presentation" data-design-menu-popover="appearance-blend-mode" data-design-appearance-blend-scroll="true">
        <ul class="menu-primitive__list__i3VRn" tabindex="-1" role="menu" aria-label="Apply blend mode" aria-orientation="vertical">
          <div class="menu-primitive__scrollArrow__Om355 menu__scrollArrow__MLCVl" data-fpl-select-direction="up" data-scroll-visible="false" aria-hidden="true">
            <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M11.646 10.146a.5.5 0 0 1 .708 0l2 2a.5.5 0 0 1-.708.708L12 11.207l-1.646 1.646a.5.5 0 1 1-.708-.707z" clip-rule="evenodd"></path></svg>
          </div>
          ${APPEARANCE_BLEND_MODE_GROUPS.map((group) => `
            <ul class="menu__group__KwU4I" role="none">
              ${group.map((option) => designAppearanceBlendMenuOptionMarkup(option, activeValue)).join('')}
            </ul>
          `).join('')}
          <div class="menu-primitive__scrollArrow__Om355 menu__scrollArrow__MLCVl" data-fpl-select-direction="down" data-scroll-visible="true" aria-hidden="true">
            <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M9.646 11.146a.5.5 0 0 1 .708 0L12 12.793l1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708" clip-rule="evenodd"></path></svg>
          </div>
        </ul>
      </div>
    `;
  }

  function designAppearanceBlendSelectMenuMarkup(node, anchorRect) {
    const width = 136;
    const contentWidth = 120;
    const viewportEdge = 8;
    const optionHeight = 24;
    const groupGap = 17;
    const contentInset = 8;
    const optionCount = APPEARANCE_BLEND_MODE_GROUPS.reduce((count, group) => count + group.length, 0);
    const fullContentHeight = (contentInset * 2)
      + (optionCount * optionHeight)
      + (Math.max(0, APPEARANCE_BLEND_MODE_GROUPS.length - 1) * groupGap);
    const activeValue = designAppearanceBlendModeValue(node);
    let activeOffset = contentInset;
    let activeFound = false;
    for (let groupIndex = 0; groupIndex < APPEARANCE_BLEND_MODE_GROUPS.length; groupIndex += 1) {
      const group = APPEARANCE_BLEND_MODE_GROUPS[groupIndex];
      const optionIndex = group.findIndex((option) => option.value === activeValue);
      if (optionIndex >= 0) {
        activeOffset += optionIndex * optionHeight;
        activeFound = true;
        break;
      }
      activeOffset += group.length * optionHeight;
      if (groupIndex < APPEARANCE_BLEND_MODE_GROUPS.length - 1) {
        activeOffset += groupGap;
      }
    }
    if (!activeFound) {
      activeOffset = contentInset;
    }
    const viewportWidth = typeof window === 'undefined' ? 1536 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 856 : window.innerHeight;
    const paintedFieldInset = 4;
    const position = {
      left: utils.clamp(
        Math.round(anchorRect.left * 2) / 2,
        viewportEdge,
        Math.max(viewportEdge, viewportWidth - width - viewportEdge),
      ),
      top: Math.max(
        viewportEdge,
        Math.round((anchorRect.top + paintedFieldInset - activeOffset) * 2) / 2,
      ),
    };
    const availableHeight = Math.min(
      fullContentHeight,
      Math.max(1, viewportHeight - position.top - viewportEdge),
    );
    const optionMarkup = (option, top) => {
      const selected = option.value === activeValue;
      return `<div class="design-appearance-blend-select-option${selected ? ' is-selected' : ''}" style="top:${top}px;height:${optionHeight}px;" role="option" aria-label="${escapeHtml(option.label)}" aria-selected="${selected ? 'true' : 'false'}" tabindex="-1" data-design-menu-option="true" data-design-action="set-blend-mode" data-design-value="${escapeHtml(option.value)}">${selected ? figmaIconMarkup('checkSmall') : '<span class="design-appearance-blend-select-check"></span>'}<span class="design-appearance-blend-select-option-text">${escapeHtml(option.label)}</span></div>`;
    };
    const contentParts = [];
    let optionTop = contentInset;
    APPEARANCE_BLEND_MODE_GROUPS.forEach((group, groupIndex) => {
      group.forEach((option) => {
        contentParts.push(optionMarkup(option, optionTop));
        optionTop += optionHeight;
      });
      if (groupIndex < APPEARANCE_BLEND_MODE_GROUPS.length - 1) {
        contentParts.push(`<div class="design-appearance-blend-select-separator" style="top:${optionTop}px;height:${groupGap}px;" aria-hidden="true"></div>`);
        optionTop += groupGap;
      }
    });
    return `
      <div class="design-appearance-blend-select-menu" style="left:${position.left}px;top:${position.top}px;width:${contentWidth}px;height:${availableHeight}px;" role="listbox" aria-label="Blend mode" data-design-menu-popover="appearance-blend-mode">
        <div class="design-appearance-blend-select-list" role="menu" aria-label="Blend mode options">
          <div class="design-appearance-blend-select-options" role="group" tabindex="-1" style="height:${fullContentHeight}px;min-height:${fullContentHeight}px;">${contentParts.join('')}</div>
        </div>
      </div>
    `;
  }

  function designAppearanceBlendModeRowMarkup(node) {
    if (!designAppearanceBlendModeIsApplied(node)) {
      return '';
    }
    const blendMenuOpen = designMenuIsOpen('appearance-blend-mode');
    return `
      <div class="design-appearance-blend-row">
        <div class="design-appearance-blend-field-container" data-design-menu-trigger="appearance-blend-mode" data-design-menu-source="appearance-blend-select">
          <div class="design-appearance-blend-field-control" role="listbox" tabindex="0" aria-label="Blend mode" aria-haspopup="menu" aria-expanded="${blendMenuOpen ? 'true' : 'false'}"></div>
          <div class="design-appearance-blend-field" aria-hidden="true">
            <span class="design-appearance-blend-field-icon">${figmaIconMarkup('appearanceBlendMode')}</span>
            <span class="design-appearance-blend-field-value">${escapeHtml(designAppearanceBlendModeLabel(node))}</span>
            <span class="design-appearance-blend-field-caret">${figmaIconMarkup('caretDown')}</span>
          </div>
        </div>
        <button class="design-appearance-blend-remove" type="button" title="Remove" aria-label="Remove" data-design-action="remove-blend-mode">${figmaIconMarkup('minus')}</button>
      </div>
    `;
  }

  function designAppearanceCountValue(node) {
    const nodeType = String(node?.type || node?.shapeType || '').trim().toUpperCase();
    const nativeToolKind = String(node?.nativeToolKind || '').trim().toLowerCase();
    const countableShape = (
      nodeType === 'REGULAR_POLYGON' ||
      nodeType === 'POLYGON' ||
      nodeType === 'STAR' ||
      nativeToolKind === 'polygon' ||
      nativeToolKind === 'star'
    );
    if (!countableShape) {
      return null;
    }
    const candidates = [
      node?.appearanceCount,
      node?.count,
      node?.pointCount,
      node?.starPointCount,
      node?.polygonSides,
      node?.sides,
    ];
    for (const candidate of candidates) {
      const numeric = Number(candidate);
      if (Number.isFinite(numeric)) {
        return Math.max(0, Math.round(numeric));
      }
    }
    return null;
  }

  function designAppearanceCountMarkup(node, individualCornersOpen) {
    if (individualCornersOpen) {
      return '';
    }
    const appearanceCount = designAppearanceCountValue(node);
    if (appearanceCount === null) {
      return '';
    }
    const shapeKind = nativeCountableShapeKind(node);
    const starRatio = nativeStarRatioValue(node);
    return `
      ${designAppearanceFieldMarkup(utils.formatMetric(appearanceCount), {
        action: 'appearance-count',
        min: 0,
        step: 1,
        currentValue: appearanceCount,
        icon: shapeKind === 'star' ? 'appearanceStarCount' : 'appearanceCount',
        ariaLabel: 'Count',
        className: 'design-appearance-field--count',
        dragHint: 'Drag',
        editorValue: appearanceCount,
      })}
      ${shapeKind === 'star' ? designAppearanceFieldMarkup(`${utils.formatMetric(starRatio * 100)}%`, {
        action: 'appearance-star-ratio',
        min: 0,
        max: 100,
        step: 0.1,
        currentValue: starRatio * 100,
        icon: 'appearanceStarRatio',
        ariaLabel: 'Ratio',
        className: 'design-appearance-field--star-ratio',
        dragHint: 'Drag',
        editorValue: `${utils.formatMetric(starRatio * 100)}%`,
      }) : '<span class="design-appearance-grid-spacer" aria-hidden="true"></span>'}
      <span class="design-appearance-grid-spacer" aria-hidden="true"></span>
    `;
  }

  function designAppearanceVariableModeAvailable(node) {
    if ((Array.isArray(node?.variableModeBySet) ? node.variableModeBySet : []).length) return true;
    const boundVariableIds = designAppearanceBoundVariableIds(node);
    if (!boundVariableIds.length) return false;
    const knownCollections = designAppearanceConsumedVariableCollections(node, { boundVariableIds });
    return knownCollections.some((collection) => (collection?.modes || []).length > 1)
      || boundVariableIds.some((variableId) => !variableById.has(variableId));
  }

  function designAppearanceFieldMarkup(value, options = {}) {
    const dataAttrs = designControlDataAttrs(options);
    const editorValue = options.editorValue ?? value;
    const disabled = options.disabled === true;
    const fieldClassName = `design-field design-field--persistent-editor design-appearance-field design-appearance-field--persistent-editor${disabled ? ' is-disabled' : ''}${options.className ? ` ${options.className}` : ''}`;
    const manualEditOnlyAttr = options.manualEditOnValue ? ' data-design-manual-edit-only="true"' : '';
    const valueEditHint = options.manualEditOnValue ? 'click the value to type' : 'click to type';
    const interactionTitle = options.scrubbable === false
      ? (options.editHint || 'Click to edit')
      : `${options.dragHint || 'Drag'} to adjust, or ${valueEditHint}. Shift = coarse, Alt = fine.`;
    const currentValueAttr = typeof options.currentValue === 'number' && Number.isFinite(options.currentValue)
      ? ` data-design-current-value="${escapeHtml(options.currentValue)}"`
      : '';
    const placeholderAttr = options.placeholder
      ? ` placeholder="${escapeHtml(options.placeholder)}"`
      : '';
    const mixedCornerRadiiAttr = Array.isArray(options.mixedCornerRadii)
      ? ` data-design-mixed-corner-radii="${escapeHtml(options.mixedCornerRadii.join(','))}"`
      : '';
    const bindingInfo = options.variableBinding || null;
    if (bindingInfo?.aliasId) {
      const variable = variableById.get(String(bindingInfo.aliasId)) || null;
      const variableName = variable && typeof designVariableDisplayName === 'function'
        ? designVariableDisplayName(variable)
        : String(variable?.name || bindingInfo.aliasId);
      const leafName = variableName.split('/').filter(Boolean).pop() || variableName;
      return `
        <div class="${fieldClassName} design-appearance-field--bound-variable" data-design-property="${escapeHtml(options.variableProperty || options.property || '')}" data-appearance-variable-carrier="${escapeHtml(bindingInfo.aliasId)}" data-appearance-variable-fields="${escapeHtml(bindingInfo.fields.join(','))}">
          <div class="design-input" title="${escapeHtml(variableName)}">
            ${options.icon ? `<span class="design-appearance-field-icon" aria-hidden="true">${figmaIconMarkup(options.icon)}</span>` : ''}
            <button class="design-appearance-bound-variable-trigger" type="button" title="${escapeHtml(variableName)}" aria-label="${escapeHtml(`${options.ariaLabel || 'Value'}: ${variableName}`)}" data-design-appearance-variable-source="true">${escapeHtml(leafName)}</button>
            <button class="design-appearance-bound-variable-detach" type="button" title="Detach variable" aria-label="Detach variable" data-design-action="detach-appearance-variable" data-design-property="${escapeHtml(options.variableProperty || options.property || '')}">${figmaIconMarkup('minus')}</button>
          </div>
        </div>
      `;
    }
    return `
      <label class="${fieldClassName}" ${dataAttrs}${manualEditOnlyAttr}${disabled ? ' aria-disabled="true"' : ''}>
        <div class="design-input" title="${escapeHtml(interactionTitle)}" ${dataAttrs}${currentValueAttr}${mixedCornerRadiiAttr}>
          ${options.icon ? `<span class="design-appearance-field-icon${options.icon === 'appearanceOpacity' ? ' design-appearance-field-icon--opacity' : ''}${options.scrubbable === false || disabled ? '' : ' is-scrubbable'}" aria-hidden="true" ${dataAttrs}${currentValueAttr}${mixedCornerRadiiAttr}>${figmaIconMarkup(options.icon)}</span>` : ''}
          <input class="design-inline-editor" type="text" value="${escapeHtml(String(editorValue ?? ''))}" aria-label="${escapeHtml(options.ariaLabel || 'Value')}" autocomplete="false" spellcheck="false"${placeholderAttr}${disabled ? ' disabled' : ''}>
        </div>
      </label>
    `;
  }

  function figmaCornerRadiusDisplay(node, radii = figmaCornerRadiiValues(node), property = 'cornerRadius') {
    const mixedState = node?.__mixedSelectionValues?.[property];
    if (mixedState?.kind === 'mixed') {
      return { isMixed: true, value: 'Mixed', editorValue: 'Mixed' };
    }
    if (mixedState?.kind === 'shared') {
      return {
        isMixed: false,
        value: utils.formatMetric(mixedState.value),
        editorValue: mixedState.value,
      };
    }
    if (property !== 'cornerRadius') {
      return { isMixed: false, value: utils.formatMetric(radii[property]), editorValue: radii[property] };
    }
    const values = [radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft];
    const first = values[0];
    const isMixed = values.some((value) => Math.abs(value - first) >= 0.001);
    return {
      isMixed,
      value: isMixed ? 'Mixed' : utils.formatMetric(first),
      editorValue: isMixed ? 'Mixed' : first,
    };
  }

  function syncCornerRadiusInspectorDom(node, root) {
    if (!node || !root) return false;
    const radii = figmaCornerRadiiValues(node);
    const radius = figmaCornerRadiusDisplay(node, radii);
    const mixedValues = radius.isMixed
      ? [radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft].join(',')
      : null;
    const syncField = (property, value, label, mixed = null) => {
      const action = property === 'cornerRadius' ? '' : '[data-design-action="corner-radius"]';
      const field = root.querySelector(`.design-field${action}[data-design-property="${property}"]`)
        || root.querySelector(`.design-input${action}[data-design-property="${property}"]`)?.closest('.design-field');
      const editor = field?.querySelector('.design-inline-editor');
      // A bound variable owns a chip, not a numeric editor. Leave that carrier
      // to the full Appearance renderer when its binding changes.
      if (!editor) return false;
      const controls = [field, editor, ...field.querySelectorAll('.design-input, .design-appearance-field-icon')];
      for (const control of controls) {
        if (value === null) delete control.dataset.designCurrentValue;
        else control.dataset.designCurrentValue = String(value);
        if (mixed === null) delete control.dataset.designMixedCornerRadii;
        else control.dataset.designMixedCornerRadii = mixed;
      }
      if (value === null) editor.removeAttribute('aria-valuenow');
      else editor.setAttribute('aria-valuenow', String(value));
      editor.setAttribute('aria-valuetext', label);
      const strong = field.querySelector('.design-input strong');
      if (strong) strong.textContent = label;
      // The presentation owns committed values and scrub metadata; a focused
      // editor still owns its pending text, selection and live-commit marker.
      if (root.ownerDocument?.activeElement !== editor) {
        editor.value = label;
        editor.defaultValue = label;
        editor.dataset.inspectorInvalid = '';
        editor.dataset.liveCommittedValue = '';
      }
      return true;
    };
    let didSync = syncField('cornerRadius', radius.isMixed ? null : radius.editorValue, radius.value, mixedValues);
    for (const property of ['topLeft', 'topRight', 'bottomRight', 'bottomLeft']) {
      const corner = figmaCornerRadiusDisplay(node, radii, property);
      didSync = syncField(property, corner.isMixed ? null : corner.editorValue, corner.value) || didSync;
    }
    return didSync;
  }

  function figmaAppearanceSectionMarkup(node) {
    const cornerRadii = figmaCornerRadiiValues(node);
    const cornerRadius = figmaCornerRadiusDisplay(node, cornerRadii);
    const corners = Object.fromEntries(['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].map((property) => [
      property, figmaCornerRadiusDisplay(node, cornerRadii, property),
    ]));
    const opacityState = node?.__mixedSelectionValues?.opacity;
    const opacityMixed = opacityState?.kind === 'mixed';
    const opacityValue = opacityState?.kind === 'shared' ? opacityState.value : (node.opacity ?? 1);
    const opacityPercent = opacityMixed ? null : Math.round(opacityValue * 100);
    const multiSelection = node?.__mixedSelection === true;
    const nodeType = String(node?.type || node?.shapeType || '').trim().toUpperCase();
    const radiusUnsupported = ['TEXT', 'ELLIPSE', 'LINE', 'ARROW'].includes(nodeType);
    const cornerRadiusDisabled = radiusUnsupported && (!multiSelection || node?.__mixedTextSelection === true);
    const supportsIndividualCorners = node?.__mixedTextSelection !== true && (multiSelection || !['TEXT', 'ELLIPSE', 'LINE', 'ARROW'].includes(nodeType));
    const individualCornersOpen = supportsIndividualCorners && !!state.appearanceIndividualCornersOpen;
    const cornerSmoothingOpen = designMenuIsOpen('appearance-corner-smoothing');
    return designSectionMarkup('appearance', 'Appearance', '', `
      <div class="design-appearance">
        <div class="design-appearance-grid${individualCornersOpen ? ' is-expanded' : ''}" id="design-appearance-corners">
          <span class="design-appearance-row-label design-appearance-row-label--opacity">Opacity</span>
          <span class="design-appearance-row-label design-appearance-row-label--corner-radius">Corner radius</span>
          ${designAppearanceFieldMarkup(opacityMixed ? 'Mixed' : utils.formatPercent(opacityValue), {
            action: 'appearance-opacity',
            min: 0,
            max: 100,
            step: 1,
            editorValue: opacityMixed ? '' : `${opacityPercent}%`,
            currentValue: opacityPercent,
            icon: 'appearanceOpacity',
            ariaLabel: 'Opacity',
            scrubbable: !multiSelection,
            editHint: opacityMixed ? 'Type a value to set every selected layer' : 'Click to edit',
            placeholder: opacityMixed ? 'Mixed' : '',
            className: 'design-appearance-field--opacity',
            variableProperty: 'opacity',
            variableBinding: appearanceVariableBindingForProperty(node, 'opacity'),
          })}
          ${designAppearanceFieldMarkup(cornerRadius.value, {
            property: 'cornerRadius',
            min: 0,
            editorValue: cornerRadius.editorValue,
            currentValue: cornerRadius.isMixed ? undefined : cornerRadius.editorValue,
            icon: 'appearanceCornerRadius',
            ariaLabel: 'Corner radius',
            editHint: cornerRadius.isMixed ? 'Type a value to set all corners' : 'Click to edit',
            manualEditOnValue: true,
            placeholder: '',
            mixedCornerRadii: cornerRadius.isMixed
              ? [cornerRadii.topLeft, cornerRadii.topRight, cornerRadii.bottomRight, cornerRadii.bottomLeft]
              : null,
            scrubbable: !multiSelection && !cornerRadiusDisabled,
            disabled: cornerRadiusDisabled,
            className: 'design-appearance-field--corner-radius',
            variableProperty: 'cornerRadius',
            variableBinding: appearanceVariableBindingForProperty(node, 'cornerRadius'),
          })}
          ${supportsIndividualCorners ? `<button
            class="design-appearance-icon-button design-appearance-icon-button--individual-corners"
            type="button"
            title="Individual corners"
            aria-label="Individual corners"
            aria-expanded="${individualCornersOpen ? 'true' : 'false'}"
            aria-controls="design-appearance-corners"
            data-design-action="toggle-appearance-corners"
            ${cornerRadiusDisabled ? 'disabled aria-disabled="true"' : ''}
          >
            ${figmaIconMarkup('appearanceCornerRadius')}
          </button>` : '<span class="design-appearance-grid-spacer design-appearance-grid-spacer--individual-corners" aria-hidden="true"></span>'}
          ${designAppearanceCountMarkup(node, individualCornersOpen)}
          ${individualCornersOpen ? `
            ${designAppearanceFieldMarkup(corners.topLeft.value, {
              action: 'corner-radius',
              property: 'topLeft',
              min: 0,
              editorValue: corners.topLeft.editorValue,
              currentValue: corners.topLeft.isMixed ? undefined : corners.topLeft.editorValue,
              icon: 'appearanceCornerTopLeft',
              ariaLabel: 'Top left corner radius',
              className: 'design-appearance-field--corner',
              manualEditOnValue: true,
              variableProperty: 'topLeft',
              variableBinding: appearanceVariableBindingForProperty(node, 'topLeft'),
            })}
            ${designAppearanceFieldMarkup(corners.topRight.value, {
              action: 'corner-radius',
              property: 'topRight',
              min: 0,
              editorValue: corners.topRight.editorValue,
              currentValue: corners.topRight.isMixed ? undefined : corners.topRight.editorValue,
              icon: 'appearanceCornerTopRight',
              ariaLabel: 'Top right corner radius',
              className: 'design-appearance-field--corner',
              manualEditOnValue: true,
              variableProperty: 'topRight',
              variableBinding: appearanceVariableBindingForProperty(node, 'topRight'),
            })}
            <span class="design-appearance-grid-spacer" aria-hidden="true"></span>
            ${designAppearanceFieldMarkup(corners.bottomLeft.value, {
              action: 'corner-radius',
              property: 'bottomLeft',
              min: 0,
              editorValue: corners.bottomLeft.editorValue,
              currentValue: corners.bottomLeft.isMixed ? undefined : corners.bottomLeft.editorValue,
              icon: 'appearanceCornerBottomLeft',
              ariaLabel: 'Bottom left corner radius',
              className: 'design-appearance-field--corner',
              manualEditOnValue: true,
              variableProperty: 'bottomLeft',
              variableBinding: appearanceVariableBindingForProperty(node, 'bottomLeft'),
            })}
            ${designAppearanceFieldMarkup(corners.bottomRight.value, {
              action: 'corner-radius',
              property: 'bottomRight',
              min: 0,
              editorValue: corners.bottomRight.editorValue,
              currentValue: corners.bottomRight.isMixed ? undefined : corners.bottomRight.editorValue,
              icon: 'appearanceCornerBottomRight',
              ariaLabel: 'Bottom right corner radius',
              className: 'design-appearance-field--corner',
              manualEditOnValue: true,
              variableProperty: 'bottomRight',
              variableBinding: appearanceVariableBindingForProperty(node, 'bottomRight'),
            })}
            <button class="design-appearance-icon-button design-appearance-icon-button--corner-smoothing" type="button" title="Corner smoothing" aria-label="Corner smoothing" data-design-menu-trigger="appearance-corner-smoothing" aria-haspopup="dialog" aria-expanded="${cornerSmoothingOpen ? 'true' : 'false'}">
              ${figmaIconMarkup('appearanceCornerSmoothing')}
            </button>
          ` : ''}
        </div>
        ${designAppearanceBlendModeRowMarkup(node)}
        ${designAppearanceVariableModeRowsMarkup(node)}
      </div>
    `, designAppearanceHeaderActionsMarkup(node), { semanticHeading: true });
  }

  return {
    designAppearanceBlendMenuMarkup,
    designAppearanceBlendSelectMenuMarkup,
    designAppearanceCornerSmoothingPopoverMarkup,
    designAppearanceVariableModeMenuMarkup,
    designAppearanceVariableModeSelectMenuMarkup,
    syncCornerRadiusInspectorDom,
    figmaAppearanceSectionMarkup,
  };
}
