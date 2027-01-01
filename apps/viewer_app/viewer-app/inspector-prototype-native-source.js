import { matchingDocumentLayerIds } from './matching-layer-utils.js';

const text = value => String(value ?? '');
const fingerprint = value => JSON.stringify(value);
const sameList = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
const sorted = values => [...values].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
const referenceFields = ['sourceNodeId', 'originInstanceId', 'symbolId'];
// These are direct canonical node readers in interaction destinations and
// transitions. Do not treat variableId, collectionId or interaction.id as nodes.
const destinationFields = new Set(['destinationId', 'transitionNodeId', 'targetNodeId', 'overlayTargetId', 'swapInstanceId']);
const interactionCatalogFields = ['navigationIds', 'variantIds', 'scrollIds', 'videoIds', 'animationIds', 'negativeIds'];
const navigationTypes = new Set(['FRAME', 'SECTION', 'SYMBOL', 'COMPONENT']);

function interactionCatalogShape(value) {
  if (!value || typeof value.authorityKey !== 'string' || !value.authorityKey
    || typeof value.animationRevision !== 'string' || !value.animationRevision) return null;
  const result = { authorityKey: value.authorityKey, animationRevision: value.animationRevision };
  for (const field of interactionCatalogFields) {
    const ids = value[field];
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !id)
      || new Set(ids).size !== ids.length) return null;
    result[field] = Object.freeze([...ids]);
  }
  return Object.freeze(result);
}

// An opening authority excludes ordinary UI drafts, active-action selection and
// canvas anchor coordinates. The injected native authorityKey fences reopening
// the same source/interaction, including a canvas opening of that same pair.
function interactionEditorShape(editor) {
  if (!editor || typeof editor.nodeId !== 'string' || !editor.nodeId
    || typeof editor.interactionId !== 'string' || !editor.interactionId
    || editor.matchingTargets != null && !Array.isArray(editor.matchingTargets)) return null;
  const targets = (editor.matchingTargets || []).map(target => {
    if (typeof target?.nodeId !== 'string' || !target.nodeId
      || typeof target.interactionId !== 'string' || !target.interactionId) throw new TypeError('Invalid native Interaction matching target');
    return [target.nodeId, target.interactionId];
  });
  if (new Set(targets.map(target => fingerprint(target))).size !== targets.length) return null;
  if (editor.canvasAnchor != null && (!Number.isFinite(editor.canvasAnchor.x) || !Number.isFinite(editor.canvasAnchor.y))) return null;
  return { nodeId: editor.nodeId, interactionId: editor.interactionId, targets,
    anchor: editor.canvasAnchor != null ? 'canvas' : 'inspector' };
}

function selectionShape(selection) {
  if (!selection || !Array.isArray(selection.entries)) return null;
  const entries = selection.entries.map(entry => {
    if (!entry || !['document', 'local'].includes(entry.owner) || typeof entry.sourceId !== 'string' || !entry.sourceId
      || !entry.record || !entry.inspectorNode) throw new TypeError('Incomplete native Prototype selection');
    return [entry.owner, entry.sourceId, text(entry.treeId), entry.layerVirtual === true];
  });
  if (selection.primary && !selection.entries.includes(selection.primary)) return null;
  return { entries, primary: selection.primary ? selection.entries.indexOf(selection.primary) : -1,
    multi: selection.isMulti === true };
}

/** A private deterministic record collector, not a mutation or permission
 * owner. Current canonical pointers/versions come from native ingress. The
 * selection port must retain exact stable display-only refs for synthetic/local
 * nodes; same-ID equality never grants canonical document authority.
 *
 * Records are Page first, then document IDs in code-point order. Topology keeps
 * native catalog/child ordering, structural references and selection/cohort
 * membership, independent of mutable current interactions/starting points.
 *
 * Label destinations are sticky within a stable native scope. Removing an
 * interaction cannot shrink its exact install scope. A retained native modal
 * that introduces another destination normally retires the old presentation
 * receipt. getScopeKey should include Page/selection/actor/bootstrap epoch, not
 * record revisions or ordinary editor open/close. Immutable initial masters are
 * fingerprinted separately; variable-definition revisions belong in adapter
 * scalar context because variables are not document install targets.
 *
 * Optional readInteractionCatalog is called only for an actual open native
 * editor. It must return ordered unique navigationIds/variantIds/scrollIds/
 * videoIds/animationIds/negativeIds, a stable opening authorityKey and a scalar
 * animationRevision covering the entire native motion catalog and labels. Its
 * injected readers trace semantic misses, ancestry and immutable masters. This
 * extends this same private record authority; it does not create a dialog owner.
 */
