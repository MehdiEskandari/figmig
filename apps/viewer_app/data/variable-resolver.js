/**
 * Resolve manifest variables against an active mode per collection.
 */
export function variableIdentityKeys(variable = {}) {
  const keys = [
    variable?.id,
    variable?.key,
    variable?.publishId,
    variable?.publishID,
    variable?.providerStableId,
    variable?.providerIdentityKey,
    ...(Array.isArray(variable?.identityAliases) ? variable.identityAliases : []),
    ...(Array.isArray(variable?.providerIdentityAliases) ? variable.providerIdentityAliases : []),
  ];
  return Array.from(new Set(keys.map((key) => String(key || '')).filter(Boolean)));
}

export function variableCollectionIdentityKeys(collection = {}) {
  const keys = [
    collection?.id,
    collection?.key,
    collection?.publishId,
    collection?.publishID,
    collection?.providerStableId,
    collection?.providerIdentityKey,
    ...(Array.isArray(collection?.identityAliases) ? collection.identityAliases : []),
    ...(Array.isArray(collection?.providerIdentityAliases) ? collection.providerIdentityAliases : []),
  ];
  return Array.from(new Set(keys.map((key) => String(key || '')).filter(Boolean)));
}

function createIdentityMap(records, identityKeysForRecord) {
  const uniqueRecords = Array.from(new Set((Array.isArray(records) ? records : []).filter((record) => record?.id)));
  const byIdentity = new Map(uniqueRecords.map((record) => [String(record.id), record]));
  const primaryIds = new Set(byIdentity.keys());
  const secondaryOwners = new Map();
  for (const record of uniqueRecords) {
    for (const identity of identityKeysForRecord(record).slice(1)) {
      if (primaryIds.has(identity)) continue;
      if (!secondaryOwners.has(identity)) {
        secondaryOwners.set(identity, record);
      } else if (secondaryOwners.get(identity) !== record) {
        secondaryOwners.set(identity, null);
      }
    }
  }
  for (const [identity, record] of secondaryOwners) {
    if (record) byIdentity.set(identity, record);
  }
  return byIdentity;
}

export function createVariableIdentityMap(variables = []) {
  return createIdentityMap(variables, variableIdentityKeys);
}

export function createVariableCollectionIdentityMap(collections = []) {
  return createIdentityMap(collections, variableCollectionIdentityKeys);
}

