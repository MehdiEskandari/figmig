/** @typedef {import('../src/features/layers/types').LayerGlyph} LayerGlyph */
/** @typedef {import('../src/features/layers/types').LayerFieldPatch} LayerFieldPatch */
/** @typedef {import('../src/features/layers/types').LayerSelectionSnapshot} LayerSelectionSnapshot */
/** @typedef {import('../src/features/layers/types').LayerTreeSnapshot} LayerTreeSnapshot */

const componentKinds = new Set(['INSTANCE', 'COMPONENT', 'COMPONENT SET', 'VARIANT']);
const emptySelection = Object.freeze({ directIds: Object.freeze([]), paintedIds: Object.freeze([]), ancestorIds: Object.freeze([]), primaryId: '' });
const immutableIds = values => Object.freeze([...new Set(values || [])].filter(id => typeof id === 'string' && id.length));

/**
 * Project the existing native hierarchy into detached display metadata. The
 * engine keeps ownership of records, instance resolution and selection; this
 * helper neither retains a hierarchy nor reads/writes rendered elements.
 *
 * Tree, selection and field publications are deliberately separate. Selecting
 * a row never redoes glyph fitting, query matching or hierarchy projection.
 */
export function createLayersPresentation(deps) {
  function accent(node, lookup) {
    const kind = deps.nodeKind(node);
    if (componentKinds.has(kind)) return true;
    if (kind === 'TEXT') return false;
    const seen = new Set([node.id]);
    let parentId = node.parentId;
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = lookup.get(parentId) || deps.getDocumentNode(parentId);
      if (!parent) break;
      if (componentKinds.has(deps.nodeKind(parent))) return true;
      parentId = parent.parentId;
    }
    return false;
  }

  /** @returns {LayerGlyph} */
  function glyph(node) {
    const key = deps.layerIconKey(node);
    if (key !== 'vector') return Object.freeze({ kind: 'static', key });
    const vector = vectorLayerGlyph(node, deps);
    return vector || Object.freeze({ kind: 'static', key: 'vector' });
  }

  /** @returns {LayerFieldPatch} */
  function fieldsForNode(node, lookup) {
    const local = node.layerSelectionKind === 'local';
    const owner = node.layerVirtual ? 'virtual' : local ? 'local' : 'document';
    const visibility = deps.layerNodeVisibilityState(node, lookup);
    const lock = deps.layerNodeLockState(node, lookup);
    return Object.freeze({
      id: String(node.id),
      name: String(local && deps.localObjectForId(node.layerLocalObjectId)?.kind === 'pen'
        ? deps.drawModeLayerDisplayName(node) : deps.layerTreeDisplayName(node)),
      owner, sourceId: String(node.layerLocalObjectId || node.layerSourceNodeId || node.id), glyph: glyph(node),
      mask: node.mask === true || node.isMask === true, accent: accent(node, lookup),
      visibility: !visibility.directVisible && visibility.hiddenAncestorId === node.id
        ? 'hidden-direct' : !visibility.effectiveVisible ? 'hidden-inherited' : 'visible',
      lock: lock.directLocked && lock.lockedAncestorId === node.id
        ? 'locked-direct' : lock.effectiveLocked ? 'locked-inherited' : 'unlocked',
      directlyHidden: node.visible === false, directlyLocked: !!node.locked,
      canRename: true,
      canDrag: !lock.effectiveLocked && !node.layerVirtual && (local || !!deps.getDocumentNode(node.id)),
      canLock: !node.layerVirtual, canChangeVisibility: true,
    });
  }

  /** @returns {LayerSelectionSnapshot} */
  function selection(layerTree, options = {}) {
    if (!layerTree?.byId?.size) return emptySelection;
    const primaryId = deps.currentLayerSelectionId(layerTree) || '';
    const directIds = immutableIds(deps.currentDirectLayerSelectionIdSet(layerTree, primaryId));
    const paintedIds = immutableIds(deps.currentLayerSelectionIdSet(layerTree, primaryId));
    const ancestors = new Set();
    for (const id of paintedIds) for (const ancestor of deps.layerSelectionTrail(layerTree, id)) ancestors.add(ancestor);
    return Object.freeze({ directIds, paintedIds, ancestorIds: immutableIds(ancestors), primaryId,
      ...(options.revealId ? { revealId: String(options.revealId) } : {}),
      ...(typeof options.focusOwned === 'boolean' ? { focusOwned: options.focusOwned } : {}),
    });
  }

  /** @returns {readonly LayerFieldPatch[]} */
  function fields(layerTree, ids) {
    const patches = [];
    for (const id of new Set(ids || [])) {
      const node = layerTree?.byId?.get(id);
      if (node) patches.push(fieldsForNode(node, layerTree.byId));
    }
    return Object.freeze(patches);
  }

  function revealSelectionPath(layerTree, expanded, query, { revealId }) {
    // Restore only the pending primary path, after saved disclosure loads.
    // Once React consumes the reveal, the selected row may be collapsed
    // without unrelated redraws opening it again. Search owns its own paths.
    if (!revealId || query || revealId !== deps.currentLayerSelectionId(layerTree)) return;
    for (const id of deps.layerSelectionTrail(layerTree, revealId)) {
      if (id !== revealId) expanded.add(id);
    }
  }

  /** @returns {LayerTreeSnapshot} */
  function tree({ layerTree, pageId, query = '', expandedIds = [], selectionOptions = {} }) {
    if (!pageId || !layerTree) return Object.freeze({ rows: Object.freeze([]), totalCount: 0, empty: 'no-page', validExpandedIds: Object.freeze([]), selection: emptySelection });
    const expanded = new Set([pageId]);
    // Probe only requested IDs. Restoring one collapsed page must not enumerate
    // thousands of instance-derived descendants to validate disclosure.
    for (const value of expandedIds) {
      const id = typeof value === 'string' ? value.trim() : '';
      if (id && !expanded.has(id) && layerTree.byId.has(id)) expanded.add(id);
    }
    revealSelectionPath(layerTree, expanded, query, selectionOptions);
    const normalizedQuery = String(query).trim().toLowerCase();
    const matches = layerMatches(layerTree, normalizedQuery, deps.filterNode);
    const roots = deps.displayLayerOrder(layerTree.roots || []);
    const rows = [], seen = new Set();
    const stack = roots.slice().reverse().map(id => ({ id, depth: 0 }));
    while (stack.length) {
      const { id, depth } = stack.pop();
      if (seen.has(id) || !matches.get(id)) continue;
      seen.add(id);
      const node = layerTree.byId.get(id);
      if (!node) continue;
      const children = deps.displayLayerOrder(layerTree.childrenById.get(id) || [], node);
      const isExpanded = query ? children.some(childId => matches.get(childId)) : expanded.has(id);
      rows.push(Object.freeze({ ...fieldsForNode(node, layerTree.byId),
        parentId: node.parentId || null, depth, hasChildren: children.length > 0, expanded: isExpanded,
      }));
      if (isExpanded) for (let index = children.length - 1; index >= 0; index--) stack.push({ id: children[index], depth: depth + 1 });
    }
    return Object.freeze({ rows: Object.freeze(rows), totalCount: normalizedQuery ? matches.count : layerTree.byId.size,
      empty: roots.length ? null : 'no-layers', validExpandedIds: Object.freeze([...expanded]), selection: selection(layerTree, selectionOptions),
    });
  }
  /** Draw reuses native membership/order and paint geometry, but publishes no SVG HTML. */
  function drawTree({ layerTree, pageId, query = '', expandedIds = [], rootIds = [], matches, selectionOptions = {} }) {
    if (!pageId || !layerTree) return Object.freeze({ rows: Object.freeze([]), totalCount: 0, empty: 'no-page', validExpandedIds: Object.freeze([]), selection: emptySelection });
    const expanded = new Set(expandedIds.filter(id => typeof id === 'string' && layerTree.byId.has(id)));
    revealSelectionPath(layerTree, expanded, query, selectionOptions);
    const rows = [], seen = new Set(), stack = rootIds.slice().reverse().map(id => ({ id, depth: 0 }));
    while (stack.length) {
      const { id, depth } = stack.pop();
      if (seen.has(id) || !matches.get(id)) continue;
      seen.add(id);
      const node = layerTree.byId.get(id);
      if (!node) continue;
      const children = deps.displayLayerOrder(layerTree.childrenById.get(id) || [], node).filter(childId => {
        const child = layerTree.byId.get(childId);
        return child && matches.get(childId) && child.layerSelectionKind !== 'local';
      });
      const isExpanded = query ? children.length > 0 : expanded.has(id);
      rows.push(Object.freeze({ ...fieldsForNode(node, layerTree.byId), name: String(deps.drawModeLayerDisplayName(node)),
        parentId: node.parentId || null, depth, hasChildren: children.length > 0, expanded: isExpanded,
        canRename: false, canDrag: false, drawPreview: deps.drawModeLayerPreview(node),
      }));
      if (isExpanded) for (let index = children.length - 1; index >= 0; index--) stack.push({ id: children[index], depth: depth + 1 });
    }
    return Object.freeze({ rows: Object.freeze(rows), totalCount: rootIds.length, empty: rootIds.length ? null : 'no-layers',
      validExpandedIds: Object.freeze([...expanded]), selection: selection(layerTree, selectionOptions),
    });
  }
  return Object.freeze({ tree, drawTree, selection, fields, glyph });
}

