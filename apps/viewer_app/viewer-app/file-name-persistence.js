// Serializes canonical file-name PATCHes without letting an older failure undo
// a later edit. Call invalidate() for every external title ingress (including
// same-name remote updates); optimistic local writes and this owner's revert
// opt out so a sequence shares its last acknowledged baseline.
export function createFileNamePersistence({ getContext, currentName, getApiFetch, onRevert, onError }) {
  let active = null, sequence = 0, disposed = false;
  // A transport can remain pending after abort (for example while its auth
  // refresh awaits a response). Keep ordering within one context, but never
  // make another actor/document wait for that retired transport to settle.
  const chains = new Map();
  const requests = new Set();
  const contextMatches = group => {
    const context = getContext();
    return context.key === group.key && context.documentId === group.documentId;
  };
  function invalidate() {
    active = null;
    for (const controller of requests) controller.abort();
    requests.clear();
  }
  function current(group) {
    if (disposed || active !== group) return false;
    if (!contextMatches(group) || currentName() !== group.latestName) { invalidate(); return false; }
    return true;
  }
  function persist(name, previousName) {
    if (disposed) return Promise.resolve(false);
    const context = getContext(), apiFetch = getApiFetch();
    if (!context.documentId || typeof apiFetch !== 'function') return Promise.resolve(false);
    if (active && (!contextMatches(active) || active.latestName !== previousName)) invalidate();
    const group = active || { key: context.key, documentId: context.documentId, committedName: previousName, latestName: previousName, latestTicket: 0, pending: 0 };
    active = group;
    const ticket = ++sequence;
    group.latestName = name; group.latestTicket = ticket; group.pending++;
    const queueKey = JSON.stringify([group.key, group.documentId]);
    const operation = (chains.get(queueKey) || Promise.resolve()).then(async () => {
      if (!current(group)) return false;
      const controller = new AbortController(); requests.add(controller);
      try {
        const response = await apiFetch(`/v1/documents/${encodeURIComponent(group.documentId)}`, {
          method: 'PATCH', body: JSON.stringify({ name }), signal: controller.signal,
        });
        if (!current(group)) return false;
        if (!response?.ok) throw new Error(`rename ${response?.status || 'failed'}`);
        group.committedName = name;
        return true;
      } catch (error) {
        if (!current(group) || controller.signal.aborted) return false;
        const reverted = group.latestTicket === ticket;
        if (reverted) {
          group.latestName = group.committedName;
          onRevert(group.committedName);
        }
        // Revert publication may itself replace the document or publish a
        // remote title. Such an owner must never receive this request's hint.
        if (current(group)) onError?.(error, { name, previousName, reverted });
        return false;
      } finally {
        requests.delete(controller);
      }
    }).finally(() => {
      group.pending--;
      if (active === group && group.pending === 0) active = null;
    });
    const tail = operation.catch(() => {});
    chains.set(queueKey, tail);
    void tail.then(() => {
      if (chains.get(queueKey) === tail) chains.delete(queueKey);
    });
    return operation;
  }
  return { persist, invalidate, dispose() { disposed = true; invalidate(); } };
}