export function createVariableResolver(data = {}) {
  const collectionsMap = new Map();
  const collectionRecordsById = new Map();
  const variablesMap = new Map();
  const valueCache = new Map();

  function mergeVariableRecord(existing, incoming, collectionId = '') {
    const current = existing && typeof existing === 'object' ? existing : {};
    const next = incoming && typeof incoming === 'object' ? incoming : {};
    const valuesByMode = new Map();
    for (const entry of current.values || []) {
      if (entry?.modeId) valuesByMode.set(entry.modeId, entry);
    }
    for (const entry of next.values || []) {
      if (entry?.modeId) valuesByMode.set(entry.modeId, entry);
    }
    const merged = {
      ...current,
      ...next,
      collectionId: next.collectionId || collectionId || current.collectionId || '',
    };
    if (valuesByMode.size) {
      merged.values = Array.from(valuesByMode.values());
    }
    if (current.valuesByMode || next.valuesByMode) {
      merged.valuesByMode = {
        ...(current.valuesByMode || {}),
        ...(next.valuesByMode || {}),
      };
    }
    return merged;
  }

  for (const collection of data.variableCollections || []) {
    if (!collection?.id) {
      continue;
    }
    collectionRecordsById.set(String(collection.id), collection);
    for (const variable of collection.variables || []) {
      if (variable?.id) {
        variablesMap.set(
          variable.id,
          mergeVariableRecord(variablesMap.get(variable.id), variable, collection.id),
        );
      }
    }
  }
  for (const variable of data.variables || []) {
    if (variable?.id) {
      variablesMap.set(
        variable.id,
        mergeVariableRecord(variablesMap.get(variable.id), variable),
      );
    }
  }

  const collectionRecords = Array.from(collectionRecordsById.values());
  const collectionIdentityMap = createVariableCollectionIdentityMap(collectionRecords);
  collectionsMap.clear();
  collectionIdentityMap.forEach((collection, identity) => collectionsMap.set(identity, collection));
  const variableRecords = Array.from(new Set(variablesMap.values()));
  const variableIdentityMap = createVariableIdentityMap(variableRecords);
  variablesMap.clear();
  variableIdentityMap.forEach((variable, identity) => variablesMap.set(identity, variable));

  function allVariables() {
    return Array.from(new Set(variablesMap.values()));
  }

  function allCollections() {
    return Array.from(new Set(collectionsMap.values()));
  }

  function modeIdForCollection(collectionId, activeModes = null) {
    const collection = collectionsMap.get(collectionId);
    const collectionIdentities = collection ? variableCollectionIdentityKeys(collection) : [collectionId];
    const activeModeId = activeModes instanceof Map
      ? collectionIdentities.map((identity) => activeModes.get(identity)).find(Boolean)
      : collectionIdentities.map((identity) => activeModes?.[identity]).find(Boolean);
    return activeModeId || collection?.defaultModeId || collection?.modes?.[0]?.id || collection?.modes?.[0]?.modeId || '';
  }

  function modeSignature(activeModes = null) {
    const entries = activeModes instanceof Map
      ? Array.from(activeModes.entries())
      : Object.entries(activeModes || {});
    return entries
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([collectionId, modeId]) => `${collectionId}=${modeId}`)
      .join('|');
  }

  function storedValue(variable, modeId) {
    if (!variable) {
      return null;
    }
    if (Array.isArray(variable.values)) {
      const selectedEntry = variable.values.find((entry) => entry?.modeId === modeId);
      if (selectedEntry && Object.prototype.hasOwnProperty.call(selectedEntry, 'value')) {
        return selectedEntry.value;
      }
      return variable.values[0]?.value ?? null;
    }
    if (variable.valuesByMode && typeof variable.valuesByMode === 'object') {
      return variable.valuesByMode[modeId] ?? Object.values(variable.valuesByMode)[0] ?? null;
    }
    return null;
  }

  function aliasIdForValue(value) {
    if (!value || typeof value !== 'object') {
      return '';
    }
    if (value.aliasId) {
      return value.aliasId;
    }
    const aliasType = String(value.type || '').trim().toUpperCase();
    return aliasType === 'VARIABLE_ALIAS' || aliasType === 'ALIAS' ? value.id || '' : '';
  }

  function resolveValue(variableId, activeModes = null, seen = new Set()) {
    if (!variableId || seen.has(variableId)) {
      return null;
    }
    const cacheKey = `${variableId}|${modeSignature(activeModes)}`;
    if (valueCache.has(cacheKey)) {
      return valueCache.get(cacheKey);
    }
    const variable = variablesMap.get(variableId);
    if (!variable) {
      valueCache.set(cacheKey, null);
      return null;
    }
    const modeId = modeIdForCollection(variable.collectionId, activeModes);
    const value = storedValue(variable, modeId);
    const aliasId = aliasIdForValue(value);
    if (!aliasId) {
      valueCache.set(cacheKey, value);
      return value;
    }
    const nextSeen = new Set(seen);
    nextSeen.add(variableId);
    const resolved = resolveValue(aliasId, activeModes, nextSeen);
    valueCache.set(cacheKey, resolved);
    return resolved;
  }

  function resolveColor(variableId, activeModes = null) {
    const value = resolveValue(variableId, activeModes);
    if (typeof value?.color === 'string') {
      return value.color;
    }
    const color = value?.colorValue || value?.color;
    if (!color || typeof color !== 'object') {
      return '';
    }
    const scale = Math.max(color.r || 0, color.g || 0, color.b || 0) <= 1 ? 255 : 1;
    const alpha = Math.max(0, Math.min(1, color.a ?? 1));
    return `rgba(${Math.round((color.r || 0) * scale)}, ${Math.round((color.g || 0) * scale)}, ${Math.round((color.b || 0) * scale)}, ${alpha})`;
  }

  return {
    getCollection(collectionId) {
      return collectionsMap.get(collectionId) || null;
    },
    getAllCollections() {
      return allCollections();
    },
    getVariable(variableId) {
      return variablesMap.get(variableId) || null;
    },
    getAllVariables() {
      return allVariables();
    },
    getCollectionVariables(collectionId) {
      return allVariables().filter((variable) => variable.collectionId === collectionId);
    },
    getVariableValue(variableId, modeId) {
      return storedValue(variablesMap.get(variableId), modeId);
    },
    getVariableDefaultValue(variableId) {
      const variable = variablesMap.get(variableId);
      return storedValue(variable, modeIdForCollection(variable?.collectionId));
    },
    getCollectionModes(collectionId) {
      return collectionsMap.get(collectionId)?.modes || [];
    },
    getDefaultMode(collectionId) {
      const collection = collectionsMap.get(collectionId);
      const modeId = modeIdForCollection(collectionId);
      return (collection?.modes || []).find((mode) => (mode.id || mode.modeId) === modeId) || null;
    },
    findVariablesByName(pattern) {
      const query = String(pattern || '').trim().toLowerCase();
      return query
        ? allVariables().filter((variable) => String(variable?.name || '').toLowerCase().includes(query))
        : [];
    },
    findCollectionsByName(pattern) {
      const query = String(pattern || '').trim().toLowerCase();
      return query
        ? allCollections().filter((collection) => String(collection?.name || '').toLowerCase().includes(query))
        : [];
    },
    getVariablesByType(type) {
      return allVariables().filter((variable) => variable.resolvedType === type);
    },
    isColorVariable(variableId) {
      return variablesMap.get(variableId)?.resolvedType === VariableTypes.COLOR;
    },
    isNumberVariable(variableId) {
      return variablesMap.get(variableId)?.resolvedType === VariableTypes.FLOAT;
    },
    isStringVariable(variableId) {
      return variablesMap.get(variableId)?.resolvedType === VariableTypes.STRING;
    },
    isBooleanVariable(variableId) {
      return variablesMap.get(variableId)?.resolvedType === VariableTypes.BOOLEAN;
    },
    resolveAlias(variableId, modeId) {
      const variable = variablesMap.get(variableId);
      const modes = variable?.collectionId && modeId ? new Map([[variable.collectionId, modeId]]) : null;
      return resolveValue(variableId, modes);
    },
    resolveValue,
    resolveColor,
    getVariableScopes(variableId) {
      return variablesMap.get(variableId)?.scopes || [];
    },
    hasScope(variableId, scope) {
      return (variablesMap.get(variableId)?.scopes || []).includes(scope);
    },
    getVariableCount() {
      return allVariables().length;
    },
    getCollectionCount() {
      return allCollections().length;
    },
    clearCache() {
      valueCache.clear();
    },
  };
}

