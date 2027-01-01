export const INPUT_TO_FRAME_AUDIT_DEFAULT_BUDGET_MS = 1000 / 60;
export const INPUT_TO_FRAME_AUDIT_MAX_SAMPLES = 64;

function finiteNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function roundMetric(value, precision = 3) {
  const scale = 10 ** precision;
  return Math.round(finiteNumber(value) * scale) / scale;
}

function percentile(values, percentileValue) {
  const sorted = values
    .map(Number)
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  if (!sorted.length) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((percentileValue / 100) * sorted.length) - 1),
  );
  return sorted[index];
}

function normalizedInputTimestamp(value, observedAt, maxInputAgeMs) {
  const timestamp = Number(value);
  if (
    !Number.isFinite(timestamp)
    || timestamp < 0
    || timestamp > observedAt + 1000
    || observedAt - timestamp > maxInputAgeMs
  ) {
    return observedAt;
  }
  return timestamp;
}

function inputTargetMetadata(target) {
  const dataset = target?.dataset || {};
  return Object.freeze({
    tag: String(target?.tagName || '').toLowerCase(),
    role: String(target?.getAttribute?.('role') || ''),
    ariaLabel: String(target?.getAttribute?.('aria-label') || '').slice(0, 120),
    action: String(dataset.designAction || dataset.action || '').slice(0, 80),
    property: String(dataset.designProperty || dataset.property || '').slice(0, 80),
  });
}

