import {
  autocorrectColorForContrast,
  contrastLevelAvailable,
  contrastRatio,
  contrastThresholdForCategory,
} from './color-contrast-utils.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { isPencilPaintDefinitionConsumer } from './paint-definition-consumer-policy.js';

const keyOf = target => JSON.stringify([target?.owner, target?.id]);
const slotKey = slot => JSON.stringify([slot?.owner, slot?.id, slot?.collection, slot?.index]);
const targetValid = target => ['document', 'local'].includes(target?.owner)
  && typeof target.id === 'string' && target.id.length > 0;
const current = callback => typeof callback === 'function' && callback() === true;
const invalid = () => Object.freeze({ valid: false });

/** Captured native contrast policy, not a scene/selection or transaction owner.
 *
 * read({target, parents, projectSource, pageById}, {isCurrent}) consumes ONLY the
 * existing paint capture's owner-qualified parent map and detached resolved
 * sources. parents uses JSON.stringify([owner,id]) keys, as paint-dependencies
 * does. projectSource(owner,id) returns its private {node,modes} projection.
 * pageById contains captured page records. None of these resources enter React.
 * Missing lineage fails closed; a local/document ID collision never falls back
 * to another owner. The primary read feeds UI, each slot's read feeds commands.
 *
 * autocorrect(rawPaint, context, {displayColor,category,level,activeGradientStop,
 * isCurrent}) preserves the raw paint footprint while correcting its captured
 * resolved color. The existing pure WCAG/LCH policy and native color mutation
 * helper own math, binding detachment and exact stop edits. Its result is a
 * pure plan for inspector-paint-record-plan, never an installation/history.
 * Already-passing colors preserve the authored paint and binding unchanged.
 * Native contrast currently considers only normal solid ancestor fills, in
 * reverse paint-stack order; this deliberately makes no effects/raster claim.
 */
