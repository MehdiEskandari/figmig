import { createPrototypePlayerNativeAdapter } from './prototype-player-native-adapter.js';
import { readPrototypePlayerPresentation } from './prototype-player-presentation.js';

/** Binds captured native owners to the presentation protocol. All document,
 * actor, frame and semantic references remain in this private registry. */
export function createPrototypePlayerLiveBinding(ports) {
  const sources = new WeakSet(), receipts = new WeakMap();
  let writer = null, disposed = false;
  const sameCommand = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const sourceCurrent = source => !disposed && sources.has(source) && ports.current(source) === true;
  const readSource = () => {
    if (disposed) return null;
    const source = ports.read();
    if (!source || typeof source !== 'object') return null;
    sources.add(source);
    return sourceCurrent(source) ? source : null;
  };
  const scopeCurrent = source => !disposed && sources.has(source) && ports.scopeCurrent(source) === true;
  const ownsWrite = (source, command, invocationId) => !!writer && writer.source === source
    && writer.invocationId === invocationId && sameCommand(writer.command, command)
    && scopeCurrent(source);
  const contextCurrent = (before, after, command) => {
    if (!before || !after) return false;
    const changing = new Set(['available']);
    if (['start-flow', 'exit', 'open-editor'].includes(command.kind)) {
      changing.add('sessionKey');changing.add('mode');
    }
    const keys = Object.keys(before);
    return keys.length === Object.keys(after).length && keys.every(key =>
      Object.prototype.hasOwnProperty.call(after, key) && (changing.has(key) || Object.is(before[key], after[key])));
  };
  const engine = createPrototypePlayerNativeAdapter({
    getContext: () => ports.context(),
    readSource,
    sourceCurrent,
    project: source => readPrototypePlayerPresentation(source.input),
    captureSource: (source, command) => sourceCurrent(source) && ports.commandCurrent(source, command) === true ? source : null,
    captureCurrent: (before, captured, command) => before === captured && sourceCurrent(captured)
      && ports.commandCurrent(captured, command) === true,
    navigationCurrent: (source, intent, before, after) => scopeCurrent(source)
      && contextCurrent(before, after, { kind: 'navigation' }) && ports.navigationCurrent(source, intent) === true,
    writingCurrent: ownsWrite,
    writingContextCurrent: (before, after, command, invocationId) => !!writer
      && writer.invocationId === invocationId && scopeCurrent(writer.source) && contextCurrent(before, after, command),
    run(source, command, operation) {
      if (!sourceCurrent(source) || !operation.isCurrent() || writer) return null;
      const held = { source, command, invocationId: operation.invocationId, operation };
      writer = held;
      const finish = outcome => {
        if (writer !== held || !scopeCurrent(source) || !operation.isCurrent()
          || !outcome || !['completed', 'dispatched', 'noop'].includes(outcome.effect)
          || typeof outcome.verify !== 'function' || outcome.verify() !== true) return null;
        if (writer !== held || !scopeCurrent(source) || !operation.isCurrent()) return null;
        const successor = readSource();
        if (!successor || writer !== held || !scopeCurrent(source) || !operation.isCurrent()) return null;
        const receipt = Object.freeze({});
        receipts.set(receipt, { ...held, owner: held, effect: outcome.effect, successor });
        return receipt;
      };
      let result;
      try { result = ports.run(source, command, operation); }
      catch (error) { writer = null;throw error; }
      if (result && typeof result.then === 'function') return Promise.resolve(result).then(finish, () => null);
      return finish(result);
    },
    acknowledge(source, command, receipt, invocationId) {
      const issued = receipts.get(receipt);
      return issued && issued.owner === writer && ownsWrite(source, command, invocationId)
          && issued.invocationId === invocationId && sameCommand(issued.command, command)
          && sourceCurrent(issued.successor) ? { effect: issued.effect, successor: issued.successor } : null;
    },
    successorCurrent(before, after, command, receipt) {
      const issued = receipts.get(receipt);
      return !!issued && issued.owner === writer && issued.source === before && issued.successor === after
        && sameCommand(issued.command, command) && sourceCurrent(after) && scopeCurrent(before);
    },
    successorContextCurrent(before, after, command, receipt) {
      const issued = receipts.get(receipt);
      return !!issued && sameCommand(issued.command, command) && contextCurrent(before, after, command);
    },
    release(source, command) {
      if (writer?.source === source && sameCommand(writer.command, command)) writer = null;
    },
    onCancel() { writer = null; },
  });
  return Object.freeze({ engine, publish: () => ports.publish?.(),
    isWriting: () => !!writer,
    cancel() { engine.cancel();writer = null; },
    dispose() { if (!disposed) { disposed = true;engine.dispose();writer = null; } },
  });
}
