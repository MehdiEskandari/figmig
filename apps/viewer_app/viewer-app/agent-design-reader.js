import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';

// Only project known scalar fields. Never spread a document record into a
// response: decoded records can carry binary media, vector paths and scripts.
const MAX_SCAN = 4096;
const MAX_OFFSET = 1_000_000;
const MAX_DEFINITIONS = 48;
const styleFields = ['fillStyleRef', 'strokeStyleRef', 'effectStyleRef', 'textStyleRef', 'gridStyleRef'];
const spacingFields = ['itemSpacing', 'counterAxisSpacing', 'paddingLeft', 'paddingTop', 'paddingRight', 'paddingBottom'];
const typographyFields = [
  'fontFamily', 'fontStyle', 'fontWeight', 'fontSize', 'lineHeight', 'lineHeightUnit', 'letterSpacing',
  'letterSpacingUnit', 'textAlignHorizontal', 'textAlignVertical', 'textAutoResize', 'textDecoration',
  'textCase', 'paragraphSpacing', 'paragraphIndent', 'maxLines', 'textTruncation',
];

function text(value, max = 160) {
  if (typeof value !== 'string') return '';
  const token = value.slice(0, max);
  if (/(?:\b(?:data:|blob:|javascript:|file:|https?:\/\/)|<\s*(?:script|svg|iframe)\b)/i.test(token)) return '';
  return token.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
}

function idOf(value) {
  return typeof value === 'string' && value.length <= 300 && text(value, 300) === value ? value : '';
}

function scalar(value) {
  if (typeof value === 'boolean' || Number.isFinite(value)) return value;
  if (typeof value === 'string') return text(value, 240);
}

function pick(record, keys) {
  const values = {};
  for (const key of keys) {
    const value = scalar(record?.[key]);
    if (value !== undefined && value !== '') values[key] = value;
  }
  return values;
}

function prefix(list, count = 6) {
  return Array.isArray(list) ? list.slice(0, count) : [];
}

function aliasId(value, depth = 0) {
  if (!value || depth > 4) return '';
  if (typeof value === 'string') return depth === 0 ? idOf(value) : '';
  return idOf(value.aliasId || value.variableId || value.variableAliasId || value.componentPropertyVariableId
    || (/^(VARIABLE_)?ALIAS$/i.test(text(value.type)) ? value.id : ''))
    || aliasId(value.fontStyleValue ?? value.fontStyle ?? value.value, depth + 1);
}

function paintAlias(paint) {
  const binding = prefix(paint?.variableBindings, 16).find(entry => /^(?:PAINT_|FILL_)?COLOR$/i.test(text(entry?.field)));
  return aliasId(paint?.colorVariableId || paint?.variableAliasId || paint?.boundVariableId
    || paint?.boundVariables?.color || paint?.variableBindings?.color || binding?.value || paint?.colorVar || paint?.variableId);
}

function color(value) {
  if (typeof value === 'string') return text(value, 96) || undefined;
  if ([value?.r, value?.g, value?.b].every(Number.isFinite)) return pick(value, ['r', 'g', 'b', 'a']);
}

function literal(value, depth = 0) {
  if (value == null || depth > 4) return undefined;
  if (typeof value !== 'object') return scalar(value);
  const rgba = color(value.color ?? value.colorValue ?? value);
  if (rgba != null) return rgba;
  for (const key of ['numberValue', 'boolValue', 'stringValue', 'textValue', 'text', 'symbolId', 'fontStyle', 'fontStyleValue', 'value']) {
    if (value[key] != null) return literal(value[key], depth + 1);
  }
}

function paint(value) {
  const result = pick(value, ['type', 'opacity', 'visible', 'blendMode', 'scaleMode', 'rotation', 'scalingFactor']);
  result.color = color(value?.color);
  const ref = value?.imageRef || value?.imageHash || value?.videoRef;
  if (typeof ref === 'string' && /^[a-zA-Z0-9._-]{1,160}$/.test(ref)) result.assetId = ref;
  if (value?.gradientStops?.length) result.gradientStops = prefix(value.gradientStops, 8).map(stop => ({
    position: scalar(stop?.position), color: color(stop?.color), variableId: paintAlias(stop) || undefined,
  }));
  if (value?.gradientHandlePositions?.length) result.gradientHandlePositions =
    prefix(value.gradientHandlePositions, 3).map(point => pick(point, ['x', 'y']));
  return result;
}

