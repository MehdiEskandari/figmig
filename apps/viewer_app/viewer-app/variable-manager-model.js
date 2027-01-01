function activeVariables(variables = []) {
  return variables.filter((variable) => variable?.id && variable.isSoftDeleted !== true);
}

/** Build the Variables-view navigation model without deleting decoder records.
 * Empty non-publishable sets are copied/imported alias carriers, while local
 * empty collections have no explicit isPublishable=false marker and remain
 * visible for the proven create/rename slice. */
export function buildVariableManagerRows(collections = [], variables = []) {
  const active = activeVariables(variables);
  const grouped = new Map();
  for (const variable of active) {
    const collectionId = String(variable.collectionId || 'unassigned');
    if (!grouped.has(collectionId)) grouped.set(collectionId, []);
    grouped.get(collectionId).push(variable);
  }
  const rows = collections
    .filter((collection) => collection?.id && collection.isSoftDeleted !== true)
    .map((collection) => {
      const collectionVariables = grouped.get(String(collection.id)) || [];
      return {
        id: String(collection.id),
        name: collection.name || 'Variables',
        isPublishable: collection.isPublishable,
        remote: collection.remote === true,
        catalogOnly: collection.catalogOnly === true,
        sourceLibraryKey: String(collection.sourceLibraryKey || '').trim(),
        modes: Array.isArray(collection.modes) ? collection.modes : [],
        variables: collectionVariables,
      };
    })
    .filter((row) => (
      row.isPublishable !== false
      || row.variables.length > 0
      || row.id.startsWith('local-variable-collection-')
    ));

  const unassigned = grouped.get('unassigned')?.filter((variable) => variable.isPublishable !== false) || [];
  if (unassigned.length) {
    rows.push({
      id: 'unassigned',
      name: 'Unassigned variables',
      isPublishable: false,
      remote: false,
      modes: [],
      variables: unassigned,
    });
  }
  return rows;
}

/** Collection visibility is a manager preference, not a definition mutation.
 * Keep decoder order by default; Figma's explicit A-to-Z command switches the
 * visible navigation to a stable, case-insensitive alphabetical order. */
export function variableManagerVisibleCollectionRows(rows = [], options = {}) {
  const scope = String(options.scope || '').trim().toUpperCase() === 'ALL' ? 'ALL' : 'LOCAL';
  const visible = (Array.isArray(rows) ? rows : []).filter((row) => (
    scope === 'ALL' || row?.remote !== true
  ));
  if (options.sortAscending !== true) return visible;
  return visible
    .map((row, index) => ({ row, index }))
    .sort((left, right) => (
      String(left.row?.name || '').localeCompare(String(right.row?.name || ''), undefined, {
        sensitivity: 'base',
        numeric: true,
      }) || left.index - right.index
    ))
    .map(({ row }) => row);
}

export function variableManagerSummary(rows = []) {
  return {
    collectionCount: rows.filter((row) => row.id !== 'unassigned').length,
    variableCount: rows.reduce((count, row) => count + (row.variables?.length || 0), 0),
  };
}

export function variableManagerModeContextActionState(collection = {}, modeId = '', writable = false) {
  const modes = Array.isArray(collection?.modes) ? collection.modes : [];
  const targetId = String(modeId || '');
  const modeIndex = modes.findIndex((mode) => String(mode?.id || '') === targetId);
  const canReorder = writable === true && modeIndex >= 0 && modes.length > 1;
  return {
    modeIndex,
    canSetDefault: canReorder && modeIndex > 0,
    canMoveLeft: canReorder && modeIndex > 0,
    canMoveRight: canReorder && modeIndex < modes.length - 1,
  };
}

function variablePathSegments(variable) {
  return String(variable?.name || '')
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean);
}

/** Figma treats every slash-delimited prefix as a navigable variable group.
 * Preserve first-seen decoder order and count descendants at every depth. */
export function variableManagerGroups(variables = []) {
  const roots = [];
  const groupByPath = new Map();
  for (const variable of activeVariables(variables)) {
    const segments = variablePathSegments(variable).slice(0, -1);
    let siblings = roots;
    for (let depth = 0; depth < segments.length; depth += 1) {
      const path = segments.slice(0, depth + 1).join('/');
      let group = groupByPath.get(path);
      if (!group) {
        group = { path, name: segments[depth], depth, count: 0, children: [] };
        groupByPath.set(path, group);
        siblings.push(group);
      }
      group.count += 1;
      siblings = group.children;
    }
  }
  const groups = [];
  const appendDepthFirst = (items) => {
    for (const group of items) {
      groups.push({ path: group.path, name: group.name, depth: group.depth, count: group.count });
      appendDepthFirst(group.children);
    }
  };
  appendDepthFirst(roots);
  return groups;
}

