const owners = new Set(['document', 'local']);
const keyOf = (owner, id) => `${owner}:${id}`;
const validRecord = (record, id, pageId) => !!record && record.id === id && record.pageId === pageId;
const validProjection = (node, owner, id, pageId) => !!node && node.pageId === pageId
  && (owner === 'local' ? node.sourceLocalObjectId === id : node.id === id && node.sourceLocalObjectId == null);

/** Prepare complete native records without writing, history or publication.
 *
 * `captured` is the Appearance capture, including per-selected corner baselines.
 * `mutation` is the native numeric/record policy, not a UI command. Scalar plans
 * use selected records only. modeReflow must be chosen by the existing native
 * variable-mode policy and captured with the corresponding dependency closure.
 * `reflow` is autoLayoutReflowEntriesForDraft, with ancestor reflow disabled.
 * `localReflowDraft` is localObjectFromInspectorDraft and is used only for modes
 * to retain native resolved layout values before seeding the reflow solver.
 * When a mutation supplies stage/resolve, every selected mode override is
 * staged first. resolve receives the complete Map of owner-qualified keys to
 * projected staged nodes, independent of selected parent/child iteration order.
 *
 * Source versions are checked across this synchronous preparation. They are not
 * compared with the original gesture capture: acknowledged previews legitimately
 * replace them. The transaction's willWrite must still validate its accepted
 * identities for the WHOLE result before the existing record sink installs it.
 * Unchanged selected records stay in the maps so that sink owns no-op semantics.
 */
