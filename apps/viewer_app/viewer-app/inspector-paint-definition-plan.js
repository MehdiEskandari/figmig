import { createVariableIdentityMap } from '../data/variable-resolver.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { createLayoutGuideColorPolicy } from './layout-guide-color-policy.js';

const key = value => JSON.stringify([value?.owner, value?.id]);
const nodeOwners = new Set(['document', 'local']);
const versioned = value => typeof value === 'string' && !!value || Number.isSafeInteger(value) && value >= 0;

/** Read-only provider details command for the shared engine's dedicated
 * open-definition handler. It consumes the exact captured definition/closure
 * and returns only the scalar UI intent after acceptUnchanged. It does not open
 * local style/variable editors and never grants apply permission to catalog-only
 * definitions. The engine publishes the UI after this consume has succeeded.
 */
export function createInspectorPaintProviderDefinitionCommand(native) {
  for (const name of ['readSource', 'readSlot']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Provider definition command requires ${name}`);
  }
  let busy = false;
  return function openDefinition(snapshot, _target, command, protocol) {
    if (busy || command?.kind !== 'open-definition' || command.entryType !== 'style'
      || typeof command.id !== 'string' || !command.id || !snapshot?.context?.available
      || !Array.isArray(snapshot.sources) || !snapshot.sources.length || !Array.isArray(snapshot.slots)
      || typeof protocol?.isCurrent !== 'function' || typeof protocol.acceptUnchanged !== 'function') return false;
    busy = true;
    try {
      const sources = new Map(snapshot.sources.map(source => [key(source), source]));
      if (sources.size !== snapshot.sources.length) return false;
      const definition = sources.get(key({ owner: 'style', id: command.id }))?.record;
      if (definition?.id !== command.id || definition.catalogOnly !== true || definition.styleType !== 'FILL') return false;
      const current = () => protocol.isCurrent() === true && snapshot.sources.every(source => {
        const read = native.readSource(source.owner, source.id, snapshot.context);
        return read?.record === source.record && read?.version === source.version;
      }) && snapshot.slots.every(slot => {
        const source = sources.get(key(slot));
        if (!source) return false;
        const read = native.readSlot(source, slot, snapshot.context);
        return read?.item === slot.item && read?.exists === slot.exists && read?.version === slot.version;
      }) && protocol.isCurrent() === true;
      if (!current() || protocol.acceptUnchanged() !== true) return false;
      // An unchanged acknowledgement leaves source/checkpoint identity intact.
      // Reentry during that callback still cannot publish an older UI intent.
      return current() ? Object.freeze({ accepted: true, ui: Object.freeze({ providerStyleViewerId: definition.id }) }) : false;
    } finally { busy = false; }
  };
}

/** Captured node Fill definition plans, for section planCommand and shared
 * picker createCommands. No definition lookup outside snapshot.sources, source
 * writes, history, publication, navigation or selectedNode calls.
 *
 * plan(snapshot,command,{isCurrent,targets,activeGradientStop:0}) accepts the
 * ORIGINAL owner/id targets. Commands: section bind-variable/detach-variable
 * with target.collection/sourceIndex; picker library-selection(style|variable)
 * or detach-variable uses snapshot.request. Missing variable slots require the
 * explicit native allowMissingSlot port (index0 only). No provider definition
 * may be used unless its canonical reference/version is already captured.
 *
 * planRecords is the actual shared node paint planner. resolveVariableColor
 * resolves the canonical captured variable in EACH source's captured lineage,
 * including native first-mode fallback for binding. It must not close over the
 * current selection/primary mode. paintWithColor receives an explicit captured
 * activeGradientStop; wrap the native paintWithPickerColor policy without a
 * later global UI lookup. canApply owns catalog/route/capability eligibility.
 *
 * Style application uses actual paintStylePatch and replaces the whole stack.
 * Existing native local FILL rejection is retained; a mixed document/local
 * batch rejects atomically. This is an unsupported capability, not completion.
 * Collection remove-style (clear stack) remains inspector-fill-record-plan.
 *
 * Results go directly to the SAME record gesture install(snapshot,plan,
 * protocol,{kind:'command'}), which owns full history, successor versions,
 * silent install and acknowledgment. No successful command is claimed here.
 */
export function createInspectorPaintDefinitionPlan(native) {
  for (const name of ['readSource', 'readSlot', 'planRecords', 'canApply', 'resolveVariableColor',
    'paintWithColor', 'variableResolvedType', 'paintStylePatch']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint definitions require ${name}`);
  }
  let busy = false;
  return function plan(snapshot, command, { isCurrent, targets, activeGradientStop = 0 } = {}) {
    if (busy) return null;
    busy = true;
    try {
      const { context, sources, slots, originals } = snapshot || {};
      const style = command?.kind === 'library-selection' && command.entryType === 'style';
      const bind = command?.kind === 'bind-variable' || command?.kind === 'library-selection' && command.entryType === 'variable';
      const detach = command?.kind === 'detach-variable';
      if (!(style || bind || detach) || !context?.available || !context.editable
        || !context.pageId || typeof isCurrent !== 'function' || !isCurrent()
        || !Array.isArray(sources) || !sources.length || !Array.isArray(slots) || !Array.isArray(originals)
        || !Array.isArray(targets) || !targets.length || !Number.isSafeInteger(activeGradientStop) || activeGradientStop < 0) return null;
      const collection = command.target?.collection ?? snapshot.request?.collection;
      const index = command.target?.sourceIndex ?? snapshot.request?.index;
      if (!['fills', 'effects', 'layoutGrids'].includes(collection) || !Number.isSafeInteger(index) || index < 0) return null;
      const guides = collection === 'layoutGrids' ? createLayoutGuideColorPolicy(native) : null;
      const bySource = new Map(), originalKeys = new Set(), targetKeys = new Set(), slotKeys = new Set();
      for (const source of sources) {
        if (!source?.record || !source.owner || typeof source.id !== 'string' || !source.id || !versioned(source.version)
          || bySource.has(key(source)) || nodeOwners.has(source.owner)
            && (source.record.id !== source.id || source.record.pageId !== context.pageId)) return null;
        bySource.set(key(source), source);
      }
      for (const original of originals) {
        if (!original?.record || !bySource.has(key(original)) || originalKeys.has(key(original))) return null;
        originalKeys.add(key(original));
      }
      if (originalKeys.size !== bySource.size) return null;
      for (const target of targets) {
        if (!nodeOwners.has(target?.owner) || !bySource.has(key(target)) || targetKeys.has(key(target))) return null;
        targetKeys.add(key(target));
      }
      for (const slot of slots) {
        const slotKey = JSON.stringify([slot?.owner, slot?.id, slot?.collection, slot?.index]);
        if (!bySource.has(key(slot)) || !Number.isSafeInteger(slot.index) || slot.index < 0 || !versioned(slot.version)
          || typeof slot.exists !== 'boolean' || (slot.exists ? slot.item == null : slot.item !== null) || slotKeys.has(slotKey)) return null;
        slotKeys.add(slotKey);
      }
      const current = () => isCurrent() === true && sources.every(source => {
        const live = native.readSource(source.owner, source.id, context);
        return live?.record === source.record && live?.version === source.version;
      }) && slots.every(slot => {
        const live = native.readSlot(bySource.get(key(slot)), slot, context);
        return live?.version === slot.version && live?.exists === slot.exists && live?.item === slot.item;
      }) && isCurrent() === true;
      if (!current()) return null;
      const variables = createVariableIdentityMap(sources.filter(value => value.owner === 'variable').map(value => value.record));
      const definition = style ? sources.find(value => value.owner === 'style' && value.id === command.id)?.record
        : bind ? variables.get(command.variableId ?? command.id) : null;
      if (style && (!definition || definition.styleType !== 'FILL' || !Array.isArray(definition.fills)
        || definition.catalogOnly === true && definition.applicationStatus !== 'ready'
        || collection === 'fills' && targets.some(target => target.owner === 'local'))) return null;
      if (bind && (!definition || native.variableResolvedType(definition) !== 'COLOR')) return null;
      const actionSlots = [];
      for (const target of targets) {
        const source = bySource.get(key(target));
        if (native.canApply(snapshot, source, command, definition) !== true || !current()) return null;
        if (style && collection === 'fills') continue;
        const slot = native.readSlot(source, { ...target, collection, index }, context);
        if (!slot || !slot.exists && (!bind || index !== 0 || native.allowMissingSlot?.(snapshot, source, command) !== true)
          || slot.exists && (!slot.item || typeof slot.item !== 'object' || Array.isArray(slot.item)) || !current()) return null;
        if (detach && !paintColorVariableId(slot.item)) return null;
        actionSlots.push(slot);
      }
      if (!style || collection === 'effects' || guides) {
        // An Effect color entrance owns its color only. A Fill style must not
        // replace the selected node's Fill stack or its Effect geometry.
        const styledColor = style && !guides && native.effectColorPaint?.(definition);
        if (style && !guides && !styledColor) return null;
        const action = { ...snapshot, request: { collection, index }, slots: actionSlots };
        const result = native.planRecords(action, (paint, target) => {
          const source = bySource.get(key(target));if (!source || !current()) return { valid: false };
          if (style && guides) {
            const nextPaint = guides.sampleStyle(paint, definition, id => {
              const variable = variables.get(id);
              return variable ? native.resolveVariableColor(snapshot, source, variable) : null;
            });
            return nextPaint && current() ? { valid: true, nextPaint } : { valid: false };
          }
          if (style) return { valid: true, nextPaint: { ...paintWithoutColorVariableBinding(paint),
            color: styledColor.color, opacity: styledColor.opacity } };
          const variable = bind ? definition : variables.get(paintColorVariableId(paint));
          // An unresolved detach uses its captured materialized color, exactly
          // like native detach. Binding requires an authoritative resolved color.
          const color = variable ? native.resolveVariableColor(snapshot, source, variable) : null;
          if (!current() || bind && (typeof color !== 'string' || !color)) return { valid: false };
          if (guides) return { valid: true, nextPaint: guides.replace(paint, color || paint.color,
            { colorVariableId: bind ? definition.id : '' }) };
          const painted = bind ? native.paintWithColor(paint, color, { activeGradientStop })
            : paintWithoutColorVariableBinding(paint, color || paint.color);
          if (!painted || typeof painted !== 'object' || Array.isArray(painted)) return { valid: false };
          const nextPaint = bind ? { ...painted, colorVariableId: definition.id } : painted;
          return current() ? { valid: true, nextPaint } : { valid: false };
        }, { isCurrent: current });
        return result && current() ? result : null;
      }
      const documentRecords = new Map(), localRecords = new Map(), changes = [], touchedSlots = [];
      for (const target of targets) {
        const source = bySource.get(key(target)), patch = native.paintStylePatch(definition, collection);
        if (!patch || !Array.isArray(patch.fills) || !current()) return null;
        // The actual style patch owns exactly these three fields.
        let next = { ...source.record, fills: patch.fills, fillStyleRef: patch.fillStyleRef, fillStyleName: patch.fillStyleName };
        if (documentRecordsEquivalent(next, source.record)) next = source.record;
        else changes.push(Object.freeze({ owner: target.owner, id: target.id, previousRecord: source.record, record: next }));
        documentRecords.set(target.id, next);
        const before = source.record.fills || [], after = next.fills;
        for (let i = 0; i < Math.max(before.length, after.length); i++) if (before[i] !== after[i]) touchedSlots.push(Object.freeze({
          owner: target.owner, id: target.id, collection, index: i, previousExists: i < before.length,
          previousItem: before[i] ?? null, exists: i < after.length, item: after[i] ?? null }));
      }
      return current() ? Object.freeze({ documentRecords, localRecords, changes: Object.freeze(changes),
        touchedSlots: Object.freeze(touchedSlots), changed: changes.length > 0 }) : null;
    } finally { busy = false; }
  };
}
