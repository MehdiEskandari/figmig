import { appearanceVariableBindingForProperty, nodeWithoutAppearanceVariableBindings } from '../inspector/appearance-variable-binding-utils.js';
import { nativeCountableShapeKind, nativeCountableShapePatch, nativeStarRatioPatch, nativeStarRatioValue } from './native-shape-tool-utils.js';

const CORNERS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const NUMERIC = new Set(['opacity', 'cornerRadius', ...CORNERS, 'count', 'starRatio', 'smoothing']);

/** Pure native draft policies only. Route/capability/source validation, captured
 * baselines, complete-batch preflight, history and terminal acknowledgement are
 * supplied by the eventual transaction owner. A plan is not a committed edit.
 *
 * Geometry/resolution ports must be the existing native owners. `mutate` returns
 * a complete document draft; `ownedFields` is the local copy/delete footprint,
 * where generated document paths must not replace the local renderer's paths.
 * A corner delta receives {cornerRadii: [TL, TR, BR, BL]} from native capture.
 * Mixed visibility receives the captured primary and aggregate visibility DTO.
 * Keep plan.options.kind when combining these options with input/scrub metadata.
 * Mode plans additionally require context.nodes: the captured selected native
 * projections. They declare the batch's real reflow requirement; installing
 * that complete closure remains the native record-plan owner's job. The
 * Mode plans expose stage/resolve: the record planner stages every selected
 * override before resolving any binding. resolveActiveModes receives that
 * owner-qualified projected-node Map, so INHERIT cannot borrow a selected
 * parent's old override. mutate remains a single-target convenience only.
 */
