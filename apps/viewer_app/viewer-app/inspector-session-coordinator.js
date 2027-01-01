/** Coordinates native Inspector owners before any foreign writer reads its
 * source. Only an exact opaque interaction token bypasses its own owner. A
 * publication-time transition queues cancellation and is vetoed until the
 * outer acknowledged write returns. */
export function createInspectorSessionCoordinator() {
  const owners = new Map();
  let transitioning = false;
  function retire(options, transition) {
    if (transitioning) return false;
    const participants = [...owners.values()].filter(owner => transition
      || (owner.interactionId() && owner.interactionId() !== options?.interactionId));
    if (participants.some(owner => owner.writing())) {
      for (const owner of participants) if (owner.writing()) owner.requestCancel();
      return false;
    }
    // Inactive owners can advance scope epochs shared by a live capture. Restore
    // active previews before that invalidation, irrespective of registration order.
    const cancellations = transition ? participants.map(owner => ({ owner, active: !!owner.interactionId() }))
      .sort((left, right) => Number(right.active) - Number(left.active)).map(entry => entry.owner) : participants;
    transitioning = true;
    try {
      for (const owner of cancellations) if (owner.cancel() === false) return false;
      return true;
    } finally { transitioning = false; }
  }
  return Object.freeze({
    register(key, owner) {
      if (owners.has(key)) throw new Error(`Inspector session already registered: ${key}`);
      owners.set(key, owner);
      return () => { if (owners.get(key) === owner) owners.delete(key); };
    },
    isInteractionActive(interactionId) {
      if (!interactionId) return false;
      for (const owner of owners.values()) if (owner.interactionId() === interactionId) return true;
      return false;
    },
    beforeMutation(options = {}) { return retire(options, false); },
    beforeTransition() { return retire(null, true); },
  });
}
