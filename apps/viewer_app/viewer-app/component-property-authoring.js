export const COMPONENT_PROPERTY_AUTHORING_TYPES = Object.freeze([
  'VARIANT',
  'TEXT',
  'BOOLEAN',
  'INSTANCE_SWAP',
  'SLOT',
]);

const TYPE_DEFAULTS = Object.freeze({
  VARIANT: Object.freeze({ name: 'Property', value: 'Default' }),
  TEXT: Object.freeze({ name: 'Text', value: '' }),
  BOOLEAN: Object.freeze({ name: 'Boolean', value: true }),
  INSTANCE_SWAP: Object.freeze({ name: 'Instance', value: '' }),
  SLOT: Object.freeze({ name: 'Slot', value: '' }),
});

export function normalizeComponentPropertyAuthoringType(type) {
  const normalized = String(type || '').trim().toUpperCase();
  return COMPONENT_PROPERTY_AUTHORING_TYPES.includes(normalized) ? normalized : 'TEXT';
}

export function createComponentPropertyDraft(type) {
  const normalizedType = normalizeComponentPropertyAuthoringType(type);
  const defaults = TYPE_DEFAULTS[normalizedType];
  return {
    type: normalizedType,
    name: defaults.name,
    value: defaults.value,
    symbolId: '',
    preferredSymbolIds: [],
    pickerMode: '',
    pickerPageId: '',
    pickerSearch: '',
    description: '',
    minimumLayers: null,
    maximumLayers: null,
    onlyPreferredInstances: false,
    displayEmpty: false,
    fillCounterAxis: false,
  };
}

function optionalLayerCount(value) {
  if (value === '' || value === null || value === undefined) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) ? Math.max(parsed, 0) : null;
}

export function componentPropertyNameConflict(componentPropDefs, name) {
  const normalizedName = String(name || '').trim().toLocaleLowerCase();
  return !!normalizedName && (componentPropDefs || []).some((entry) => (
    String(entry?.name || '').trim().toLocaleLowerCase() === normalizedName
  ));
}

export function normalizeComponentPropertyDraft(draft, componentPropDefs = []) {
  const type = normalizeComponentPropertyAuthoringType(draft?.type);
  const name = String(draft?.name || '').trim();
  const preferredSymbolIds = Array.from(new Set(
    (Array.isArray(draft?.preferredSymbolIds) ? draft.preferredSymbolIds : [])
      .map((entry) => String(entry || '').trim())
      .filter(Boolean),
  ));
  const symbolId = String(draft?.symbolId || '').trim();
  const invalidReason = !name
    ? 'Enter a property name'
    : componentPropertyNameConflict(componentPropDefs, name)
      ? 'Property names must be unique'
      : type === 'INSTANCE_SWAP' && !symbolId
        ? 'Pick an instance'
        : '';
  const payload = {
    type,
    name,
    preferredSymbolIds,
    invalidReason,
  };
  if (type === 'VARIANT') {
    payload.value = String(draft?.value || '').trim() || 'Default';
    payload.defaultValue = {
      type: 'STRING',
      boolValue: null,
      symbolId: null,
      text: payload.value,
      numberValue: null,
    };
  } else if (type === 'BOOLEAN') {
    payload.value = draft?.value !== false;
    payload.defaultValue = {
      type: 'BOOLEAN',
      boolValue: payload.value,
      symbolId: null,
      text: null,
      numberValue: null,
    };
  } else if (type === 'INSTANCE_SWAP') {
    payload.symbolId = symbolId;
    payload.defaultValue = {
      type: 'SYMBOL_ID',
      boolValue: null,
      symbolId: symbolId || null,
      text: null,
      numberValue: null,
    };
  } else if (type === 'SLOT') {
    payload.description = String(draft?.description || '');
    payload.minimumLayers = optionalLayerCount(draft?.minimumLayers);
    payload.maximumLayers = optionalLayerCount(draft?.maximumLayers);
    payload.onlyPreferredInstances = draft?.onlyPreferredInstances === true;
    payload.displayEmpty = draft?.displayEmpty === true;
    payload.fillCounterAxis = draft?.fillCounterAxis === true;
    payload.defaultValue = {
      type: 'SLOT',
      boolValue: null,
      symbolId: null,
      text: null,
      numberValue: null,
    };
  } else {
    payload.value = String(draft?.value || '');
    payload.defaultValue = {
      type: 'TEXT_DATA',
      boolValue: null,
      symbolId: null,
      text: payload.value,
      numberValue: null,
    };
  }
  return payload;
}
