import { createInspectorRecordTransaction } from './inspector-record-transaction.js';

const properties = new Set([
  'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
  'itemSpacing', 'counterAxisSpacing', 'gridColumnGap', 'gridRowGap',
  'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom',
  'horizontal', 'vertical', 'gridColumnSpan', 'gridRowSpan',
]);

export function inspectorLayoutNumericTarget(target) {
  if (!target || typeof target !== 'object') return null;
  if (target.kind === 'property' && properties.has(target.property)) {
    return Object.freeze({ kind: 'property', property: target.property });
  }
  if (target.kind === 'list-spacing' && ['x', 'y'].includes(target.axis)
    && ['selection', 'component-set'].includes(target.owner)) {
    return Object.freeze({ kind: 'list-spacing', axis: target.axis, owner: target.owner });
  }
  if (target.kind === 'track' && ['column', 'row'].includes(target.axis)
    && typeof target.id === 'string' && target.id.length) {
    return Object.freeze({ kind: 'track', axis: target.axis, id: target.id });
  }
  return null;
}

/** Layout owns a scalar target, never a document replica. The shared native
 * protocol validates and acknowledges the complete captured record closure. */
export function createInspectorLayoutTransaction(ports) {
  let committedCommandToken = null;
  const transactions = createInspectorRecordTransaction({ ...ports,
    acceptsTarget: target => !!inspectorLayoutNumericTarget(target)
      || (target?.kind === 'command' && ports.acceptsCommand?.(target.command) === true),
    acceptsValue: (value, target) => target?.kind === 'command' ? value === null : Number.isFinite(value),
    tokenPrefix: 'inspector-layout',
    terminal(captured, metadata) {
      const accepted = ports.terminal(captured, metadata);
      if (captured.command && metadata.phase === 'commit' && accepted === true) committedCommandToken = metadata.interactionId;
      return accepted;
    },
  });
  return Object.freeze({ ...transactions,
    begin(target, kind, operation) {
      const detached = inspectorLayoutNumericTarget(target);
      return detached ? transactions.begin(detached, kind, operation) : null;
    },
    execute(command, operation) {
      const descriptor = Object.freeze({ kind: 'command', command: Object.freeze({ ...command }) });
      const token = transactions.begin(descriptor, 'input', operation);
      if (!token) return false;
      const accepted = transactions.preview(token, null, operation);
      transactions.finish(token, accepted ? 'commit' : 'cancel', operation);
      return accepted && committedCommandToken === token;
    },
  });
}
