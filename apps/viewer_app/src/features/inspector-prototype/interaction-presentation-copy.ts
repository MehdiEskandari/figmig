import type { InspectorPrototypeInteractionSnapshot, PrototypeInteractionAction, PrototypeInteractionBranch, PrototypeInteractionCondition, PrototypeInteractionControl, PrototypeInteractionMenu, PrototypeInteractionOption, PrototypeInteractionValue } from './interaction-types';

type Schema = 'string' | 'number' | 'boolean' | 'scalar'
  | Readonly<{ object: Readonly<Record<string, Schema>> }>
  | Readonly<{ array: Schema }> | Readonly<{ tuple: readonly Schema[] }>
  | Readonly<{ nullable: Schema }> | Readonly<{ enum: readonly (string | number | null)[] }>
  | Readonly<{ lazy: () => Schema }>;
const object = (fields: Readonly<Record<string, Schema>>): Schema => ({ object: fields });
const array = (item: Schema): Schema => ({ array: item });
const tuple = (...items: Schema[]): Schema => ({ tuple: items });
const nullable = (item: Schema): Schema => ({ nullable: item });
const choices = (...values: (string | number | null)[]): Schema => ({ enum: values });
const lazy = (read: () => Schema): Schema => ({ lazy: read });
const controlFields = { visible: 'boolean', enabled: 'boolean', label: 'string', selector: 'string', inputMode: choices('text', 'decimal', 'numeric') } satisfies Record<keyof PrototypeInteractionControl, Schema>;
const control = object(controlFields);
const option = object({ kind: choices('option'), value: 'string', label: 'string', menuLabel: 'string', icon: 'string', disabled: 'boolean', selected: 'boolean', visible: 'boolean', id: 'string' } satisfies Record<keyof PrototypeInteractionOption, Schema>);
const address = object({ scope: choices('root', 'branch'), actionIndex: 'number', branchIndex: choices(null, 0, 1), branchActionIndex: nullable('number') });
const menuKinds = ['trigger', 'action', 'destination', 'transition', 'easing', 'overlay-position', 'variable', 'variable-collection', 'variable-mode', 'animation-target', 'animation-behavior', 'media-target', 'media-playback-behavior', 'media-audio-behavior', 'media-jump-direction'] as const;
const menuEntry: Schema = { lazy: () => option };
const menuFields = { kind: choices(...menuKinds), label: 'string', value: 'string', focusModel: choices('roving', 'active-descendant'), id: 'string', activeOptionId: 'string',
  entries: array(menuEntry), groups: array(object({ index: 'number', options: array(option) })), scrollArrows: 'boolean', selector: 'string' } satisfies Record<keyof PrototypeInteractionMenu, Schema>;
const menu = object(menuFields);
const menus = object(Object.fromEntries(menuKinds.map(kind => [kind, menu])));
const value = object({ ...controlFields, resolvedType: choices('BOOLEAN', 'FLOAT', 'STRING', 'COLOR', 'UNKNOWN'), value: 'scalar', text: 'string', expressionLabel: 'string', checked: 'boolean', hex: 'string', booleanLabel: choices('True', 'False') } satisfies Record<keyof PrototypeInteractionValue, Schema>);
const point = tuple('number', 'number');
const timed = (unit: 'seconds' | 'milliseconds') => object({ ...controlFields, value: 'string', [unit]: 'number' });
const branch = object({ branchIndex: choices(0, 1), label: choices('Then', 'Else'), rootAddress: address, appendAddress: address,
  actions: array(lazy(() => action)), appendAction: lazy(() => action), canAdd: 'boolean', emptyLabel: 'string', selector: 'string', addSelector: 'string' } satisfies Record<keyof PrototypeInteractionBranch, Schema>);
