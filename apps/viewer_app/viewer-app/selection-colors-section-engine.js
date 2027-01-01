import { createSelectionColorsReceipts } from './selection-colors-receipts.js';
import { createSelectionColorFields } from './selection-color-fields.js';

let sequence = 0;
/** Native-only section composition. UI receives scalar snapshots and opaque
 * command/session tickets. A command validates the displayed row BEFORE the
 * held input's own terminal; it keeps precisely that row's original usages.
 * Only the same receipt's exact acknowledged field writes may rebase it.
 */
export function createSelectionColorsSectionEngine(native) {
  let fields = null, disposed = false, fieldTransfer = null;
  const tickets = new Map();
  const receipts = createSelectionColorsReceipts({ ...native,
    readSurface: (context, previous) => native.readSurface(context, previous, fields?.pinnedRow()?.entry || null),
  });
  function current(token, operation) {
    return !disposed && operation?.sectionToken === token && !operation.signal?.aborted
      && operation.isCurrent?.() === true && receipts.isCurrent(token);
  }
  function row(token, key, original = null) {
    if (!receipts.isCurrent(token)) return null;
    const entry = original ? native.refreshEntry(original) : receipts.row(token, key);
    const scope = entry && native.scopeForEntry(entry);
    if (!scope || !receipts.isCurrent(token)) return null;
    const usage = scope.usages[0];
    const primary = scope.selection.entries.find(item => item.owner === usage?.owner && item.sourceId === usage.nodeId);
    return primary ? { entry, scope: { ...scope, selection: { ...scope.selection, primary } } } : null;
  }
  fields = createSelectionColorFields({ ...native,
    captureRow: (token, key) => row(token, key, fieldTransfer?.sectionToken === token && fieldTransfer.entry.key === key ? fieldTransfer.entry : null),
    install: receipts.wrapInstall(native.install),
  });
  return Object.freeze({
    capture: receipts.capture, isCurrent: receipts.isCurrent, read: receipts.read,
    release(token) { for (const [ticket, value] of tickets) if (value.sectionToken === token) tickets.delete(ticket);receipts.release(token); },
    begin: fields.begin, preview: fields.preview, step: fields.step,
    prepareField(token, key, field, operation) {
      if (!['hex', 'opacity'].includes(field) || !current(token, operation)) return null;
      const captured = row(token, key);if (!captured || !current(token, operation)) return null;
      const ticket = `selection-color-field-transfer:${++sequence}`;
      tickets.set(ticket, {sectionToken: token, entry: captured.entry, field});return ticket;
    },
    beginPrepared(ticket, operation) {
      const captured = tickets.get(ticket);tickets.delete(ticket);
      if (!captured?.field || !current(captured.sectionToken, operation)) return null;
      fieldTransfer = captured;
      try { return fields.begin(captured.sectionToken, captured.entry.key, captured.field, operation); }
      finally { fieldTransfer = null; }
    },
    finish(session, raw, reason, operation) {
      const result = fields.finish(session, raw, reason, operation);
      receipts.invalidateProjection();return result;
    },
    prepareCommand(token, key, kind, operation) {
      if (!['picker', 'library', 'detach', 'select'].includes(kind) || !current(token, operation)) return null;
      const captured = row(token, key);if (!captured || !current(token, operation)) return null;
      const ticket = `selection-color-command:${++sequence}`;
      tickets.set(ticket, { sectionToken: token, entry: captured.entry, kind });return ticket;
    },
    executeCommand(ticket, anchor, operation) {
      const held = tickets.get(ticket);tickets.delete(ticket);
      if (!held || !current(held.sectionToken, operation)) return false;
      const captured = row(held.sectionToken, held.entry.key, held.entry);
      return !!captured && current(held.sectionToken, operation)
        && native.executeRow(captured, held.kind, anchor, operation) === true;
    },
    releaseCommand: ticket => tickets.delete(ticket), interaction: fields.interaction,
    dispose() { disposed = true;tickets.clear();fields.dispose();receipts.dispose(); },
  });
}