// Searching visits every reachable node once and includes matching ancestors.
// With no query, membership is lazy: collapsed branches are not visited at all.
function layerMatches(tree, query, filterNode) {
  if (!query) return { get: id => tree.byId.has(id) };
  const matches = new Map(), stack = (tree.roots || []).slice().reverse().map(id => ({ id }));
  while (stack.length) {
    const frame = stack.pop();
    if (frame.node) {
      matches.set(frame.id, filterNode(frame.node, query) || frame.children.some(id => matches.get(id)));
      continue;
    }
    if (matches.has(frame.id)) continue;
    matches.set(frame.id, false);
    const node = tree.byId.get(frame.id);
    if (!node) continue;
    const children = tree.childrenById.get(frame.id) || [];
    stack.push({ id: frame.id, node, children });
    for (let index = children.length - 1; index >= 0; index--) if (!matches.has(children[index])) stack.push({ id: children[index] });
  }
  let count = 0;
  for (const matched of matches.values()) if (matched) count++;
  return { get: id => matches.get(id), count };
}

/** Actual native fitted glyph geometry, without transporting generated SVG HTML.
 * @returns {LayerGlyph|null}
 */
export function vectorLayerGlyph(node, deps) {
  const local = node?.layerLocalObjectId ? deps.localObjectForId(node.layerLocalObjectId) : null;
  if (local?.kind === 'pen' && Array.isArray(local.points) && local.points.length > 1) {
    const bounds = deps.pathBoundsForPoints(local.points);
    if (bounds) {
      const scale = 9 / Math.max(Number(bounds.width) || 1, Number(bounds.height) || 1, 1);
      const offsetX = (10 - (Number(bounds.width) || 1) * scale) / 2;
      const offsetY = (10 - (Number(bounds.height) || 1) * scale) / 2;
      const transform = point => ({ x: offsetX + (Number(point.x) - Number(bounds.x || 0)) * scale, y: offsetY + (Number(point.y) - Number(bounds.y || 0)) * scale });
      const points = local.points.map(point => ({ ...point, ...transform(point),
        controlIn: point.controlIn ? transform(point.controlIn) : undefined,
        controlOut: point.controlOut ? transform(point.controlOut) : undefined,
      }));
      const d = local.drawTool === 'pencil' ? deps.smoothPencilPathData(points, deps.roundMetric) : deps.pathDataForPoints(points, !!local.closed);
      if (d) return Object.freeze({ kind: 'vector', key: 'vector', viewBox: Object.freeze([0, 0, 10, 10]), paths: Object.freeze([Object.freeze({ d: String(d), strokeWidth: 1 })]) });
    }
  }
  const record = node?.id ? deps.getDocumentNode(node.id) || node : node;
  const paths = Array.isArray(record?.vectorPaths) ? record.vectorPaths.filter(path => path?.svgPath).slice(0, 4) : [];
  if (!paths.length) return null;
  const bounds = deps.svgPathsApproxBounds(paths), round = deps.roundMetric;
  const x = Number.isFinite(Number(bounds?.x)) ? Number(bounds.x) : 0;
  const y = Number.isFinite(Number(bounds?.y)) ? Number(bounds.y) : 0;
  const width = Math.max(Number(bounds?.width) || Number(record?.width) || 1, 1);
  const height = Math.max(Number(bounds?.height) || Number(record?.height) || 1, 1);
  const strokeWidth = round(Math.max(Math.min(Number(record?.strokeWeight) || 1, 4), 0.75));
  return Object.freeze({ kind: 'vector', key: 'vector', viewBox: Object.freeze([round(x), round(y), round(width), round(height)]),
    paths: Object.freeze(paths.map(path => Object.freeze({ d: String(path.svgPath), strokeWidth }))),
  });
}