export function createInspectorPrototypeNativeSource(native) {
  for (const name of ['currentPage', 'selectedInspectorSelectionModel', 'getNodeById', 'getPageNodeIds',
    'getChildrenById', 'readInspectorPositionTarget', 'paintAuxiliaryRecordVersion', 'getInteractionEditor']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Prototype source requires ${name}`);
  }
  for (const name of ['getScopeKey', 'getInitialNodeById', 'readInteractionCatalog']) {
    if (native[name] !== undefined && typeof native[name] !== 'function') throw new TypeError(`Prototype source ${name} must be a function`);
  }
  let stickyScope = null, stickyDestinations = new Set();
  return function readSource() {
    try {
      const page = native.currentPage(), selection = native.selectedInspectorSelectionModel();
      if (!page || typeof page.id !== 'string' || !page.id) return null;
      const shape = selectionShape(selection);if (!shape) return null;
      const version = native.paintAuxiliaryRecordVersion(page), pageFingerprint = fingerprint(page);
      if (typeof version !== 'string' || !version || typeof pageFingerprint !== 'string') return null;
      const suppliedScope = native.getScopeKey?.();
      if (native.getScopeKey && typeof suppliedScope !== 'string') return null;
      const scope = fingerprint([page.id, shape, suppliedScope ?? '']);
      if (scope !== stickyScope) { stickyScope = scope;stickyDestinations = new Set(); }
      const records = new Map(), missing = new Set(), childLists = new Map(), visited = new Map();
      const initialBaselines = new Map(), initialReferences = new Map(), cohorts = [], cohortIds = new Set(), labelRecords = new Set(), matchingReads = new Set();

      function getNode(id) {
        const normalized = text(id);if (!normalized) return null;
        const record = native.getNodeById(normalized) || null;
        // Native nodeById may contain a CANVAS companion with the Page's ID.
        // The Page receipt is the operative pageById record; matching ancestry
        // already recognizes that boundary by ID, not companion paint metadata.
        if (normalized === page.id) return record;
        if (!record) {
          if (records.has(normalized)) throw new TypeError('Prototype dependency disappeared during collection');
          missing.add(normalized);return null;
        }
        if (missing.has(normalized)) throw new TypeError('Missing Prototype dependency appeared during collection');
        if (record.id !== normalized) throw new TypeError('Non-canonical Prototype dependency');
        const target = native.readInspectorPositionTarget('document', normalized);
        if (target?.record !== record || typeof target.version !== 'string' || !target.version)
          throw new TypeError('Unversioned Prototype document dependency');
        const value = Object.freeze({ owner: 'document', id: normalized, record,
          version: target.version, fingerprint: fingerprint(record) });
        if (typeof value.fingerprint !== 'string') throw new TypeError('Non-serializable Prototype dependency');
        const before = records.get(normalized);
        if (before && (before.record !== value.record || before.version !== value.version || before.fingerprint !== value.fingerprint))
          throw new TypeError('Prototype dependency changed during collection');
        records.set(normalized, before || value);missing.delete(normalized);return record;
      }
      function getChildren(id) {
        const normalized = text(id), ids = native.getChildrenById(normalized);
        if (!Array.isArray(ids) || ids.some(value => typeof value !== 'string' || !value))
          throw new TypeError('Invalid native Prototype child catalog');
        const captured = [...ids], before = childLists.get(normalized);
        if (before && !sameList(before, captured)) throw new TypeError('Prototype child membership changed during collection');
        childLists.set(normalized, before || captured);return captured;
      }
      function initial(id) {
        const normalized = text(id);if (!normalized || !native.getInitialNodeById) return null;
        if (initialBaselines.has(normalized)) return initialReferences.get(normalized);
        const record = native.getInitialNodeById(normalized) || null;
        if (record && record.id !== normalized) throw new TypeError('Invalid immutable Prototype baseline');
        const value = record ? fingerprint(record) : null;
        if (record && typeof value !== 'string') throw new TypeError('Non-serializable immutable Prototype baseline');
        initialReferences.set(normalized, record);
        initialBaselines.set(normalized, value);return record;
      }
      function visit(id, deep = false, labels = false) {
        const normalized = text(id);if (!normalized || normalized === page.id) return;
        const record = getNode(normalized);if (!record) return;
        if (labels) labelRecords.add(record);
        const previous = visited.get(normalized) || 0;
        const needed = 1 | (deep ? 2 : 0) | (labels ? 4 : 0);
        if ((previous & needed) === needed) return;
        visited.set(normalized, previous | needed);
        if (record.parentId && record.parentId !== record.pageId) visit(record.parentId);
        for (const field of referenceFields) if (record[field] && text(record[field]) !== normalized) {
          const ref = text(record[field]);initial(ref);visit(ref, false, labels);
        }
        if (deep) for (const childId of getChildren(normalized)) visit(childId, true, labels);
      }
      function ancestryIsAcyclic(id) {
        const seen = new Set();let cursor = getNode(id);
        while (cursor?.id && cursor.id !== page.id) {
          if (seen.has(cursor.id)) return false;seen.add(cursor.id);
          if (!cursor.parentId || cursor.parentId === cursor.pageId) break;
          cursor = getNode(cursor.parentId);
        }
        return true;
      }
      function frameCatalog() {
        const ids = native.getPageNodeIds(page.id);
        if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !id)) throw new TypeError('Invalid native Page catalog');
        return ids.filter(id => {
          const record = native.getNodeById(id);
          return record?.id === id && record.pageId === page.id && record.parentId === page.id
            && text(record.type).toUpperCase() === 'FRAME';
        });
      }
      const catalog = frameCatalog();for (const id of catalog) getNode(id);
      for (const entry of selection.entries) {
        if (entry.owner !== 'document') {
          // Display-only local inspector nodes can refer to document parents and
          // sources; their raw local record never becomes a document receipt.
          const display = entry.inspectorNode;
          if (display.parentId && display.parentId !== page.id) visit(display.parentId);
          for (const field of referenceFields) if (display[field]) { initial(text(display[field]));visit(display[field]); }
          labelRecords.add(display);continue;
        }
        const record = getNode(entry.sourceId);
        if (!record || record !== entry.record || record.pageId !== page.id || !ancestryIsAcyclic(record.id)) return null;
        visit(record.id, true, true);
        // Trace the actual structural matcher, including unsuccessful candidate
        // reads. Do not filter by interaction IDs/action signatures here.
        const matches = matchingDocumentLayerIds(record.id, { getNode(id) {
          const candidate = getNode(id);
          if (candidate && candidate.id !== page.id) matchingReads.add(candidate.id);
          return candidate;
        }, getChildren });
        cohorts.push([record.id, [...matches]]);
        for (const id of matches) { cohortIds.add(id);visit(id); }
      }
      // Matching reads (including semantic misses) need structural parents and
      // sources. Do not iterate the growing receipt Map: that would accidentally
      // expand every catalog frame and then every unrelated sibling subtree.
      for (const id of matchingReads) visit(id);

      const editor = native.getInteractionEditor();
      let interactionCatalog = null, editorShape = null;
      if (editor && native.readInteractionCatalog) {
        editorShape = interactionEditorShape(editor);if (!editorShape) return null;
        const selectedIds = new Set(selection.entries.filter(entry => entry.owner === 'document'
          && entry.layerVirtual !== true && entry.inspectorNode === entry.record).map(entry => entry.sourceId));
        // A canvas anchor is a placement hint, never source-selection authority.
        // A matching source can be opened through a real native matching cohort
        // rooted in at least one currently selected canonical document record.
        if (!cohortIds.has(editor.nodeId) || !selectedIds.has(editor.nodeId)
          && !(editorShape.targets.length >= 2 && editorShape.targets.some(([id]) => selectedIds.has(id))
            && editorShape.targets.some(([id, idOfInteraction]) => id === editor.nodeId && idOfInteraction === editor.interactionId))) return null;
        if (editorShape.targets.some(([id]) => !cohortIds.has(id))) return null;
        const sourceNode = getNode(editor.nodeId);
        if (!sourceNode || sourceNode.pageId !== page.id || !ancestryIsAcyclic(sourceNode.id)) return null;
        for (const id of cohortIds) visit(id, false, true);
        const readers = { editor, page, sourceNode, selection,
          getNodeById: getNode, getChildrenById: getChildren,
          getInitialNodeById(id) { getNode(id);return initial(id); } };
        interactionCatalog = interactionCatalogShape(native.readInteractionCatalog(readers));
        if (!interactionCatalog) return null;
        // Native navigation reads all top-level candidates, including semantic
        // misses. Keep their exact records, not only the currently used frames.
        const topLevelIds = page.topLevelIds || [];
        if (!Array.isArray(topLevelIds) || topLevelIds.some(id => typeof id !== 'string' || !id)) return null;
        const navigationIds = topLevelIds.map(id => getNode(id)).filter(record => record
          && navigationTypes.has(text(record.type).toUpperCase())).map(record => record.id);
        if (!sameList(navigationIds, interactionCatalog.navigationIds)) return null;
        for (const field of interactionCatalogFields) for (const id of interactionCatalog[field]) {
          if (field === 'negativeIds') { if (getNode(id)) return null;continue; }
          const record = getNode(id);if (!record || id === page.id || !ancestryIsAcyclic(id)) return null;
          if (field === 'navigationIds' && record.pageId !== page.id) return null;
          visit(id);
          // The entire eligible read scope is known before a command. Assigning
          // one of these targets cannot expand the command's own install scope.
          stickyDestinations.add(id);
        }
        const repeated = interactionCatalogShape(native.readInteractionCatalog(readers));
        if (fingerprint(repeated) !== fingerprint(interactionCatalog)
          || fingerprint(interactionEditorShape(native.getInteractionEditor())) !== fingerprint(editorShape)) return null;
      }

      function destinations(value, seen = new WeakSet()) {
        if (!value || typeof value !== 'object' || seen.has(value)) return;
        seen.add(value);
        for (const [key, entry] of Object.entries(value)) {
          if ((destinationFields.has(key) || interactionCatalog && key === 'animationTimelineDefId')
            && typeof entry === 'string' && entry) stickyDestinations.add(entry);
          else if (entry && typeof entry === 'object') destinations(entry, seen);
        }
      }
      for (const record of labelRecords) destinations(record.prototypeInteractions);
      for (const id of sorted(stickyDestinations)) visit(id);

      function editorInsideCohort() {
        const editor = native.getInteractionEditor();if (!editor) return true;
        if (typeof editor.nodeId !== 'string' || !cohortIds.has(editor.nodeId)) return false;
        if (editor.matchingTargets != null && !Array.isArray(editor.matchingTargets)) return false;
        return (editor.matchingTargets || []).every(target => typeof target?.nodeId === 'string' && cohortIds.has(target.nodeId));
      }
      if (!editorInsideCohort()) return null;
      const primary = selection.primary;
      const node = primary ? primary.inspectorNode === primary.record && primary.owner === 'document'
        && !primary.layerVirtual ? getNode(primary.sourceId) : primary.inspectorNode : null;
      const structural = sorted(records.keys()).map(id => {
        const record = records.get(id).record;
        return [id, text(record.pageId), text(record.parentId), text(record.type), text(record.kind),
          ...referenceFields.map(field => text(record[field]))];
      });
      const topology = fingerprint({ page: page.id, selection: shape, catalog, structural,
        children: sorted(childLists.keys()).map(id => [id, childLists.get(id)]), cohorts,
        destinations: sorted(stickyDestinations), missing: sorted(missing), initial: sorted(initialBaselines.keys()).map(id => [id, initialBaselines.get(id)]),
        ...(interactionCatalog ? { interactionEditor: editorShape, interactionCatalog } : {}) });
      // One synchronous collection is still fenced against reentrant native
      // getters. Nothing copied earlier is silently replaced by a later read.
      if (native.currentPage() !== page || native.paintAuxiliaryRecordVersion(page) !== version
        || fingerprint(page) !== pageFingerprint || !sameList(frameCatalog(), catalog) || !editorInsideCohort()
        || native.getScopeKey && native.getScopeKey() !== suppliedScope) return null;
      const latest = native.selectedInspectorSelectionModel();
      if (fingerprint(selectionShape(latest)) !== fingerprint(shape) || latest.primary?.inspectorNode !== primary?.inspectorNode) return null;
      for (const entry of records.values()) {
        const target = native.readInspectorPositionTarget('document', entry.id);
        if (native.getNodeById(entry.id) !== entry.record || target?.record !== entry.record
          || target.version !== entry.version || fingerprint(entry.record) !== entry.fingerprint) return null;
      }
      for (const id of missing) if (native.getNodeById(id)) return null;
      for (const [id, ids] of childLists) {
        const next = native.getChildrenById(id);if (!Array.isArray(next) || !sameList(ids, next)) return null;
      }
      for (const [id, expected] of initialBaselines) {
        const next = native.getInitialNodeById(id) || null;if ((next ? fingerprint(next) : null) !== expected) return null;
      }
      if (native.currentPage() !== page || native.paintAuxiliaryRecordVersion(page) !== version
        || fingerprint(page) !== pageFingerprint || native.getScopeKey && native.getScopeKey() !== suppliedScope) return null;
      if (native.readInteractionCatalog && Boolean(native.getInteractionEditor()) !== Boolean(editor)) return null;
      if (interactionCatalog) {
        const finalEditor = native.getInteractionEditor();
        if (fingerprint(interactionEditorShape(finalEditor)) !== fingerprint(editorShape)) return null;
        // Final catalog collection is a validation read. A new uncaptured read
        // cannot silently enlarge an already-computed record/topology receipt.
        const finalCatalog = interactionCatalogShape(native.readInteractionCatalog({ editor: finalEditor, page,
          sourceNode: records.get(editorShape.nodeId)?.record, selection: latest,
          getNodeById(id) {
            const normalized = text(id), current = native.getNodeById(normalized) || null;
            if (normalized === page.id) return current;
            const captured = records.get(normalized);
            if (captured) {
              const target = native.readInspectorPositionTarget('document', normalized);
              if (current !== captured.record || target?.record !== current || target.version !== captured.version
                || fingerprint(current) !== captured.fingerprint) throw new TypeError('Changed final Interaction catalog record');
            } else if (!missing.has(normalized) || current) throw new TypeError('Uncaptured final Interaction catalog read');
            return current;
          },
          getChildrenById(id) {
            const normalized = text(id), captured = childLists.get(normalized), current = native.getChildrenById(normalized);
            if (!captured || !Array.isArray(current) || !sameList(captured, current)) throw new TypeError('Changed final Interaction child catalog');
            return [...current];
          },
          getInitialNodeById(id) {
            const normalized = text(id);if (!native.getInitialNodeById) return null;
            const current = native.getInitialNodeById(normalized) || null;
            if (!initialBaselines.has(normalized) || current !== initialReferences.get(normalized)
              || (current ? fingerprint(current) : null) !== initialBaselines.get(normalized))
              throw new TypeError('Changed final Interaction initial catalog');
            return current;
          } }));
        if (fingerprint(finalCatalog) !== fingerprint(interactionCatalog)
          || fingerprint(interactionEditorShape(native.getInteractionEditor())) !== fingerprint(editorShape)
          || native.currentPage() !== page || native.paintAuxiliaryRecordVersion(page) !== version
          || fingerprint(page) !== pageFingerprint || native.getScopeKey && native.getScopeKey() !== suppliedScope) return null;
        // Catalog ports are synchronous native readers but can be reentrant.
        // Recheck the complete receipt after the last port, including records
        // it did not happen to reread on that final invocation.
        for (const entry of records.values()) {
          const target = native.readInspectorPositionTarget('document', entry.id);
          if (native.getNodeById(entry.id) !== entry.record || target?.record !== entry.record
            || target.version !== entry.version || fingerprint(entry.record) !== entry.fingerprint) return null;
        }
        for (const id of missing) if (native.getNodeById(id)) return null;
        for (const [id, ids] of childLists) {
          const next = native.getChildrenById(id);if (!Array.isArray(next) || !sameList(ids, next)) return null;
        }
        for (const [id, expected] of initialBaselines) {
          const next = native.getInitialNodeById(id) || null;
          if (next !== initialReferences.get(id) || (next ? fingerprint(next) : null) !== expected) return null;
        }
        if (fingerprint(interactionEditorShape(native.getInteractionEditor())) !== fingerprint(editorShape)
          || native.currentPage() !== page || native.paintAuxiliaryRecordVersion(page) !== version
          || fingerprint(page) !== pageFingerprint || native.getScopeKey && native.getScopeKey() !== suppliedScope) return null;
      }
      return Object.freeze({ page, node,
        records: Object.freeze([Object.freeze({ owner: 'page', id: page.id, record: page, version, fingerprint: pageFingerprint }),
          ...sorted(records.keys()).map(id => records.get(id))]), topology,
        ...(interactionCatalog ? { interactionCatalog } : {}) });
    } catch { return null; }
  };
}
