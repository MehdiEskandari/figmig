export const IMMEDIATE_LOCAL_PRESENTATION_SURFACES = Object.freeze([
  'canvas',
  'selection',
  'layers',
  'inspector',
  'accessibility',
]);

export const IMMEDIATE_LOCAL_PRESENTATION_DEFAULT_BUDGET_MS = 16.67;
export const IMMEDIATE_LOCAL_PRESENTATION_MAX_TRACKED_INTERACTIONS = 64;
export const IMMEDIATE_LOCAL_PRESENTATION_PHASES = Object.freeze([
  'start',
  'update',
  'commit',
  'cancel',
  'undo',
  'redo',
]);

const TERMINAL_IMMEDIATE_LOCAL_PRESENTATION_PHASES = new Set([
  'commit',
  'cancel',
  'undo',
  'redo',
]);

function normalizedStringList(values = []) {
  return Object.freeze([
    ...new Set(
      (Array.isArray(values) ? values : [values])
        .map((value) => String(value || '').trim())
        .filter(Boolean),
    ),
  ]);
}

function normalizedLatencyBudgetMs(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return IMMEDIATE_LOCAL_PRESENTATION_DEFAULT_BUDGET_MS;
  }
  return Math.min(Math.max(numeric, 1), 100);
}

function normalizedPresentationPhase(value) {
  const phase = String(value || '').trim().toLowerCase();
  return IMMEDIATE_LOCAL_PRESENTATION_PHASES.includes(phase)
    ? phase
    : 'update';
}