export function createInspectorPaintContrast(native) {
  for (const name of ['currentPageBackgroundColor', 'compositeContrastColor',
    'readPaintCollection', 'paintDisplayColor', 'fontWeightForStyle', 'clamp',
    'rgbaParts', 'rgbaFromParts', 'paintWithPickerColor']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint contrast requires ${name}`);
  }

  function readTool({ source, pageId, pageById } = {}, { isCurrent } = {}) {
    if (!current(isCurrent) || !isPencilPaintDefinitionConsumer(source, native.pencilToolId)
      || !(pageById instanceof Map) || !pageId) return null;
    const page = pageById.get(pageId);
    if (!page || page.id !== pageId) return null;
    const background = native.currentPageBackgroundColor(page);
    return typeof background === 'string' && current(isCurrent)
      ? Object.freeze({ background, isText: false, fontSize: 0, fontWeight: native.fontWeightForStyle() }) : null;
  }

  function read(input, { isCurrent } = {}) {
    if (!current(isCurrent) || !targetValid(input?.target)
      || !(input.parents instanceof Map) || !(input.pageById instanceof Map)
      || typeof input.projectSource !== 'function') return null;
    const selected = input.projectSource(input.target.owner, input.target.id)?.node;
    if (!selected || !current(isCurrent)) return null;
    const page = input.pageById.get(selected.pageId);
    if (!page || page.id !== selected.pageId) return null;
    let background = native.currentPageBackgroundColor(page);
    if (typeof background !== 'string' || !current(isCurrent)) return null;
    const ancestors = [], seen = new Set([keyOf(input.target)]);
    let target = input.target, node = selected;
    while (true) {
      const parent = input.parents.get(keyOf(target));
      if (!parent) {
        if (node.parentId && node.parentId !== node.pageId) return null;
        break;
      }
      if (!targetValid(parent) || seen.has(keyOf(parent)) || parent.id !== node.parentId) return null;
      seen.add(keyOf(parent));
      node = input.projectSource(parent.owner, parent.id)?.node;
      if (!node || node.pageId !== selected.pageId || !current(isCurrent)) return null;
      ancestors.unshift(node);
      target = parent;
    }
    for (const ancestor of ancestors) {
      if (ancestor.visible === false || Number(ancestor.opacity) <= 0) continue;
      const nodeOpacity = native.clamp(Number(ancestor.opacity ?? 1), 0, 1);
      const paints = native.readPaintCollection(ancestor, 'fills');
      if (!Array.isArray(paints) || !current(isCurrent)) return null;
      for (const paint of paints.slice().reverse()) {
        if (paint?.visible === false || String(paint?.type || 'SOLID').toUpperCase() !== 'SOLID'
          || String(paint?.blendMode || 'NORMAL').toUpperCase() !== 'NORMAL') continue;
        background = native.compositeContrastColor(native.paintDisplayColor(paint, background), background,
          nodeOpacity * native.clamp(Number(paint?.opacity ?? 1), 0, 1));
        if (typeof background !== 'string' || !current(isCurrent)) return null;
      }
    }
    const context = {
      background,
      isText: String(selected.type || '').toUpperCase() === 'TEXT',
      fontSize: Number(selected.fontSize) || 0,
      fontWeight: Number(selected.fontWeight) || native.fontWeightForStyle(selected.fontStyle, selected.fontWeight),
    };
    return current(isCurrent) && Number.isFinite(context.fontSize) && Number.isFinite(context.fontWeight)
      ? Object.freeze(context) : null;
  }

  function autocorrect(paint, context, { displayColor, category = 'auto', level = 'AA',
    activeGradientStop = 0, isCurrent } = {}) {
    if (!current(isCurrent) || !paint || typeof paint !== 'object' || !context
      || typeof context.background !== 'string' || !Number.isSafeInteger(activeGradientStop) || activeGradientStop < 0
      || paintColorVariableId(paint) && typeof displayColor !== 'string'
      || !contrastLevelAvailable(level, category, context)) return invalid();
    // Bound input must be resolved by the capture's per-source mode resolver.
    // Reusing a raw fallback would borrow the primary node's color in a batch.
    const color = displayColor ?? native.paintDisplayColor(paint, 'rgba(255,255,255,1)');
    if (typeof color !== 'string' || !current(isCurrent)) return invalid();
    const foreground = native.rgbaParts(color), background = native.rgbaParts(context.background);
    const threshold = contrastThresholdForCategory(category, context, level);
    if (!Number.isFinite(threshold) || !current(isCurrent)) return invalid();
    if (contrastRatio(foreground, background) >= threshold) {
      return Object.freeze({ valid: true, changed: false, nextPaint: paint });
    }
    const corrected = autocorrectColorForContrast(foreground, background, threshold);
    if (!current(isCurrent)) return invalid();
    if (corrected.r === foreground.r && corrected.g === foreground.g && corrected.b === foreground.b) {
      return Object.freeze({ valid: true, changed: false, nextPaint: paint });
    }
    const nextPaint = native.paintWithPickerColor(paint,
      native.rgbaFromParts({ r: corrected.r, g: corrected.g, b: corrected.b, a: 1 }), { activeGradientStop });
    return current(isCurrent) && nextPaint && typeof nextPaint === 'object'
      ? Object.freeze({ valid: true, changed: true, nextPaint }) : invalid();
  }

  /** Native engine handler. resolve(snapshot,slot,target,command) returns the
   * captured per-slot {context,displayColor,category,level,activeGradientStop}.
   * Its context/color must come from the SAME private resolved resources used
   * for presentation. All slots preflight before planning or installation.
   *
   * The generic record planner intentionally detaches styles on direct edits.
   * Passing unchanged slots to it would therefore author an unwanted detach.
   * Keep the entire source/original dependency closure, but plan only slots
   * with an actual color correction. The original full capture is still passed
   * to the existing installer so exact acknowledgement/history stay native.
   */
  function createCommand({ resolve, planRecords, install, selectionStyle }) {
    for (const [name, callback] of Object.entries({ resolve, planRecords, install })) {
      if (typeof callback !== 'function') throw new TypeError(`Paint contrast command requires ${name}`);
    }
    return function execute(snapshot, target, command, protocol) {
      if (command?.kind !== 'contrast-autocorrect' || !current(protocol?.isCurrent)
        || typeof protocol.acceptUnchanged !== 'function' || !Array.isArray(snapshot?.slots)
        || !snapshot.slots.length) return false;
      const palette = snapshot.request?.collection === 'selectionColors';
      // The record planner needs the original captured palette kind. A current
      // selection or UI draft cannot substitute for this private decision.
      if (palette && typeof selectionStyle !== 'boolean') return false;
      const results = new Map(), changed = [];
      for (const slot of snapshot.slots) {
        if (!targetValid(slot) || !slot.exists || !slot.item || typeof slot.item !== 'object'
          || results.has(slotKey(slot)) || !current(protocol.isCurrent)) return false;
        const resolved = resolve(snapshot, slot, target, command);
        if (!resolved || !current(protocol.isCurrent)) return false;
        const result = autocorrect(slot.item, resolved.context, { ...resolved, isCurrent: protocol.isCurrent });
        if (!result.valid || !current(protocol.isCurrent)) return false;
        results.set(slotKey(slot), result);
        if (result.changed) changed.push(slot);
      }
      if (!current(protocol.isCurrent)) return false;
      if (!changed.length) return protocol.acceptUnchanged() === true;
      const narrowed = Object.freeze({ ...snapshot, slots: Object.freeze(changed) });
      const plan = planRecords(narrowed, (_paint, slot) => results.get(slotKey(palette
        ? { ...slot, collection: slot.paintCollection } : slot)) || invalid(),
        { isCurrent: protocol.isCurrent, ...(palette ? { selectionStyle, authoredPaint: true } : {}) });
      if (!plan || !current(protocol.isCurrent)) return false;
      return plan.changed
        ? install(snapshot, plan, protocol, { kind: 'command', command }) === true
        : protocol.acceptUnchanged() === true;
    };
  }
  return Object.freeze({ read, readTool, autocorrect, createCommand });
}
