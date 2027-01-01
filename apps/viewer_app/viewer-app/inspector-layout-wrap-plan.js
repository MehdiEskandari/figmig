/** Prepare the entire native wrap/reparent/order/reflow batch before its first
 * history or record write. The geometry solver is the existing native port. */
export function planInspectorLayoutWrap({ plan, wrapper, documents, children, localObjects,
  childTransform, sceneIndex, reflow, prepareRecords }) {
  if (!plan?.valid || !wrapper?.id || documents.has(wrapper.id)) return null;
  const parent = documents.get(plan.parentId), members = plan.memberIds || [];
  if (!members.length || new Set(members).size !== members.length
    || members.some(id => !documents.has(id)) || plan.siblingIds.some(id => !documents.has(id))) return null;
  const drafts = new Map([[wrapper.id, wrapper]]), localDrafts = new Map();
  const childLists = new Map(children), vertical = plan.layoutMode === 'VERTICAL';
  const fill = new Set(plan.crossAxisFillIds || []);
  for (const id of members) {
    const child = documents.get(id), fillCrossAxis = fill.has(id);
    drafts.set(id, { ...child, parentId: wrapper.id, layoutPositioning: 'AUTO', positioning: 'AUTO',
      layoutSizingHorizontal: vertical && fillCrossAxis ? 'FILL' : 'FIXED',
      layoutSizingVertical: !vertical && fillCrossAxis ? 'FILL' : 'FIXED', layoutGrow: 0,
      layoutAlign: fillCrossAxis ? 'STRETCH' : 'INHERIT', localTransform: childTransform(child, wrapper) });
  }
  const siblings = plan.remainingSiblingIds.slice();siblings.splice(plan.insertionIndex, 0, wrapper.id);
  childLists.set(plan.parentId, siblings);childLists.set(wrapper.id, members.slice());
  if (parent) drafts.set(parent.id, { ...parent, childCount: siblings.length });
  for (const [parentId, ids] of [[plan.parentId, siblings], [wrapper.id, members]]) {
    for (const [storedIndex, id] of ids.entries()) {
      const record = drafts.get(id) || documents.get(id);
      if (!record) return null;
      const index = sceneIndex(parentId, storedIndex, ids.length);
      drafts.set(id, { ...record, parentId, index, parentPosition: `idx:${String(index).padStart(8, '0')}` });
    }
  }
  const draftDocuments = new Map([...documents, ...drafts]);
  const entries = reflow(drafts.get(wrapper.id), draftDocuments, childLists, localObjects);
  if (!Array.isArray(entries)) return null;
  for (const entry of entries) {
    if (entry.owner === 'local') {
      if (!entry.localObjectId || !entry.object) return null;
      localDrafts.set(entry.localObjectId, entry.object);
    } else {
      if (!entry.nodeId || !entry.node) return null;
      drafts.set(entry.nodeId, entry.node);
    }
  }
  const existing = new Map(drafts);existing.delete(wrapper.id);
  const records = prepareRecords(existing, localDrafts);
  if (!records) return null;
  return Object.freeze({ wrapper: drafts.get(wrapper.id), records,
    parentId: plan.parentId, siblings: Object.freeze(siblings), members: Object.freeze(members.slice()) });
}