export function createInputToFrameAudit(options = {}) {
  const enabled = options.enabled === true;
  const trustedOnly = options.trustedOnly === true;
  const now = typeof options.now === 'function'
    ? options.now
    : () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const scheduleFrame = typeof options.scheduleFrame === 'function'
    ? options.scheduleFrame
    : (callback) => requestAnimationFrame(callback);
  const afterFrame = typeof options.afterFrame === 'function'
    ? options.afterFrame
    : (callback) => setTimeout(callback, 0);
  const onSample = typeof options.onSample === 'function' ? options.onSample : () => {};
  const budgetMs = Math.max(
    finiteNumber(options.budgetMs, INPUT_TO_FRAME_AUDIT_DEFAULT_BUDGET_MS),
    1,
  );
  const maxInputAgeMs = Math.max(finiteNumber(options.maxInputAgeMs, 1000), budgetMs);
  const maxSamples = Math.max(
    Math.round(finiteNumber(options.maxSamples, INPUT_TO_FRAME_AUDIT_MAX_SAMPLES)),
    1,
  );
  let inputSequence = 0;
  let lastInput = null;
  let pendingPublication = null;
  let frameScheduled = false;
  let lastSample = null;
  const samples = [];

  function readNow() {
    return finiteNumber(now());
  }

  function summary() {
    const values = samples.map((sample) => sample.inputToFrameMs);
    return Object.freeze({
      enabled,
      sampleCount: samples.length,
      budgetMs: roundMetric(budgetMs),
      p50InputToFrameMs: roundMetric(percentile(values, 50)),
      p95InputToFrameMs: roundMetric(percentile(values, 95)),
      maxInputToFrameMs: roundMetric(Math.max(0, ...values)),
      budgetBreachCount: samples.filter((sample) => sample.withinBudget !== true).length,
      lastSample,
    });
  }

  function emitPendingPublication() {
    const pending = pendingPublication;
    pendingPublication = null;
    frameScheduled = false;
    if (!pending) return;
    const presentedAt = readNow();
    const timing = pending.event.timing || {};
    const publicationCompletedAt = finiteNumber(timing.completedAt, pending.observedAt);
    const frameStartedAt = finiteNumber(pending.frameStartedAt, presentedAt);
    // The primary metric ends at the rAF boundary. Keep the post-frame task as
    // a separate diagnostic so browser-control or task-queue delay cannot be
    // mislabeled as editor input-to-frame latency.
    const inputToFrameMs = Math.max(0, frameStartedAt - pending.input.startedAt);
    const inputToPostFrameMs = Math.max(0, presentedAt - pending.input.startedAt);
    const sample = Object.freeze({
      sequence: pending.input.sequence,
      inputType: pending.input.type,
      trusted: pending.input.trusted,
      target: pending.input.target,
      revision: finiteNumber(pending.event.snapshot?.revision),
      source: String(pending.event.source || pending.event.snapshot?.source || ''),
      kind: String(pending.event.presentationKind || pending.event.snapshot?.kind || ''),
      phase: String(pending.event.phase || pending.event.snapshot?.phase || 'update'),
      inputStartedAt: roundMetric(pending.input.startedAt),
      inputObservedAt: roundMetric(pending.input.observedAt),
      inputEventTimestamp: roundMetric(pending.input.eventTimestamp),
      publicationStartedAt: roundMetric(finiteNumber(timing.startedAt, pending.observedAt)),
      publicationCompletedAt: roundMetric(publicationCompletedAt),
      frameStartedAt: roundMetric(frameStartedAt),
      presentedAt: roundMetric(presentedAt),
      inputToPublicationMs: roundMetric(Math.max(
        0,
        publicationCompletedAt - pending.input.startedAt,
      )),
      publicationDurationMs: roundMetric(finiteNumber(timing.durationMs)),
      publicationToFrameMs: roundMetric(Math.max(0, frameStartedAt - publicationCompletedAt)),
      inputToFrameMs: roundMetric(inputToFrameMs),
      inputToPostFrameMs: roundMetric(inputToPostFrameMs),
      frameToPostFrameMs: roundMetric(Math.max(0, presentedAt - frameStartedAt)),
      withinBudget: inputToFrameMs <= budgetMs,
      surfaceMs: Object.freeze(Object.fromEntries(
        Object.entries(timing.surfaceTimings || {}).map(([surface, surfaceTiming]) => [
          surface,
          roundMetric(finiteNumber(surfaceTiming?.durationMs)),
        ]),
      )),
    });
    samples.push(sample);
    while (samples.length > maxSamples) samples.shift();
    lastSample = sample;
    try {
      onSample(sample, summary());
    } catch (_) {
    }
    if (pendingPublication) schedulePresentedFrame();
  }

  function schedulePresentedFrame() {
    if (!enabled || frameScheduled || !pendingPublication) return false;
    frameScheduled = true;
    scheduleFrame(() => {
      if (pendingPublication) {
        // The DOMHighResTimeStamp passed to rAF describes the frame timeline,
        // not necessarily the moment this callback could run after a long
        // input task. Sample the callback boundary directly so a missed frame
        // can never appear to precede the completed publication.
        pendingPublication.frameStartedAt = readNow();
      }
      afterFrame(emitPendingPublication);
    });
    return true;
  }

  function captureInput(event = {}) {
    if (!enabled || (trustedOnly && event.isTrusted !== true)) return false;
    const observedAt = readNow();
    const eventTimestamp = normalizedInputTimestamp(
      event.timeStamp,
      observedAt,
      maxInputAgeMs,
    );
    inputSequence += 1;
    lastInput = Object.freeze({
      sequence: inputSequence,
      type: String(event.type || 'input'),
      trusted: event.isTrusted === true,
      startedAt: event.isTrusted === true ? eventTimestamp : observedAt,
      observedAt,
      eventTimestamp,
      target: inputTargetMetadata(event.target),
    });
    return true;
  }

  function observePublication(event = {}) {
    if (
      !enabled
      || event.kind !== 'publication'
      || event.publication?.atomic !== true
      || !lastInput
    ) {
      return false;
    }
    const observedAt = readNow();
    if (observedAt - lastInput.startedAt > maxInputAgeMs) return false;
    pendingPublication = {
      event,
      input: lastInput,
      observedAt,
      frameStartedAt: observedAt,
    };
    schedulePresentedFrame();
    return true;
  }

  function clear() {
    samples.length = 0;
    lastSample = null;
    pendingPublication = null;
    lastInput = null;
  }

  return Object.freeze({
    captureInput,
    observePublication,
    getSnapshot: summary,
    getSamples: () => Object.freeze(samples.slice()),
    clear,
  });
}
