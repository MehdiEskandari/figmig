/** Complete records and catalogs remain private. React receives scalar rows,
 * rendered preview output and an opaque, monotonically retired entrance. */
export function createEffectStylesReactAdapter(native) {
  for (const port of ['getContext', 'readSource', 'project', 'beforeMutation', 'command', 'place'])
    if (typeof native?.[port] !== 'function') throw new TypeError(`Effect styles require ${port}`);
  const leases = new Map();let sequence = 0, interaction = null;
  const contextCurrent = lease => {
    const context = native.getContext();
    return context.available && Object.keys(lease.context).every(key => Object.is(lease.context[key], context[key]));
  };
  const sameSource = (a, b) => a && b && a.catalogKey === b.catalogKey && a.targets.length === b.targets.length
    && a.targets.every((target, index) => target.owner === b.targets[index].owner && target.id === b.targets[index].id
      && target.record === b.targets[index].record && target.version === b.targets[index].version);
  function current(lease) {
    if (!lease || lease.retired || leases.get(lease.token) !== lease) return false;
    try {
      if (contextCurrent(lease)) {
        const source = native.readSource();
        if (sameSource(lease.source, source)) return true;
        // Only a specifically armed Create child can acknowledge the shared
        // Effects writer. IDs alone cannot restore a foreign or ABA successor.
        if (lease.child !== null && native.canAdoptChild?.(lease.source, source, lease.child, lease.childSource) === true) {
          lease.source = source;return true;
        }
      }
    } catch { /* Unavailable or malformed native state retires this entrance. */ }
    lease.retired = true;return false;
  }
  const valid = (lease, operation) => current(lease) && operation?.token === lease.token
    && !operation.signal?.aborted && operation.isCurrent() && current(lease);
  return Object.freeze({
    capture() {
      const context = native.getContext(), source = context.available && native.readSource();
      if (!source?.targets.length) return null;
      const lease = { token: `effect-styles:${++sequence}`, context: { ...context }, source, child: null, childSource: null, retired: false };
      leases.set(lease.token, lease);return current(lease) ? lease.token : (leases.delete(lease.token), null);
    },
    isCurrent: token => current(leases.get(token)),
    hasChild: index => [...leases.values()].some(lease => lease.child === index && current(lease)),
    library(token) { return current(leases.get(token)) && native.library?.() === true; },
    read(token, styleId = null) {
      const lease = leases.get(token);return current(lease) ? native.project(lease.source, styleId) : null;
    },
    armChild(token, index, operation) {
      const lease = leases.get(token);
      if (!valid(lease, operation)) return false;
      if (index === null) { lease.child = null;lease.childSource = null;return true; }
      if (!Number.isInteger(index) || index < 0
        || !lease.source.targets.every(target => target.model.effects?.[index])) return false;
      lease.child = index;lease.childSource = lease.source;return true;
    },
    execute(token, intent, operation) {
      const lease = leases.get(token);
      if (interaction || !valid(lease, operation) || !lease.context.editable) return false;
      interaction = `effect-styles-command:${++sequence}`;
      try {
        const metadata = { interactionId: interaction, isCurrent: () => valid(lease, operation), acknowledge() {
          if (lease.retired || !contextCurrent(lease) || operation.signal?.aborted) return false;
          const previous = lease.source;lease.source = native.readSource();
          if (valid(lease, operation)) return true;lease.source = previous;return false;
        } };
        if (!native.beforeMutation(metadata) || !metadata.isCurrent()) return false;
        if (native.command(lease.source, Object.freeze({ ...intent }), metadata) !== true) return false;
        if (!contextCurrent(lease) || operation.signal?.aborted || lease.retired) { lease.retired = true;return false; }
        lease.source = native.readSource();lease.child = null;lease.childSource = null;
        return valid(lease, operation);
      } catch (error) { lease.retired = true;throw error; }
      finally { interaction = null; }
    },
    place(token, kind, rect, expanded = false, styleId = null) {
      const lease = leases.get(token);return current(lease) ? native.place(lease.source, kind, rect, expanded, styleId) : null;
    },
    release(token) { const lease = leases.get(token);if (lease) lease.retired = true;leases.delete(token); },
    interaction: () => interaction,
    dispose() { for (const lease of leases.values()) lease.retired = true;leases.clear(); },
  });
}