export function createInspectorAppearanceNativeCommands({
  readRadii, withRoundedRectPath, starPath, polygonPath, vectorPath, roundMetric,
  resolveNodeBindings, activeVariableModes, resolveBindingScalar, blendModes, localRecords,
  withVariableAliasBindings, modeEntriesWithOverride, modeRequiresReflow, resolveActiveModes,
}) {
  const allowedBlendModes = new Set(blendModes);
  const rounded = node => node.sourceLocalObjectId ? node : withRoundedRectPath(node);
  const make = (mutate, ownedFields, options = {}) => Object.freeze({
    mutate,
    ownedFields: Object.freeze([...ownedFields]),
    options: Object.freeze({ kind: 'appearance', historyDomain: 'inspector-appearance',
      preserveSceneDocumentRaster: true, preservePendingSceneDocumentRaster: true,
      preserveCurrentCanvasOnPendingRaster: true, ...options }),
  });

  function shapePath(node, ratioOnly = false) {
    if (node.sourceLocalObjectId) return node;
    const kind = nativeCountableShapeKind(node);
    if (!kind) return node;
    const width = Math.max(Number(node.width) || Number(node.localWidth) || 1, 1);
    const height = Math.max(Number(node.height) || Number(node.localHeight) || 1, 1);
    const count = Math.max(Number(node.pointCount) || (ratioOnly ? Number(node.starPointCount) || 5 : 3), 3);
    const data = kind === 'star'
      ? starPath(0, 0, width, height, count, nativeStarRatioValue(node))
      : polygonPath(0, 0, width, height, count);
    return { ...node, vectorPaths: [vectorPath(data, 'NONZERO', kind === 'star' ? count * 2 + 1 : count + 1)] };
  }

  function numeric(target, change) {
    if (!NUMERIC.has(target) || !['value', 'delta'].includes(change?.kind)
      || !Number.isFinite(change.value) || (change.kind === 'delta' && target !== 'cornerRadius')) return null;
    const value = change.value;
    if (target === 'opacity') {
      const opacity = clamp(value / 100, 0, 1);
      return make(node => ({ ...nodeWithoutAppearanceVariableBindings(node, 'opacity'), opacity }),
        ['opacity', 'variableBindings'], { historyLabel: 'change opacity', previewOpacity: opacity });
    }
    if (target === 'smoothing') {
      return make(node => rounded({ ...node, cornerSmoothing: clamp(value, 0, 100) / 100 }),
        ['cornerSmoothing'], { kind: 'geometry', historyLabel: 'corner smoothing' });
    }
    if (target === 'count' || target === 'starRatio') {
      return make(node => {
        const next = target === 'count'
          ? nativeCountableShapePatch(node, Math.max(0, Math.round(value)))
          : nativeStarRatioPatch(node, clamp(value, 0, 100));
        return next ? shapePath(next, target === 'starRatio') : node;
      }, target === 'count'
        ? ['appearanceCount', 'count', 'pointCount', 'starPointCount', 'polygonSides', 'sides']
        : ['innerRatio', 'starInnerRatio', 'ratio'],
      { kind: 'geometry', historyLabel: target === 'count' ? 'change shape count' : 'change star ratio',
        preserveSceneDocumentRaster: false, preservePendingSceneDocumentRaster: false,
        preserveCurrentCanvasOnPendingRaster: false });
    }
    return make((node, baseline = {}) => {
      const unbound = nodeWithoutAppearanceVariableBindings(node, target);
      let radii;
      if (change.kind === 'delta') {
        const original = baseline.cornerRadii;
        if (!Array.isArray(original) || original.length !== 4 || original.some(value => !Number.isFinite(value))) return null;
        const delta = roundMetric(Math.max(value, -Math.min(...original)));
        radii = Object.fromEntries(CORNERS.map((corner, index) => [corner, Math.max(0, roundMetric(original[index] + delta))]));
      } else if (target === 'cornerRadius') {
        radii = Object.fromEntries(CORNERS.map(corner => [corner, roundMetric(Math.max(value, 0))]));
      } else {
        radii = { ...readRadii(unbound), [target]: roundMetric(Math.max(value, 0)) };
      }
      const values = CORNERS.map(corner => radii[corner]);
      return rounded({ ...unbound, cornerRadius: values.every(value => Math.abs(value - values[0]) < 0.001) ? values[0] : undefined,
        cornerRadii: radii });
    }, ['cornerRadius', 'cornerRadii', 'variableBindings'], { historyLabel: 'change corner radius' });
  }

  function record(command, context = {}) {
    if (command?.kind === 'visibility-bind') {
      const variableId = typeof command.variableId === 'string' ? command.variableId.trim() : '';
      if (!variableId || typeof withVariableAliasBindings !== 'function'
        || typeof resolveBindingScalar !== 'function' || typeof activeVariableModes !== 'function') return null;
      return make(node => {
        if (appearanceVariableBindingForProperty(node, 'visibility')?.aliasId === variableId) return node;
        const visible = resolveBindingScalar(
          { value: { type: 'ALIAS', resolvedType: 'BOOLEAN', aliasId: variableId } }, activeVariableModes(node),
        );
        return withVariableAliasBindings({ ...node, ...(typeof visible === 'boolean' ? { visible } : {}) },
          ['VISIBLE'], variableId, 'BOOLEAN');
      }, ['visible', 'variableBindings'], { historyLabel: 'apply visibility variable' });
    }
    if (command?.kind === 'detach-variable' && command.target === 'visibility') {
      if (typeof resolveBindingScalar !== 'function' || typeof activeVariableModes !== 'function') return null;
      return make(node => {
        const binding = appearanceVariableBindingForProperty(node, 'visibility');
        if (!binding?.aliasId) return node;
        const resolved = resolveBindingScalar(binding.binding, activeVariableModes(node));
        return { ...nodeWithoutAppearanceVariableBindings(node, 'visibility'),
          visible: typeof resolved === 'boolean' ? resolved : node.visible !== false };
      }, ['visible', 'variableBindings'], { historyLabel: 'detach visibility variable' });
    }
    if (command?.kind === 'variable-mode') {
      const setId = typeof command.collectionId === 'string' ? command.collectionId.trim() : '';
      const modeId = typeof command.modeId === 'string' ? command.modeId.trim() : '';
      if (!setId || !modeId || !Array.isArray(context.nodes) || !context.nodes.length
        || context.nodes.some(node => !node || typeof node !== 'object')
        || [modeEntriesWithOverride, modeRequiresReflow, resolveActiveModes, resolveNodeBindings]
          .some(port => typeof port !== 'function')) return null;
      const reflow = context.nodes.some(node => modeRequiresReflow(node) === true);
      const stage = node => ({ ...node, variableModeBySet: modeEntriesWithOverride(node.variableModeBySet, setId, modeId) });
      const resolve = (node, stagedNodes) => stagedNodes instanceof Map
        ? reflow ? resolveNodeBindings(node, resolveActiveModes(node, stagedNodes)) : node : null;
      const plan = make(node => {
        const modeNode = stage(node), key = node.sourceLocalObjectId
          ? `local:${node.sourceLocalObjectId}` : `document:${node.id}`;
        return resolve(modeNode, new Map([[key, modeNode]]));
      }, ['variableModeBySet'], {
        kind: 'variable-mode', historyLabel: modeId === 'INHERIT' ? 'remove variable mode' : 'variable mode',
        reflowAutoLayout: reflow, reflowAutoLayoutAncestors: false, directAutoLayoutReflow: reflow,
      });
      return Object.freeze({ ...plan, stage, resolve });
    }
    if (command?.kind === 'blend-set') {
      const value = String(command.value || '').trim().toUpperCase().replace(/ /g, '_');
      if (!allowedBlendModes.has(value)) return null;
      return make(node => ({ ...node, blendMode: value, blendModeApplied: true }),
        ['blendMode', 'blendModeApplied'], { historyLabel: 'blend mode' });
    }
    if (command?.kind === 'blend-remove') {
      const mixed = context.mixed === true;
      return make(node => {
        if (mixed) return { ...node, blendMode: 'NORMAL', blendModeApplied: false };
        const next = { ...node }; delete next.blendMode; delete next.blendModeApplied; return next;
      }, ['blendMode', 'blendModeApplied'], { historyLabel: 'remove blend mode' });
    }
    if (command?.kind === 'visibility-toggle') {
      if (context.mixed === true) {
        if (!context.primary) return null;
        const visible = context.visibility?.kind === 'shared'
          ? context.visibility.value === false : !(context.primary.visible !== false);
        // Existing mixed visibility preserves bindings; single bound visibility
        // deliberately detaches its resolved Boolean before toggling.
        return make(node => ({ ...node, visible }), ['visible'], { historyLabel: 'toggle inspector visibility' });
      }
      return make(node => {
        const binding = appearanceVariableBindingForProperty(node, 'visibility');
        const resolved = binding ? resolveBindingScalar(binding.binding, activeVariableModes(node)) : undefined;
        const visible = !(typeof resolved === 'boolean' ? resolved : node.visible !== false);
        return { ...(binding ? nodeWithoutAppearanceVariableBindings(node, 'visibility') : node), visible };
      }, ['visible', 'variableBindings'], { historyLabel: 'toggle visibility' });
    }
    if (command?.kind === 'detach-variable' && ['opacity', 'cornerRadius', ...CORNERS].includes(command.target)) {
      const target = command.target;
      return make(node => {
        const resolved = resolveNodeBindings(node, activeVariableModes(node));
        if (!resolved) return null;
        const unbound = nodeWithoutAppearanceVariableBindings(node, target);
        if (target === 'opacity') return { ...unbound, opacity: resolved.opacity };
        if (target === 'cornerRadius') return { ...unbound, cornerRadius: resolved.cornerRadius, cornerRadii: clone(resolved.cornerRadii) };
        const radii = clone(resolved.cornerRadii || readRadii(resolved));
        return { ...unbound, cornerRadii: radii,
          cornerRadius: Object.values(radii).every(value => Math.abs(value - radii.topLeft) < 0.001) ? radii.topLeft : undefined };
      }, target === 'opacity' ? ['opacity', 'variableBindings'] : ['cornerRadius', 'cornerRadii', 'variableBindings'],
      { historyLabel: `detach ${target} variable` });
    }
    return null;
  }

  function applyLocal(current, plan, baseline) {
    if (!plan?.mutate || !Array.isArray(plan.ownedFields)) return null;
    // A mode reflow can resolve dimensions, text, spacing and related records.
    // This section-local copy/delete writer deliberately cannot install them.
    if (plan.options.kind === 'variable-mode' && plan.options.reflowAutoLayout) return null;
    const node = localRecords.read(current);
    if (!node) return null;
    const draft = plan.mutate(node, baseline);
    return draft ? localRecords.write(current, draft, plan.ownedFields) : null;
  }

  return Object.freeze({ numeric, record, applyLocal });
}
