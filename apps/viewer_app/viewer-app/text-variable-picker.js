import { variableDefinitionAvailableForBinding } from '../data/variable-lifecycle.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function resolvedType(variable) {
  return String(variable?.resolvedType || variable?.type || '').trim().toUpperCase();
}

function storedVariableScalar(variable) {
  const values = Array.isArray(variable?.values) ? variable.values : [];
  for (const entry of values) {
    if (!entry || !Object.prototype.hasOwnProperty.call(entry, 'value')) continue;
    const value = entry.value;
    if (typeof value === 'string' || typeof value === 'boolean') return { found: true, value };
    if (typeof value === 'number' && Number.isFinite(value)) return { found: true, value };
    if (typeof value?.stringValue === 'string') return { found: true, value: value.stringValue };
    if (typeof value?.text === 'string') return { found: true, value: value.text };
    if (typeof value?.numberValue === 'number' && Number.isFinite(value.numberValue)) {
      return { found: true, value: value.numberValue };
    }
    if (typeof value?.boolValue === 'boolean') return { found: true, value: value.boolValue };
  }
  return { found: false, value: null };
}

export function textVariableValue(variable) {
  const stored = storedVariableScalar(variable);
  if (stored.found) return stored.value;
  const values = Array.isArray(variable?.values) ? variable.values : [];
  const missingLegacyStringScalar = resolvedType(variable) === 'STRING' && values.some((entry) => {
    const valueType = String(entry?.value?.resolvedType || entry?.value?.type || '').trim().toUpperCase();
    return valueType === 'STRING';
  });
  if (missingLegacyStringScalar) {
    return String(variable?.name || '').split('/').filter(Boolean).pop() || null;
  }
  return null;
}

export function textVariableBindingFallbackValue(variable, currentText = '') {
  const stored = storedVariableScalar(variable);
  if (stored.found) return stored.value;
  if (currentText !== null && typeof currentText !== 'undefined') {
    return String(currentText);
  }
  return textVariableValue(variable);
}

export function textVariableBoundContentPatch(node = {}, nextValue = '', currentText = null) {
  const text = String(nextValue ?? '');
  const sourceText = currentText === null || typeof currentText === 'undefined'
    ? (typeof node?.text === 'string' ? node.text : String(node?.characters || ''))
    : String(currentText);
  const syncNameToText = String(node?.name || '') === sourceText;
  return {
    text,
    characters: text,
    ...(syncNameToText ? { name: text || 'Text' } : {}),
  };
}

export function compatibleTextVariables(variables = [], collectionLookup = null, bindingTarget = '') {
  return variables.filter((variable) => (
    variableDefinitionAvailableForBinding(variable, collectionLookup)
    && variable.isPublishable !== false
    && resolvedType(variable) !== 'COLOR'
    && (!Array.isArray(variable.scopes) || variable.scopes.length === 0
      || bindingTarget === 'font-family' && variable.scopes.includes('FONT_FAMILY'))
  ));
}

function bindingTargetResolvedType(bindingTarget) {
  const target = String(bindingTarget || '');
  if (target === 'visibility' || target === 'component-property-boolean') {
    return 'BOOLEAN';
  }
  if (
    target === 'font-family'
    || target === 'font-style'
    || target === 'component-property-string'
    || target === 'component-property-variant'
  ) {
    return 'STRING';
  }
  return '';
}

function collectionPriority(name) {
  const value = String(name || '');
  if (/Theme\s*\[\s*Component Size\s*\]/i.test(value)) return 0;
  if (/Theme\s*\[\s*Language\s*\]/i.test(value)) return 1;
  if (/^Theme\b/i.test(value)) return 2;
  if (/^Mapped\b/i.test(value)) return 3;
  if (/^Tokens\b/i.test(value)) return 4;
  if (/^Primitive\b/i.test(value)) return 5;
  return 6;
}

function compareSortPosition(left, right) {
  const leftValue = String(left || '');
  const rightValue = String(right || '');
  if (leftValue === rightValue) return 0;
  return leftValue < rightValue ? -1 : 1;
}