export function variableManagerVariablesForGroup(variables = [], groupPath = '') {
  const normalizedPath = String(groupPath || '').split('/').map((part) => part.trim()).filter(Boolean).join('/');
  if (!normalizedPath) return activeVariables(variables);
  const prefix = `${normalizedPath}/`;
  return activeVariables(variables).filter((variable) => String(variable?.name || '').startsWith(prefix));
}

export function variableManagerNameInGroup(variable, groupPath = '') {
  const name = String(variable?.name || 'Variable');
  const normalizedPath = String(groupPath || '').split('/').map((part) => part.trim()).filter(Boolean).join('/');
  if (!normalizedPath || !name.startsWith(`${normalizedPath}/`)) return name;
  return name.slice(normalizedPath.length + 1) || name;
}

/**
 * Preserve decoder/search order while inserting the full-path separator rows
 * shown by Figma's All-groups variable table. A filtered group owns its own
 * title already, so callers can suppress separators without rebuilding the
 * variable list. Repeated non-contiguous paths deliberately receive another
 * separator instead of silently reordering definitions into buckets.
 */
export function variableManagerTableRows(variables = [], options = {}) {
  const showGroupHeaders = options.showGroupHeaders !== false;
  const rows = [];
  let previousGroupPath = '';
  for (const variable of activeVariables(variables)) {
    const segments = variablePathSegments(variable);
    const groupSegments = segments.slice(0, -1);
    const groupPath = groupSegments.join('/');
    if (showGroupHeaders && groupPath && groupPath !== previousGroupPath) {
      rows.push({
        kind: 'group',
        path: groupPath,
        prefix: groupSegments.slice(0, -1).join(' / '),
        name: groupSegments[groupSegments.length - 1] || groupPath,
      });
    }
    rows.push({ kind: 'variable', variable });
    previousGroupPath = groupPath;
  }
  return rows;
}

export function variableManagerValueForMode(variable, modeId) {
  const values = Array.isArray(variable?.values) ? variable.values : [];
  const targetModeId = String(modeId || '');
  if (!targetModeId) return values.find((entry) => !String(entry?.modeId || '')) || null;
  return values.find((entry) => String(entry?.modeId || '') === targetModeId) || null;
}

