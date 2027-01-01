import { createNodeTypeUtils } from './node-type-utils.js';
import { prototypeScrollDestinationNodes } from './prototype-scroll-destinations.js';
import {
  partitionPrototypeInstanceInteractions, prototypePresentationFrameForNode,
  prototypeTopVisibleVideoPaint,
} from './prototype-playback-utils.js';

const text = value => typeof value === 'string' ? value : '';
const freeze = Object.freeze;
const navigationTypes = new Set(['FRAME', 'SECTION', 'SYMBOL', 'COMPONENT']);
const sourceFields = ['sourceNodeId', 'originInstanceId', 'symbolId', 'prototypePlaybackInstanceId'];
const actionNodeFields = new Set(['destinationId', 'transitionNodeId', 'targetNodeId',
  'overlayTargetId', 'swapInstanceId', 'animationTimelineDefId']);
function ids(value, label) {
  if (!Array.isArray(value) || value.some(id => typeof id !== 'string' || !id)
    || new Set(value).size !== value.length) throw new TypeError(`Invalid native Interaction ${label}`);
  return [...value];
}

/** Extends the existing Prototype source receipt through its traced readers.
 * This is a read-only collector: opening authority and full motion revision are
 * supplied by their native owners; records and readers never leave the result.
 * Disabled/hidden candidates are still traced and included in fixed read scope.
 * It creates neither UI state nor a second document/mutation authority. */
