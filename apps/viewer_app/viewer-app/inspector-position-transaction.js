import { createInspectorRecordTransaction } from './inspector-record-transaction.js';

const properties = new Set(['x', 'y', 'rotation', 'cornerRadius']);

/** Position restricts the shared record protocol to its four native scalars. */
export function createInspectorPositionTransaction(ports) {
  return createInspectorRecordTransaction({ ...ports,
    acceptsTarget: property => properties.has(property), tokenPrefix: 'inspector-position' });
}
