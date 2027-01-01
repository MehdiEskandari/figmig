/** Private native scope/command owner. Only the primitive preset catalog and
 * opaque lease IDs cross into React; inserted nodes and history stay native. */
export function createInspectorFramePresetsReactAdapter(ports) {
  const leases = new Map(); let sequence = 0, writing = false;
  const fields = ['scopeKey', 'pageId', 'selectionKey', 'routeKey', 'generation', 'editable'];
  const current = token => {
    const lease = leases.get(token), scope = ports.context();
    if (!lease || lease.retired) return false;
    const valid = scope.available && fields.every(field => scope[field] === lease.scope[field]);
    if (!valid) lease.retired = true;
    return !!valid;
  };
  return Object.freeze({
    capture() {
      const scope = ports.context(); if (!scope.available) return null;
      const token = `frame-presets:${++sequence}`;
      leases.set(token, { scope: { ...scope }, retired: false }); return token;
    },
    isCurrent: current,
    read(token) {
      if (!current(token)) return null;
      const scope = leases.get(token).scope;
      return Object.freeze({ scopeKey: scope.scopeKey, editable: scope.editable,
        defaultGroup: ports.defaultGroup, groups: ports.groups });
    },
    execute(token, command, operation) {
      if (writing || !current(token) || operation?.isCurrent?.() !== true
        || !ports.ownsAnchor(operation.anchor)) return false;
      const guard = () => current(token) && operation.isCurrent();
      if (command.kind === 'companion') {
        const group = ports.groups.find(group => group.id === command.groupId);
        return !!group?.banner && ports.companion(group.id, guard) === true;
      }
      if (command.kind !== 'insert' || !leases.get(token).scope.editable
        || !ports.groups.some(group => group.items.some(item => item.key === command.key))) return false;
      writing = true;
      try { return ports.insert(command.key, guard) === true; }
      finally { writing = false; }
    },
    release: token => leases.delete(token),
    dispose: () => leases.clear(),
  });
}