function appearance(node) {
  const properties = pick(node, ['blendMode', 'cornerRadius', 'cornerSmoothing', 'clipsContent', 'strokeWidth',
    'strokeWeight', 'strokeAlign', 'strokeCap', 'strokeJoin', 'strokeStyleMode', 'strokeTopWeight',
    'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight', 'isMask', 'maskType']);
  if (node.cornerRadii) properties.cornerRadii = Array.isArray(node.cornerRadii)
    ? prefix(node.cornerRadii, 4).map(scalar) : pick(node.cornerRadii, ['topLeft', 'topRight', 'bottomRight', 'bottomLeft']);
  if (node.dashPattern?.length) properties.dashPattern = prefix(node.dashPattern, 12).map(scalar);
  for (const key of ['fills', 'strokes']) {
    const paints = prefix(node[key]);
    if (paints.length) properties[key] = paints.map(paint);
  }
  if (!properties.fills && typeof node.fill === 'string') properties.fills = [{ type: 'SOLID', color: color(node.fill) }];
  if (node.effects?.length) properties.effects = prefix(node.effects).map(effect => ({
    ...pick(effect, ['type', 'visible', 'radius', 'spread', 'blendMode', 'opacity']),
    color: color(effect?.color), offsetX: scalar(effect?.offset?.x ?? effect?.offsetX),
    offsetY: scalar(effect?.offset?.y ?? effect?.offsetY),
  }));
  return properties;
}

function layout(node) {
  const values = pick(node, ['layoutMode', 'layoutWrap', 'layoutAlign', 'layoutGrow', 'layoutPositioning',
    'layoutSizingHorizontal', 'layoutSizingVertical', 'primaryAxisSizingMode', 'counterAxisSizingMode',
    'primaryAxisAlignItems', 'counterAxisAlignItems', 'counterAxisAlignContent', 'minWidth', 'maxWidth',
    'minHeight', 'maxHeight', 'horizontalConstraint', 'verticalConstraint', 'strokesIncludedInLayout', ...spacingFields]);
  values.layoutMode ??= scalar(node.stackMode);
  values.itemSpacing ??= scalar(node.primaryAxisSpacing);
  values.paddingLeft ??= scalar(node.stackHorizontalPadding);
  values.paddingRight ??= scalar(node.stackHorizontalPadding);
  values.paddingTop ??= scalar(node.stackVerticalPadding);
  values.paddingBottom ??= scalar(node.stackVerticalPadding);
  if (node.constraints) values.constraints = pick(node.constraints, ['horizontal', 'vertical']);
  return values;
}

function detail(node, env) {
  const result = { ...appearance(node), layout: layout(node) };
  if (node.type === 'TEXT' || node.kind === 'TEXT') {
    const content = env.textContentForNode?.(node) ?? node.text ?? node.characters;
    result.text = text(content, 2000);
    if (typeof content === 'string' && content.length > result.text.length) result.textTruncated = true;
    result.typography = pick(node, typographyFields);
    if (node.textStyleRuns?.length) result.textStyleRuns = prefix(node.textStyleRuns, 8).map(run =>
      pick(run, ['start', 'end', 'length', ...typographyFields]));
  }
  if (node.type === 'INSTANCE' || node.type === 'SYMBOL' || node.componentPropDefs?.length || node.componentId) {
    result.component = pick(node, ['symbolId', 'componentId', 'componentSetId', 'variantName', 'isComponentSet']);
    result.component.definitions = prefix(node.componentPropDefs, 12).map(def => ({
      ...pick(def, ['id', 'type', 'name']), defaultValue: literal(def?.defaultValue),
    }));
    result.component.assignments = prefix(node.componentPropAssignments, 12).map(assignment => ({
      ...pick(assignment, ['defId', 'id', 'propId', 'name']), value: literal(assignment?.value),
    }));
  }
  if (node.exportSettings?.length) result.exportSettings = prefix(node.exportSettings).map(setting => ({
    ...pick(setting, ['format', 'suffix', 'constraintMode', 'constraintValue', 'scale', 'includeBoundingBox', 'useAbsoluteBounds']),
    constraint: pick(setting?.constraint ?? setting?.rawConstraint, ['type', 'value']),
  }));
  if (node.type === 'VECTOR' || node.vectorPaths?.length) result.exportHint = 'SVG';
  return result;
}

