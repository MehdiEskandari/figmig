import { parseInspectorScaleField } from './inspector-scale-field-policy.js';

/** Native sessions and branch revisions remain private; React receives scalars. */
export function createInspectorScaleReactAdapter(ports) {
  const leases = new Map(); let sequence = 0, writing = null;
  const fields = ['scopeKey', 'pageId', 'selectionKey', 'routeKey', 'generation', 'sessionKey', 'editable'];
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
      const token = `scale:${++sequence}`; leases.set(token, { context: { ...context }, retired: false }); return token;
    },
    isCurrent: token => current(token),
    read(token) {
      if (!current(token)) return null;
      const projection = ports.read();
      if (!projection || !current(token)) return null;
      return Object.freeze({ ...projection, editable: leases.get(token).context.editable });
    },
    parse: parseInspectorScaleField,
    execute(token, command, operation) {
      if (writing || !current(token, true) || operation?.isCurrent?.() !== true || !ports.ownsAnchor(operation.anchor)) return false;
      if (!['close', 'anchor', 'interact', 'factor', 'field'].includes(command.kind)) return false;
      const guard = () => current(token, true) && operation.isCurrent();
      if (!['close', 'anchor', 'interact'].includes(command.kind) && !leases.get(token).context.editable) return false;
      if (command.kind === 'anchor' && (!Number.isInteger(command.index) || command.index < 0 || command.index > 8)) return false;
      if (command.kind === 'factor' && !ports.factorOptions.includes(command.value)) return false;
      if (command.kind === 'field' && (!['width', 'height', 'factor'].includes(command.field)
        || !Number.isFinite(command.value))) return false;
      writing = token;
      try {
        const accepted = ports.execute(command, guard) === true;
        // A successful install owns its exact new branch revision. Scope changes
        // still retire this lease; the next publication captures its successor.
        const lease = leases.get(token), next = ports.context();
        if (accepted && lease && fields.every(field => next[field] === lease.context[field]) && next.available) {
          lease.context.sourceRevision = next.sourceRevision;
        }
        return accepted;
      } finally { writing = null; }
    },
    release: token => leases.delete(token), dispose: () => leases.clear(),
  });
}