export const VariableTypes = {
  COLOR: 'COLOR',
  FLOAT: 'FLOAT',
  STRING: 'STRING',
  BOOLEAN: 'BOOLEAN',
};

export const VariableScopes = {
  ALL_SCOPES: 'ALL_SCOPES',
  TEXT_CONTENT: 'TEXT_CONTENT',
  CORNER_RADIUS: 'CORNER_RADIUS',
  ALL_FILLS: 'ALL_FILLS',
  FRAME_FILL: 'FRAME_FILL',
  SHAPE_FILL: 'SHAPE_FILL',
  TEXT_FILL: 'TEXT_FILL',
  STROKE_COLOR: 'STROKE_COLOR',
  EFFECT_COLOR: 'EFFECT_COLOR',
  STROKE_FLOAT: 'STROKE_FLOAT',
  EFFECT_FLOAT: 'EFFECT_FLOAT',
  WIDTH_HEIGHT: 'WIDTH_HEIGHT',
  GAP: 'GAP',
  // Compatibility alias used by older local manifests.
  RADIUS: 'RADIUS',
  OPACITY: 'OPACITY',
  FONT_FAMILY: 'FONT_FAMILY',
  FONT_STYLE: 'FONT_STYLE',
  FONT_SIZE: 'FONT_SIZE',
  FONT_WEIGHT: 'FONT_WEIGHT',
  LINE_HEIGHT: 'LINE_HEIGHT',
  LETTER_SPACING: 'LETTER_SPACING',
  PARAGRAPH_SPACING: 'PARAGRAPH_SPACING',
  PARAGRAPH_INDENT: 'PARAGRAPH_INDENT',
};

export const VariableHelpers = {
  formatValue(value, type) {
    if (value === null || typeof value === 'undefined') {
      return '';
    }
    if (type === VariableTypes.COLOR && typeof value === 'object' && value.r !== undefined) {
      const scale = Math.max(value.r || 0, value.g || 0, value.b || 0) <= 1 ? 255 : 1;
      const alpha = value.a ?? 1;
      return `rgba(${Math.round(value.r * scale)}, ${Math.round(value.g * scale)}, ${Math.round(value.b * scale)}, ${alpha})`;
    }
    if (type === VariableTypes.FLOAT) {
      return Number(value).toFixed(2);
    }
    if (type === VariableTypes.BOOLEAN) {
      return value ? 'true' : 'false';
    }
    return String(value);
  },
  isAlias(value) {
    const aliasType = String(value?.type || '').trim().toUpperCase();
    return !!(value && typeof value === 'object' && (
      value.aliasId || aliasType === 'VARIABLE_ALIAS' || aliasType === 'ALIAS'
    ));
  },
  getAliasId(value) {
    const aliasType = String(value?.type || '').trim().toUpperCase();
    return value?.aliasId || (
      aliasType === 'VARIABLE_ALIAS' || aliasType === 'ALIAS' ? value.id || null : null
    );
  },
};
