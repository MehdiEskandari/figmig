import { inspectorLayoutNumericTarget } from './inspector-layout-transaction.js';
import { normalizeTextAutoResizeMode } from './native-text-tool-utils.js';

const dimensions = new Set(['width', 'height']);
const constraints = new Set(['minWidth', 'maxWidth', 'minHeight', 'maxHeight']);
const pairs = new Set(['horizontal', 'vertical']);

/** Numeric dispatch extracted from the native Layout controls. Every geometry
 * operation and record sink remains an injected native owner. No DOM target is
 * manufactured and the complete lifecycle travels through every branch. */
export function createInspectorLayoutScalarWriter({
  readSelection, numericValue, autoSizeText, isNativeTool,
  generatedPath, requiresReflow, directReflow, isPadding,
  commitSingle, commitSelection, commitGroup, commitTranslations,
  spacingTranslations, componentSpacingEntries, commitBranch,
  selectedTracks, setTrackValue, format,
}) {
  // Retain each layer's starting size for this transaction only. Intermediate
  // previews may be rounded or clamped independently on the two axes.
  const dimensionSources = new WeakMap();
  function dimensionSource(captured, record) {
    let sizes = dimensionSources.get(captured);
    if (!sizes) {
      sizes = new Map();
      dimensionSources.set(captured, sizes);
    }
    const key = record.sourceLocalObjectId ? `local:${record.sourceLocalObjectId}` : `document:${record.id}`;
    if (!sizes.has(key)) sizes.set(key, record);
    return sizes.get(key);
  }
  return (captured, value, lifecycle) => {
    const target = inspectorLayoutNumericTarget(captured.target || captured.property);
    if (!target || !Number.isFinite(value) || !lifecycle.isCurrent()) return false;
    const current = readSelection();
    if (!current?.node || !current.selection?.entries?.length || !lifecycle.isCurrent()) return false;
    const { node, selection } = current;
    const options = { ...lifecycle, history: false, persist: false, interactive: true,
      scheduleRefresh: false, source: captured.previewSource || 'inspector-layout-continuous', kind: 'layout',
      preserveSceneDocumentRaster: true, preservePendingSceneDocumentRaster: true,
      preserveCurrentCanvasOnPendingRaster: true, currentValue: value, label: format(value) };
    if (target.kind === 'track') {
      const index = selectedTracks(node, target.axis).findIndex(track => track.id === target.id);
      return index >= 0 && !!setTrackValue(target.axis, index, value, null, options);
    }
    if (target.kind === 'list-spacing') {
      if (target.owner === 'component-set') {
        const entries = componentSpacingEntries(node, target.axis, value);
        return !!entries && (!entries.length || commitBranch(entries, options) === true);
      }
      const translations = spacingTranslations(captured.spacingPlan, selection.rootEntries, value);
      return !!translations && (Array.from(translations.values()).every(delta => Math.abs(delta.dx) <= 0.001 && Math.abs(delta.dy) <= 0.001)
        || commitTranslations(selection, translations, { ...options, historyLabel: 'inspector list spacing' }) === true);
    }
    const property = target.property;
    const minimum = captured.minimum, maximum = captured.maximum;
    value = Math.max(Number.isFinite(minimum) ? minimum : -Infinity,
      Math.min(Number.isFinite(maximum) ? maximum : Infinity, value));
    if (property === 'gridColumnSpan' || property === 'gridRowSpan') value = Math.max(1, Math.round(value));
    const dimension = dimensions.has(property), constraint = constraints.has(property), pair = pairs.has(property);
    const mutator = record => {
      const source = dimension ? dimensionSource(captured, record) : null;
      const text = dimension && String(record.type || record.kind).toUpperCase() === 'TEXT';
      if (text && source[property] === value) return source;
      let next = numericValue(record, property, value, source);
      if (text && !next.affineTransformOwned && !Number(next.rotation)) {
        // A manual width fixes that axis, keeping automatic height if
        // available. Editing height explicitly fixes both axes. Evaluate
        // each selected record, never apply the primary layer's mode to all.
        const autoHeight = property === 'width'
          && normalizeTextAutoResizeMode(source.textAutoResize) !== 'NONE'
          && next.height === record.height && !record.textOnPath;
        next = { ...next, textAutoResize: autoHeight ? 'HEIGHT' : 'NONE',
          localWidth: next.width, localHeight: next.height };
        if (autoHeight) next = autoSizeText(source, next);
      } else if (constraint) next = autoSizeText(record, next);
      return selection.isMulti && dimension && isNativeTool(record) ? generatedPath(next) : next;
    };
    const mutationOptions = { ...options,
      kind: dimension ? 'position' : 'layout', currentValue: value, label: format(value),
      reflowAutoLayout: pair || requiresReflow(property),
      reflowAutoLayoutAncestors: pair || isPadding(property) ? false : true,
      directAutoLayoutReflow: pair || constraint || directReflow(property),
      fitGroupAncestors: dimension, resizeConstrainedChildren: dimension,
      historyLabel: dimension ? 'resize node' : constraint ? `set ${property}` : 'change auto layout' };
    if (selection.isMulti) {
      if (selection.entries.some(entry => entry.locked || entry.layerVirtual)) return false;
      return !!commitSelection(selection, mutator, null, { ...mutationOptions,
        resizeSelectionDimensions: dimension,
        reflowAutoLayoutSelectionRoots: pair || requiresReflow(property),
        reflowAutoLayoutAncestors: true, historyLabel: dimension ? 'resize selection' : mutationOptions.historyLabel });
    }
    if (dimension && node.type === 'GROUP' && !node.sourceLocalObjectId) {
      return commitGroup(node, property, value, null, {
        ...mutationOptions, dimensionSource: dimensionSource(captured, node),
      }) === true;
    }
    return !!commitSingle(mutator, null, mutationOptions);
  };
}

/** The native component-set list-spacing calculation, now independent of the
 * removed numeric DOM carrier/history flag. Children keep full native records. */
export function inspectorComponentSetSpacingEntries(node, axis, value, {
  children, clone, move, round,
}) {
  if (String(node?.kind || node?.type || '').toUpperCase() !== 'COMPONENT_SET'
    || !['x', 'y'].includes(axis)) return null;
  const size = axis === 'x' ? 'width' : 'height', other = axis === 'x' ? 'y' : 'x';
  const groups = [];
  for (const child of children(node.id)) {
    const start = Number(child[axis]), extent = Number(child[size]), cross = Number(child[other]);
    if (![start, extent, cross].every(Number.isFinite)) continue;
    let group = groups.find(candidate => Math.abs(candidate.cross - cross) < 0.001);
    if (!group) groups.push(group = { cross, entries: [] });
    group.entries.push({ child, start, extent });
  }
  const entries = [];
  for (const group of groups) {
    const ordered = group.entries.slice().sort((a, b) => a.start - b.start);
    if (ordered.length < 2) continue;
    let cursor = ordered[0].start + ordered[0].extent;
    for (const entry of ordered.slice(1)) {
      const start = cursor + Math.max(value, 0), delta = round(start - entry.start);
      if (Math.abs(delta) > 0.001) entries.push({ nodeId: entry.child.id,
        node: move(clone(entry.child), axis === 'x' ? delta : 0, axis === 'y' ? delta : 0) });
      cursor = start + entry.extent;
    }
  }
  return entries;
}