function bindings(node) {
  const refs = new Map();
  function add(field, id) { if (field && id && refs.size < 24) refs.set(field, id); }
  for (const item of prefix(node.variableBindings, 24)) {
    if (typeof item?.value === 'object') add(text(item.field, 80), aliasId(item.value));
  }
  for (const field of [...spacingFields, ...typographyFields, 'cornerRadius', 'opacity', 'width', 'height', 'characters']) {
    add(field, aliasId(node.boundVariables?.[field]));
  }
  add('TEXT_DATA', idOf(node.textVariableId || node.stringVariableId || node.boundTextVariableId));
  add('FONT_STYLE', idOf(node.fontStyleVariableId || node.boundFontStyleVariableId));
  for (const key of ['fills', 'strokes', 'effects']) {
    prefix(node[key]).forEach((item, index) => {
      add(`${key}[${index}].color`, paintAlias(item));
      prefix(item?.gradientStops, 8).forEach((stop, i) => add(`${key}[${index}].gradientStops[${i}].color`, paintAlias(stop)));
    });
  }
  prefix(node.componentPropAssignments, 12).forEach((item, i) => {
    if (typeof item?.value === 'object') add(`componentPropAssignments[${i}]`, aliasId(item.value));
  });
  return refs;
}

// Only follow references from in-scope records. The library indexes may
// contain thousands of private definitions unrelated to the requested page.
function definitions(env) {
  const variables = new Map(), styles = new Map();
  let clipped = false;
  function variable(ref) {
    if (variables.has(ref)) return variables.get(ref);
    if (variables.size >= MAX_DEFINITIONS) { clipped = true; return; }
    const source = env.variableById?.get(ref);
    if (!source) return;
    const collectionId = idOf(source.collectionId || source.variableCollectionId);
    const collection = env.variableCollectionById?.get(collectionId);
    const modes = prefix(collection?.modes, 16);
    if (source.values?.length > 16 || collection?.modes?.length > 16) clipped = true;
    const values = [];
    function append(modeId, raw) {
      const mode = modes.find(item => (item?.id ?? item?.modeId) === modeId);
      const alias = typeof raw === 'object' && aliasId(raw);
      values.push({ modeId, name: text(mode?.name), ...(alias ? { aliasId: alias } : { value: literal(raw) }) });
    }
    for (const entry of prefix(source.values, 16)) append(idOf(entry?.modeId), entry?.value);
    if (!values.length && source.valuesByMode) {
      let checked = 0;
      for (const id in source.valuesByMode) {
        if (++checked > 16) { clipped = true; break; }
        if (idOf(id) && Object.hasOwn(source.valuesByMode, id)) append(id, source.valuesByMode[id]);
      }
    }
    const item = { ref, id: idOf(source.id) || ref, name: text(source.name), type: text(source.resolvedType ?? source.type),
      collectionId, collectionName: text(collection?.name), defaultModeId: idOf(collection?.defaultModeId
        ?? modes[0]?.id ?? modes[0]?.modeId ?? values[0]?.modeId), values };
    variables.set(ref, item);
    return item;
  }
  function resolve(ref, modes, seen = new Set()) {
    if (!ref || seen.has(ref) || seen.size >= 12) return;
    const record = variable(ref);
    if (!record) return;
    const modeId = modes.get(record.collectionId) || record.defaultModeId;
    const entry = record.values.find(item => item.modeId === modeId) || record.values[0];
    if (!entry) return;
    seen.add(ref);
    const value = entry.aliasId ? resolve(entry.aliasId, modes, seen)?.value : entry.value;
    return { modeId: entry.modeId, value };
  }
  function inspect(node) {
    const result = {};
    let modes;
    const bind = record => {
      const refs = bindings(record);
      if (!refs.size) return [];
      modes ??= env.activeVariableModesForNode?.(node) ?? resolveActiveVariableModes(node, {
        nodeById: env.nodeById, pageById: new Map([[env.page.id, env.page]]),
      });
      return [...refs].map(([field, variableId]) => ({ field, variableId, ...resolve(variableId, modes) }));
    };
    const uses = bind(node);
    for (const field of styleFields) {
      const source = node[field];
      const ref = idOf(source?.assetId || source?.nodeId || source);
      if (!ref) continue;
      (result.styleRefs ??= {})[field] = ref;
      const style = env.styleNodeByRef?.get(ref);
      if (!style) continue;
      // The same style can resolve to different values on different layers.
      // Only the declaration belongs to the shared definition.
      const local = bind(style);
      for (const binding of local) {
        if (uses.length >= 24) { clipped = true; break; }
        uses.push({ ...binding, field: field + '.' + binding.field, styleRef: ref });
      }
      if (styles.has(ref)) continue;
      if (styles.size >= MAX_DEFINITIONS) { clipped = true; continue; }
      styles.set(ref, { ref, ...pick(style, ['id', 'name', 'styleType']), ...appearance(style),
        typography: pick(style, typographyFields), bindings: local.map(({ field, variableId }) => ({ field, variableId })) });
    }
    if (uses.length) result.bindings = uses;
    return result;
  }
  return { inspect, variables, styles, get clipped() { return clipped; } };
}

