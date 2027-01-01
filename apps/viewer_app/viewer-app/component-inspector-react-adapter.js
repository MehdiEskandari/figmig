const fingerprint = value => JSON.stringify(value);
const sameContext = (left, right) => !!right && Object.keys(left).every(key => Object.is(left[key], right[key]));
const sameRecord = (left, right) => !!right && left.id === right.id && left.record === right.record
  && left.version === right.version && left.fingerprint === right.fingerprint;

/** Only detached presentation crosses this boundary. A synchronous command may
 * adopt the exact batch it prepared; it cannot adopt a replacement by ID. */
export function createComponentInspectorReactAdapter(native) {
  for (const name of ['getContext', 'readSource', 'project', 'beforeMutation', 'command', 'draft', 'validate'])
    if (typeof native?.[name] !== 'function') throw new TypeError(`Component inspector requires ${name}`);
  const leases = new Map(); let sequence = 0, held = null, disposed = false;
  const read = () => {
    const source = native.readSource();
    return source && { ...source, records: source.records.map(record => ({ ...record, fingerprint: fingerprint(record.record) })) };
  };
  const retire = lease => { if (lease) lease.retired = true; return false; };
  const member = lease => !!lease && !disposed && !lease.retired && leases.get(lease.token) === lease;
  const sameSource = (left, right) => !!right && left.topology === right.topology && left.resourcesKey === right.resourcesKey
    && left.records.length === right.records.length && left.records.every((entry, index) => sameRecord(entry, right.records[index]));
  function current(lease) {
    if (!member(lease)) return false;
    if (!sameContext(lease.context, native.getContext()) || !sameSource(lease.source, read())) return retire(lease);
    return true;
  }
  const valid = (lease, operation) => current(lease) && operation?.sectionToken === lease.token && !operation.signal?.aborted
    && operation.isCurrent() && current(lease);
  function protocol(lease, operation, transaction) {
    let pending = null;
    const active = () => held === transaction && member(lease) && !operation.signal?.aborted && operation.sectionToken === lease.token;
    const matches = (source, complete) => !!source && source.topology === lease.source.topology && source.resourcesKey === lease.source.resourcesKey
      && source.records.length === lease.source.records.length && lease.source.records.every((entry, index) => {
        const next = source.records[index], plan = pending?.find(value => value.id === entry.id);
        if (!plan) return sameRecord(entry, next);
        return next?.id === entry.id && next.record === plan.after && next.version === plan.afterVersion && next.fingerprint === plan.fingerprint
          || !complete && sameRecord(entry, next);
      });
    return Object.freeze({
      interactionId: transaction.id,
      isCurrent: () => active() && valid(lease, operation),
      prepareInstall(plans) {
        if (pending || !active() || !lease.context.editable || !valid(lease, operation) || !Array.isArray(plans) || !plans.length) return false;
        const ids = new Set(), batch = [];
        for (const plan of plans) {
          const before = lease.source.records.find(entry => entry.id === plan?.id);
          if (plan?.owner !== 'document' || !before || ids.has(plan.id) || plan.before !== before.record || !plan.after
            || plan.after === plan.before || plan.after.id !== plan.id || typeof plan.afterVersion !== 'string') return false;
          ids.add(plan.id); batch.push({ ...plan, fingerprint: fingerprint(plan.after) });
        }
        if (!valid(lease, operation)) return false; pending = batch; return true;
      },
      isInstallingCurrent() { return !!pending && active() && sameContext(lease.context, native.getContext()) && matches(read(), false) || retire(lease); },
      acknowledgeInstall(plans) {
        if (!pending || !active() || !sameContext(lease.context, native.getContext()) || !Array.isArray(plans) || plans.length !== pending.length
          || !pending.every((plan, index) => { const next = plans[index]; return next?.owner === plan.owner && next.id === plan.id
            && next.before === plan.before && next.after === plan.after && next.afterVersion === plan.afterVersion; })) return retire(lease);
        const source = read(); if (!matches(source, true)) return retire(lease);
        lease.source = source; pending = null; return valid(lease, operation) || retire(lease);
      },
    });
  }
  return Object.freeze({
    capture() {
      if (disposed || held) return null;
      const context = { ...native.getContext() }, source = context.available && read(); if (!source?.records?.length) return null;
      const lease = { token: `component-inspector:${++sequence}`, context, source, retired: false };
      leases.set(lease.token, lease); if (!current(lease)) { leases.delete(lease.token); return null; } return lease.token;
    },
    isCurrent: token => current(leases.get(token)),
    read(token) { const lease = leases.get(token); return current(lease) ? native.project(lease.source) : null; },
    execute(token, intent, operation, anchor) {
      const lease = leases.get(token); if (held || !valid(lease, operation)) return false;
      // Navigation and existing context menus have their own native captured
      // owners. They end this entrance instead of adopting their new selection.
      const navigation = intent?.kind === 'action' || intent?.kind === 'select-variants';
      if (!lease.context.editable && !navigation) return false;
      const transaction = { id: `component-command:${++sequence}` }; held = transaction;
      try {
        const metadata = protocol(lease, operation, transaction);
        if (!navigation && (!native.beforeMutation(metadata) || !metadata.isCurrent())) return false;
        const accepted = native.command(lease.source, intent, metadata, anchor) === true;
        if (navigation && accepted) retire(lease);
        return accepted;
      } finally { held = null; }
    },
    draft(token, type) { const lease = leases.get(token); return current(lease) && lease.context.editable ? native.draft(type) : null; },
    validate(token, draft) { const lease = leases.get(token); return current(lease) ? native.validate(lease.source, draft) : 'Selection changed'; },
    hover(token, path) { const lease = leases.get(token); if (path === null || current(lease)) native.hover?.(lease?.source, path); },
    release(token) { const lease = leases.get(token); if (lease) lease.retired = true; leases.delete(token); native.hover?.(lease?.source, null); },
    dispose() { disposed = true; for (const lease of leases.values()) lease.retired = true; leases.clear(); native.hover?.(null, null); },
  });
}
