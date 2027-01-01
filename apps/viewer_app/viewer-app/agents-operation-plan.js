import { isAgentImageFill, MAX_AGENT_IMAGE_PAYLOAD, preparedImageFill } from './agent-image-paint.js';

// Validate the entire wire batch before asking the native editor for a history
// snapshot. Selection context may contain siblings for reference, never access.
const containers = new Set(['FRAME', 'GROUP', 'SECTION', 'SYMBOL', 'COMPONENT', 'COMPONENT_SET']);
const creatable = new Set(['FRAME', 'GROUP', 'SECTION', 'RECTANGLE', 'ELLIPSE', 'TEXT', 'LINE', 'SYMBOL']);
const structural = new Set(['create_node', 'duplicate_node', 'reparent_node', 'delete_node']);
const simple = new Set(['rename_selection', 'set_text', 'set_opacity', 'set_visibility', 'set_fill', 'set_position', 'set_size']);
const textFields = new Set(['text', 'fontFamily', 'fontWeight', 'fontSize', 'lineHeight', 'letterSpacing',
  'textAlignHorizontal', 'textAlignVertical', 'textAutoResize']);
const limits = new Map([
  ['x', [-1e6, 1e6]], ['y', [-1e6, 1e6]], ['width', [Number.MIN_VALUE, 1e5]], ['height', [Number.MIN_VALUE, 1e5]],
  ['rotation', [-360000, 360000]], ['opacity', [0, 100]], ['strokeWidth', [0, 10000]], ['cornerRadius', [0, 1e5]],
  ['fontSize', [Number.MIN_VALUE, 10000]], ['lineHeight', [Number.MIN_VALUE, 1e5]], ['letterSpacing', [-10000, 10000]],
  ['layoutGrow', [0, 1000]], ...['itemSpacing', 'counterAxisSpacing', 'paddingLeft', 'paddingRight', 'paddingTop',
    'paddingBottom'].map(key => [key, [0, 1e5]]),
]);
const enums = new Map([
  ['layoutMode', ['NONE', 'HORIZONTAL', 'VERTICAL', 'GRID']], ['layoutWrap', ['NO_WRAP', 'WRAP']],
  ['layoutSizingHorizontal', ['FIXED', 'FILL', 'HUG']], ['layoutSizingVertical', ['FIXED', 'FILL', 'HUG']],
  ['primaryAxisSizingMode', ['AUTO', 'FIXED']], ['counterAxisSizingMode', ['AUTO', 'FIXED']],
  ['layoutAlign', ['INHERIT', 'STRETCH', 'MIN', 'CENTER', 'MAX']],
  ['primaryAxisAlignItems', ['MIN', 'CENTER', 'MAX', 'SPACE_BETWEEN', 'SPACE_AROUND', 'SPACE_EVENLY']],
  ['counterAxisAlignItems', ['MIN', 'CENTER', 'MAX', 'BASELINE']],
  ['textAutoResize', ['NONE', 'WIDTH_AND_HEIGHT', 'HEIGHT', 'TRUNCATE']],
  ['textAlignHorizontal', ['LEFT', 'CENTER', 'RIGHT', 'JUSTIFIED']], ['textAlignVertical', ['TOP', 'CENTER', 'BOTTOM']],
]);
const modes = new Set(['PASS_THROUGH', 'NORMAL', 'DARKEN', 'MULTIPLY', 'LINEAR_BURN', 'COLOR_BURN', 'LIGHTEN',
  'SCREEN', 'LINEAR_DODGE', 'COLOR_DODGE', 'OVERLAY', 'SOFT_LIGHT', 'HARD_LIGHT', 'DIFFERENCE', 'EXCLUSION',
  'HUE', 'SATURATION', 'COLOR', 'LUMINOSITY']);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const string = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const mode = value => typeof value === 'string' && modes.has(value.toUpperCase());