export function textVariablePickerGroups(variables = [], collections = [], options = {}) {
  const query = String(options.query || '').trim().toLowerCase();
  const source = String(options.collectionId || 'ALL_LIBRARIES');
  if (!['ALL_LIBRARIES', 'LOCAL_FILE'].includes(source)) {
    return [];
  }
  const collectionById = new Map(collections.map((collection) => [String(collection?.id || ''), collection]));
  const grouped = new Map();
  const bindingTarget = String(options.bindingTarget || 'text-content');
  const activeVariableId = String(options.activeVariableId || '');
  const candidates = compatibleTextVariables(variables, collectionById, bindingTarget);
  if (bindingTargetResolvedType(bindingTarget) && activeVariableId) {
    const activeVariable = variables.find((variable) => String(variable?.id || '') === activeVariableId);
    if (activeVariable && !candidates.includes(activeVariable)) {
      candidates.push(activeVariable);
    }
  }
  const requiredType = bindingTargetResolvedType(bindingTarget);
  const compatibleVariables = candidates.filter((variable) => (
    (!requiredType || resolvedType(variable) === requiredType)
    && (
      bindingTarget !== 'component-property-variant'
      || String(variable?.id || '') === activeVariableId
      || textVariableValue(variable) !== null
    )
  ));
  for (const variable of compatibleVariables) {
    const currentCollectionId = String(variable.collectionId || 'unassigned');
    const collection = collectionById.get(currentCollectionId) || { id: currentCollectionId, name: 'Variables' };
    const displayName = String(variable.name || variable.id || 'Variable');
    const value = textVariableValue(variable);
    if (query && !`${collection.name || ''} ${displayName} ${value ?? ''}`.toLowerCase().includes(query)) continue;
    if (!grouped.has(currentCollectionId)) {
      grouped.set(currentCollectionId, { collection, folders: new Map() });
    }
    const parts = displayName.split('/').filter(Boolean);
    const leaf = parts.pop() || displayName;
    const folder = parts.join('/');
    const group = grouped.get(currentCollectionId);
    if (!group.folders.has(folder)) group.folders.set(folder, []);
    group.folders.get(folder).push({
      variable,
      leaf,
      value,
      unavailable: (
        !variableDefinitionAvailableForBinding(variable, collectionById)
        || variable.isPublishable === false
      ),
    });
  }
  return [...grouped.values()]
    .sort((left, right) => (
      collectionPriority(left.collection.name) - collectionPriority(right.collection.name)
      || String(left.collection.name || '').localeCompare(String(right.collection.name || ''))
    ))
    .map((group) => ({
      ...group,
      folders: [...group.folders.entries()].map(([name, rows]) => {
        const sortedRows = rows.sort((left, right) => (
          compareSortPosition(left.variable?.sortPosition, right.variable?.sortPosition)
          || left.leaf.localeCompare(right.leaf)
        ));
        return { name, rows: sortedRows, sortPosition: sortedRows[0]?.variable?.sortPosition || '' };
      }).sort((left, right) => (
        compareSortPosition(left.sortPosition, right.sortPosition)
        || left.name.localeCompare(right.name)
      )),
    }));
}

function variableRowMarkup(
  entry,
  activeVariableId,
  bindingTarget = 'text-content',
  typeIconMarkup = {},
  keyboardHighlighted = false,
) {
  const active = String(entry.variable?.id || '') === String(activeVariableId || '');
  const unavailable = entry.unavailable === true;
  const value = entry.value === null || typeof entry.value === 'undefined'
    ? ''
    : entry.value === true
      ? 'True'
      : entry.value === false
        ? 'False'
        : String(entry.value);
  const bindingAttribute = bindingTarget === 'font-style'
    ? 'data-design-font-style-variable-id'
    : bindingTarget === 'font-family'
      ? 'data-design-font-family-variable-id'
      : bindingTarget === 'visibility'
        ? 'data-design-visibility-variable-id'
        : bindingTarget.startsWith('component-property-')
          ? 'data-design-component-property-variable-id'
          : 'data-design-text-variable-id';
  const type = resolvedType(entry.variable);
  const iconMarkup = typeIconMarkup[type]
    || (type === 'NUMBER' ? typeIconMarkup.FLOAT : '')
    || typeIconMarkup.DEFAULT
    || '';
  const rowLabel = unavailable ? `${entry.leaf} · Unavailable` : entry.leaf;
  return `<button class="design-text-variable-row${active ? ' is-active' : ''}${unavailable ? ' is-unavailable' : ''}${keyboardHighlighted ? ' is-keyboard-highlighted' : ''}" type="button" role="option" aria-selected="${active ? 'true' : 'false'}" aria-label="${escapeHtml(rowLabel)}"${unavailable ? ' aria-disabled="true" disabled' : ''} tabindex="-1" ${bindingAttribute}="${escapeHtml(entry.variable?.id || '')}">
    <span class="design-text-variable-row-icon" aria-hidden="true">${iconMarkup}</span>
    <span class="design-text-variable-row-name">${escapeHtml(entry.leaf)}</span>
    <span class="design-text-variable-row-value">${escapeHtml(value)}</span>
  </button>`;
}

