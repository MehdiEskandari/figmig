/** Install one captured Export batch through the existing record kernel. An
 * ACK must describe the exact planned records, never a replacement received
 * from another owner. Failed silent writes restore only records still owned
 * by this batch, without history, realtime or persistence publication. */
export function installInspectorExportRecords(expected, plan, native, metadata) {
  const written = new Map(plan.changes.map(change => [`${change.owner}:${change.id}`, change.record]));
  let accepted = false;
  try {
    accepted = native.install(plan, {
      isCurrent: metadata.isCurrent, deferPublication: true,
      acknowledge() {
        const source = native.readSource();
        if (source?.targets?.length !== expected.targets.length
          || !source.targets.every((target, index) => {
            const previous = expected.targets[index];
            return target.owner === previous.owner && target.id === previous.id
              && target.record === (written.get(`${target.owner}:${target.id}`) || previous.record);
          })) return false;
        return metadata.acknowledge(source);
      },
    }) === true;
    return accepted;
  } finally {
    if (!accepted) native.withRollback(() => {
      for (const change of [...plan.documentChanges].reverse()) {
        if (native.readDocument(change.id) !== change.record) continue;
        if (native.writeDocument(change.id, change.previousRecord) !== true) throw new Error('Export record rollback failed');
      }
      if (!plan.localPlan.changes.length) return;
      const previous = new Map(plan.localPlan.changes.map(change => [change.id, change]));
      let changed = false;
      const records = native.readLocals().map(record => {
        const change = previous.get(record.id);
        if (!change || record !== change.record) return record;
        changed = true;return change.previousRecord;
      });
      if (changed) native.writeLocals(records);
    });
  }
}
