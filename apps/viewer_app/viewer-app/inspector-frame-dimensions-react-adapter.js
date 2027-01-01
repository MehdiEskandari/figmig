/** Popup leases carry UI context only. Native record transactions retain the
 * solver's read/write closure, acknowledgements, history and persistence. */
export function createInspectorFrameDimensionsReactAdapter(ports) {
  const leases = new Map(); let sequence = 0, writing = null;
  const fields = ['scopeKey', 'pageId', 'selectionKey', 'routeKey', 'generation', 'editable'];
  function current(token, strict = false) {
    const lease = leases.get(token), context = ports.context();
    if (!lease || lease.retired) return false;
    const valid = context.available && fields.every(field => context[field] === lease.context[field])
      && (!strict && writing === token || context.sourceRevision === lease.context.sourceRevision);
    if (!valid) lease.retired = true;
    return !!valid;
  }
  return Object.freeze({
    capture() {
      const context = ports.context(); if (!context.available) return null;
      const token = `frame-dimensions:${++sequence}`; leases.set(token, { context: { ...context }, retired: false }); return token;
    },
    isCurrent: token => current(token),
    read(token) {
      if (!current(token)) return null;
      const projection = ports.read(); if (!projection || !current(token)) return null;
      return Object.freeze({ ...projection, identity: leases.get(token).context.selectionKey,
        editable: leases.get(token).context.editable, groups: ports.groups, layouts: ports.layouts });
    },
    position: anchor => ports.position(anchor),
    execute(token, key, operation) {
      if (writing || !current(token, true) || operation?.isCurrent?.() !== true || !operation.anchor?.isConnected || !ports.ownsAnchor(operation.anchor)
        || !leases.get(token).context.editable || !ports.groups.some(group => group.items.some(item => item.key === key))) return false;
      const lease = leases.get(token);
      const context = { ...lease.context, isCurrent: () => current(token) && operation.isCurrent() };
      writing = token;
      try { return ports.execute(key, context) === true; }
      finally { writing = null; }
    },
    release: token => leases.delete(token), dispose() { ports.dispose?.();leases.clear(); },
  });
}