export function variableManagerValueRecord(entry) {
  const value = entry?.value ?? entry;
  if (value === null || typeof value === 'undefined') {
    return { kind: 'empty', value: null, aliasId: '', color: '' };
  }
  const aliasType = String(value?.type || '').trim().toUpperCase();
  const aliasId = String(
    value?.aliasId
    || (aliasType === 'VARIABLE_ALIAS' || aliasType === 'ALIAS' ? value?.id : '')
    || '',
  );
  if (aliasId) {
    return { kind: 'alias', value: null, aliasId, color: '' };
  }
  const color = typeof value?.color === 'string'
    ? value.color
    : typeof value?.colorValue === 'string'
      ? value.colorValue
      : typeof value === 'string' && /^rgba?\(/i.test(value)
        ? value
        : '';
  if (color) {
    return { kind: 'color', value: color, aliasId: '', color };
  }
  if (typeof value?.numberValue === 'number') {
    return { kind: 'number', value: value.numberValue, aliasId: '', color: '' };
  }
  if (typeof value?.boolValue === 'boolean') {
    return { kind: 'boolean', value: value.boolValue, aliasId: '', color: '' };
  }
  if (typeof value?.stringValue === 'string') {
    return { kind: 'string', value: value.stringValue, aliasId: '', color: '' };
  }
  if (typeof value?.textValue === 'string') {
    return { kind: 'string', value: value.textValue, aliasId: '', color: '' };
  }
  if (typeof value?.value === 'number' || typeof value?.value === 'boolean' || typeof value?.value === 'string') {
    return variableManagerValueRecord(value.value);
  }
  if (value?.fontStyle) {
    return variableManagerValueRecord(value.fontStyle);
  }
  if (typeof value === 'number') return { kind: 'number', value, aliasId: '', color: '' };
  if (typeof value === 'boolean') return { kind: 'boolean', value, aliasId: '', color: '' };
  if (typeof value === 'string') return { kind: 'string', value, aliasId: '', color: '' };
  return { kind: 'empty', value: null, aliasId: '', color: '' };
}

const COLOR_SCOPE_FILL_LEAVES = ['FRAME_FILL', 'SHAPE_FILL', 'TEXT_FILL'];
const COLOR_SCOPE_LEAVES = [...COLOR_SCOPE_FILL_LEAVES, 'STROKE_COLOR', 'EFFECT_COLOR'];
const VARIABLE_MANAGER_SCOPE_OPTIONS = Object.freeze({
  COLOR: Object.freeze([
    Object.freeze({ value: 'ALL_SCOPES', label: 'Show in all supported properties', indent: false }),
    Object.freeze({ value: 'ALL_FILLS', label: 'Fill', indent: false }),
    Object.freeze({ value: 'FRAME_FILL', label: 'Frame', indent: true }),
    Object.freeze({ value: 'SHAPE_FILL', label: 'Shape', indent: true }),
    Object.freeze({ value: 'TEXT_FILL', label: 'Text', indent: true }),
    Object.freeze({ value: 'STROKE_COLOR', label: 'Stroke', indent: false }),
    Object.freeze({ value: 'EFFECT_COLOR', label: 'Effects', indent: false }),
  ]),
  FLOAT: Object.freeze([
    Object.freeze({ value: 'ALL_SCOPES', label: 'Show in all supported properties', indent: false }),
    Object.freeze({ value: 'TEXT_CONTENT', label: 'Text content', indent: false }),
    Object.freeze({ value: 'CORNER_RADIUS', label: 'Corner radius', indent: false }),
    Object.freeze({ value: 'WIDTH_HEIGHT', label: 'Width and height', indent: false }),
    Object.freeze({ value: 'GAP', label: 'Gap', indent: false }),
    Object.freeze({ value: 'OPACITY', label: 'Opacity', indent: false }),
    Object.freeze({ value: 'STROKE_FLOAT', label: 'Stroke', indent: false }),
    Object.freeze({ value: 'EFFECT_FLOAT', label: 'Effects', indent: false }),
    Object.freeze({ value: 'FONT_WEIGHT', label: 'Font weight', indent: false }),
    Object.freeze({ value: 'FONT_SIZE', label: 'Font size', indent: false }),
    Object.freeze({ value: 'LINE_HEIGHT', label: 'Line height', indent: false }),
    Object.freeze({ value: 'LETTER_SPACING', label: 'Letter spacing', indent: false }),
    Object.freeze({ value: 'PARAGRAPH_SPACING', label: 'Paragraph spacing', indent: false }),
    Object.freeze({ value: 'PARAGRAPH_INDENT', label: 'Paragraph indent', indent: false }),
  ]),
  STRING: Object.freeze([
    Object.freeze({ value: 'ALL_SCOPES', label: 'Show in all supported properties', indent: false }),
    Object.freeze({ value: 'TEXT_CONTENT', label: 'Text string', indent: false }),
    Object.freeze({ value: 'FONT_FAMILY', label: 'Font family', indent: false }),
    Object.freeze({ value: 'FONT_STYLE', label: 'Font weight or style', indent: false }),
  ]),
});

function variableManagerScopeType(resolvedType) {
  const normalized = String(resolvedType || '').trim().toUpperCase();
  return normalized === 'NUMBER' ? 'FLOAT' : normalized;
}

function normalizedVariableManagerScopes(scopes = []) {
  return new Set((Array.isArray(scopes) ? scopes : [])
    .map((value) => String(value || '').trim().toUpperCase())
    .filter(Boolean)
    .map((value) => (
      value === 'STROKE'
        ? 'STROKE_COLOR'
        : value === 'EFFECTS'
          ? 'EFFECT_COLOR'
          : value
    )));
}

export function variableManagerScopeOptionsForType(resolvedType, scopes = [], options = {}) {
  const type = variableManagerScopeType(resolvedType);
  const definitions = VARIABLE_MANAGER_SCOPE_OPTIONS[type] || [];
  if (!definitions.length) return [];
  const selected = normalizedVariableManagerScopes(scopes);
  const allScopes = options.implicitAll === true || selected.has('ALL_SCOPES');
  const allFillScopes = type === 'COLOR' && (
    allScopes
    || selected.has('ALL_FILLS')
    || COLOR_SCOPE_FILL_LEAVES.every((scope) => selected.has(scope))
  );
  return definitions.map((definition) => ({
    ...definition,
    checked: definition.value === 'ALL_SCOPES'
      ? allScopes
      : definition.value === 'ALL_FILLS'
        ? allFillScopes
        : type === 'COLOR' && COLOR_SCOPE_FILL_LEAVES.includes(definition.value)
          ? allFillScopes || selected.has(definition.value)
          : allScopes || selected.has(definition.value),
  }));
}

export function variableManagerScopesAfterToggle(
  scopes = [],
  resolvedType = '',
  scope = '',
  checked = false,
  options = {},
) {
  const type = variableManagerScopeType(resolvedType);
  if (type === 'COLOR') {
    return variableManagerColorScopesAfterToggle(scopes, scope, checked, options);
  }
  const definitions = VARIABLE_MANAGER_SCOPE_OPTIONS[type] || [];
  if (!definitions.length) return [];
  const supported = definitions
    .map((definition) => definition.value)
    .filter((value) => value !== 'ALL_SCOPES');
  const raw = normalizedVariableManagerScopes(scopes);
  const selected = new Set();
  if (options.implicitAll === true || raw.has('ALL_SCOPES')) {
    supported.forEach((value) => selected.add(value));
  } else {
    supported.forEach((value) => {
      if (raw.has(value)) selected.add(value);
    });
  }
  const target = String(scope || '').trim().toUpperCase();
  if (target === 'ALL_SCOPES') {
    if (checked) return ['ALL_SCOPES'];
  } else if (supported.includes(target)) {
    if (checked) selected.add(target);
    else selected.delete(target);
  }
  return supported.filter((value) => selected.has(value));
}

/**
 * Expand Figma's group scopes only while calculating one checkbox transition,
 * then compact the fill group back to ALL_FILLS when every fill carrier is
 * selected. An absent `scopes` field is supplied as `implicitAll=true`; an
 * explicit empty array remains an intentionally empty selection.
 */
export function variableManagerColorScopesAfterToggle(scopes = [], scope = '', checked = false, options = {}) {
  const raw = new Set((Array.isArray(scopes) ? scopes : [])
    .map((value) => String(value || '').trim().toUpperCase())
    .filter(Boolean));
  const expanded = new Set();
  if (options.implicitAll === true || raw.has('ALL_SCOPES')) {
    COLOR_SCOPE_LEAVES.forEach((value) => expanded.add(value));
  } else {
    raw.forEach((value) => {
      if (value === 'ALL_FILLS') COLOR_SCOPE_FILL_LEAVES.forEach((leaf) => expanded.add(leaf));
      else if (value === 'STROKE') expanded.add('STROKE_COLOR');
      else if (value === 'EFFECTS') expanded.add('EFFECT_COLOR');
      else if (COLOR_SCOPE_LEAVES.includes(value)) expanded.add(value);
    });
  }
  const target = String(scope || '').trim().toUpperCase();
  if (target === 'ALL_SCOPES') {
    if (checked) return ['ALL_SCOPES'];
    COLOR_SCOPE_LEAVES.forEach((value) => expanded.add(value));
  } else if (target === 'ALL_FILLS') {
    COLOR_SCOPE_FILL_LEAVES.forEach((value) => {
      if (checked) expanded.add(value);
      else expanded.delete(value);
    });
  } else {
    const normalizedTarget = target === 'STROKE'
      ? 'STROKE_COLOR'
      : target === 'EFFECTS'
        ? 'EFFECT_COLOR'
        : target;
    if (COLOR_SCOPE_LEAVES.includes(normalizedTarget)) {
      if (checked) expanded.add(normalizedTarget);
      else expanded.delete(normalizedTarget);
    }
  }
  const result = [];
  if (COLOR_SCOPE_FILL_LEAVES.every((value) => expanded.has(value))) {
    result.push('ALL_FILLS');
  } else {
    COLOR_SCOPE_FILL_LEAVES.forEach((value) => {
      if (expanded.has(value)) result.push(value);
    });
  }
  if (expanded.has('STROKE_COLOR')) result.push('STROKE_COLOR');
  if (expanded.has('EFFECT_COLOR')) result.push('EFFECT_COLOR');
  return result;
}
