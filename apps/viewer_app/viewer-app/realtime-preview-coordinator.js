function cloneRecord(value) {
  if (typeof value === 'undefined') return undefined;
  if (value === null) return null;
  return JSON.parse(JSON.stringify(value));
}

function documentChanges(snapshot) {
  const changes = Array.isArray(snapshot?.recordChanges)
    ? snapshot.recordChanges
    : [];
  return changes
    .filter((change) => change?.owner === 'document' && change.targetId)
    .map((change) => ({
      nodeId: String(change.targetId),
      record: cloneRecord(change.record),
    }));
}

export function createRealtimePreviewCoordinator() {
  const activeByNodeId = new Map();
  const nodeIdsByInteraction = new Map();
  const deferredByNodeId = new Map();
  let inboundRevision = 0;
  let lastPresentationRevision = 0;

  function observePresentation(snapshot) {
    const presentationRevision = Number(snapshot?.revision) || 0;
    if (!snapshot || presentationRevision <= lastPresentationRevision) {
      return [];
    }
    lastPresentationRevision = presentationRevision;
    const interactionId = String(snapshot.interactionId || '');
    if (!interactionId) {
      return [];
    }
    const phase = String(snapshot.phase || 'update').toLowerCase();
    const changes = documentChanges(snapshot);
    if (phase === 'start' || phase === 'update') {
      const nodeIds = nodeIdsByInteraction.get(interactionId) || new Set();
      changes.forEach(({ nodeId, record }) => {
        activeByNodeId.set(nodeId, {
          interactionId,
          record,
          presentationRevision,
        });
        nodeIds.add(nodeId);
      });
      if (nodeIds.size) {
        nodeIdsByInteraction.set(interactionId, nodeIds);
      }
      return [];
    }
    if (phase !== 'commit' && phase !== 'cancel') {
      return [];
    }

    changes.forEach(({ nodeId, record }) => {
      const active = activeByNodeId.get(nodeId);
      if (active?.interactionId === interactionId) {
        active.record = record;
        active.presentationRevision = presentationRevision;
      }
    });
    const nodeIds = nodeIdsByInteraction.get(interactionId) || new Set();
    const resolutions = [];
    nodeIds.forEach((nodeId) => {
      const active = activeByNodeId.get(nodeId);
      if (active?.interactionId !== interactionId) {
        return;
      }
      const deferred = deferredByNodeId.get(nodeId);
      if (deferred) {
        resolutions.push(Object.freeze({
          action: phase === 'commit' ? 'commit-local' : 'apply-remote',
          nodeId,
          localRecord: cloneRecord(active.record),
          remoteRecord: cloneRecord(deferred.record),
          ingressRevision: deferred.ingressRevision,
          presentationRevision,
        }));
      }
      activeByNodeId.delete(nodeId);
      deferredByNodeId.delete(nodeId);
    });
    nodeIdsByInteraction.delete(interactionId);
    return resolutions;
  }

  function deferInbound(nodeId, record) {
    const normalizedNodeId = String(nodeId || '');
    const active = activeByNodeId.get(normalizedNodeId);
    if (!active) {
      return false;
    }
    inboundRevision += 1;
    deferredByNodeId.set(normalizedNodeId, {
      record: cloneRecord(record),
      ingressRevision: inboundRevision,
    });
    return true;
  }

  return Object.freeze({
    observePresentation,
    deferInbound,
    isActive: (nodeId) => activeByNodeId.has(String(nodeId || '')),
    deferredCount: () => deferredByNodeId.size,
  });
}
