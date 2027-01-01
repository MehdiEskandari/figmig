function cloneValue(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

function normalizedCollection(collection) {
  return collection && typeof collection === 'object' && collection.id
    ? cloneValue(collection)
    : null;
}

function normalizedVariable(variable) {
  return variable && typeof variable === 'object' && variable.id
    ? cloneValue(variable)
    : null;
}

const LOCAL_COLLECTION_ID_PREFIX = 'local-variable-collection-';
const LOCAL_VARIABLE_ID_PREFIX = 'local-variable-';
const VARIABLE_MODE_LIMIT = 40;
const VARIABLE_COLLECTION_LIMIT = 5000;
const VARIABLE_TYPES = new Set(['BOOLEAN', 'FLOAT', 'STRING', 'COLOR', 'TIMING', 'EASING']);
const CODE_SYNTAX_PLATFORMS = new Map([
  ['WEB', 'WEB'],
  ['ANDROID', 'ANDROID'],
  ['IOS', 'iOS'],
]);

function normalizedVariableType(value) {
  const type = String(value || '').trim().toUpperCase();
  return type === 'NUMBER' ? 'FLOAT' : type;
}

function variableNameReason(value) {
  const name = String(value || '').trim();
  if (!name) return 'invalid-name';
  return /[.{}]/.test(name) ? 'invalid-name-characters' : '';
}

function variableModeNameReason(value) {
  const name = String(value || '').trim();
  if (!name) return 'invalid-name';
  return name.length > 40 ? 'name-too-long' : '';
}

export function defaultVariableModeValueDefinition(resolvedType) {
  const type = normalizedVariableType(resolvedType);
  if (type === 'COLOR') return { color: 'rgba(0, 0, 0, 1)' };
  if (type === 'BOOLEAN') return { boolValue: false };
  if (type === 'FLOAT' || type === 'TIMING') return { numberValue: 0 };
  return { stringValue: type === 'EASING' ? 'linear' : '' };
}

export function normalizeVariableDefinitionState(state = {}) {
  return {
    collections: (Array.isArray(state.collections) ? state.collections : [])
      .map(normalizedCollection)
      .filter(Boolean),
    variables: (Array.isArray(state.variables) ? state.variables : [])
      .map(normalizedVariable)
      .filter(Boolean),
  };
}

export function cloneVariableDefinitionState(state = {}) {
  return normalizeVariableDefinitionState(state);
}

function variableCollectionFromLookup(variable, collectionLookup) {
  const collectionId = String(variable?.collectionId || '');
  if (!collectionId || !collectionLookup) {
    return null;
  }
  if (typeof collectionLookup.get === 'function') {
    return collectionLookup.get(collectionId) || null;
  }
  if (Array.isArray(collectionLookup)) {
    return collectionLookup.find(
      (collection) => String(collection?.id || '') === collectionId,
    ) || null;
  }
  if (typeof collectionLookup === 'object') {
    return collectionLookup[collectionId] || null;
  }
  return null;
}

/**
 * New-binding catalogs exclude unavailable definitions, while resolver and
 * hydration paths intentionally keep the raw definition records so existing
 * aliases can continue to resolve until their consumer explicitly detaches.
 * Publishability is not part of this boundary: a local unpublished variable
 * remains usable inside its source file.
 */
export function variableCollectionAvailableForBinding(collection) {
  return !!collection?.id && collection.isSoftDeleted !== true;
}

export function variableDefinitionAvailableForBinding(variable, collectionLookup = null) {
  if (!variable?.id || variable.isSoftDeleted === true) {
    return false;
  }
  const collection = variableCollectionFromLookup(variable, collectionLookup);
  return !collection || variableCollectionAvailableForBinding(collection);
}

/**
 * Extract definitions created by the local collection/variable slices. This
 * local subset is persisted independently of signature-gated imported record
 * overrides, so a newer manifest can discard stale edits without discarding
 * new local definitions. A locally-created variable may intentionally belong
 * to an imported collection, so its ID is a write boundary of its own.
 */
export function localVariableDefinitionState(state = {}) {
  const current = normalizeVariableDefinitionState(state);
  const collections = current.collections
    .filter((collection) => String(collection?.id || '').startsWith(LOCAL_COLLECTION_ID_PREFIX))
    .map((collection) => {
      const normalized = { ...collection };
      // Older local snapshots used isPublishable=false as a generic local
      // marker. That marker hides an empty collection in the manager, so do
      // not carry it into the bounded local-definition contract.
      delete normalized.isPublishable;
      return normalized;
    });
  const collectionIds = new Set(collections.map((collection) => String(collection.id)));
  return {
    collections,
    variables: current.variables.filter((variable) => (
      String(variable?.id || '').startsWith(LOCAL_VARIABLE_ID_PREFIX)
      || collectionIds.has(String(variable?.collectionId || ''))
    )),
  };
}

function mergeLocalVariableDefinitions(imported, local) {
  const localCollectionIds = new Set(local.collections.map((collection) => String(collection.id)));
  const localVariableIds = new Set(local.variables.map((variable) => String(variable.id)));
  return {
    collections: [
      ...imported.collections.filter((collection) => !localCollectionIds.has(String(collection.id))),
      ...local.collections,
    ],
    variables: [
      ...imported.variables.filter((variable) => (
        !localCollectionIds.has(String(variable?.collectionId || ''))
        && !localVariableIds.has(String(variable?.id || ''))
      )),
      ...local.variables,
    ],
  };
}

/**
 * Persist imported-definition edits only against the exact baseline that was
 * edited. Full record overrides are intentionally signature-gated: a newer
 * manifest wins on reload, while separately-authored local definitions remain.
 */
export function variableDefinitionPersistenceState(importedState = {}, currentState = {}) {
  const imported = normalizeVariableDefinitionState(importedState);
  const current = normalizeVariableDefinitionState(currentState);
  const importedCollectionsById = new Map(imported.collections.map((collection) => [String(collection.id), collection]));
  const importedVariablesById = new Map(imported.variables.map((variable) => [String(variable.id), variable]));
  const currentCollectionIds = new Set(current.collections.map((collection) => String(collection.id)));
  const currentVariableIds = new Set(current.variables.map((variable) => String(variable.id)));
  const collectionOverrides = current.collections.filter((collection) => {
    const importedCollection = importedCollectionsById.get(String(collection.id));
    return importedCollection && JSON.stringify(collection) !== JSON.stringify(importedCollection);
  });
  const variableOverrides = current.variables.filter((variable) => {
    const importedVariable = importedVariablesById.get(String(variable.id));
    return importedVariable && JSON.stringify(variable) !== JSON.stringify(importedVariable);
  });
  return {
    version: 2,
    importedSignature: variableDefinitionStateSignature(imported),
    localState: localVariableDefinitionState(current),
    collectionOverrides: cloneValue(collectionOverrides),
    variableOverrides: cloneValue(variableOverrides),
    deletedImportedCollectionIds: imported.collections
      .map((collection) => String(collection.id))
      .filter((id) => !currentCollectionIds.has(id)),
    deletedImportedVariableIds: imported.variables
      .map((variable) => String(variable.id))
      .filter((id) => !currentVariableIds.has(id)),
  };
}

export function mergePersistedLocalVariableDefinitionState(importedState = {}, persistedState = {}) {
  const imported = normalizeVariableDefinitionState(importedState);
  const version = Number(persistedState?.version) || 0;
  const local = localVariableDefinitionState(version === 2 ? persistedState.localState : persistedState);
  if (version !== 2 || persistedState.importedSignature !== variableDefinitionStateSignature(imported)) {
    return mergeLocalVariableDefinitions(imported, local);
  }
  const deletedCollectionIds = new Set(
    (Array.isArray(persistedState.deletedImportedCollectionIds) ? persistedState.deletedImportedCollectionIds : [])
      .map((id) => String(id)),
  );
  const deletedVariableIds = new Set(
    (Array.isArray(persistedState.deletedImportedVariableIds) ? persistedState.deletedImportedVariableIds : [])
      .map((id) => String(id)),
  );
  const collectionOverrides = new Map(
    normalizeVariableDefinitionState({ collections: persistedState.collectionOverrides }).collections
      .map((collection) => [String(collection.id), collection]),
  );
  const variableOverrides = new Map(
    normalizeVariableDefinitionState({ variables: persistedState.variableOverrides }).variables
      .map((variable) => [String(variable.id), variable]),
  );
  const overriddenImported = {
    collections: imported.collections
      .filter((collection) => !deletedCollectionIds.has(String(collection.id)))
      .map((collection) => collectionOverrides.get(String(collection.id)) || collection),
    variables: imported.variables
      .filter((variable) => (
        !deletedVariableIds.has(String(variable.id))
        && !deletedCollectionIds.has(String(variable?.collectionId || ''))
      ))
      .map((variable) => variableOverrides.get(String(variable.id)) || variable),
  };
  return mergeLocalVariableDefinitions(overriddenImported, local);
}

export function variableDefinitionStateSignature(state = {}) {
  return JSON.stringify(normalizeVariableDefinitionState(state));
}

export function createVariableCollectionDefinition(state = {}, options = {}) {
  const current = normalizeVariableDefinitionState(state);
  const id = String(options.id || '');
  if (!id || current.collections.some((collection) => String(collection.id) === id)) {
    return { state: current, collection: null, reason: 'invalid-id' };
  }
  const modeId = String(options.modeId || '');
  if (!modeId || current.collections.some((entry) => (
    (Array.isArray(entry?.modes) ? entry.modes : []).some((mode) => String(mode?.id || '') === modeId)
  ))) {
    return { state: current, collection: null, reason: 'invalid-mode-id' };
  }
  const name = String(options.name || 'Collection').trim();
  if (!name) return { state: current, collection: null, reason: 'invalid-name' };
  const duplicate = current.collections.some((collection) => (
    String(collection?.name || '').trim().toLowerCase() === name.toLowerCase()
  ));
  if (duplicate) return { state: current, collection: null, reason: 'duplicate-name' };
  const modeName = String(options.modeName || 'Mode 1').trim();
  const modeNameReason = variableModeNameReason(modeName);
  if (modeNameReason) return { state: current, collection: null, reason: modeNameReason };
  const collection = {
    id,
    name,
    modes: [{ id: modeId, name: modeName }],
    defaultModeId: modeId,
  };
  return {
    state: {
      collections: [...current.collections, collection],
      variables: current.variables,
    },
    collection,
    reason: '',
  };
}

export function renameVariableCollectionDefinition(state = {}, collectionId, nextName) {
  const current = normalizeVariableDefinitionState(state);
  const id = String(collectionId || '');
  const collection = current.collections.find((entry) => String(entry.id) === id) || null;
  const name = String(nextName || '').trim();
  if (!collection) {
    return { state: current, collection: null, reason: 'missing-collection' };
  }
  if (!name) {
    return { state: current, collection, reason: 'invalid-name' };
  }
  const duplicate = current.collections.some((entry) => (
    String(entry.id) !== id &&
    String(entry.name || '').trim().toLowerCase() === name.toLowerCase()
  ));
  if (duplicate) {
    return { state: current, collection: null, reason: 'duplicate-name' };
  }
  const renamed = { ...collection, name };
  return {
    state: {
      collections: current.collections.map((entry) => String(entry.id) === id ? renamed : entry),
      variables: current.variables,
    },
    collection: renamed,
    reason: '',
  };
}

export function deleteVariableCollectionDefinition(state = {}, collectionId) {
  const current = normalizeVariableDefinitionState(state);
  const id = String(collectionId || '');
  const collection = current.collections.find((entry) => String(entry.id) === id) || null;
  if (!collection) {
    return { state: current, collection: null, variables: [], reason: 'missing-collection' };
  }
  const removedVariables = current.variables.filter((variable) => String(variable?.collectionId || '') === id);
  return {
    state: {
      collections: current.collections.filter((entry) => String(entry.id) !== id),
      variables: current.variables.filter((variable) => String(variable?.collectionId || '') !== id),
    },
    collection,
    variables: removedVariables,
    reason: '',
  };
}

function variableModeCollection(state, collectionId) {
  const id = String(collectionId || '');
  return {
    id,
    collection: state.collections.find((entry) => String(entry?.id || '') === id) || null,
  };
}

function variableModeNameAvailable(collection, name, ignoredModeId = '') {
  const normalizedName = String(name || '').trim().toLowerCase();
  return !collection.modes.some((mode) => (
    String(mode?.id || '') !== String(ignoredModeId || '')
    && String(mode?.name || '').trim().toLowerCase() === normalizedName
  ));
}

/**
 * Add a named mode without inventing Figma's transient/default naming. The
 * caller owns both the ID and the committed name. New modes clone values from
 * the first column by default, matching Figma's documented data transition;
 * callers may name a different source mode for an evidence-proven duplicate.
 */
export function addVariableModeDefinition(state = {}, collectionId, options = {}) {
  const current = normalizeVariableDefinitionState(state);
  const { id: ownerId, collection } = variableModeCollection(current, collectionId);
  const id = String(options.id || '');
  const name = String(options.name || '').trim();
  if (!collection) {
    return { state: current, collection: null, mode: null, reason: 'missing-collection' };
  }
  if (!id || current.collections.some((entry) => (
    (Array.isArray(entry?.modes) ? entry.modes : []).some((mode) => String(mode?.id || '') === id)
  ))) {
    return { state: current, collection, mode: null, reason: 'invalid-id' };
  }
  const modes = Array.isArray(collection.modes) ? collection.modes : [];
  if (modes.length >= VARIABLE_MODE_LIMIT) {
    return { state: current, collection, mode: null, reason: 'mode-limit' };
  }
  const nameReason = variableModeNameReason(name);
  if (nameReason) {
    return { state: current, collection, mode: null, reason: nameReason };
  }
  if (!variableModeNameAvailable({ modes }, name)) {
    return { state: current, collection, mode: null, reason: 'duplicate-name' };
  }
  const requestedSourceModeId = String(options.sourceModeId || '');
  const sourceMode = requestedSourceModeId
    ? modes.find((mode) => String(mode?.id || '') === requestedSourceModeId) || null
    : modes[0] || null;
  if (requestedSourceModeId && !sourceMode) {
    return { state: current, collection, mode: null, reason: 'missing-source-mode' };
  }
  const mode = { id, name };
  const nextCollection = {
    ...collection,
    modes: [...modes, mode],
    defaultModeId: String(collection.defaultModeId || modes[0]?.id || id),
  };
  const sourceModeId = String(sourceMode?.id || '');
  const nextVariables = current.variables.map((variable) => {
    if (String(variable?.collectionId || '') !== ownerId) return variable;
    const values = Array.isArray(variable.values) ? variable.values : [];
    const sourceValue = values.find((entry) => String(entry?.modeId || '') === sourceModeId) || null;
    return {
      ...variable,
      values: [
        ...values,
        sourceValue
          ? { ...cloneValue(sourceValue), modeId: id }
          : { modeId: id, value: defaultVariableModeValueDefinition(variable.resolvedType) },
      ],
    };
  });
  return {
    state: {
      collections: current.collections.map((entry) => String(entry.id) === ownerId ? nextCollection : entry),
      variables: nextVariables,
    },
    collection: nextCollection,
    mode,
    reason: '',
  };
}

export function renameVariableModeDefinition(state = {}, collectionId, modeId, nextName) {
  const current = normalizeVariableDefinitionState(state);
  const { id: ownerId, collection } = variableModeCollection(current, collectionId);
  if (!collection) {
    return { state: current, collection: null, mode: null, reason: 'missing-collection' };
  }
  const id = String(modeId || '');
  const modes = Array.isArray(collection.modes) ? collection.modes : [];
  const mode = modes.find((entry) => String(entry?.id || '') === id) || null;
  if (!mode) {
    return { state: current, collection, mode: null, reason: 'missing-mode' };
  }
  const name = String(nextName || '').trim();
  const nameReason = variableModeNameReason(name);
  if (nameReason) return { state: current, collection, mode, reason: nameReason };
  if (!variableModeNameAvailable({ modes }, name, id)) {
    return { state: current, collection, mode: null, reason: 'duplicate-name' };
  }
  const renamedMode = { ...mode, name };
  const nextCollection = {
    ...collection,
    modes: modes.map((entry) => String(entry?.id || '') === id ? renamedMode : entry),
  };
  return {
    state: {
      collections: current.collections.map((entry) => String(entry.id) === ownerId ? nextCollection : entry),
      variables: current.variables,
    },
    collection: nextCollection,
    mode: renamedMode,
    reason: '',
  };
}

export function reorderVariableModeDefinition(state = {}, collectionId, modeId, targetIndex) {
  const current = normalizeVariableDefinitionState(state);
  const { id: ownerId, collection } = variableModeCollection(current, collectionId);
  if (!collection) {
    return { state: current, collection: null, mode: null, reason: 'missing-collection' };
  }
  const id = String(modeId || '');
  const modes = Array.isArray(collection.modes) ? collection.modes : [];
  const sourceIndex = modes.findIndex((mode) => String(mode?.id || '') === id);
  if (sourceIndex < 0) {
    return { state: current, collection, mode: null, reason: 'missing-mode' };
  }
  const requestedIndex = Number(targetIndex);
  if (!Number.isInteger(requestedIndex)) {
    return { state: current, collection, mode: modes[sourceIndex], reason: 'invalid-target-index' };
  }
  const destinationIndex = Math.max(0, Math.min(requestedIndex, modes.length - 1));
  if (destinationIndex === sourceIndex) {
    return { state: current, collection, mode: modes[sourceIndex], reason: '' };
  }
  const reorderedModes = [...modes];
  const [mode] = reorderedModes.splice(sourceIndex, 1);
  reorderedModes.splice(destinationIndex, 0, mode);
  const nextCollection = {
    ...collection,
    modes: reorderedModes,
    defaultModeId: String(reorderedModes[0]?.id || ''),
  };
  const modeOrder = new Map(reorderedModes.map((entry, index) => [String(entry?.id || ''), index]));
  const nextVariables = current.variables.map((variable) => {
    if (String(variable?.collectionId || '') !== ownerId || !Array.isArray(variable.values)) return variable;
    return {
      ...variable,
      values: variable.values
        .map((entry, index) => ({ entry, index }))
        .sort((left, right) => {
          const leftOrder = modeOrder.get(String(left.entry?.modeId || ''));
          const rightOrder = modeOrder.get(String(right.entry?.modeId || ''));
          if (leftOrder === undefined && rightOrder === undefined) return left.index - right.index;
          if (leftOrder === undefined) return 1;
          if (rightOrder === undefined) return -1;
          return leftOrder - rightOrder;
        })
        .map(({ entry }) => entry),
    };
  });
  return {
    state: {
      collections: current.collections.map((entry) => String(entry.id) === ownerId ? nextCollection : entry),
      variables: nextVariables,
    },
    collection: nextCollection,
    mode,
    reason: '',
  };
}

export function deleteVariableModeDefinition(state = {}, collectionId, modeId) {
  const current = normalizeVariableDefinitionState(state);
  const { id: ownerId, collection } = variableModeCollection(current, collectionId);
  if (!collection) {
    return { state: current, collection: null, mode: null, reason: 'missing-collection' };
  }
  const id = String(modeId || '');
  const modes = Array.isArray(collection.modes) ? collection.modes : [];
  const mode = modes.find((entry) => String(entry?.id || '') === id) || null;
  if (!mode) {
    return { state: current, collection, mode: null, reason: 'missing-mode' };
  }
  if (modes.length <= 1) {
    return { state: current, collection, mode, reason: 'last-mode' };
  }
  const remainingModes = modes.filter((entry) => String(entry?.id || '') !== id);
  const nextCollection = {
    ...collection,
    modes: remainingModes,
    defaultModeId: String(collection.defaultModeId || modes[0]?.id || '') === id
      ? String(remainingModes[0]?.id || '')
      : String(collection.defaultModeId || remainingModes[0]?.id || ''),
  };
  const nextVariables = current.variables.map((variable) => {
    if (String(variable?.collectionId || '') !== ownerId || !Array.isArray(variable.values)) return variable;
    const values = variable.values.filter((entry) => String(entry?.modeId || '') !== id);
    return values.length === variable.values.length ? variable : { ...variable, values };
  });
  return {
    state: {
      collections: current.collections.map((entry) => String(entry.id) === ownerId ? nextCollection : entry),
      variables: nextVariables,
    },
    collection: nextCollection,
    mode,
    reason: '',
  };
}

function variableNameAvailable(state, collectionId, name, ignoredVariableId = '') {
  const ownerId = String(collectionId || '');
  const normalizedName = String(name || '').trim().toLowerCase();
  return !state.variables.some((variable) => (
    String(variable?.id || '') !== String(ignoredVariableId || '')
    && String(variable?.collectionId || '') === ownerId
    && String(variable?.name || '').trim().toLowerCase() === normalizedName
  ));
}

function variableDefinitionById(state, variableId) {
  const id = String(variableId || '');
  return {
    id,
    variable: state.variables.find((entry) => String(entry?.id || '') === id) || null,
  };
}

function variableAliasTargetId(value) {
  const source = value?.value ?? value;
  const type = String(source?.type || '').trim().toUpperCase();
  return String(
    source?.aliasId
    || (type === 'VARIABLE_ALIAS' || type === 'ALIAS' ? source?.id : '')
    || '',
  );
}

function variableValueWithPreservedAliasCarrier(existingValue, requestedValue) {
  const targetId = variableAliasTargetId(requestedValue);
  const existing = existingValue?.value ?? existingValue;
  if (!targetId || !variableAliasTargetId(existing)) {
    return cloneValue(requestedValue);
  }
  const preserved = cloneValue(existing);
  if (Object.prototype.hasOwnProperty.call(preserved, 'aliasId')) {
    preserved.aliasId = targetId;
    return preserved;
  }
  const type = String(preserved?.type || '').trim().toUpperCase();
  if (
    (type === 'VARIABLE_ALIAS' || type === 'ALIAS')
    && Object.prototype.hasOwnProperty.call(preserved, 'id')
  ) {
    preserved.id = targetId;
    return preserved;
  }
  return cloneValue(requestedValue);
}

function variableValueMatchesType(value, resolvedType) {
  const source = value?.value ?? value;
  const type = normalizedVariableType(resolvedType);
  if (variableAliasTargetId(source)) return true;
  if (type === 'COLOR') {
    return typeof source?.color === 'string'
      || typeof source?.colorValue === 'string'
      || (
        source
        && Number.isFinite(Number(source.r))
        && Number.isFinite(Number(source.g))
        && Number.isFinite(Number(source.b))
      );
  }
  if (type === 'BOOLEAN') return typeof source?.boolValue === 'boolean' || typeof source === 'boolean';
  if (type === 'FLOAT' || type === 'TIMING') return Number.isFinite(Number(source?.numberValue ?? source));
  if (type === 'STRING' || type === 'EASING') {
    return typeof source?.stringValue === 'string'
      || typeof source?.textValue === 'string'
      || typeof source === 'string';
  }
  return false;
}

function variableAliasTargets(state, variableId, proposedModeId = '', proposedValue = null) {
  const variable = state.variables.find((entry) => String(entry?.id || '') === String(variableId || '')) || null;
  if (!variable) return [];
  const targets = [];
  for (const entry of Array.isArray(variable.values) ? variable.values : []) {
    const value = proposedModeId && String(entry?.modeId || '') === proposedModeId
      ? proposedValue
      : entry?.value;
    const targetId = variableAliasTargetId(value);
    if (targetId) targets.push(targetId);
  }
  if (
    proposedModeId
    && !(Array.isArray(variable.values) ? variable.values : []).some((entry) => String(entry?.modeId || '') === proposedModeId)
  ) {
    const targetId = variableAliasTargetId(proposedValue);
    if (targetId) targets.push(targetId);
  }
  return targets;
}

function variableAliasWouldCycle(state, sourceVariableId, modeId, proposedValue) {
  const sourceId = String(sourceVariableId || '');
  const targetId = variableAliasTargetId(proposedValue);
  if (!sourceId || !targetId) return false;
  if (sourceId === targetId) return true;
  const seen = new Set();
  const stack = [targetId];
  while (stack.length) {
    const id = stack.pop();
    if (id === sourceId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const nextId of variableAliasTargets(state, id)) stack.push(nextId);
  }
  return false;
}

/**
 * Commit a fully named variable definition. Figma assigns a default value for
 * every collection mode at creation time, so missing mode values are completed
 * here while caller-supplied values remain authoritative.
 */
export function createVariableDefinition(state = {}, collectionId, options = {}) {
  const current = normalizeVariableDefinitionState(state);
  const { id: ownerId, collection } = variableModeCollection(current, collectionId);
  if (!collection) {
    return { state: current, collection: null, variable: null, reason: 'missing-collection' };
  }
  const id = String(options.id || '');
  if (!id || current.variables.some((variable) => String(variable?.id || '') === id)) {
    return { state: current, collection, variable: null, reason: 'invalid-id' };
  }
  const name = String(options.name || '').trim();
  const nameReason = variableNameReason(name);
  if (nameReason) return { state: current, collection, variable: null, reason: nameReason };
  if (!variableNameAvailable(current, ownerId, name)) {
    return { state: current, collection, variable: null, reason: 'duplicate-name' };
  }
  const resolvedType = normalizedVariableType(options.resolvedType);
  if (!VARIABLE_TYPES.has(resolvedType)) {
    return { state: current, collection, variable: null, reason: 'invalid-type' };
  }
  const modes = Array.isArray(collection.modes) ? collection.modes : [];
  if (!modes.length) {
    return { state: current, collection, variable: null, reason: 'missing-mode' };
  }
  if (current.variables.filter((variable) => String(variable?.collectionId || '') === ownerId).length >= VARIABLE_COLLECTION_LIMIT) {
    return { state: current, collection, variable: null, reason: 'variable-limit' };
  }
  const modeIds = new Set(modes.map((mode) => String(mode?.id || '')));
  const suppliedValues = Array.isArray(options.values) ? cloneValue(options.values) : [];
  const valuesByMode = new Map(suppliedValues.map((entry) => [String(entry?.modeId || ''), entry]));
  const values = modes.map((mode) => {
    const modeId = String(mode?.id || '');
    return valuesByMode.get(modeId) || {
      modeId,
      value: defaultVariableModeValueDefinition(resolvedType),
    };
  });
  if (
    suppliedValues.some((entry) => !modeIds.has(String(entry?.modeId || '')))
    || suppliedValues.some((entry) => !variableValueMatchesType(entry?.value, resolvedType))
  ) {
    return { state: current, collection, variable: null, reason: 'invalid-mode-value' };
  }
  for (const entry of suppliedValues) {
    const aliasTargetId = variableAliasTargetId(entry?.value);
    if (!aliasTargetId) continue;
    const targetVariable = current.variables.find((candidate) => String(candidate?.id || '') === aliasTargetId) || null;
    if (!targetVariable) return { state: current, collection, variable: null, reason: 'missing-alias' };
    if (normalizedVariableType(targetVariable.resolvedType) !== resolvedType) {
      return { state: current, collection, variable: null, reason: 'alias-type-mismatch' };
    }
    if (variableAliasWouldCycle(current, id, String(entry?.modeId || ''), entry?.value)) {
      return { state: current, collection, variable: null, reason: 'alias-cycle' };
    }
  }
  const variable = {
    id,
    name,
    collectionId: ownerId,
    resolvedType,
    values,
  };
  if (typeof options.description === 'string' && options.description) variable.description = options.description;
  if (Array.isArray(options.scopes)) variable.scopes = [...new Set(options.scopes.map((scope) => String(scope || '').trim()).filter(Boolean))];
  if (typeof options.isPublishable === 'boolean') variable.isPublishable = options.isPublishable;
  if (typeof options.sortPosition === 'string' && options.sortPosition) variable.sortPosition = options.sortPosition;
  if (options.codeSyntax && typeof options.codeSyntax === 'object') variable.codeSyntax = cloneValue(options.codeSyntax);
  return {
    state: {
      collections: current.collections,
      variables: [...current.variables, variable],
    },
    collection,
    variable,
    reason: '',
  };
}

export function duplicateVariableDefinition(state = {}, variableId, options = {}) {
  const current = normalizeVariableDefinitionState(state);
  const { variable: source } = variableDefinitionById(current, variableId);
  if (!source) {
    return { state: current, collection: null, variable: null, reason: 'missing-variable' };
  }
  const result = createVariableDefinition(current, source.collectionId, {
    ...cloneValue(source),
    id: options.id,
    name: options.name,
    sortPosition: options.sortPosition,
  });
  return { ...result, source };
}

export function renameVariableDefinition(state = {}, variableId, nextName) {
  const current = normalizeVariableDefinitionState(state);
  const { id, variable } = variableDefinitionById(current, variableId);
  if (!variable) {
    return { state: current, variable: null, reason: 'missing-variable' };
  }
  const name = String(nextName || '').trim();
  const nameReason = variableNameReason(name);
  if (nameReason) return { state: current, variable, reason: nameReason };
  if (!variableNameAvailable(current, variable.collectionId, name, id)) {
    return { state: current, variable: null, reason: 'duplicate-name' };
  }
  const renamed = { ...variable, name };
  return {
    state: {
      collections: current.collections,
      variables: current.variables.map((entry) => String(entry.id) === id ? renamed : entry),
    },
    variable: renamed,
    reason: '',
  };
}

export function setVariableDescriptionDefinition(state = {}, variableId, description = '') {
  const current = normalizeVariableDefinitionState(state);
  const { id, variable } = variableDefinitionById(current, variableId);
  if (!variable) {
    return { state: current, variable: null, reason: 'missing-variable' };
  }
  const updated = { ...variable, description: String(description || '') };
  return {
    state: {
      collections: current.collections,
      variables: current.variables.map((entry) => String(entry.id) === id ? updated : entry),
    },
    variable: updated,
    reason: '',
  };
}

export function setVariableScopesDefinition(state = {}, variableId, scopes = []) {
  const current = normalizeVariableDefinitionState(state);
  const { id, variable } = variableDefinitionById(current, variableId);
  if (!variable) {
    return { state: current, variable: null, reason: 'missing-variable' };
  }
  const normalizedScopes = [...new Set(
    (Array.isArray(scopes) ? scopes : [])
      .map((scope) => String(scope || '').trim().toUpperCase())
      .filter(Boolean),
  )];
  const updated = { ...variable, scopes: normalizedScopes };
  return {
    state: {
      collections: current.collections,
      variables: current.variables.map((entry) => String(entry.id) === id ? updated : entry),
    },
    variable: updated,
    reason: '',
  };
}

export function setVariablePublishabilityDefinition(state = {}, variableId, isPublishable = true) {
  const current = normalizeVariableDefinitionState(state);
  const { id, variable } = variableDefinitionById(current, variableId);
  if (!variable) {
    return { state: current, variable: null, reason: 'missing-variable' };
  }
  const updated = { ...variable, isPublishable: isPublishable === true };
  return {
    state: {
      collections: current.collections,
      variables: current.variables.map((entry) => String(entry.id) === id ? updated : entry),
    },
    variable: updated,
    reason: '',
  };
}

export function setVariableCodeSyntaxDefinition(state = {}, variableId, platform, value = '') {
  const current = normalizeVariableDefinitionState(state);
  const { id, variable } = variableDefinitionById(current, variableId);
  if (!variable) {
    return { state: current, variable: null, reason: 'missing-variable' };
  }
  const normalizedPlatform = CODE_SYNTAX_PLATFORMS.get(String(platform || '').trim().toUpperCase()) || '';
  if (!normalizedPlatform) {
    return { state: current, variable, reason: 'invalid-platform' };
  }
  const codeSyntax = {
    ...(variable.codeSyntax && typeof variable.codeSyntax === 'object' ? variable.codeSyntax : {}),
  };
  const syntax = String(value || '').trim();
  if (syntax) codeSyntax[normalizedPlatform] = syntax;
  else delete codeSyntax[normalizedPlatform];
  const updated = { ...variable };
  if (Object.keys(codeSyntax).length) updated.codeSyntax = codeSyntax;
  else delete updated.codeSyntax;
  return {
    state: {
      collections: current.collections,
      variables: current.variables.map((entry) => String(entry.id) === id ? updated : entry),
    },
    variable: updated,
    reason: '',
  };
}

export function setVariableModeValueDefinition(state = {}, variableId, modeId, value) {
  const current = normalizeVariableDefinitionState(state);
  const { id, variable } = variableDefinitionById(current, variableId);
  if (!variable) {
    return { state: current, collection: null, variable: null, value: null, reason: 'missing-variable' };
  }
  const { collection } = variableModeCollection(current, variable.collectionId);
  if (!collection) {
    return { state: current, collection: null, variable, value: null, reason: 'missing-collection' };
  }
  const targetModeId = String(modeId || '');
  const modes = Array.isArray(collection.modes) ? collection.modes : [];
  if (!targetModeId || !modes.some((mode) => String(mode?.id || '') === targetModeId)) {
    return { state: current, collection, variable, value: null, reason: 'missing-mode' };
  }
  const aliasTargetId = variableAliasTargetId(value);
  if (aliasTargetId) {
    const targetVariable = current.variables.find((entry) => String(entry?.id || '') === aliasTargetId) || null;
    if (!targetVariable) {
      return { state: current, collection, variable, value: null, reason: 'missing-alias' };
    }
    const targetCollection = current.collections.find(
      (entry) => String(entry?.id || '') === String(targetVariable.collectionId || ''),
    ) || null;
    if (targetVariable.isSoftDeleted === true || targetCollection?.isSoftDeleted === true) {
      return { state: current, collection, variable, value: null, reason: 'missing-alias' };
    }
    if (String(targetVariable.id || '') === id) {
      return { state: current, collection, variable, value: null, reason: 'alias-self' };
    }
    if (normalizedVariableType(targetVariable.resolvedType) !== normalizedVariableType(variable.resolvedType)) {
      return { state: current, collection, variable, value: null, reason: 'alias-type-mismatch' };
    }
    if (variableAliasWouldCycle(current, id, targetModeId, value)) {
      return { state: current, collection, variable, value: null, reason: 'alias-cycle' };
    }
  } else if (!variableValueMatchesType(value, variable.resolvedType)) {
    return { state: current, collection, variable, value: null, reason: 'invalid-value-type' };
  }
  const values = Array.isArray(variable.values) ? variable.values : [];
  const existingIndex = values.findIndex((entry) => String(entry?.modeId || '') === targetModeId);
  const existingValue = existingIndex >= 0 ? values[existingIndex]?.value : null;
  const valueEntry = {
    ...(existingIndex >= 0 ? values[existingIndex] : {}),
    modeId: targetModeId,
    value: variableValueWithPreservedAliasCarrier(existingValue, value),
  };
  const nextValues = existingIndex >= 0
    ? values.map((entry, index) => index === existingIndex ? valueEntry : entry)
    : [...values, valueEntry];
  const updated = { ...variable, values: nextValues };
  return {
    state: {
      collections: current.collections,
      variables: current.variables.map((entry) => String(entry.id) === id ? updated : entry),
    },
    collection,
    variable: updated,
    value: valueEntry,
    reason: '',
  };
}

export function deleteVariableDefinition(state = {}, variableId) {
  const current = normalizeVariableDefinitionState(state);
  const { id, variable } = variableDefinitionById(current, variableId);
  if (!variable) {
    return { state: current, variable: null, reason: 'missing-variable' };
  }
  return {
    state: {
      collections: current.collections,
      variables: current.variables.filter((entry) => String(entry?.id || '') !== id),
    },
    variable,
    reason: '',
  };
}