export function createInspectorAppearanceRecordPlan({ readTarget, projectTarget, localRecords, reflow, localReflowDraft }) {
  if (typeof readTarget !== 'function' || typeof projectTarget !== 'function'
    || typeof localRecords?.write !== 'function') {
    throw new TypeError('Appearance record plans require native read/projection/local record ports');
  }

  return function plan(captured, mutation, { isCurrent, modeReflow = false } = {}) {
    if (typeof isCurrent !== 'function' || isCurrent() !== true
      || typeof modeReflow !== 'boolean' || (modeReflow && typeof reflow !== 'function')
      || !Array.isArray(captured?.targets) || !captured.targets.length
      || !Array.isArray(captured.selected) || !captured.selected.length
      || typeof mutation?.mutate !== 'function' || !Array.isArray(mutation.ownedFields)) return null;
    const stagedMode = mutation.stage !== undefined || mutation.resolve !== undefined;
    if (stagedMode && (typeof mutation.stage !== 'function' || typeof mutation.resolve !== 'function')) return null;

    const pageId = captured.targets[0]?.record?.pageId;
    if (typeof pageId !== 'string' || !pageId) return null;
    const liveTargets = new Map(), selected = new Map();
    for (const target of captured.targets) {
      const owner = target?.owner, id = target?.id, key = keyOf(owner, id);
      if (!owners.has(owner) || typeof id !== 'string' || !id || target.key !== key
        || liveTargets.has(key) || !validRecord(target.record, id, pageId)) return null;
      const live = readTarget(owner, id);
      if (!validRecord(live?.record, id, pageId) || live.version == null
        || (Object.hasOwn(live, 'owner') && live.owner !== owner)
        || (Object.hasOwn(live, 'id') && live.id !== id)) return null;
      liveTargets.set(key, { owner, id, record: live.record, version: live.version });
    }
    for (const baseline of captured.selected) {
      const key = keyOf(baseline?.owner, baseline?.id);
      if (baseline?.key !== key || !liveTargets.has(key) || selected.has(key)
        || !Array.isArray(baseline.cornerRadii) || baseline.cornerRadii.length !== 4
        || baseline.cornerRadii.some(value => !Number.isFinite(value))) return null;
      selected.set(key, baseline);
    }
    if (!selected.has(captured.primaryKey) || (!modeReflow && liveTargets.size !== selected.size)) return null;
    if (modeReflow && [...selected.values()].some(target => target.owner === 'local')
      && typeof localReflowDraft !== 'function') return null;

    const documentRecords = new Map(), localDrafts = new Map(), selectedLocalDrafts = new Map();
    const maps = { document: documentRecords, local: localDrafts };
    function stillCurrent() {
      if (isCurrent() !== true) return false;
      for (const target of liveTargets.values()) {
        const live = readTarget(target.owner, target.id);
        if (live?.record !== target.record || live?.version !== target.version) return false;
      }
      return isCurrent() === true;
    }
    if (!stillCurrent()) return null;
    const stagedNodes = new Map();
    for (const [key, baseline] of selected) {
      const target = liveTargets.get(key);
      if (isCurrent() !== true) return null;
      const node = projectTarget(target.owner, target.record);
      if (!validProjection(node, target.owner, target.id, pageId)) return null;
      const staged = stagedMode ? mutation.stage(node, baseline) : node;
      if (!validProjection(staged, target.owner, target.id, pageId)) return null;
      stagedNodes.set(key, staged);
    }
    if (!stillCurrent()) return null;
    for (const [key, baseline] of selected) {
      const target = liveTargets.get(key);
      if (isCurrent() !== true) return null;
      const draft = stagedMode ? mutation.resolve(stagedNodes.get(key), stagedNodes)
        : mutation.mutate(stagedNodes.get(key), baseline);
      if (!validProjection(draft, target.owner, target.id, pageId)) return null;
      const localBase = target.owner === 'local' && modeReflow
        ? localReflowDraft(target.record, draft) : target.record;
      if (!validRecord(localBase, target.id, pageId)) return null;
      const record = target.owner === 'local'
        ? localRecords.write(localBase, draft, mutation.ownedFields) : draft;
      if (!validRecord(record, target.id, pageId)) return null;
      maps[target.owner].set(target.id, record);
      if (target.owner === 'local') selectedLocalDrafts.set(target.id, draft);
    }
    if (!stillCurrent()) return null;

    if (modeReflow) {
      for (const baseline of selected.values()) {
        if (!stillCurrent()) return null;
        const record = maps[baseline.owner].get(baseline.id);
        const rootDraft = projectTarget(baseline.owner, record);
        if (!validProjection(rootDraft, baseline.owner, baseline.id, pageId)) return null;
        const entries = reflow(rootDraft, {
          documentDrafts: documentRecords, localDrafts,
          rootOwner: baseline.owner, rootId: baseline.id, includeAncestors: false,
        });
        if (!Array.isArray(entries) || !stillCurrent()) return null;
        const seen = new Set();
        for (const entry of entries) {
          const owner = entry?.owner;
          const id = owner === 'local' ? entry.localObjectId : entry?.nodeId;
          const key = keyOf(owner, id);
          let draft = owner === 'local' ? entry.object : entry?.node;
          if (!owners.has(owner) || !liveTargets.has(key) || seen.has(key)
            || !validRecord(draft, id, pageId)) return null;
          seen.add(key);
          // The native geometry converter starts from the original local record
          // and omits Appearance metadata. Reapply its selected owned copy/delete
          // footprint over the solved geometry, never over the original geometry.
          if (owner === 'local' && selectedLocalDrafts.has(id)) {
            draft = localRecords.write(draft, selectedLocalDrafts.get(id), mutation.ownedFields);
            if (!validRecord(draft, id, pageId)) return null;
          }
          maps[owner].set(id, draft);
        }
      }
      // A native planner is allowed to read these maps, not introduce an
      // uncaptured identity through them as an implicit extra write.
      for (const [owner, records] of Object.entries(maps)) for (const [id, record] of records) {
        if (!liveTargets.has(keyOf(owner, id)) || !validRecord(record, id, pageId)) return null;
      }
      for (const baseline of selected.values()) if (!maps[baseline.owner].has(baseline.id)) return null;
    }
    return stillCurrent() ? Object.freeze({ documentRecords, localRecords: localDrafts }) : null;
  };
}
