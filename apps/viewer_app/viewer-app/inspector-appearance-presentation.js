import { appearanceVariableBindingForProperty } from '../inspector/appearance-variable-binding-utils.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { LAYOUT_GUIDE_NUMBER_FIELDS, layoutGuideNumberVariableId } from '../data/layout-guide-variable-bindings.js';
import { decodedCornerRadiiValues } from './corner-smoothing-geometry.js';
import { nativeCountableShapeKind, nativeStarRatioValue } from './native-shape-tool-utils.js';
import { APPEARANCE_BLEND_MODE_GROUPS } from './inspector-options-data.js';

const upper = value => String(value || '').trim().toUpperCase();
const finite = value => typeof value === 'number' && Number.isFinite(value);
const freeze = value => {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.values(value).forEach(freeze);
  return Object.freeze(value);
};
const CORNERS = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
const CORNER_LABELS = { topLeft: 'Top left', topRight: 'Top right', bottomLeft: 'Bottom left', bottomRight: 'Bottom right' };
const CORNER_ICONS = { topLeft: 'appearanceCornerTopLeft', topRight: 'appearanceCornerTopRight', bottomLeft: 'appearanceCornerBottomLeft', bottomRight: 'appearanceCornerBottomRight' };
const ACTIVE_ROUTES = new Set(['node', 'mixed', 'mixed-text']);
const EMPTY = freeze({
  visible: false, title: 'Appearance', multi: false, mixedText: false, fields: [],
  individualCorners: { supported: false, open: false, enabled: false }, smoothing: null,
  visibility: null, blend: null, applyVariableMode: false, applyVariableProperty: false,
  variableActionsEnabled: false, modeRows: [],
});
const active = input => input?.active === true && ACTIVE_ROUTES.has(input.route || 'node')
  && !!input.node && typeof input.node === 'object';

/** Native source projection only; no source records or collection trees escape.
 * variableBindingRevision must be the authoritative documentContentRevision,
 * including variable/descendant changes, never a React/UI publication counter.
 * Native route eligibility is explicit: point radius is owned by Position.
 */
