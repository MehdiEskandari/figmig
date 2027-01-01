let authoritySequence = 0;

function targetShape(editor) {
  if (!editor || typeof editor !== 'object' || typeof editor.nodeId !== 'string'
    || !editor.nodeId || typeof editor.interactionId !== 'string' || !editor.interactionId) return null;
  if (editor.matchingTargets != null && !Array.isArray(editor.matchingTargets)) return null;
  const targets = (editor.matchingTargets || []).map(target => {
    if (!target || typeof target.nodeId !== 'string' || !target.nodeId
      || typeof target.interactionId !== 'string' || !target.interactionId) return null;
    return [target.nodeId, target.interactionId];
  });
  if (targets.some(target => !target)) return null;
  const keys = targets.map(target => JSON.stringify(target));
  if (new Set(keys).size !== keys.length) return null;
  return JSON.stringify([editor.nodeId, editor.interactionId, targets]);
}

/** Private opening identity only. This does not own document records, native
 * commands/history, or UI drafts. Observe never infers an own successor from
 * equal IDs: native own UI transitions explicitly adopt an exact editor ref.
 * A same-ID close/reopen therefore receives a different opaque authority.
 * Menu, State expansion and action selection are intentionally absent from the
 * target shape; commands carry their explicit action address separately. */
export function createPrototypeInteractionAuthority() {
  let held = null;
  function matches(editor, scopeKey, key = held?.key) {
    return !!held && key === held.key && editor === held.editor
      && typeof scopeKey === 'string' && scopeKey === held.scopeKey
      && targetShape(editor) === held.target;
  }
  function retire() { held = null; }
  function isCurrent(key, editor, scopeKey) {
    if (matches(editor, scopeKey, key)) return true;
    // A witnessed mismatch permanently consumes this exact opening. An old
    // key must never retire a newer opening, and restoring equal IDs/scope
    // after a mismatch must not resurrect a previously captured command.
    if (held?.key === key) retire();
    return false;
  }
  return Object.freeze({
    observe(editor, scopeKey) {
      if (matches(editor, scopeKey)) return held.key;
      retire();
      const target = targetShape(editor);
      if (!target || typeof scopeKey !== 'string' || !scopeKey) return null;
      held = { editor, scopeKey, target, key: `prototype-interaction-opening:${++authoritySequence}` };
      return held.key;
    },
    isCurrent,
    /** Adopt only a caller-proven own UI successor. A cohort/source change must
     * open a new authority rather than carrying an old command into that target. */
    adopt(key, before, after, scopeKey) {
      if (!isCurrent(key, before, scopeKey) || targetShape(after) !== held.target) return false;
      held = { ...held, editor: after };return true;
    },
    clear(key, editor, scopeKey) {
      if (!isCurrent(key, editor, scopeKey)) return false;
      retire();return true;
    },
    retire,
  });
}