function normalizedTimestamp(value) {
  const timestamp = Number(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function normalizedRecordList(targetRecord, relatedRecords = []) {
  const records = [];
  const seen = new Set();
  for (const record of [targetRecord, ...(Array.isArray(relatedRecords) ? relatedRecords : [])]) {
    const id = String(record?.id || '').trim();
    if (!id || seen.has(id)) {
      continue;
    }
    seen.add(id);
    records.push(record);
  }
  return Object.freeze(records);
}

function normalizedOwner(value, fallback = 'document') {
  return value === 'local'
    ? 'local'
    : (value === 'document' ? 'document' : fallback);
}

function normalizedRecordChanges(edit, primaryChange) {
  const changes = [];
  const seen = new Set();
  const relatedChanges = Array.isArray(edit.relatedChanges)
    ? edit.relatedChanges
    : [];
  const explicitChanges = [primaryChange, ...relatedChanges];
  // Compatibility records carry no owner. A mixed publication can include the
  // same record in both fields; its explicit owner must survive normalization.
  // Use record identity so a distinct record with the same ID in the other
  // domain still participates in the fallback contract.
  const explicitRecords = new Set(explicitChanges
    .filter(change => change?.record && String(change.targetId || change.record.id || '').trim())
    .map(change => change.record));
  const fallbackChanges = (Array.isArray(edit.relatedRecords) ? edit.relatedRecords : [])
    .filter(record => !explicitRecords.has(record))
    .map((record) => ({ record }));
  for (const candidate of [...explicitChanges, ...fallbackChanges]) {
    const owner = normalizedOwner(candidate?.owner, primaryChange.owner);
    const record = candidate?.record || null;
    const targetId = String(candidate?.targetId || record?.id || '').trim();
    const key = `${owner}:${targetId}`;
    if (!targetId || !record || seen.has(key)) {
      continue;
    }
    seen.add(key);
    const previousRecord = candidate?.previousRecord || null;
    const changedFields = candidate?.changedFields === undefined
      ? changedImmediatePresentationFields(previousRecord, record)
      : normalizedStringList(candidate.changedFields);
    changes.push(Object.freeze({
      owner,
      targetId,
      previousRecord,
      record,
      changedFields,
    }));
  }
  return Object.freeze(changes);
}

function sameStringList(left, right) {
  return left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function sameRecordList(left, right) {
  return left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function sameRecordChangeList(left, right) {
  return left.length === right.length
    && left.every((value, index) => {
      const candidate = right[index];
      return value.owner === candidate.owner
        && value.targetId === candidate.targetId
        && value.previousRecord === candidate.previousRecord
        && value.record === candidate.record
        && sameStringList(value.changedFields, candidate.changedFields);
    });
}

export function changedImmediatePresentationFields(previousRecord, nextRecord) {
  if (!previousRecord || !nextRecord) {
    return Object.freeze([]);
  }
  return normalizedStringList(
    [...new Set([
      ...Object.keys(previousRecord),
      ...Object.keys(nextRecord),
    ])].filter((field) => !Object.is(previousRecord[field], nextRecord[field])),
  );
}

function accessibilityMetric(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return '';
  }
  return String(Math.round(numeric * 100) / 100);
}

function accessibilityFieldLabel(field) {
  return String(field || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
}

export function immediateLocalPresentationAccessibilityHint(snapshot = {}) {
  const record = snapshot.record || {};
  const label = String(
    record.name
      || record.label
      || record.type
      || record.kind
      || 'Selection',
  ).trim();
  const kind = accessibilityFieldLabel(snapshot.kind || 'edit');
  const changedFields = Array.isArray(snapshot.changedFields)
    ? snapshot.changedFields
    : [];
  const valueParts = changedFields
    .map((field) => {
      const value = accessibilityMetric(record[field]);
      return value ? `${accessibilityFieldLabel(field)} ${value}` : '';
    })
    .filter(Boolean);
  const rect = snapshot.derived?.worldRect || null;
  const geometryParts = rect
    ? [
        ['x', rect.x],
        ['y', rect.y],
        ['width', rect.width ?? rect.w],
        ['height', rect.height ?? rect.h],
      ].map(([field, value]) => {
        const metric = accessibilityMetric(value);
        return metric ? `${field} ${metric}` : '';
      }).filter(Boolean)
    : [];
  const details = valueParts.length ? valueParts : geometryParts;
  return [
    label,
    kind ? `${kind} updated` : 'updated',
    details.join(', '),
  ].filter(Boolean).join('. ');
}

export function planImmediateLocalObjectBranchRecords(
  currentRecords = [],
  entries = [],
  recordsEquivalent = Object.is,
) {
  const records = Array.isArray(currentRecords) ? currentRecords : [];
  const currentById = new Map(
    records
      .map((record) => [String(record?.id || '').trim(), record])
      .filter(([targetId]) => !!targetId),
  );
  const candidateById = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const record = entry?.object || entry?.record || null;
    const targetId = String(
      entry?.localObjectId
        || entry?.objectId
        || entry?.targetId
        || record?.id
        || '',
    ).trim();
    if (
      !targetId
      || !record
      || String(record.id || '').trim() !== targetId
      || !currentById.has(targetId)
    ) {
      continue;
    }
    candidateById.set(targetId, record);
  }
  const changes = [];
  const replacementById = new Map();
  for (const [targetId, record] of candidateById) {
    const previousRecord = currentById.get(targetId);
    if (recordsEquivalent(previousRecord, record)) {
      continue;
    }
    replacementById.set(targetId, record);
    changes.push(Object.freeze({
      owner: 'local',
      targetId,
      previousRecord,
      record,
    }));
  }
  return Object.freeze({
    records: Object.freeze(
      records.map((record) => replacementById.get(String(record?.id || '').trim()) || record),
    ),
    changes: Object.freeze(changes),
  });
}

export function createImmediateLocalPresentation(options = {}) {
  const derive = typeof options.derive === 'function'
    ? options.derive
    : () => Object.freeze({});
  const now = typeof options.now === 'function'
    ? options.now
    : () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const onListenerError = typeof options.onListenerError === 'function'
    ? options.onListenerError
    : () => {};
  const onInstrumentation = typeof options.onInstrumentation === 'function'
    ? options.onInstrumentation
    : () => {};
  const latencyBudgetMs = normalizedLatencyBudgetMs(options.latencyBudgetMs);
  const listenersBySurface = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, new Set()]),
  );
  let revision = 0;
  let snapshot = null;
  let lastPublication = null;
  let publicationGeneration = 0;
  let publicationCount = 0;
  let retryCount = 0;
  let supersededCount = 0;
  let suppressedCount = 0;
  let budgetBreachCount = 0;
  let maxDurationMs = 0;
  let lastInstrumentation = null;
  const activeSnapshots = new Set();
  const terminalInteractions = new Map();

  function readNow() {
    return normalizedTimestamp(now());
  }

  function rememberTerminalInteraction(interactionId, phase) {
    if (!interactionId || !TERMINAL_IMMEDIATE_LOCAL_PRESENTATION_PHASES.has(phase)) {
      return;
    }
    terminalInteractions.delete(interactionId);
    terminalInteractions.set(interactionId, phase);
    while (terminalInteractions.size > IMMEDIATE_LOCAL_PRESENTATION_MAX_TRACKED_INTERACTIONS) {
      terminalInteractions.delete(terminalInteractions.keys().next().value);
    }
  }

  function guardInteraction(edit = {}) {
    const interactionId = String(edit.interactionId || '').trim();
    const phase = normalizedPresentationPhase(edit.phase);
    if (
      !interactionId
      || phase !== 'update'
      || !terminalInteractions.has(interactionId)
    ) {
      return true;
    }
    const startedAt = readNow();
    const completedAt = readNow();
    const durationMs = Math.max(0, completedAt - startedAt);
    recordInstrumentation('suppressed', lastPublication, {
      interactionId,
      phase,
      source: String(edit.source || 'mutation').trim() || 'mutation',
      presentationKind: String(edit.kind || 'geometry').trim() || 'geometry',
      reason: `terminal-${terminalInteractions.get(interactionId)}`,
      timing: Object.freeze({
        attempt: 0,
        startedAt,
        completedAt,
        durationMs,
        budgetMs: latencyBudgetMs,
        withinBudget: durationMs <= latencyBudgetMs,
        surfaceTimings: Object.freeze({}),
      }),
    });
    return false;
  }

  function instrumentationSnapshot() {
    return Object.freeze({
      latencyBudgetMs,
      publicationCount,
      retryCount,
      supersededCount,
      suppressedCount,
      budgetBreachCount,
      maxDurationMs,
      trackedTerminalInteractionCount: terminalInteractions.size,
      lastEvent: lastInstrumentation,
    });
  }

  function recordInstrumentation(kind, publication, extra = {}) {
    const timing = publication?.timing || extra.timing || null;
    if (kind === 'publication') {
      publicationCount += 1;
    } else if (kind === 'retry') {
      retryCount += 1;
    } else if (kind === 'superseded') {
      supersededCount += 1;
    } else if (kind === 'suppressed') {
      suppressedCount += 1;
    }
    if (timing) {
      maxDurationMs = Math.max(maxDurationMs, timing.durationMs);
      if (!timing.withinBudget) {
        budgetBreachCount += 1;
      }
    }
    lastInstrumentation = Object.freeze({
      kind,
      snapshot: publication?.snapshot || extra.snapshot || null,
      publication,
      interactionId: extra.interactionId || publication?.snapshot?.interactionId || '',
      phase: extra.phase || publication?.snapshot?.phase || 'update',
      source: extra.source || publication?.snapshot?.source || '',
      presentationKind: extra.presentationKind || publication?.snapshot?.kind || '',
      reason: extra.reason || '',
      timing,
    });
    try {
      onInstrumentation(lastInstrumentation, instrumentationSnapshot());
    } catch (_) {
    }
  }

  function subscribe(surface, listener) {
    const listeners = listenersBySurface.get(surface);
    if (!listeners || typeof listener !== 'function') {
      throw new TypeError(`Unknown immediate local presentation surface: ${String(surface || '')}`);
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function publishToSurfaces(
    currentSnapshot,
    previousResults = null,
    attempt = 1,
    startedAt = readNow(),
  ) {
    const surfaceResults = previousResults
      ? { ...previousResults }
      : {};
    const surfaceTimings = {};
    let superseded = false;
    for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
      if (snapshot !== currentSnapshot) {
        superseded = true;
        break;
      }
      if (previousResults && previousResults[surface] !== false) {
        continue;
      }
      const surfaceStartedAt = readNow();
      let listenerCount = 0;
      let succeeded = true;
      for (const listener of listenersBySurface.get(surface)) {
        listenerCount += 1;
        try {
          if (listener(currentSnapshot) === false) {
            succeeded = false;
          }
        } catch (error) {
          succeeded = false;
          try {
            onListenerError(error, surface, currentSnapshot);
          } catch (_) {
          }
        }
        if (snapshot !== currentSnapshot) {
          superseded = true;
          break;
        }
      }
      const surfaceCompletedAt = readNow();
      surfaceTimings[surface] = Object.freeze({
        startedAt: surfaceStartedAt,
        completedAt: surfaceCompletedAt,
        durationMs: Math.max(0, surfaceCompletedAt - surfaceStartedAt),
        listenerCount,
      });
      surfaceResults[surface] = succeeded;
      if (superseded) {
        break;
      }
    }
    const completedAt = readNow();
    const durationMs = Math.max(0, completedAt - startedAt);
    const timing = Object.freeze({
      attempt,
      startedAt,
      completedAt,
      durationMs,
      budgetMs: latencyBudgetMs,
      withinBudget: durationMs <= latencyBudgetMs,
      surfaceTimings: Object.freeze(surfaceTimings),
    });
    const atomic = !superseded
      && IMMEDIATE_LOCAL_PRESENTATION_SURFACES.every((surface) => (
        surfaceResults[surface] === true
      ));
    return Object.freeze({
      snapshot: currentSnapshot,
      surfaceResults: Object.freeze(surfaceResults),
      superseded,
      atomic,
      timing,
    });
  }

  function publish(edit = {}) {
    const owner = edit.owner === 'local' ? 'local' : 'document';
    const targetId = String(edit.targetId || edit.record?.id || '').trim();
    const record = edit.record || null;
    if (!targetId || !record) {
      return null;
    }
    const publicationStartedAt = readNow();
    const source = String(edit.source || 'mutation').trim() || 'mutation';
    const kind = String(edit.kind || 'geometry').trim() || 'geometry';
    const interactionId = String(edit.interactionId || '').trim();
    const phase = normalizedPresentationPhase(edit.phase);
    if (!guardInteraction({
      interactionId,
      phase,
      source,
      kind,
    })) {
      return lastPublication;
    }
    if (interactionId && phase === 'start') {
      terminalInteractions.delete(interactionId);
    }
    rememberTerminalInteraction(interactionId, phase);
    const sourceRevision = Number.isFinite(Number(edit.sourceRevision))
      ? Number(edit.sourceRevision)
      : 0;
    const changedFields = edit.changedFields === undefined
      ? changedImmediatePresentationFields(edit.previousRecord, record)
      : normalizedStringList(edit.changedFields);
    const recordChanges = normalizedRecordChanges(edit, {
      owner,
      targetId,
      previousRecord: edit.previousRecord || null,
      record,
      changedFields,
    });
    const relatedRecords = normalizedRecordList(
      record,
      recordChanges.map((change) => change.record),
    );
    const relatedTargetIds = normalizedStringList([
      targetId,
      ...(Array.isArray(edit.relatedTargetIds) ? edit.relatedTargetIds : []),
      ...recordChanges.map((change) => change.targetId),
    ]);
    if (
      snapshot
      && snapshot.owner === owner
      && snapshot.targetId === targetId
      && snapshot.record === record
      && snapshot.source === source
      && snapshot.kind === kind
      && snapshot.interactionId === interactionId
      && snapshot.phase === phase
      && snapshot.sourceRevision === sourceRevision
      && sameStringList(snapshot.changedFields, changedFields)
      && sameStringList(snapshot.relatedTargetIds, relatedTargetIds)
      && sameRecordList(snapshot.relatedRecords, relatedRecords)
      && sameRecordChangeList(snapshot.recordChanges, recordChanges)
    ) {
      if (activeSnapshots.has(snapshot)) {
        return lastPublication?.snapshot === snapshot
          ? lastPublication
          : null;
      }
      if (
        lastPublication
        && lastPublication.snapshot === snapshot
        && Object.values(lastPublication.surfaceResults).some((succeeded) => succeeded === false)
      ) {
        activeSnapshots.add(snapshot);
        let retryPublication;
        try {
          retryPublication = publishToSurfaces(
            snapshot,
            lastPublication.surfaceResults,
            (lastPublication.timing?.attempt || 1) + 1,
            publicationStartedAt,
          );
        } finally {
          activeSnapshots.delete(snapshot);
        }
        if (snapshot === retryPublication.snapshot && !retryPublication.superseded) {
          lastPublication = retryPublication;
          recordInstrumentation('retry', retryPublication);
        } else {
          recordInstrumentation('superseded', retryPublication);
        }
      }
      return lastPublication;
    }
    const candidateGeneration = publicationGeneration + 1;
    publicationGeneration = candidateGeneration;
    const nextRevision = revision + 1;
    const metadata = Object.freeze({
      revision: nextRevision,
      sourceRevision,
      owner,
      targetId,
      relatedTargetIds,
      relatedRecords,
      recordChanges,
      source,
      kind,
      interactionId,
      phase,
      changedFields,
    });
    const derived = Object.freeze(derive(record, metadata) || {});
    if (candidateGeneration !== publicationGeneration) {
      const completedAt = readNow();
      const durationMs = Math.max(0, completedAt - publicationStartedAt);
      recordInstrumentation('superseded', null, {
        interactionId,
        phase,
        source,
        presentationKind: kind,
        reason: 'derive-preempted',
        timing: Object.freeze({
          attempt: 1,
          startedAt: publicationStartedAt,
          completedAt,
          durationMs,
          budgetMs: latencyBudgetMs,
          withinBudget: durationMs <= latencyBudgetMs,
          surfaceTimings: Object.freeze({}),
        }),
      });
      return lastPublication;
    }
    snapshot = Object.freeze({
      ...metadata,
      at: publicationStartedAt,
      record,
      derived,
    });
    revision = nextRevision;

    const currentSnapshot = snapshot;
    activeSnapshots.add(currentSnapshot);
    let nextPublication;
    try {
      nextPublication = publishToSurfaces(
        currentSnapshot,
        null,
        1,
        publicationStartedAt,
      );
    } finally {
      activeSnapshots.delete(currentSnapshot);
    }
    if (snapshot === currentSnapshot && !nextPublication.superseded) {
      lastPublication = nextPublication;
      recordInstrumentation('publication', nextPublication);
      return snapshot === currentSnapshot
        ? nextPublication
        : (lastPublication || nextPublication);
    }
    recordInstrumentation('superseded', nextPublication);
    return lastPublication || nextPublication;
  }

  return Object.freeze({
    subscribe,
    guardInteraction,
    publish,
    getSnapshot: () => snapshot,
    getRevision: () => revision,
    getInstrumentation: instrumentationSnapshot,
  });
}