export function textVariablePickerMarkup({
  anchorRect,
  variables = [],
  collections = [],
  query = '',
  collectionId = 'ALL_LIBRARIES',
  collectionMenuOpen = false,
  activeVariableId = '',
  viewportWidth = 0,
  viewportHeight = 0,
  searchIconMarkup = '',
  caretMarkup = '',
  plusMarkup = '',
  closeMarkup = '',
  checkMarkup = '',
  libraryMarkup = '',
  detachMarkup = '',
  typeIconMarkup = {},
  bindingTarget = 'text-content',
  menuId = 'text-variable',
  ariaLabel = '',
  positionOverride = null,
  showCreateAction = true,
  showDetachAction = false,
  emptyMessage = '',
} = {}) {
  if (!anchorRect) return '';
  const width = 216;
  const groups = textVariablePickerGroups(variables, collections, {
    query,
    collectionId,
    bindingTarget,
    activeVariableId,
  });
  const hasQuery = !!String(query || '').trim();
  const firstVisibleVariableId = hasQuery
    ? String(groups[0]?.folders?.[0]?.rows?.[0]?.variable?.id || '')
    : '';
  const visibleRowCount = groups.reduce((count, group) => (
    count
    + (hasQuery ? 0 : 1)
    + group.folders.reduce((folderCount, folder) => folderCount + (folder.name ? 1 : 0) + folder.rows.length, 0)
  ), 0);
  const listHeight = groups.length
    ? Math.min(304, Math.max(64, visibleRowCount * 32 + 32))
    : 80;
  const height = Math.min(83 + listHeight, Math.max(147, viewportHeight - 24));
  const defaultLeft = Math.round(anchorRect.left - 192);
  const requestedLeft = Number.isFinite(Number(positionOverride?.left))
    ? Number(positionOverride.left)
    : defaultLeft;
  const edgeInset = Number.isFinite(Number(positionOverride?.edgeInset))
    ? Math.max(0, Number(positionOverride.edgeInset))
    : 12;
  const verticalEdgeInset = Number.isFinite(Number(positionOverride?.verticalEdgeInset))
    ? Math.max(0, Number(positionOverride.verticalEdgeInset))
    : 12;
  const left = Math.max(edgeInset, Math.min(requestedLeft, Math.max(edgeInset, viewportWidth - width - edgeInset)));
  const defaultTop = Math.round(anchorRect.bottom);
  const requestedTop = Number.isFinite(Number(positionOverride?.top))
    ? Number(positionOverride.top)
    : Number.isFinite(Number(positionOverride?.bottom))
      ? viewportHeight - height - Number(positionOverride.bottom)
      : defaultTop;
  const top = Math.max(verticalEdgeInset, Math.min(
    requestedTop,
    Math.max(verticalEdgeInset, viewportHeight - height - verticalEdgeInset),
  ));
  const sourceLabels = {
    ALL_LIBRARIES: 'All libraries',
    LOCAL_FILE: 'Created in this file',
    IOS_27: 'iOS and iPadOS 27',
    MATERIAL_3: 'Material 3 Design Kit',
    SIMPLE_DESIGN: 'Simple Design System',
  };
  const collectionLabel = sourceLabels[collectionId] || sourceLabels.ALL_LIBRARIES;
  const collectionOptions = [
    { id: 'ALL_LIBRARIES', name: 'All libraries' },
    { divider: true },
    { id: 'LOCAL_FILE', name: 'Created in this file' },
    { divider: true },
    { id: 'IOS_27', name: 'iOS and iPadOS 27' },
    { id: 'MATERIAL_3', name: 'Material 3 Design Kit' },
    { id: 'SIMPLE_DESIGN', name: 'Simple Design System' },
  ];
  const rowsMarkup = groups.map((group) => {
    const collectionName = String(group.collection.name || 'Variables');
    const sourceLibraryName = String(group.collection.sourceLibraryName || '').trim();
    const collectionLabelText = sourceLibraryName
      ? `${sourceLibraryName} / ${collectionName}`
      : collectionName;
    return `<section class="design-text-variable-group">
    ${hasQuery ? '' : `<div class="design-text-variable-collection">${escapeHtml(collectionLabelText)}</div>`}
    ${group.folders.map((folder) => `${folder.name ? `<div class="design-text-variable-folder">${escapeHtml(folder.name)}</div>` : ''}${folder.rows.map((entry) => variableRowMarkup(
      entry,
      activeVariableId,
      bindingTarget,
      typeIconMarkup,
      hasQuery && String(entry.variable?.id || '') === firstVisibleVariableId,
    )).join('')}`).join('')}
  </section>`;
  }).join('');
  return `<div class="design-flyout-popover design-text-variable-picker" data-design-menu-popover="${escapeHtml(menuId)}" data-design-variable-binding-target="${escapeHtml(bindingTarget)}" style="left:${left}px;top:${top}px;width:${width}px;height:${height}px;" role="dialog"${ariaLabel ? ` aria-label="${escapeHtml(ariaLabel)}"` : ''} tabindex="-1">
    <div class="design-text-variable-search-row">
      <span class="design-text-variable-search-icon" aria-hidden="true">${searchIconMarkup}</span>
      <input type="text" value="${escapeHtml(query)}" placeholder="Search" data-design-variable-search="${escapeHtml(bindingTarget)}" autocomplete="off" spellcheck="false">
      <button class="design-text-variable-close" type="button" aria-label="Close" title="Close" data-design-text-variable-close="true">${closeMarkup}</button>
    </div>
    <div class="design-text-variable-set-row">
      <div class="design-text-variable-set-field">
        <div class="design-text-variable-set-label">Variable set</div>
        <button class="design-text-variable-set-trigger" type="button" role="combobox" aria-label="Variable set" aria-haspopup="listbox" aria-expanded="${collectionMenuOpen ? 'true' : 'false'}" data-design-text-variable-set-toggle="true"><span>${escapeHtml(collectionLabel)}</span>${caretMarkup}</button>
      </div>
      ${showDetachAction
        ? `<button class="design-text-variable-new" type="button" aria-label="Detach variable" title="Detach variable" ${bindingTarget.startsWith('component-property-') ? 'data-design-component-property-variable-detach="true"' : 'data-design-visibility-variable-detach="true"'}>${detachMarkup}</button>`
        : showCreateAction
          ? `<button class="design-text-variable-new" type="button" aria-label="New variable" title="New variable" data-design-text-variable-new="true">${plusMarkup}</button>`
          : '<span class="design-text-variable-new" aria-hidden="true"></span>'}
      ${collectionMenuOpen ? `<div class="design-text-variable-set-menu" role="listbox" aria-label="Variable set options">${collectionOptions.map((option) => {
        if (option.divider) return '<div class="design-text-variable-set-divider" role="separator"></div>';
        const selected = String(option.id || '') === String(collectionId);
        const externalLibrary = ['IOS_27', 'MATERIAL_3', 'SIMPLE_DESIGN'].includes(option.id);
        return `<button type="button" role="option" aria-selected="${selected ? 'true' : 'false'}" tabindex="${selected ? '0' : '-1'}" data-design-text-variable-set="${escapeHtml(option.id || '')}"><span class="design-text-variable-set-check">${selected ? checkMarkup : ''}</span><span>${escapeHtml(option.name || 'Variables')}${externalLibrary ? `<span class="design-text-variable-set-library-icon" aria-hidden="true">${libraryMarkup}</span>` : ''}</span></button>`;
      }).join('')}</div>` : ''}
    </div>
    <div class="design-text-variable-list${rowsMarkup ? '' : ' is-empty'}" role="listbox" aria-label="Variables" tabindex="-1" data-design-text-variable-list="true">
      ${rowsMarkup || `<div class="design-text-variable-empty">${escapeHtml(emptyMessage || (String(query || '').trim() ? 'No matches found for this search' : 'No variables available'))}</div>`}
    </div>
  </div>`;
}