function inference() {
  const groups = { colors: new Map(), fonts: new Map(), spacing: new Map(), radii: new Map() };
  const count = (group, value) => {
    if (value !== '' && (typeof value === 'string' || (Number.isFinite(value) && value > 0))) {
      group.set(value, (group.get(value) || 0) + 1);
    }
  };
  return {
    add(node, refs) {
      // Literal observations are suggestions, never fabricated definitions.
      const fields = new Set((refs.bindings || []).map(b => b.field.replaceAll('_', '').toLowerCase()));
      for (const key of ['fills', 'strokes']) {
        if (refs.styleRefs?.[key === 'fills' ? 'fillStyleRef' : 'strokeStyleRef']) continue;
        for (const record of prefix(node[key])) {
          if (record?.visible !== false && !paintAlias(record)) count(groups.colors, color(record?.color));
        }
      }
      if (!fields.has('fontfamily') && !refs.styleRefs?.textStyleRef) count(groups.fonts, text(node.fontFamily));
      const box = layout(node);
      for (const key of spacingFields) if (!fields.has(key.toLowerCase())) count(groups.spacing, box[key]);
      if (!fields.has('cornerradius')) count(groups.radii, node.cornerRadius);
    },
    summary() {
      return Object.fromEntries(Object.entries(groups).map(([key, counts]) => [key, [...counts]
        .sort((a, b) => b[1] - a[1]).slice(0, 12).map(([value, count]) => ({ value, count }))]));
    },
  };
}

