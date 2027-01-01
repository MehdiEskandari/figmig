const TERMINAL_PHASES = new Set(['commit', 'cancel']);

function normalizedInteractionKey(value) {
  return String(value || '').trim();
}

function normalizedTerminalPhase(value) {
  const phase = String(value || '').trim().toLowerCase();
  return TERMINAL_PHASES.has(phase) ? phase : 'commit';
}

export function createTextInspectorPresentationLifecycle(options = {}) {
  const idPrefix = normalizedInteractionKey(options.idPrefix) || 'text-inspector';
  let sequence = 0;
  let active = null;

  function update(key) {
    const normalizedKey = normalizedInteractionKey(key);
    if (!normalizedKey) {
      return null;
    }
    if (!active || active.key !== normalizedKey) {
      sequence += 1;
      active = {
        key: normalizedKey,
        interactionId: `${idPrefix}-${sequence}`,
        started: false,
      };
    }
    const phase = active.started ? 'update' : 'start';
    active.started = true;
    return Object.freeze({
      interactionId: active.interactionId,
      phase,
    });
  }

  function finish(key, phase = 'commit') {
    const normalizedKey = normalizedInteractionKey(key);
    if (!normalizedKey || !active || active.key !== normalizedKey) {
      return null;
    }
    const metadata = Object.freeze({
      interactionId: active.interactionId,
      phase: normalizedTerminalPhase(phase),
    });
    active = null;
    return metadata;
  }

  function reset() {
    active = null;
  }

  function current() {
    return active
      ? Object.freeze({
          key: active.key,
          interactionId: active.interactionId,
          started: active.started,
        })
      : null;
  }

  return Object.freeze({
    update,
    finish,
    reset,
    current,
  });
}
