export function materializedInstanceEntryVisibility(
  sourceVisible,
  overrideEntry = null,
  derivedEntry = null,
) {
  const overrideVisible = overrideEntry && Object.prototype.hasOwnProperty.call(overrideEntry, 'visible')
    ? overrideEntry.visible
    : undefined;
  const derivedVisible = derivedEntry && Object.prototype.hasOwnProperty.call(derivedEntry, 'visible')
    ? derivedEntry.visible
    : undefined;
  const explicitVisible = typeof overrideVisible === 'boolean'
    ? overrideVisible
    : typeof derivedVisible === 'boolean'
      ? derivedVisible
      : null;
  return typeof explicitVisible === 'boolean'
    ? explicitVisible
    : sourceVisible !== false;
}

export function materializedNestedSwapUsesDestinationRootVisuals(
  targetNode,
  sourceInstance,
) {
  return !!(
    targetNode?.type === 'INSTANCE'
    && targetNode.originInstanceId
    && targetNode.sourceNodeId
    && targetNode.sourceNodeId === sourceInstance?.id
    && sourceInstance?.type === 'INSTANCE'
    && targetNode.symbolId
    && sourceInstance.symbolId
    && targetNode.symbolId !== sourceInstance.symbolId
  );
}

export function createComponentPropertyHelpers({
  componentPropCanonicalCache = new Map(),
  componentPropDefById = new Map(),
}) {
  const hasComponentPropValue = (value) => !!(
    value
    && (
      typeof value.boolValue === 'boolean'
      || typeof value.symbolId === 'string'
      || typeof value.text === 'string'
      || typeof value.numberValue === 'number'
    )
  );

  const componentPropValueText = (value) => (
    typeof value?.text === 'string' ? value.text : null
  );

  const componentPropValueBoolean = (value) => (
    typeof value?.boolValue === 'boolean' ? value.boolValue : null
  );

  const componentPropValueSymbolId = (value) => (
    typeof value?.symbolId === 'string' ? value.symbolId : null
  );

  const componentPropValueVariant = (value) => (
    typeof value?.text === 'string' ? value.text : null
  );

  const componentPropComparableValue = (value) => {
    if (typeof value?.text === 'string' && value.text.length) {
      return value.text;
    }
    if (typeof value?.boolValue === 'boolean') {
      return value.boolValue ? 'True' : 'False';
    }
    if (typeof value?.numberValue === 'number' && Number.isFinite(value.numberValue)) {
      return String(value.numberValue);
    }
    return null;
  };

  const canonicalComponentPropId = (defId) => {
    if (!defId) {
      return '';
    }
    if (componentPropCanonicalCache.has(defId)) {
      return componentPropCanonicalCache.get(defId);
    }
    const seen = [];
    let cursor = defId;
    while (cursor) {
      seen.push(cursor);
      const def = componentPropDefById.get(cursor);
      if (!def?.parentPropDefId || seen.includes(def.parentPropDefId)) {
        break;
      }
      cursor = def.parentPropDefId;
    }
    const canonical = cursor || defId;
    for (const id of seen) {
      componentPropCanonicalCache.set(id, canonical);
    }
    return canonical;
  };

  const mergeComponentPropEntries = (baseState, entries, valueKey = 'value', idKey = 'defId') => {
    const next = new Map(baseState || []);
    for (const entry of entries || []) {
      const rawId = entry?.[idKey];
      const canonicalId = canonicalComponentPropId(rawId);
      const value = entry?.[valueKey] || null;
      if (!canonicalId || !hasComponentPropValue(value)) {
        continue;
      }
      next.set(canonicalId, value);
    }
    return next;
  };

  const inheritedComponentPropStateForNode = (node, inheritedState) => {
    const referencedIds = new Set((node?.componentPropRefs || [])
      .map((entry) => canonicalComponentPropId(entry?.defId))
      .filter(Boolean));
    if (!referencedIds.size) {
      return new Map();
    }
    return new Map(Array.from(inheritedState || []).filter(([propId]) => (
      referencedIds.has(canonicalComponentPropId(propId))
    )));
  };

  const componentPropValueFromInput = (type, rawValue, checked = false) => {
    const normalizedType = String(type || '').toUpperCase();
    if (normalizedType === 'BOOLEAN' || normalizedType === 'BOOL') {
      return {
        type: 'BOOLEAN',
        boolValue: !!checked,
        symbolId: null,
        text: null,
        numberValue: null,
      };
    }
    if (normalizedType === 'SYMBOL_ID' || normalizedType === 'INSTANCE_SWAP') {
      return {
        type: 'SYMBOL_ID',
        boolValue: null,
        symbolId: typeof rawValue === 'string' && rawValue ? rawValue : null,
        text: null,
        numberValue: null,
      };
    }
    if (normalizedType === 'NUMBER' || normalizedType === 'FLOAT') {
      const parsed = Number.parseFloat(String(rawValue || ''));
      return {
        type: 'NUMBER',
        boolValue: null,
        symbolId: null,
        text: null,
        numberValue: Number.isFinite(parsed) ? parsed : null,
      };
    }
    return {
      type: normalizedType === 'TEXT_DATA' ? 'TEXT_DATA' : 'STRING',
      boolValue: null,
      symbolId: null,
      text: String(rawValue ?? ''),
      numberValue: null,
    };
  };

  const upsertComponentPropAssignment = (node, propId, nextValue) => {
    const canonicalId = canonicalComponentPropId(propId) || propId;
    const nextAssignments = Array.isArray(node?.componentPropAssignments)
      ? node.componentPropAssignments.map((entry) => entry ? JSON.parse(JSON.stringify(entry)) : entry).filter(Boolean)
      : [];
    const existingIndex = nextAssignments.findIndex((entry) => canonicalComponentPropId(entry?.defId) === canonicalId);
    if (!hasComponentPropValue(nextValue)) {
      if (existingIndex >= 0) {
        nextAssignments.splice(existingIndex, 1);
      }
      return { ...node, componentPropAssignments: nextAssignments };
    }
    const nextDefId = existingIndex >= 0 ? nextAssignments[existingIndex].defId : canonicalId;
    const nextEntry = {
      defId: nextDefId,
      value: nextValue,
    };
    if (existingIndex >= 0) {
      nextAssignments[existingIndex] = nextEntry;
    } else {
      nextAssignments.push(nextEntry);
    }
    return { ...node, componentPropAssignments: nextAssignments };
  };

  const upsertVariantPropValue = (node, propId, rawValue) => {
    const canonicalId = canonicalComponentPropId(propId) || propId;
    if (!node || !canonicalId) {
      return node;
    }
    const nextProps = Array.isArray(node.variantProps)
      ? node.variantProps.map((entry) => ({ ...entry }))
      : [];
    const existingIndex = nextProps.findIndex((entry) => canonicalComponentPropId(entry?.defId) === canonicalId);
    const nextEntry = {
      defId: existingIndex >= 0 ? nextProps[existingIndex].defId : canonicalId,
      value: String(rawValue ?? ''),
    };
    if (existingIndex >= 0) {
      nextProps[existingIndex] = nextEntry;
    } else {
      nextProps.push(nextEntry);
    }
    const nextName = nextProps.map((entry) => {
      const entryId = canonicalComponentPropId(entry?.defId) || entry?.defId || '';
      const propDef = componentPropDefById.get(entryId) || componentPropDefById.get(entry?.defId);
      return `${propDef?.name || entryId}=${entry?.value ?? ''}`;
    }).filter(Boolean).join(', ');
    return {
      ...node,
      variantProps: nextProps,
      name: nextName || node.name,
    };
  };

  return {
    hasComponentPropValue,
    componentPropValueText,
    componentPropValueBoolean,
    componentPropValueSymbolId,
    componentPropValueVariant,
    componentPropComparableValue,
    canonicalComponentPropId,
    mergeComponentPropEntries,
    inheritedComponentPropStateForNode,
    componentPropValueFromInput,
    upsertComponentPropAssignment,
    upsertVariantPropValue,
    componentPropChipLabels: (propNames, maxCount = 4) => {
      const names = (propNames || []).filter(Boolean);
      const visible = names.slice(0, maxCount);
      if (names.length > maxCount) {
        visible.push(`+${names.length - maxCount}`);
      }
      return visible;
    },
  };
}