const optional = (value, check) => value === undefined || check(value);
function color(value) {
  if (typeof value !== 'string' || value.length > 200) return false;
  if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value.trim())) return true;
  const match = /^rgba?\(([^()]*)\)$/i.exec(value.trim());
  if (!match) return false;
  const parts = match[1].split(',').map(part => part.trim());
  return parts.length === (/^rgba/i.test(match[0]) ? 4 : 3)
    && parts.every((part, i) => /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(part) && within(Number(part), 0, i === 3 ? 1 : 255));
}
function paint(value) {
  if (typeof value === 'string') return color(value);
  return object(value) && Object.keys(value).every(key => ['type', 'color', 'opacity', 'visible', 'blendMode'].includes(key))
    && optional(value.type, type => String(type).toUpperCase() === 'SOLID') && color(value.color)
    && optional(value.opacity, n => within(n, 0, 1)) && optional(value.visible, v => typeof v === 'boolean')
    && optional(value.blendMode, mode);
}
function fill(value) { return paint(value) || isAgentImageFill(value); }
function effect(value) {
  if (!object(value) || !['DROP_SHADOW', 'INNER_SHADOW', 'LAYER_BLUR', 'BACKGROUND_BLUR'].includes(String(value.type).toUpperCase())) return false;
  if (!Object.keys(value).every(key => ['type', 'radius', 'spread', 'offsetX', 'offsetY', 'offset', 'color', 'visible', 'blendMode'].includes(key))) return false;
  return optional(value.offset, offset => object(offset) && Object.keys(offset).every(k => k === 'x' || k === 'y'))
    && [value.spread, value.offsetX, value.offsetY, value.offset?.x, value.offset?.y].every(n => optional(n, v => within(v, -10000, 10000)))
    && optional(value.radius, n => within(n, 0, 10000)) && optional(value.visible, v => typeof v === 'boolean')
    && optional(value.blendMode, mode) && optional(value.color, color);
}
function valid(key, value) {
  if (limits.has(key)) return within(value, ...limits.get(key));
  if (enums.has(key)) return typeof value === 'string' && enums.get(key).includes(value.toUpperCase());
  switch (key) {
    case 'name': return string(value, 500);
    case 'text': return typeof value === 'string' && value.length <= 20000;
    case 'fontFamily': return string(value, 300);
    case 'fontWeight': return string(value, 100) || within(value, 1, 1000);
    case 'visible': case 'locked': case 'clipsContent': return typeof value === 'boolean';
    case 'blendMode': return mode(value);
    case 'fill': return fill(value);
    case 'stroke': return paint(value);
    case 'fills': case 'strokes': case 'effects':
      return Array.isArray(value) && value.length <= 8 && value.every(key === 'effects' ? effect : key === 'fills' ? fill : paint);
    default: return false;
  }
}
function shorthand(action) {
  const value = typeof action.value === 'string' ? action.value.trim() : '';
  switch (action.type) {
    case 'rename_selection': return { name: action.value };
    case 'set_text': return { text: action.value };
    case 'set_fill': return { fill: action.value };
    case 'set_visibility':
      if (!/^(true|visible|show|shown|1|false|hidden|hide|0)$/i.test(value)) throw new Error('Use true or false for visibility.');
      return { visible: /^(true|visible|show|shown|1)$/i.test(value) };
    case 'set_opacity': {
      if (!/^(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(value)) throw new Error('Use opacity 0–1 or a percentage.');
      const number = Number.parseFloat(value);
      if (number > 100) throw new Error('Opacity exceeds 100%.');
      return { opacity: value.endsWith('%') ? number / 100 : number };
    }
    case 'set_position': return { x: action.x, y: action.y };
    case 'set_size': return { width: action.width, height: action.height };
  }
}
function readPayload(action) {
  if (simple.has(action.type)) return shorthand(action);
  const raw = action.payload;
  if (raw === undefined || raw === '') return {};
  if (typeof raw !== 'string' || raw.length > MAX_AGENT_IMAGE_PAYLOAD) throw new Error('Expected a bounded JSON object as payload.');
  let value;
  try { value = JSON.parse(raw); } catch { /* Do not echo raw image or layer contents. */ }
  if (!object(value)) throw new Error('Malformed payload. Supply a JSON object.');
  const fills = Array.isArray(value.fills) ? value.fills.slice(0, 8) : [value.fill];
  const imageChars = fills.reduce((n, item) => n + (isAgentImageFill(item) ? item.dataUrl.length : 0), 0);
  if (raw.length - imageChars > 100_000) throw new Error('Layer properties exceed 100,000 characters.');
  return value;
}

export function prepareAgentsOperations(actions, { rootId, pageId, nodeById, isLocked, createOnEmptyPage = false, imageFills }) {
  if (!Array.isArray(actions) || !actions.length || actions.length > 96)
    throw new Error('Supply between 1 and 96 operations.');
  const staged = new Map(), writes = new Map(), deleted = new Set();
  const lookup = id => staged.get(id) || (!createOnEmptyPage && nodeById.get(id));
  function checked(id, avoidId) {
    if (!string(id, 300)) throw new Error('A valid target or parent id is required.');
    const seen = new Set();
    let cursor = id;
    while (cursor) {
      if (seen.has(cursor) || cursor === avoidId) throw new Error('A layer cannot be placed inside its own branch.');
      seen.add(cursor);
      const node = lookup(cursor);
      if (deleted.has(cursor) || !node || node.pageId !== pageId)
        throw new Error('Missing layer, deleted layer, or unknown reference: ' + cursor);
      if (node.locked === true || (cursor === rootId && !createOnEmptyPage && isLocked(node))) throw new Error('Layer is locked: ' + cursor);
      if (cursor === rootId) return lookup(id);
      cursor = node.parentId;
    }
    throw new Error('Target is outside the current selection.');
  }
  return actions.map((action, index) => {
    try {
      if (!object(action)) throw new Error('Expected an operation object.');
      const shorthand = simple.has(action.type);
      if (shorthand !== simple.has(actions[0].type)) throw new Error('Send selection edits and structural edits separately.');
      const type = shorthand ? 'patch_node' : action.type;
      if (type !== 'patch_node' && !structural.has(type)) throw new Error('Unsupported operation type.');
      const create = type === 'create_node', duplicate = type === 'duplicate_node', reparent = type === 'reparent_node';
      const bootstrap = createOnEmptyPage && index === 0;
      if (bootstrap && (!create || action.parentId !== pageId))
        throw new Error('First create a root layer under the explicit empty page id.');
      if (createOnEmptyPage && shorthand) throw new Error('Use patch_node with an explicit new: reference.');
      const targetId = create ? '' : action.targetId ?? (shorthand ? rootId : '');
      if (shorthand && targetId !== rootId) throw new Error('Simple actions target the selected layer only.');
      const node = create ? null : checked(targetId);
      if ((type === 'delete_node' || reparent) && targetId === rootId)
        throw new Error('Select the containing frame before deleting or moving its root.');
      const ref = action.ref;
      if (ref && !create && !duplicate) throw new Error('Only new or duplicated layers accept a reference.');
      if ((create || duplicate) && (typeof ref !== 'string' || !/^new:[a-z0-9][a-z0-9_-]{0,79}$/i.test(ref) || staged.has(ref) || nodeById.has(ref)))
        throw new Error('Expected a unique new:slug reference.');
      const payload = readPayload(action);
      const nodeType = String(create ? payload.type ?? 'FRAME' : node.type || node.kind).toUpperCase();
      if (create && !creatable.has(nodeType)) throw new Error('Unsupported creation type.');
      if ((type === 'delete_node' || reparent) && Object.keys(payload).length)
        throw new Error('This operation does not accept a patch payload.');
      if (type === 'patch_node' && !Object.keys(payload).length) throw new Error('Specify at least one patch field.');
      if (('fills' in payload && 'fill' in payload) || ('strokes' in payload && 'stroke' in payload))
        throw new Error('Choose a single paint or an array of paints.');
      const fields = writes.get(targetId) || new Set();
      for (const [key, value] of Object.entries(payload)) {
        if (key === 'type' && create && typeof value === 'string') continue;
        if (!valid(key, value)) throw new Error('Unsupported or invalid field: ' + key);
        if (key === 'fill') payload.fill = preparedImageFill(value, action.type, nodeType, imageFills);
        if (key === 'fills') payload.fills = value.map(item => preparedImageFill(item, action.type, nodeType, imageFills));
        if (textFields.has(key) && nodeType !== 'TEXT') throw new Error(key + ' requires a text layer.');
        const field = key === 'fill' || key === 'stroke' ? key + 's' : key;
        if (type === 'patch_node' && fields.has(field)) throw new Error('Repeated patch for ' + targetId + '.' + field);
        if (type === 'patch_node') fields.add(field);
      }
      if (type === 'patch_node') {
        writes.set(targetId, fields);
        if (payload.locked === true) staged.set(targetId, { ...node, locked: true });
      }
      if (type === 'delete_node') deleted.add(targetId);
      if (create || duplicate || reparent) {
        const parentId = action.parentId ?? (create ? rootId : duplicate ? node.parentId : '');
        const parent = bootstrap ? { type: 'FRAME' } : checked(parentId, create ? null : targetId);
        if (!containers.has(String(parent.type || parent.kind).toUpperCase())) throw new Error('Parent must be a container layer.');
        if (action.index !== undefined && (!Number.isInteger(action.index) || !within(action.index, -1, 10000)))
          throw new Error('Invalid child index.');
        const id = reparent ? targetId : ref;
        if (bootstrap) rootId = id;
        staged.set(id, { id, type: nodeType, parentId, pageId, locked: payload.locked === true });
        return { type, targetId, ref, parentId, index: action.index ?? -1, payload: JSON.stringify(payload) };
      }
      return { type, targetId, payload: JSON.stringify(payload), firstFill: action.type === 'set_fill' };
    } catch (error) {
      throw new Error('Operation ' + (index + 1) + ' (' + String(action?.type || 'unknown').slice(0, 50) + '): ' + error.message);
    }
  });
}
