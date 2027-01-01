import { documentRecordReparentedToParent } from './document-duplicate-placement.js';
import {
  buildClipboardDependencies,
  prepareClipboardDependenciesForPaste,
  rewriteClipboardNodeReferences,
} from './clipboard-dependencies.js';
import { validViewerClipboardPayload } from './clipboard-payload.js';

export function createClipboardController({
  nodeById,
  childrenById,
  pageNodeIds,
  createLocalNodeId,
  syncNodeRecord,
  normalizeSiblingOrder,
  canCreateInstanceFromNode,
  cloneComponentBranchForInstance,
  finalizeInsertedDocumentSelection,
  currentPage,
  withLocalHistorySuppressed,
  pushLocalHistorySnapshot,
  selectedDocumentCommandIds,
  documentCommandRootIdsForSelection,
  clipboardDocumentKey,
  clipboardImageUrlForRef,
  clipboardStyleNodeForRef,
  registerClipboardDependencyNode,
  VIEWER_CLIPBOARD_KEY,
  VIEWER_CLIPBOARD_VERSION,
  VIEWER_PASTE_OFFSET_PX,
}) {
  function translatedTransformOrigin(transform, dx, dy) {
    if (!transform || typeof transform !== 'object' || Array.isArray(transform)) {
      return transform;
    }
    const next = { ...transform };
    const x = Number(transform.m02);
    const y = Number(transform.m12);
    if (Number.isFinite(x)) {
      next.m02 = x + dx;
    }
    if (Number.isFinite(y)) {
      next.m12 = y + dy;
    }
    return next;
  }

  function translatePastedBranchRecord(record, dx, dy, options = {}) {
    const x = Number(record.x);
    const y = Number(record.y);
    if (Number.isFinite(x)) {
      record.x = x + dx;
    }
    if (Number.isFinite(y)) {
      record.y = y + dy;
    }
    record.absoluteTransform = translatedTransformOrigin(
      record.absoluteTransform,
      Number.isFinite(Number(options.absoluteDx)) ? Number(options.absoluteDx) : dx,
      Number.isFinite(Number(options.absoluteDy)) ? Number(options.absoluteDy) : dy,
    );
    if (options.translateLocalTransform === true) {
      record.localTransform = translatedTransformOrigin(record.localTransform, dx, dy);
    }
    return record;
  }

  function collectNodeSubtree(rootId) {
    const out = [];
    const queue = [rootId];
    const seen = new Set();
    while (queue.length) {
      const id = queue.shift();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const node = nodeById.get(id);
      if (!node) continue;
      out.push(node);
      const kids = childrenById.get(id) || [];
      for (const childId of kids) {
        if (!seen.has(childId)) queue.push(childId);
      }
    }
    return out;
  }

  function uniqueLocalNodeId(usedIds) {
    for (let attempt = 0; attempt < 64; attempt += 1) {
      const candidate = createLocalNodeId();
      if (!nodeById.has(candidate) && (!usedIds || !usedIds.has(candidate))) {
        if (usedIds) usedIds.add(candidate);
        return candidate;
      }
    }
    let counter = 0;
    while (true) {
      const candidate = `local-node-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}-${counter}`;
      if (!nodeById.has(candidate) && (!usedIds || !usedIds.has(candidate))) {
        if (usedIds) usedIds.add(candidate);
        return candidate;
      }
      counter += 1;
    }
  }

  function buildClipboardPayloadFromSelection() {
    const rootIds = documentCommandRootIdsForSelection(selectedDocumentCommandIds())
      .filter((id) => {
        const node = nodeById.get(id);
        return node && node.type !== 'PAGE';
      });
    if (!rootIds.length) return null;

    const subtree = [];
    const seen = new Set();
    for (const rootId of rootIds) {
      for (const entry of collectNodeSubtree(rootId)) {
        if (entry?.id && !seen.has(entry.id)) {
          seen.add(entry.id);
          subtree.push(entry);
        }
      }
    }
    if (!subtree.length) return null;

    const serialized = subtree.map((entry) => JSON.parse(JSON.stringify(entry)));
    const sourceDocumentKey = typeof clipboardDocumentKey === 'function'
      ? String(clipboardDocumentKey() || '')
      : String(clipboardDocumentKey || '');
    const dependencies = buildClipboardDependencies({
      nodes: serialized,
      getNodeById: (nodeId) => nodeById.get(nodeId) || null,
      collectNodeSubtree,
      getStyleNodeByRef: clipboardStyleNodeForRef,
      getImageUrl: clipboardImageUrlForRef,
    });
    return {
      [VIEWER_CLIPBOARD_KEY]: '1',
      version: VIEWER_CLIPBOARD_VERSION,
      ...(sourceDocumentKey ? { source_document_key: sourceDocumentKey } : {}),
      exported_at: new Date().toISOString(),
      nodes: serialized,
      root_ids: rootIds,
      ...(dependencies ? { dependencies } : {}),
    };
  }

  function pasteClipboardPayload(payload, options = {}) {
    if (!validViewerClipboardPayload(payload, VIEWER_CLIPBOARD_KEY)) {
      return { ok: false, count: 0, reason: 'invalid' };
    }

    const rootIds = payload.root_ids.slice();

    const targetPage = currentPage();
    if (!targetPage?.id) {
      return { ok: false, count: 0, reason: 'no-page' };
    }
    const targetPageId = targetPage.id;
    const targetDocumentKey = typeof clipboardDocumentKey === 'function'
      ? String(clipboardDocumentKey() || '')
      : String(clipboardDocumentKey || '');
    const sourceDocumentKey = String(payload.source_document_key || '');
    const crossDocument = !!(
      targetDocumentKey
      && sourceDocumentKey
      && targetDocumentKey !== sourceDocumentKey
    );
    const usedIds = new Set();
    const preparedDependencies = prepareClipboardDependenciesForPaste({
      payload,
      crossDocument,
      allocateId: () => uniqueLocalNodeId(usedIds),
    });
    const sourceNodes = preparedDependencies.nodes;
    const pasteOverTarget = options.mode === 'over-selection'
      ? selectedDocumentCommandIds().map((id) => nodeById.get(id)).find((node) => (
          node && node.pageId === targetPageId && node.parentId
        )) || null
      : null;
    const pasteOverParentId = pasteOverTarget?.parentId || '';

    const sourceById = new Map(sourceNodes.map((entry) => [entry.id, entry]));
    const pasteAsInstances = crossDocument ? [] : rootIds
      .map((rootId) => nodeById.get(rootId))
      .filter((node) => canCreateInstanceFromNode(node) && sourceById.get(node.id)?.type === 'SYMBOL');

    if (pasteAsInstances.length === rootIds.length) {
      pushLocalHistorySnapshot(pasteOverTarget ? 'paste over selection' : 'paste component instance');
      const nextIds = [];
      const sourceMinX = Math.min(...pasteAsInstances.map((source) => Number(source.x) || 0));
      const sourceMinY = Math.min(...pasteAsInstances.map((source) => Number(source.y) || 0));
      const pasteInPlaceOffset = options.mode === 'offset'
        ? { x: VIEWER_PASTE_OFFSET_PX, y: VIEWER_PASTE_OFFSET_PX }
        : { x: 0, y: 0 };
      const pasteOverOffset = pasteOverTarget ? {
        x: (Number(pasteOverTarget.x) || 0) - sourceMinX,
        y: (Number(pasteOverTarget.y) || 0) - sourceMinY,
      } : null;
      withLocalHistorySuppressed(() => {
        pasteAsInstances.forEach((source) => {
          const nextId = cloneComponentBranchForInstance(
            source.id,
            pasteOverParentId || targetPageId,
            targetPageId,
            pasteOverOffset || pasteInPlaceOffset,
            new Map(),
            true,
          );
          if (nextId) {
            nextIds.push(nextId);
          }
        });
        const targetParentId = pasteOverParentId || targetPageId;
        if (pasteOverTarget && nextIds.length) {
          const existing = (childrenById.get(targetParentId) || []).filter((id) => !nextIds.includes(id));
          const selectedIndex = existing.indexOf(pasteOverTarget.id);
          const insertIndex = selectedIndex < 0
            ? existing.length
            : targetParentId === targetPageId ? selectedIndex : selectedIndex + 1;
          existing.splice(insertIndex, 0, ...nextIds);
          childrenById.set(targetParentId, existing);
        }
        normalizeSiblingOrder(targetParentId);
      });
      if (nextIds.length) {
        finalizeInsertedDocumentSelection(nextIds, { scroll: true });
        return { ok: true, count: nextIds.length, rootCount: nextIds.length };
      }
    }

    const idMap = new Map();
    const sourceIds = sourceNodes.map((entry) => entry?.id).filter(Boolean);
    const preserveCutIdentity = !!(
      payload.operation === 'cut'
      && targetDocumentKey
      && String(payload.source_document_key || '') === targetDocumentKey
      && new Set(sourceIds).size === sourceIds.length
      && sourceIds.every((id) => !nodeById.has(id))
    );

    for (const entry of sourceNodes) {
      if (!entry?.id) continue;
      if (preserveCutIdentity) {
        usedIds.add(entry.id);
        idMap.set(entry.id, entry.id);
      } else {
        idMap.set(entry.id, uniqueLocalNodeId(usedIds));
      }
    }

    const newRootIds = [];
    const insertedNodes = [];
    const insertedByParent = new Map();
    const sourceRoots = rootIds.map((rootId) => sourceById.get(rootId)).filter(Boolean);
    const sourceRootMinX = sourceRoots.length
      ? Math.min(...sourceRoots.map((entry) => Number(entry.x) || 0))
      : 0;
    const sourceRootMinY = sourceRoots.length
      ? Math.min(...sourceRoots.map((entry) => Number(entry.y) || 0))
      : 0;
    const sourceRootMinAbsoluteX = sourceRoots.length
      ? Math.min(...sourceRoots.map((entry) => (
          Number(entry.absoluteTransform?.m02) || Number(entry.x) || 0
        )))
      : 0;
    const sourceRootMinAbsoluteY = sourceRoots.length
      ? Math.min(...sourceRoots.map((entry) => (
          Number(entry.absoluteTransform?.m12) || Number(entry.y) || 0
        )))
      : 0;
    const pasteOverOffsetX = pasteOverTarget ? (Number(pasteOverTarget.x) || 0) - sourceRootMinX : 0;
    const pasteOverOffsetY = pasteOverTarget ? (Number(pasteOverTarget.y) || 0) - sourceRootMinY : 0;
    const pasteOverAbsoluteOffsetX = pasteOverTarget
      ? (Number(pasteOverTarget.absoluteTransform?.m02) || Number(pasteOverTarget.x) || 0) - sourceRootMinAbsoluteX
      : 0;
    const pasteOverAbsoluteOffsetY = pasteOverTarget
      ? (Number(pasteOverTarget.absoluteTransform?.m12) || Number(pasteOverTarget.y) || 0) - sourceRootMinAbsoluteY
      : 0;
    const defaultPasteOffset = options.mode === 'offset' ? VIEWER_PASTE_OFFSET_PX : 0;
    const branchOffsetX = pasteOverTarget ? pasteOverOffsetX : defaultPasteOffset;
    const branchOffsetY = pasteOverTarget ? pasteOverOffsetY : defaultPasteOffset;
    const branchAbsoluteOffsetX = pasteOverTarget ? pasteOverAbsoluteOffsetX : defaultPasteOffset;
    const branchAbsoluteOffsetY = pasteOverTarget ? pasteOverAbsoluteOffsetY : defaultPasteOffset;
    for (const entry of sourceNodes) {
      if (!entry?.id) continue;
      const newId = idMap.get(entry.id);
      let clone = rewriteClipboardNodeReferences(entry, idMap);
      clone.id = newId;

      const isRoot = rootIds.includes(entry.id);
      if (isRoot) {
        const originalParent = entry.parentId ? nodeById.get(entry.parentId) : null;
        const reuseParent = pasteOverParentId || (
          originalParent && originalParent.pageId === targetPageId
            ? entry.parentId
            : targetPageId
        );
        clone.parentId = reuseParent;
        clone.pageId = targetPageId;
        translatePastedBranchRecord(clone, branchOffsetX, branchOffsetY, {
          absoluteDx: branchAbsoluteOffsetX,
          absoluteDy: branchAbsoluteOffsetY,
          translateLocalTransform: reuseParent === entry.parentId,
        });
        clone = documentRecordReparentedToParent(clone, {
          pageId: targetPageId,
          sourceParentId: entry.parentId,
          parent: nodeById.get(reuseParent) || null,
        });
        newRootIds.push(newId);
      } else {
        if (entry.parentId && idMap.has(entry.parentId)) {
          clone.parentId = idMap.get(entry.parentId);
        } else {
          clone.parentId = targetPageId;
        }
        clone.pageId = targetPageId;
        translatePastedBranchRecord(clone, branchOffsetX, branchOffsetY, {
          absoluteDx: branchAbsoluteOffsetX,
          absoluteDy: branchAbsoluteOffsetY,
        });
      }

      delete clone.parentPosition;

      insertedNodes.push(clone);
      if (!insertedByParent.has(clone.parentId)) {
        insertedByParent.set(clone.parentId, []);
      }
      insertedByParent.get(clone.parentId).push(clone.id);
    }

    if (!insertedNodes.length) {
      return { ok: false, count: 0, reason: 'empty' };
    }

    pushLocalHistorySnapshot(pasteOverTarget ? 'paste over selection' : 'paste selection');
    withLocalHistorySuppressed(() => {
      const dependencyNodes = preparedDependencies.dependencyNodes;
      const dependencyIds = new Set(dependencyNodes.map((node) => node.id));
      const dependencyChildrenByParent = new Map();
      for (const dependencyNode of dependencyNodes) {
        syncNodeRecord(dependencyNode.id, dependencyNode);
        registerClipboardDependencyNode?.(dependencyNode);
        if (!childrenById.has(dependencyNode.id)) {
          childrenById.set(dependencyNode.id, []);
        }
        if (dependencyNode.parentId && dependencyIds.has(dependencyNode.parentId)) {
          const childIds = dependencyChildrenByParent.get(dependencyNode.parentId) || [];
          childIds.push(dependencyNode.id);
          dependencyChildrenByParent.set(dependencyNode.parentId, childIds);
        }
      }
      for (const [parentId, childIds] of dependencyChildrenByParent) {
        childrenById.set(parentId, childIds.slice());
        normalizeSiblingOrder(parentId);
      }
      for (const clone of insertedNodes) {
        syncNodeRecord(clone.id, clone);
        if (clone.pageId) {
          const list = pageNodeIds.get(clone.pageId) || [];
          if (!list.includes(clone.id)) {
            pageNodeIds.set(clone.pageId, [...list, clone.id]);
          }
        }
        if (!childrenById.has(clone.id)) {
          childrenById.set(clone.id, []);
        }
      }

      for (const [parentId, childIds] of insertedByParent.entries()) {
        const existing = (childrenById.get(parentId) || []).slice();
        for (const childId of childIds) {
          if (!existing.includes(childId)) {
            existing.push(childId);
          }
        }
        childrenById.set(parentId, existing);
        normalizeSiblingOrder(parentId);
      }
      if (pasteOverTarget && pasteOverParentId && newRootIds.length) {
        const existing = (childrenById.get(pasteOverParentId) || []).filter((id) => !newRootIds.includes(id));
        const selectedIndex = existing.indexOf(pasteOverTarget.id);
        const insertIndex = selectedIndex < 0
          ? existing.length
          : pasteOverParentId === targetPageId ? selectedIndex : selectedIndex + 1;
        existing.splice(insertIndex, 0, ...newRootIds);
        childrenById.set(pasteOverParentId, existing);
        normalizeSiblingOrder(pasteOverParentId);
      }
    });

    finalizeInsertedDocumentSelection(newRootIds, { scroll: true });
    return {
      ok: true,
      count: insertedNodes.length,
      rootCount: newRootIds.length,
      ...(preparedDependencies.dependencyNodes.length
        ? { dependencyCount: preparedDependencies.dependencyNodes.length }
        : {}),
    };
  }

  return {
    collectNodeSubtree,
    buildClipboardPayloadFromSelection,
    pasteClipboardPayload,
    uniqueLocalNodeId,
  };
}