export function createInspectorAppearancePresentation(deps) {
  let boundRevision;
  let boundCache = new WeakMap();
  const fmt = value => String(deps.formatMetric(value));
  const displayName = variable => String(deps.variableDisplayName(variable));

  function aliasId(value) {
    if (typeof value === 'string') return value.trim();
    if (!value || typeof value !== 'object') return '';
    const direct = String(value.aliasId || value.variableId || value.variableAliasId || value.boundVariableId
      || (upper(value.type).includes('ALIAS') ? value.id : '') || '').trim();
    return direct || aliasId(value.value);
  }

  function boundVariableIds(node, includeDescendants = true) {
    const cacheable = includeDescendants && typeof deps.variableBindingRevision === 'function';
    if (cacheable) {
      const revision = deps.variableBindingRevision();
      if (revision !== boundRevision) { boundRevision = revision; boundCache = new WeakMap(); }
      const cached = boundCache.get(node);
      if (cached) return cached;
    }
    const ids = [], included = new Set(), visited = new WeakSet(), queue = [];
    const include = carrier => {
      if (Array.isArray(carrier)) { carrier.forEach(include); return; }
      const id = aliasId(carrier);
      if (id && !included.has(id)) { included.add(id); ids.push(id); }
    };
    const paint = value => {
      include(paintColorVariableId(value));
      for (const stop of [...(Array.isArray(value?.gradientStops) ? value.gradientStops : []),
        ...(Array.isArray(value?.stops) ? value.stops : [])]) include(paintColorVariableId(stop));
    };
    const enqueue = candidate => {
      if (!candidate || typeof candidate !== 'object' || visited.has(candidate)) return;
      visited.add(candidate); queue.push(candidate);
    };
    enqueue(node);
    for (let index = 0; index < queue.length; index++) {
      const candidate = queue[index];
      for (const binding of Array.isArray(candidate.variableBindings) ? candidate.variableBindings : []) include(binding?.value || binding);
      for (const field of ['textVariableId', 'stringVariableId', 'boundTextVariableId', 'fontStyleVariableId', 'boundFontStyleVariableId']) include(candidate[field]);
      for (const name of ['boundVariables', 'variableConsumptionMap']) Object.values(candidate[name] || {}).forEach(include);
      for (const name of ['fills', 'strokes', 'backgrounds', 'backgroundPaints', 'effects']) {
        (Array.isArray(candidate[name]) ? candidate[name] : []).forEach(paint);
      }
      for (const guide of Array.isArray(candidate.layoutGrids) ? candidate.layoutGrids : []) {
        paint(guide);
        for (const field of Object.keys(LAYOUT_GUIDE_NUMBER_FIELDS)) include(layoutGuideNumberVariableId(guide, field));
      }
      if (includeDescendants && candidate.id) {
        for (const child of deps.childrenById.get(candidate.id) || []) enqueue(typeof child === 'string' ? deps.nodeById.get(child) : child);
        if (candidate.symbolId) enqueue(deps.nodeById.get(String(candidate.symbolId)));
      }
    }
    if (cacheable) boundCache.set(node, Object.freeze(ids));
    return ids;
  }

  function aliasChildren(variable) {
    const values = [];
    for (const source of [variable?.values, variable?.valuesByMode]) {
      if (Array.isArray(source)) values.push(...source);
      else if (source && typeof source === 'object') values.push(...Object.values(source));
    }
    values.push(variable?.value, variable?.defaultValue);
    return values.map(aliasId).filter(Boolean);
  }

  function consumedCollections(node, { includeDescendants = true, includeUnavailable = false, boundIds } = {}) {
    const ids = [], included = new Set(), visited = new Set();
    // Traversal never mutates the cached direct-consumption sequence.
    const queue = [...(boundIds || boundVariableIds(node, includeDescendants))];
    for (let index = 0; index < queue.length; index++) {
      const id = String(queue[index] || '');
      if (!id || visited.has(id)) continue;
      visited.add(id);
      const variable = deps.variableById.get(id), collectionId = String(variable?.collectionId || '');
      if (collectionId && !included.has(collectionId) && deps.variableCollectionById.get(collectionId)) {
        included.add(collectionId); ids.push(collectionId);
      }
      for (const alias of aliasChildren(variable)) if (!visited.has(alias)) queue.push(alias);
    }
    for (const entry of Array.isArray(node.variableModeBySet) ? node.variableModeBySet : []) {
      const id = String(entry?.setId || ''), collection = deps.variableCollectionById.get(id);
      if (id && !included.has(id) && collection?.modes?.some(mode => String(mode?.id || '') === String(entry?.modeId || ''))) {
        included.add(id); ids.push(id);
      }
    }
    return ids.map(id => deps.variableCollectionById.get(id))
      .filter(collection => collection && (includeUnavailable || collection.isSoftDeleted !== true))
      .map((collection, index) => ({ collection, index }))
      .sort((a, b) => Number(!/^Mapped\b/i.test(a.collection.name || '')) - Number(!/^Mapped\b/i.test(b.collection.name || ''))
        || String(a.collection.name || '').localeCompare(String(b.collection.name || '')) || a.index - b.index)
      .map(entry => entry.collection);
  }

  function binding(node, property, editable) {
    const info = appearanceVariableBindingForProperty(node, property);
    if (!info?.aliasId) return null;
    const variable = deps.variableById.get(String(info.aliasId));
    const name = variable ? displayName(variable) : String(info.aliasId);
    return { id: String(info.aliasId), name, leaf: name.split('/').filter(Boolean).pop() || name,
      fields: info.fields.map(String), detachable: editable };
  }

  function blend(node, editable) {
    const mixed = node.__mixedSelectionValues?.blendMode;
    const value = mixed?.kind === 'shared' ? upper(mixed.value) : mixed?.kind === 'mixed' ? 'MIXED'
      : upper(node.blendMode) || (upper(node.type || node.kind) === 'FRAME'
        || (node.id && (deps.childrenById.get(node.id) || []).length) ? 'PASS_THROUGH' : 'NORMAL');
    const option = APPEARANCE_BLEND_MODE_GROUPS.flat().find(entry => entry.value === value);
    const label = option?.label || value.toLowerCase().replace(/(^|_)([a-z])/g, (_match, prefix, letter) => `${prefix ? ' ' : ''}${letter.toUpperCase()}`);
    const applied = node.blendModeApplied === true || !['NORMAL', 'PASS_THROUGH'].includes(value);
    return { value, label, mixed: mixed?.kind === 'mixed', applied, header: applied ? 'remove' : 'apply', row: applied, enabled: editable };
  }

  function variableModeAvailable(node) {
    if (Array.isArray(node.variableModeBySet) && node.variableModeBySet.length) return true;
    const ids = boundVariableIds(node);
    return ids.length > 0 && (consumedCollections(node, { boundIds: ids }).some(collection => (collection.modes || []).length > 1)
      || ids.some(id => !deps.variableById.has(id)));
  }

  function modeRows(node, editable) {
    const explicit = new Map((Array.isArray(node.variableModeBySet) ? node.variableModeBySet : [])
      .map(entry => [String(entry?.setId || ''), String(entry?.modeId || '')]));
    const activeModes = deps.activeVariableModesForNode(node), inheritedModes = deps.inheritedVariableModesForNode(node);
    return consumedCollections(node, { includeDescendants: false, includeUnavailable: true }).flatMap(collection => {
      const id = String(collection.id || ''), modes = Array.isArray(collection.modes) ? collection.modes : [];
      const defaultMode = modes.find(mode => String(mode?.id || '') === String(collection.defaultModeId || '')) || modes[0];
      const explicitId = modes.some(mode => String(mode?.id || '') === explicit.get(id)) ? explicit.get(id) : '';
      const modeId = String(activeModes?.get(id) || explicitId || defaultMode?.id || '');
      const inheritedId = String(inheritedModes?.get(id) || defaultMode?.id || '');
      const mode = modes.find(candidate => String(candidate?.id || '') === modeId) || defaultMode;
      const inherited = modes.find(candidate => String(candidate?.id || '') === inheritedId) || defaultMode;
      if (!id || !mode || (!explicitId && String(inherited?.id || '') === String(defaultMode?.id || ''))) return [];
      return [{ collectionId: id, collectionName: String(collection.name || ''), modeId, inheritedModeId: inheritedId,
        label: explicitId ? String(mode.name || '') : `Auto (${inherited?.name || 'Default'})`,
        explicit: !!explicitId, removable: !!explicitId && editable, enabled: editable }];
    });
  }

  function field(node, target, label, icon, options, editable) {
    const bound = ['count', 'starRatio'].includes(target) ? null : binding(node, target, editable);
    const allowed = editable && options.disabled !== true && !bound;
    const scrubbable = allowed && options.scrubbable !== false;
    return { target, label, icon, row: options.row || 'main', value: finite(options.value) ? options.value : null,
      display: String(options.display), editorValue: String(options.editorValue), placeholder: options.placeholder || '',
      mixed: options.mixed === true, editable: allowed, scrubbable,
      scrubValue: scrubbable ? (options.delta ? 0 : finite(options.value) ? options.value : 0) : null,
      scrubKind: scrubbable ? (options.delta ? 'delta' : 'value') : null,
      manualEditOnValue: options.manualEditOnValue === true,
      min: 0, max: options.max ?? null, step: options.step ?? null, binding: bound };
  }

  function cornerValue(node, radii, property) {
    const mixed = node.__mixedSelectionValues?.[property];
    if (mixed?.kind === 'mixed') return { value: null, display: 'Mixed', editorValue: 'Mixed', mixed: true };
    if (mixed?.kind === 'shared') return { value: mixed.value, display: fmt(mixed.value), editorValue: mixed.value, mixed: false };
    if (property !== 'cornerRadius') return { value: radii[property], display: fmt(radii[property]), editorValue: radii[property], mixed: false };
    const values = [radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft];
    const unequal = values.some(value => Math.abs(value - values[0]) >= 0.001);
    return { value: unequal ? null : values[0], display: unequal ? 'Mixed' : fmt(values[0]),
      editorValue: unequal ? 'Mixed' : values[0], mixed: unequal };
  }

  function countValue(node) {
    // Match the native capability gate before using shared shape-kind helpers:
    // a stale shapeType under a non-countable type does not invent Count.
    const type = upper(node.type || node.shapeType), tool = upper(node.nativeToolKind);
    if (!['REGULAR_POLYGON', 'POLYGON', 'STAR'].includes(type) && !['POLYGON', 'STAR'].includes(tool)) return null;
    for (const value of [node.appearanceCount, node.count, node.pointCount, node.starPointCount, node.polygonSides, node.sides]) {
      const number = Number(value);
      if (Number.isFinite(number)) return Math.max(0, Math.round(number));
    }
    return null;
  }

  function read(input, ui = {}) {
    if (!active(input)) return EMPTY;
    const node = input.node, editable = input.editable !== false;
    const multi = node.__mixedSelection === true, mixedText = node.__mixedTextSelection === true;
    const type = upper(node.type || node.shapeType), unsupported = ['TEXT', 'ELLIPSE', 'LINE', 'ARROW'].includes(type);
    const disabledRadius = unsupported && (!multi || mixedText);
    const supportsCorners = !mixedText && (multi || !unsupported);
    const open = supportsCorners && ui.individualCornersOpen === true;
    const radii = decodedCornerRadiiValues(node), radius = cornerValue(node, radii, 'cornerRadius');
    const opacity = node.__mixedSelectionValues?.opacity;
    const opacityMixed = opacity?.kind === 'mixed', opacityValue = opacity?.kind === 'shared' ? opacity.value : node.opacity ?? 1;
    const opacityPercent = opacityMixed ? null : Math.round(opacityValue * 100);
    const fields = [
      field(node, 'opacity', 'Opacity', 'appearanceOpacity', { value: opacityPercent,
        display: opacityMixed ? 'Mixed' : String(deps.formatPercent(opacityValue)), editorValue: opacityMixed ? '' : `${opacityPercent}%`,
        placeholder: opacityMixed ? 'Mixed' : '', mixed: opacityMixed, max: 100, step: 1, scrubbable: !multi }, editable),
      field(node, 'cornerRadius', 'Corner radius', 'appearanceCornerRadius', { ...radius,
        disabled: disabledRadius, scrubbable: !multi && !disabledRadius, delta: radius.mixed }, editable),
    ];
    if (open) {
      for (const corner of CORNERS) fields.push(field(node, corner, `${CORNER_LABELS[corner]} corner radius`, CORNER_ICONS[corner],
        { ...cornerValue(node, radii, corner), row: 'corners', manualEditOnValue: true }, editable));
    } else {
      const count = countValue(node);
      if (count !== null) {
        const kind = nativeCountableShapeKind(node);
        fields.push(field(node, 'count', 'Count', kind === 'star' ? 'appearanceStarCount' : 'appearanceCount',
          { value: count, display: fmt(count), editorValue: count, row: 'count', step: 1 }, editable));
        if (kind === 'star') {
          const percent = nativeStarRatioValue(node) * 100;
          fields.push(field(node, 'starRatio', 'Ratio', 'appearanceStarRatio',
            { value: percent, display: `${fmt(percent)}%`, editorValue: `${fmt(percent)}%`, row: 'count', max: 100, step: 0.1 }, editable));
        }
      }
    }
    const smoothingValue = Number(node.cornerSmoothing ?? 0);
    const smoothing = Number.isFinite(smoothingValue) ? Math.max(0, Math.min(100, smoothingValue <= 1 ? smoothingValue * 100 : smoothingValue)) : 0;
    const visibility = node.__mixedSelectionValues?.visible, visibilityMixed = visibility?.kind === 'mixed';
    const visible = visibility?.kind === 'shared' ? visibility.value !== false : node.visible !== false;
    const visibilityBinding = binding(node, 'visibility', editable);
    const visibilityAction = visibilityMixed ? 'Toggle visibility for selected layers' : visible ? 'Hide' : 'Show';
    const modesAvailable = variableModeAvailable(node);
    return freeze({ visible: true, title: 'Appearance', multi, mixedText, fields,
      individualCorners: { supported: supportsCorners, open, enabled: supportsCorners && editable && !disabledRadius },
      smoothing: open ? { percent: smoothing, display: `${fmt(smoothing)}%`, enabled: editable } : null,
      visibility: { visible, mixed: visibilityMixed, checked: visibilityMixed ? 'mixed' : !visible,
        label: visibilityBinding ? `${visible ? 'Hide' : 'Show'} · Bound to ${visibilityBinding.name}` : visibilityAction,
        title: visibilityBinding ? `${visibilityBinding.name} · Right-click to change variable` : visibilityAction,
        enabled: input.visibilityEditable ?? editable,
        variablePicker: editable && !!(input.visibilityVariableAvailable ?? !node.sourceLocalObjectId), binding: visibilityBinding },
      blend: blend(node, editable), applyVariableMode: modesAvailable,
      applyVariableProperty: !modesAvailable && (!multi || mixedText) && (type === 'TEXT' || deps.selectionHasVariantOwner(node) === true),
      variableActionsEnabled: editable, modeRows: modeRows(node, editable),
    });
  }

  function mainCollections(node, editable) {
    const applied = new Set((Array.isArray(node.variableModeBySet) ? node.variableModeBySet : []).map(entry => String(entry?.setId || '')).filter(Boolean));
    return consumedCollections(node).filter(collection => (collection.modes || []).length > 1)
      .map(collection => ({ id: String(collection.id || ''), name: String(collection.name || 'Variables'),
        applied: applied.has(String(collection.id || '')), disabled: !editable }));
  }

  function menu(input, descriptor) {
    // No variable catalog, generation lookup or traversal on inactive routes.
    if (!active(input) || !descriptor) return null;
    const node = input.node, editable = input.editable !== false;
    if (descriptor.kind === 'blend') {
      const value = blend(node, editable);
      if (!['header', 'row'].includes(descriptor.source) || (descriptor.source === 'row') !== value.applied) return null;
      return freeze({ kind: 'blend', source: descriptor.source, role: descriptor.source === 'header' ? 'menu' : 'listbox',
        label: descriptor.source === 'header' ? 'Apply blend mode' : 'Blend mode',
        groups: APPEARANCE_BLEND_MODE_GROUPS.map(group => group.map(option => ({ value: option.value, label: option.label,
          selected: value.value === option.value, disabled: !editable }))) });
    }
    if (descriptor.kind === 'variable-mode-main') {
      if (!variableModeAvailable(node)) return null;
      return freeze({ kind: 'variable-mode-main', role: 'menu', heading: 'Created in this file', collections: mainCollections(node, editable) });
    }
    if (descriptor.kind !== 'variable-mode' || !['main', 'row'].includes(descriptor.source)) return null;
    const id = String(descriptor.collectionId || '');
    const reachable = descriptor.source === 'main' ? mainCollections(node, editable).some(collection => collection.id === id)
      : modeRows(node, editable).some(row => row.collectionId === id);
    if (!reachable) return null;
    const collection = deps.variableCollectionById.get(id);
    if (!collection) return null;
    const modes = Array.isArray(collection.modes) ? collection.modes : [];
    const explicit = (Array.isArray(node.variableModeBySet) ? node.variableModeBySet : []).find(entry => String(entry?.setId || '') === id);
    const explicitId = String(explicit?.modeId || '');
    const defaultMode = modes.find(mode => String(mode?.id || '') === String(collection.defaultModeId || '')) || modes[0];
    const inheritedId = String(deps.inheritedVariableModesForNode(node)?.get(id) || defaultMode?.id || '');
    const inherited = modes.find(mode => String(mode?.id || '') === inheritedId) || defaultMode;
    return freeze({ kind: 'variable-mode', collectionId: id, source: descriptor.source,
      role: descriptor.source === 'main' ? 'menu' : 'listbox',
      label: descriptor.source === 'main' ? String(collection.name || 'Variable set') : `${collection.name || 'Variable set'} modes`,
      activeIndex: Math.max(0, modes.findIndex(mode => String(mode.id) === (explicitId || inheritedId))),
      auto: { value: 'INHERIT', label: `Auto (${inherited?.name || 'Default'})`, selected: !explicitId, disabled: !editable },
      modes: modes.map(mode => ({ value: String(mode.id || ''), label: String(mode.name || ''), selected: String(mode.id) === explicitId, disabled: !editable })),
    });
  }

  return Object.freeze({ read, menu });
}