const condition = object({ visible: 'boolean', address, variableId: 'string', variableLabel: 'string', variable: control, variableOptions: array(option), operator: 'string', operatorControl: control, operatorOptions: array(option), value, branches: tuple(branch, branch) } satisfies Record<keyof PrototypeInteractionCondition, Schema>);
const action = object({ address, type: 'string', label: 'string', summary: 'string', icon: 'string', draft: 'boolean', active: 'boolean', count: 'number', canSelect: 'boolean', canRemove: 'boolean', canMoveUp: 'boolean', canMoveDown: 'boolean', canDrag: 'boolean',
  actionControl: control, actionOptions: array(option), selectors: object({ card: 'string', select: 'string', drag: 'string', drop: 'string', move: 'string', remove: 'string', actionIndex: 'string' }), menus,
  link: object({ ...controlFields, value: 'string', placeholder: 'string', openInNewTab: 'boolean', newTabControl: control }),
  variable: object({ ...controlFields, id: 'string', name: 'string', options: array(option), value }),
  variableMode: object({ visible: 'boolean', collectionId: 'string', collectionLabel: 'string', collection: control, collectionOptions: array(option), modeId: 'string', modeLabel: 'string', mode: control, modeOptions: array(option) }),
  animation: object({ visible: 'boolean', targetId: 'string', targetLabel: 'string', target: control, targets: array(option), behavior: 'string', behaviorLabel: 'string', behaviorControl: control, behaviors: array(option), playhead: timed('seconds') }),
  media: object({ visible: 'boolean', targetId: 'string', targetLabel: 'string', targetIsSource: 'boolean', target: control, targets: array(option), behavior: 'string', behaviorLabel: 'string', behaviorMenu: choices(...menuKinds), behaviorControl: control, behaviors: array(option), timestamp: timed('seconds'), direction: 'string', directionLabel: 'string', directionControl: control, directions: array(option), offset: object({ ...controlFields, value: 'string', seconds: 'number', unit: 'string' }) }),
  destination: object({ ...controlFields, id: 'string', name: 'string', valueLabel: 'string', rowLabel: 'string', exists: 'boolean', variantProperty: 'string', variantValue: 'string', options: array(option) }),
  overlay: object({ visible: 'boolean', position: 'string', positionLabel: 'string', positionControl: control, positions: array(option), closeOutside: 'boolean', closeOutsideControl: control, backgroundEnabled: 'boolean', backgroundControl: control, backgroundHex: 'string', color: control, backgroundOpacity: 'string', opacity: control }),
  transition: object({ visible: 'boolean', type: 'string', menuValue: 'string', label: 'string', control, options: array(option), direction: 'string', directionControl: control, directions: array(option), matchingLayers: 'boolean', matchingControl: control,
    animated: 'boolean', overlayAnimated: 'boolean', scrollAnimated: 'boolean', easing: 'string', easingLabel: 'string', easingControl: control,
    spring: nullable(object({ label: 'string', parameters: nullable(object({ mass: 'number', stiffness: 'number', damping: 'number', initialVelocity: 'number' })) })),
    easings: array(option), duration: timed('milliseconds'), customBezier: 'boolean', bezier: tuple('number', 'number', 'number', 'number'), bezierInput: object({ ...controlFields, value: 'string' }), flipControl: control,
    graph: object({ viewBox: 'string', start: point, end: point, control1: point, control2: point }), previewVisible: 'boolean', previewType: 'string' }),
  resetState: object({ visible: 'boolean', canExpand: 'boolean', legacy: 'boolean', resetScroll: 'boolean', scrollControl: control, resetVideo: 'boolean', videoControl: control, canUpdate: 'boolean', updateSelector: 'string', toggleSelector: 'string', legacyMessage: 'string', helpUrl: 'string' }),
  condition: nullable(condition), detailHeight: 'number' } satisfies Record<keyof PrototypeInteractionAction, Schema>);
const snapshot = object({ authorityKey: 'string', sourceId: 'string', interactionId: 'string', editable: 'boolean', provisional: 'boolean', activeAddress: address,
  trigger: object({ value: 'string', label: 'string', icon: 'string', menu, keyboard: object({ ...controlFields, value: 'string', triggerDevice: 'string', keyCodes: array('number'), title: 'string' }), delay: timed('seconds'), mediaHit: timed('seconds') }),
  rootActions: array(action), appendAction: action, activeAction: action, menus, catalogs: object({ triggers: array(option), actions: array(option) }),
  matching: object({ count: 'number', selected: 'boolean', canSelect: 'boolean', label: 'string', selector: 'string' }), canAdd: 'boolean',
  layout: object({ anchorKind: choices('canvas', 'inspector'), canvasX: nullable('number'), canvasY: nullable('number'), width: 'number', estimatedHeight: 'number', maxHeight: 'number', scrollable: 'boolean', legacyState: 'boolean' }),
  selectors: object({ dialog: 'string', canvasAnchor: 'string', close: 'string', add: 'string', actionStack: 'string' }) } satisfies Record<keyof InspectorPrototypeInteractionSnapshot, Schema>);

function copy(schema: Schema, input: unknown): unknown {
  if (schema === menuEntry && input && typeof input === 'object' && (input as { kind?: unknown }).kind === 'divider') return Object.freeze({ kind: 'divider' });
  if (typeof schema === 'string') {
    if (schema === 'scalar' && (input === null || typeof input === 'string' || typeof input === 'boolean' || typeof input === 'number' && Number.isFinite(input))) return input;
    if (schema !== 'scalar' && typeof input === schema && (schema !== 'number' || Number.isFinite(input))) return input;
    throw new TypeError('Invalid Prototype Interaction presentation scalar');
  }
  if ('lazy' in schema) return copy(schema.lazy(), input);
  if ('enum' in schema) { if (schema.enum.includes(input as never)) return input;throw new TypeError('Invalid Prototype Interaction presentation enum'); }
  if ('nullable' in schema) return input === null ? null : copy(schema.nullable, input);
  if ('array' in schema || 'tuple' in schema) {
    if (!Array.isArray(input) || 'tuple' in schema && input.length !== schema.tuple.length) throw new TypeError('Invalid Prototype Interaction presentation array');
    return Object.freeze(input.map((entry, index) => copy('array' in schema ? schema.array : schema.tuple[index]!, entry)));
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Invalid Prototype Interaction presentation object');
  const source = input as Record<string, unknown>;
  const result = Object.fromEntries(Object.entries(schema.object).map(([key, field]) => [key, copy(field, source[key])]));
  if (schema === address && (!Number.isSafeInteger(result.actionIndex) || Number(result.actionIndex) < 0 || result.scope === 'root' && (result.branchIndex !== null || result.branchActionIndex !== null)
    || result.scope === 'branch' && (result.branchIndex === null || !Number.isSafeInteger(result.branchActionIndex) || Number(result.branchActionIndex) < 0))) throw new TypeError('Invalid Prototype Interaction address');
  return Object.freeze(result);
}
/** Exhaustive declared DTO schema: no extra native record, callback or DOM
 * property is copied, including extras nested in menus/conditional families. */
export function copyPrototypeInteractionPresentation(value: InspectorPrototypeInteractionSnapshot): InspectorPrototypeInteractionSnapshot {
  return copy(snapshot, value) as InspectorPrototypeInteractionSnapshot;
}