export function createInspectorPrototypeInteractionCatalog(native) {
  for (const name of ['getAuthorityKey', 'getNodeIds', 'readAnimationCatalog', 'normalizedPrototypeScrollDirection']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Interaction catalog requires ${name}`);
  }
  if (native.getOpeningReferenceIds !== undefined && typeof native.getOpeningReferenceIds !== 'function')
    throw new TypeError('Interaction catalog getOpeningReferenceIds must be a function');
  function readInteractionCatalog({ editor, page, sourceNode, selection,
    getNodeById, getChildrenById, getInitialNodeById }) {
    for (const [name, value] of Object.entries({ getNodeById, getChildrenById, getInitialNodeById })) {
      if (typeof value !== 'function') throw new TypeError(`Interaction catalog requires traced ${name}`);
    }
    if (!page?.id || !sourceNode?.id || !editor?.interactionId || editor.nodeId !== sourceNode.id) return null;
    const authorityKey = native.getAuthorityKey(editor);
    if (typeof authorityKey !== 'string' || !authorityKey) return null;
    const negative = new Set(), dependencies = new Set(), retainedAnimations = new Set();
    function get(id) {
      const normalized = text(id);if (!normalized) return null;
      const record = getNodeById(normalized) || null;
      if (!record) { if (normalized !== page.id) negative.add(normalized);return null; }
      if (record.id !== normalized || negative.has(normalized)) throw new TypeError('Torn native Interaction catalog record');
      if (record.id !== page.id && !dependencies.has(record.id)) {
        dependencies.add(record.id);
        if (record.parentId) get(text(record.parentId));
        for (const field of sourceFields) if (record[field] && record[field] !== record.id) {
          const reference = text(record[field]);
          if (reference) { get(reference);getInitialNodeById(reference); }
        }
      }
      return record;
    }
    function children(id) { return ids(getChildrenById(id), 'child IDs'); }
    function initial(id) { get(id);return getInitialNodeById(id) || null; }
    if (get(sourceNode.id) !== sourceNode) return null;
    // The main-owned opening receipt preserves exact positive and negative
    // action references after an own removal. No records or cache live here.
    if (native.getOpeningReferenceIds)
      for (const id of ids(native.getOpeningReferenceIds(editor), 'opening reference IDs')) get(id);
    const nodeTypes = createNodeTypeUtils({ nodeById: { get }, childrenById: { get: children },
      state: {}, hasVectorData: () => false });
    function parent(record) {
      const direct = record?.parentId ? get(text(record.parentId)) : null;
      if (direct) return direct;
      const origin = text(record?.originInstanceId || record?.prototypePlaybackInstanceId);
      return origin && origin !== record?.id ? get(origin) : null;
    }
    function topLevelId(record) {
      const seen = new Set();let cursor = record;
      while (cursor?.id && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        if (cursor.parentId === page.id) return cursor.id;
        cursor = parent(cursor);
      }
      return '';
    }
    function frame(record) {
      return prototypePresentationFrameForNode(record, { pages: [page], pageId: record?.pageId || page.id,
        getNodeById: get, getParentNode: parent });
    }
    function retained(value, seen = new WeakSet()) {
      if (!value || typeof value !== 'object' || seen.has(value)) return;
      seen.add(value);
      for (const [field, item] of Object.entries(value)) {
        if (actionNodeFields.has(field) && text(item)) {
          const record = get(item);
          if (record && field === 'animationTimelineDefId') retainedAnimations.add(item);
        } else if (item && typeof item === 'object') retained(item, seen);
      }
    }
    const cohortIds = new Set([sourceNode.id]);
    for (const target of editor.matchingTargets || []) if (text(target?.nodeId)) cohortIds.add(target.nodeId);
    for (const entry of selection?.entries || []) if (entry?.owner === 'document' && text(entry.sourceId)) cohortIds.add(entry.sourceId);
    for (const id of cohortIds) {
      const record = get(id);if (!record) continue;
      retained(record.prototypeInteractions);
      const inherited = partitionPrototypeInstanceInteractions(record, get, initial);
      retained(inherited.own);retained(inherited.inherited);
    }

    // Keep every native top-level option, including the current frame and
    // invisible/locked values. Enablement remains the native command owner.
    const navigationIds = ids(page.topLevelIds || [], 'top-level IDs').map(get)
      .filter(record => record && navigationTypes.has(String(record.type || '').toUpperCase())).map(record => record.id);
    // The shared native ancestor matcher assumes well-formed direct ancestry.
    // NativeSource already fences this; keep the standalone port bounded too.
    const ancestorIds = new Set();let ancestor = sourceNode;
    while (ancestor?.id && ancestor.id !== page.id) {
      if (ancestorIds.has(ancestor.id)) return null;
      ancestorIds.add(ancestor.id);
      ancestor = ancestor.parentId ? get(text(ancestor.parentId)) : null;
    }
    const sourceSymbol = sourceNode.symbolId ? get(text(sourceNode.symbolId)) : null;
    const variantId = nodeTypes.isVariantNode(sourceNode) ? sourceNode.id
      : nodeTypes.isVariantNode(sourceSymbol) ? sourceSymbol.id
        : nodeTypes.findMatchingAncestor(sourceNode.parentId, nodeTypes.isVariantNode);
    const variant = variantId ? get(variantId) : null;
    const componentSet = variant?.parentId ? get(text(variant.parentId)) : null;
    const variantIds = nodeTypes.isComponentSetNode(componentSet)
      ? nodeTypes.symbolChildIds(componentSet.id).map(get).filter(nodeTypes.isVariantNode).map(record => record.id) : [];
    const scrollIds = prototypeScrollDestinationNodes({ sourceNode, topLevelFrameIdForNode: topLevelId,
      getNodeById: get, getChildrenById: children,
      scrollDirectionForNode: native.normalizedPrototypeScrollDirection,
    }).map(record => record.id);

    frame(sourceNode);
    const videoIds = ids(native.getNodeIds(), 'node IDs').map(get).filter(record => record
      && record.pageId === sourceNode.pageId && prototypeTopVisibleVideoPaint(record.fills))
      // Capture the complete fixed page-video read scope. Native option menus
      // retain their source-frame/retained-target filter. Removing one own
      // retained out-of-frame reference must not shrink this receipt scope.
      .map(record => { frame(record);return record; })
      .sort((left, right) => left.id === sourceNode.id ? -1 : right.id === sourceNode.id ? 1
        : String(left.name || '').localeCompare(String(right.name || ''))).map(record => record.id);
    const motion = native.readAnimationCatalog({ getNodeById: get, sourceNode });
    if (typeof motion?.animationRevision !== 'string' || !motion.animationRevision) return null;
    const animationCandidates = new Set(ids(motion.candidateIds, 'animation candidate IDs'));
    for (const id of retainedAnimations) animationCandidates.add(id);
    const animationIds = [...animationCandidates].map(get).filter(Boolean)
      .sort((left, right) => left.id === sourceNode.id ? -1 : right.id === sourceNode.id ? 1
        : String(left.name || '').localeCompare(String(right.name || ''))).map(record => record.id);
    if (native.getAuthorityKey(editor) !== authorityKey) return null;
    return freeze({ authorityKey, animationRevision: motion.animationRevision,
      navigationIds: freeze(navigationIds), variantIds: freeze(variantIds), scrollIds: freeze(scrollIds),
      videoIds: freeze(videoIds), animationIds: freeze(animationIds),
      negativeIds: freeze([...negative].sort((left, right) => left < right ? -1 : left > right ? 1 : 0)) });
  }
  return freeze({ readInteractionCatalog });
}
