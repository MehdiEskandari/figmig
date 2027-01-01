const fields = ['scopeKey', 'documentId', 'actorKey', 'pageId', 'selectionKey', 'routeKey',
  'generation', 'permissionEpoch', 'editorEpoch', 'available', 'editable'];
const key = value => JSON.stringify([value.owner, value.id]);
const same = (left, right) => left?.record === right?.record && left?.version === right?.version;
const contextSame = (left, right) => fields.every(field => Object.is(left?.[field], right?.[field]));
let sequence = 0;

/** Private native palette publication receipts. This is a source/version ledger,
 * not another document/history owner. The UI receives only tokens and the
 * primitive project() result. The native section factory alone uses surface()
 * and row() to hand the exact displayed cohort to the captured record engine.
 *
 * A complete source closure and structural/catalog guard are captured BEFORE
 * projection. First intents never refresh/capture over a stale receipt. A
 * wrapped native record installation may rebase only its declared exact planned
 * records/versions, after the existing writer's complete acknowledgement and
 * before publication. Every untouched member must remain exact. Foreign or
 * partially acknowledged records retire this receipt permanently, including
 * observed source/context A->B->A. No restoration or synthetic ACK occurs here.
 */
export function createSelectionColorsReceipts(native) {
  for (const name of ['getContext', 'readSource', 'readSurface', 'project', 'nextVersion']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Palette receipts require ${name}`);
  }
  let owner = null, disposed = false, capturing = false;
  const report = error => { try { native.report?.(error); } catch {} };
  function retire(candidate) {
    if (!candidate || candidate.retired) return;
    candidate.retired = true;
    if (owner === candidate) owner = null;
  }
  function contextual(candidate) {
    return !disposed && owner === candidate && !candidate.retired && candidate.context.available
      && contextSame(candidate.context, native.getContext()) && candidate.surface.guard() === true
      && owner === candidate && !candidate.retired && contextSame(candidate.context, native.getContext());
  }
  function matches(candidate, sources = candidate.sources, installing = false) {
    if (!contextual(candidate)) return false;
    for (const [identity, source] of sources) {
      const live = native.readSource(source.owner, source.id, candidate.context);
      if (!same(source, live) && !(installing && same(candidate.planned?.get(identity), live))) return false;
    }
    return contextual(candidate);
  }
  function current(token) {
    const candidate = owner;
    if (!candidate || candidate.token !== token) return null;
    try { if (matches(candidate, candidate.sources, !!candidate.planned)) return candidate; }
    catch (error) { report(error); }
    retire(candidate);return null;
  }
  function sourceMap(surface) {
    if (!surface?.model || !Array.isArray(surface.sources) || !surface.sources.length || typeof surface.guard !== 'function') return null;
    const sources = new Map();
    for (const source of surface.sources) {
      if (!source?.record || typeof source.owner !== 'string' || typeof source.id !== 'string' || !source.id
        || !(typeof source.version === 'string' && source.version || Number.isSafeInteger(source.version) && source.version >= 0)
        || sources.has(key(source))) return null;
      sources.set(key(source), Object.freeze({ owner: source.owner, id: source.id, record: source.record, version: source.version }));
    }
    return sources;
  }
  function refresh(candidate) {
    if (!candidate.dirty || candidate.planned) return candidate.surface;
    if (!current(candidate.token)) return null;
    const next = native.readSurface(candidate.context, candidate.surface);
    const sources = sourceMap(next);
    if (!sources || [...sources].some(([identity, source]) => !same(candidate.sources.get(identity), source))
      || !current(candidate.token) || next.guard() !== true || !contextSame(candidate.context, native.getContext())) {
      retire(candidate);return null;
    }
    // Keep the entire original ledger, including dependencies no longer used
    // after an owned detach. Reprojection cannot widen mutation authority.
    candidate.surface = next;candidate.dirty = false;
    return current(candidate.token) ? next : null;
  }
  return Object.freeze({
    capture() {
      if (disposed || capturing || owner?.planned) return null;
      capturing = true;retire(owner);
      let candidate;
      try {
        const context = Object.freeze({ ...native.getContext() });
        if (!context.available) return null;
        const surface = native.readSurface(context), sources = sourceMap(surface);
        if (!sources || !contextSame(context, native.getContext()) || disposed) return null;
        candidate = { token: `selection-colors:${++sequence}`, context, surface, sources, planned: null,
          revision: 0, dirty: false, retired: false };
        owner = candidate;
        return current(candidate.token) ? candidate.token : null;
      } catch (error) { retire(candidate);report(error);return null; }
      finally { capturing = false; }
    },
    isCurrent: token => !!current(token),
    read(token, ui) {
      const candidate = current(token);if (!candidate || candidate.planned) return null;
      const surface = refresh(candidate);if (!surface) return null;
      const revision = candidate.revision;
      const result = native.project(surface, ui, candidate.context);
      return result && current(token) && !candidate.planned && candidate.revision === revision ? result : null;
    },
    // NATIVE ONLY: never expose these accessors on FigmigEditorUI or Zustand.
    surface(token) { const candidate = current(token);return candidate && !candidate.planned ? refresh(candidate) : null; },
    row(token, exactKey) {
      const candidate = current(token);if (!candidate || candidate.planned || typeof exactKey !== 'string' || !exactKey) return null;
      return refresh(candidate)?.model.entries.find(entry => entry.key === exactKey) || null;
    },
    release(token) { if (owner?.token === token) retire(owner); },
    invalidateProjection() { const candidate = owner;if (candidate && current(candidate.token)) candidate.dirty = true; },
    wrapInstall(install) {
      if (typeof install !== 'function') throw new TypeError('Palette receipts require the native installer');
      return (plan, options) => {
        const candidate = owner;
        if (!candidate || candidate.planned || !current(candidate.token) || !Array.isArray(plan?.changes) || !plan.changes.length
          || typeof options?.isCurrent !== 'function' || typeof options.acknowledge !== 'function' || !options.isCurrent()) return false;
        const planned = new Map(candidate.sources), seen = new Set();
        for (const change of plan.changes) {
          const identity = key(change), source = candidate.sources.get(identity);
          if (!source || source.record !== change.previousRecord || seen.has(identity)
            || !['document', 'local'].includes(change.owner) || change.record?.id !== change.id
            || change.record.pageId !== candidate.context.pageId) return false;
          seen.add(identity);
          planned.set(identity, { ...source, record: change.record, version: native.nextVersion(change.owner, change.id, change.record) });
        }
        if (!current(candidate.token) || !options.isCurrent()) return false;
        candidate.planned = planned;
        let acknowledged = false, accepted = false;
        try {
          accepted = install(plan, { ...options,
            isCurrent: () => options.isCurrent() && !!current(candidate.token),
            acknowledge() {
              if (acknowledged || !matches(candidate, planned) || options.acknowledge() !== true
                || !matches(candidate, planned)) return false;
              candidate.sources = planned;candidate.planned = null;candidate.revision++;
              candidate.dirty = true;acknowledged = true;
              return !!current(candidate.token);
            },
          }) === true;
          return accepted && acknowledged && !!current(candidate.token);
        } catch (error) { report(error);return false; }
        finally {
          candidate.planned = null;
          if (!accepted || !acknowledged || !current(candidate.token)) retire(candidate);
        }
      };
    },
    dispose() { disposed = true;retire(owner); },
  });
}