function integer(value, fallback, min, max) {
  return Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/**
 * Read only the active page or an explicit subtree. Offsets count examined
 * records, including nonmatches, so even an empty search batch can advance.
 * The page index allows deep search without building a flattened hierarchy.
 */
export function readAgentDesign(env, options = {}) {
  const { page, nodeById, childrenById } = env;
  if (!idOf(page?.id)) throw new Error('No active design page.');
  const mode = options.mode ?? 'metadata';
  if (!['metadata', 'context', 'variables', 'search'].includes(mode)) throw new Error('Unknown design read mode.');
  const limit = integer(options.limit, mode === 'context' ? 24 : 80, 1, 100);
  const maxDepth = integer(options.depth, mode === 'metadata' ? 2 : mode === 'context' ? 4 : 32, 0, 32);
  const offset = integer(options.offset, 0, 0, MAX_OFFSET);
  const query = typeof options.query === 'string' ? options.query.slice(0, 300).trim().toLowerCase() : '';
  const type = typeof options.type === 'string' ? options.type.slice(0, 80).trim().toUpperCase() : '';
  const rootId = options.nodeId || page.id;
  const scoped = rootId !== page.id;
  const read = id => {
    if (!idOf(id)) return null;
    const node = nodeById.get(id);
    return node?.id === id && node.pageId === page.id && !node.styleType ? node : null;
  };
  if (scoped && !read(rootId)) throw new Error('Layer not found on the active page.');
  const children = id => {
    const ids = childrenById?.get(id);
    if (Array.isArray(ids) && ids.length) return ids;
    return id === page.id && Array.isArray(page.topLevelIds) ? page.topLevelIds : [];
  };
  const pageIndex = env.pageNodeIds?.get(page.id);
  const indexed = !scoped && maxDepth > 0 && Array.isArray(pageIndex) && pageIndex.length > 0
    && (mode === 'search' || mode === 'variables' || pageIndex.length > MAX_SCAN);
  const roots = scoped ? [rootId] : indexed ? pageIndex : children(page.id);
  const result = {
    page: { id: page.id, name: text(page.name) }, mode, rootId,
    selectedId: (!scoped || env.selectedId === rootId) && read(env.selectedId) ? env.selectedId : null,
    nodes: [], variables: [], styles: [], scanned: 0, truncated: false, nextOffset: null,
  };
  const refs = definitions(env), inferred = inference();
  const detailed = mode === 'context' || mode === 'variables';
  const direct = indexed || maxDepth === 0;
  let cursor = direct ? offset : 0;
  const stack = [{ ids: roots, index: cursor, depth: 0 }];
  const seen = new Set();
  let replayed = 0;
  let budget = 56_000;
  while (stack.length) {
    const frame = stack.at(-1);
    if (frame.index >= frame.ids.length) { stack.pop(); continue; }
    if (result.nodes.length >= limit || result.scanned >= MAX_SCAN || cursor > MAX_OFFSET) {
      result.truncated = true;
      if (cursor <= MAX_OFFSET) result.nextOffset = cursor;
      break;
    }
    // At the last requested level each sibling consumes exactly one slot.
    // Bound replay when a deep subtree does not have a precomputed index.
    if (cursor < offset && frame.depth === maxDepth) {
      const skip = Math.min(offset - cursor, frame.ids.length - frame.index);
      frame.index += skip;
      cursor += skip;
      continue;
    }
    if (cursor < offset && ++replayed > MAX_SCAN * 2) {
      result.truncated = true;
      result.truncationReason = 'Narrow the subtree with nodeId or depth.';
      break;
    }
    const position = cursor++;
    const id = frame.ids[frame.index++];
    if (position >= offset) result.scanned++;
    if (seen.has(id)) continue;
    const node = read(id);
    if (!node || (frame.parentId && node.parentId && node.parentId !== frame.parentId)) continue;
    seen.add(id);
    let depth = frame.depth;
    const ids = children(id);
    if (!indexed && depth < maxDepth && ids.length) stack.push({ ids, index: 0, depth: depth + 1, parentId: id });
    if (position < offset) continue;
    const kind = text(node.type || node.kind || 'LAYER', 80);
    if (type && kind.toUpperCase() !== type) continue;
    if (query && !text(node.name, 500).toLowerCase().includes(query)) continue;
    if (indexed) {
      let parent = node.parentId;
      while (parent && parent !== page.id && depth <= maxDepth) {
        const owner = read(parent);
        if (!owner) { depth = maxDepth + 1; break; }
        parent = owner.parentId;
        depth++;
      }
      if (depth > maxDepth) continue;
    }
    const properties = detailed ? refs.inspect(node) : {};
    const metadata = {
      id, parentId: idOf(node.parentId) || page.id, name: text(node.name, 300), type: kind,
      depth, childCount: ids.length, visible: node.visible !== false, locked: node.locked === true,
      ...pick(node, ['x', 'y', 'width', 'height', 'rotation', 'opacity']),
    };
    const item = { ...metadata, ...(mode === 'context' ? detail(node, env) : {}), ...properties };
    // Measure the bounded projection only. Never stringify a source record.
    const size = JSON.stringify(item).length;
    if (size > budget && result.nodes.length) {
      result.truncated = true;
      result.nextOffset = position;
      break;
    }
    budget -= size;
    result.nodes.push(budget < 0 ? { ...metadata, detailsTruncated: true } : item);
    if (detailed) inferred.add(node, properties);
  }
  if (detailed) {
    result.inferred = inferred.summary();
    let remaining = 24_000;
    for (const [source, target] of [[refs.variables, result.variables], [refs.styles, result.styles]]) {
      for (const item of source.values()) {
        const size = JSON.stringify(item).length;
        if (size > remaining) { result.definitionsTruncated = true; break; }
        remaining -= size;
        target.push(item);
      }
    }
    if (refs.clipped) result.definitionsTruncated = true;
  }
  return result;
}
