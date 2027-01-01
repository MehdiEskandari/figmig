const key = value => JSON.stringify([value?.owner ?? value?.kind, value?.id]);
const slotKey = value => JSON.stringify([value.owner, value.id, value.collection, value.index]);
const validVersion = value => typeof value === 'string' && value.length > 0 || Number.isSafeInteger(value) && value >= 0;
const same = (a, b) => !a && !b || !!a && !!b && a.record === b.record && a.version === b.version;
const sameSlot = (a, b) => !!a && !!b && a.exists === b.exists && a.item === b.item && a.version === b.version;
const freezeRows = rows => Object.freeze(rows.map(row => Object.freeze({ ...row })));
let sequence = 0;

/** Independent creation lease, transferred synchronously from accepted Paint execute.
 *
 * capture(paintSnapshot, transfer, {isCurrent}) accepts the ORIGINAL private Paint
 * snapshot. transfer = {targets:[{owner,id,usages:[{collection,index}]}],
 * primary:{owner,id,collection,index}, dependencies:[{kind,id,record,version}],
 * catalog:{styles:[{owner:'style',id,record,version}], variables:[{owner:'variable',
 * id,record,version}], collections:[{kind:'collection',id,record,version}]}}.
 * Dependencies are the original foreign document/page and collection guards;
 * they MUST come from the original dependency lease, never a later traversal.
 * Catalog rows retain canonical refs (not projector clones). Context is the
 * original scalar scope; native.contextCurrent must include monotonic page,
 * actor, permission, route and selection epochs, including observed ABA.
 *
 * Native ports: contextCurrent(context), readSource(owner,id,context),
 * readSlot(slot,context), readDependency(kind,id,context), readCatalog(context),
 * canEdit(source,snapshot). readCatalog returns arrays of canonical RECORDS.
 * Creation is a separate owner: no parent Paint isCurrent callback is retained.
 * Only one pending entrance, current snapshot and prepared batch are retained.
 *
 * prepare(snapshot, changes) declares COMPLETE successor arrays sources/slots/
 * dependencies/catalog (omission retains the corresponding original array).
 * Only target records and explicitly declared catalog definitions may change;
 * ancestors/pages remain exact. Slots retain original keys, including an explicit
 * {exists:false,item:null} for an own last-paint deletion. Native installer owns
 * normalized successor refs/versions; this module never generates versions.
 * preparedCurrent(token, phase) validates before/installing/after, where the
 * silent installing phase allows each exact before OR declared successor only.
 * successor(token) adopts only a complete installed batch before publication.
 * validateSuccessor(token,snapshot) is the transaction ACK validator.
 *
 * prepareRollback(token, changes) declares original content refs with advanced
 * native versions. rollbackCurrent/rollbackSuccessor/validateRollback implement
 * the same complete-batch protocol; versions are never rewound. A detected
 * foreign member/context permanently retires both receipts. Merely observing a
 * declared own partial batch makes current(before) false without losing the
 * native install/rollback guard. No UI state, document writes or history here.
 */
export function createPaintDefinitionCreateCapture(native) {
  for (const name of ['contextCurrent', 'readSource', 'readSlot', 'readDependency', 'readCatalog', 'canEdit']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint definition capture requires ${name}`);
  }
  let pending = null, active = null, disposed = false, entranceRevision = 0;
  // Only descriptors produced by canonicalRows enter this index. Their arrays
  // and scalar owner/id/version fields are frozen; live records and acceptance
  // results are never cached. Every guard below still calls every native reader.
  const rowIndexes = new WeakMap();
  function indexRows(rows) {
    let index = rowIndexes.get(rows);
    if (!index) { index = new Map(rows.map(row => [key(row), row]));rowIndexes.set(rows, index); }
    return index;
  }
  function retire(lease) {
    if (lease) lease.retired = true;
    if (pending?.lease === lease) pending = null;
    if (active === lease) active = null;
    return false;
  }
  function canonicalRows(rows, dependency = false) {
    if (!Array.isArray(rows)) return null;
    const seen = new Set();
    for (const row of rows) {
      const owner = dependency ? row?.kind : row?.owner;
      if (!owner || typeof row?.id !== 'string' || !row.id || !row.record || !validVersion(row.version)
        || seen.has(key(row))) return null;
      if (dependency && !['document', 'page', 'collection'].includes(owner)) return null;
      if (!dependency && !['document', 'local', 'page', 'style', 'variable'].includes(owner)
        && !isPencilPaintDefinitionConsumer(row, native.pencilToolId)) return null;
      seen.add(key(row));
    }
    return freezeRows(rows);
  }
  function canonicalCatalog(value, sources, dependencies) {
    if (!value) return null;
    const result = {};
    const sourceByKey = new Map(sources.map(row => [key(row), row]));
    const dependencyByKey = new Map(dependencies.map(row => [key(row), row]));
    const members = new Set();
    for (const [name, owner] of [['styles', 'style'], ['variables', 'variable'], ['collections', 'collection']]) {
      const rows = canonicalRows(value[name], name === 'collections');
      if (!rows || rows.some(row => (row.owner ?? row.kind) !== owner)) return null;
      const available = name === 'collections' ? dependencyByKey : sourceByKey;
      if (rows.some(row => !same(row, available.get(key(row))))) return null;
      for (const row of rows) members.add(key(row));
      result[name] = rows;
    }
    // Every catalog-owned descriptor is represented exactly once in membership.
    if (sources.some(row => ['style', 'variable'].includes(row.owner) && !members.has(key(row)))
      || dependencies.some(row => row.kind === 'collection' && !members.has(key(row)))) return null;
    return Object.freeze(result);
  }
  function canonicalSlots(rows, targets, sources) {
    if (!Array.isArray(rows)) return null;
    const seen = new Set();
    for (const row of rows) {
      const source = sources.find(source => key(source) === key(row));
      if (!isPaintDefinitionConsumer(source, native.pencilToolId) || !Number.isSafeInteger(row.index) || row.index < 0
        || !paintDefinitionCollectionAllowed(source, row.collection, native.pencilToolId) || typeof row.exists !== 'boolean'
        || (row.exists ? !row.item || typeof row.item !== 'object' : row.item !== null)
        || !validVersion(row.version) || seen.has(slotKey(row))
        || !sources.some(source => key(source) === key(row))
        || !targets.some(target => key(target) === key(row) && target.usages.some(usage => usage.collection === row.collection && usage.index === row.index))) return null;
      seen.add(slotKey(row));
    }
    if (targets.some(target => target.usages.some(usage => !seen.has(slotKey({ ...target, ...usage }))))) return null;
    return freezeRows(rows);
  }
  function snapshot(base, transfer) {
    const sources = canonicalRows(base?.sources), dependencies = canonicalRows(transfer?.dependencies, true);
    if (!sources || !dependencies || !base.context || !Array.isArray(transfer.targets) || !transfer.targets.length) return null;
    const seen = new Set(), targets = [];
    for (const row of transfer.targets) {
      const source = sources.find(source => key(source) === key(row));
      if (!isPaintDefinitionConsumer(source, native.pencilToolId) || seen.has(key(row))
        || !Array.isArray(row.usages) || !row.usages.length) return null;
      const usages = new Set();
      for (const usage of row.usages) {
        if (!paintDefinitionCollectionAllowed(source, usage?.collection, native.pencilToolId) || !Number.isSafeInteger(usage.index) || usage.index < 0
          || usages.has(JSON.stringify(usage))) return null;
        usages.add(JSON.stringify(usage));
      }
      targets.push(Object.freeze({ owner: row.owner, id: row.id, usages: freezeRows(row.usages) }));seen.add(key(row));
    }
    const slots = canonicalSlots(base.slots, targets, sources), catalog = canonicalCatalog(transfer.catalog, sources, dependencies);
    const primary = transfer.primary;
    if (!slots || !catalog || !primary || !slots.some(row => slotKey(row) === slotKey(primary))) return null;
    return Object.freeze({ ...base, sources, slots, context: Object.freeze({ ...base.context }),
      targets: Object.freeze(targets), primary: Object.freeze({ ...primary }), dependencies, catalog,
      parents: transfer.parents instanceof Map ? new Map([...transfer.parents].map(([id, parent]) => [id, Object.freeze({ ...parent })])) : new Map() });
  }
  const read = (row, context, dependency) => dependency
    ? native.readDependency(row.kind, row.id, context) : native.readSource(row.owner, row.id, context);
  function matchesRows(before, after, phase, context, dependency) {
    const beforeByKey = indexRows(before), afterByKey = indexRows(after);
    const matches = (a, b) => {
      const live = read(a || b, context, dependency);
      const beforeMatches = same(a, live), afterMatches = same(b, live);
      return phase === 'before' ? beforeMatches : phase === 'after' ? afterMatches : beforeMatches || afterMatches;
    };
    for (const [id, a] of beforeByKey) if (!matches(a, afterByKey.get(id))) return false;
    if (before !== after) for (const [id, b] of afterByKey) {
      if (!beforeByKey.has(id) && !matches(undefined, b)) return false;
    }
    return true;
  }
  function matchesCatalog(before, after, phase, context) {
    const live = native.readCatalog(context);
    return ['styles', 'variables', 'collections'].every(name => {
      if (!Array.isArray(live?.[name])) return false;
      const rows = live[name], allowed = new Set([...before[name], ...after[name]].map(row => row.id));
      if (new Set(rows.map(row => row?.id)).size !== rows.length || rows.some(row => !allowed.has(row?.id))) return false;
      const exact = expected => rows.length === expected.length && rows.every((row, index) => row === expected[index].record);
      if (phase === 'before') return exact(before[name]);
      if (phase === 'after') return exact(after[name]);
      // No publication during a silent install. Every existing/new member still
      // has to be one declared identity; before-only absence is permitted.
      const beforeById = new Map(before[name].map(row => [row.id, row.record]));
      const afterById = new Map(after[name].map(row => [row.id, row.record]));
      const liveIds = new Set(rows.map(row => row.id));
      return rows.every(row => beforeById.get(row.id) === row || afterById.get(row.id) === row)
        && before[name].every(row => !afterById.has(row.id) || liveIds.has(row.id));
    });
  }
  function check(lease, before, after = before, phase = 'after') {
    if (disposed || lease.retired || native.contextCurrent(before.context) !== true) return false;
    if (!matchesRows(before.sources, after.sources, phase, before.context, false)
      || !matchesRows(before.dependencies, after.dependencies, phase, before.context, true)
      || !matchesCatalog(before.catalog, after.catalog, phase, before.context)) return false;
    for (const slot of before.slots) {
      const next = after.slots.find(row => slotKey(row) === slotKey(slot));
      const live = native.readSlot(slot, before.context);
      if (phase === 'before' ? !sameSlot(slot, live) : phase === 'after' ? !sameSlot(next, live) : !sameSlot(slot, live) && !sameSlot(next, live)) return false;
    }
    for (const target of before.targets) {
      const live = native.readSource(target.owner, target.id, before.context);
      if (!live || native.canEdit({ ...target, ...live }, after) !== true) return false;
    }
    return native.contextCurrent(before.context) === true
      && matchesRows(before.sources, after.sources, phase, before.context, false)
      && matchesRows(before.dependencies, after.dependencies, phase, before.context, true)
      && matchesCatalog(before.catalog, after.catalog, phase, before.context);
  }
  function safeCheck(lease, before, after, phase) {
    try { return check(lease, before, after, phase); }
    catch (error) { retire(lease);throw error; }
  }
  function current(value) {
    const lease = active;
    if (!lease || value !== lease.snapshot) return false;
    const receipt = lease.rollback || lease.prepared;
    if (receipt && !safeCheck(lease, receipt.before, receipt.after, 'installing')) return retire(lease);
    if (safeCheck(lease, value, value, 'after')) return active === lease && !lease.retired;
    return receipt ? false : retire(lease);
  }
  function makeAfter(before, changes, rollback = false) {
    const after = snapshot({ ...before, sources: changes.sources ?? before.sources, slots: changes.slots ?? before.slots },
      { ...before, dependencies: changes.dependencies ?? before.dependencies, catalog: changes.catalog ?? before.catalog });
    if (!after || after.slots.length !== before.slots.length) return null;
    const beforeSlots = new Set(before.slots.map(slotKey));
    if (after.slots.some(row => !beforeSlots.has(slotKey(row)))) return null;
    // These are immutable captured descriptors, indexed for this preparation
    // only. Every live record/version is still checked by current/receiptCurrent.
    const beforeSources = new Map(before.sources.map(row => [key(row), row]));
    const afterSources = new Map(after.sources.map(row => [key(row), row]));
    const beforeDependencies = new Map(before.dependencies.map(row => [key(row), row]));
    const afterDependencies = new Map(after.dependencies.map(row => [key(row), row]));
    const targets = new Set(before.targets.map(key));
    for (const old of before.sources) {
      const next = afterSources.get(key(old));
      if (['style', 'variable'].includes(old.owner)) { if (!rollback && !next) return null;continue; }
      if (!next || !targets.has(key(old)) && !same(old, next)) return null;
    }
    if (after.sources.some(row => !beforeSources.has(key(row)) && !['style', 'variable'].includes(row.owner))) return null;
    for (const old of before.dependencies) {
      const next = afterDependencies.get(key(old));
      if (old.kind === 'collection') { if (!rollback && !next) return null;continue; }
      if (!next || !same(old, next)) return null;
    }
    if (after.dependencies.some(row => !beforeDependencies.has(key(row)) && row.kind !== 'collection')) return null;
    // Keep original target/usage/primary objects stable across acknowledged edits.
    return Object.freeze({ ...after, targets: before.targets, primary: before.primary });
  }
  function receiptCurrent(token, phase, rollback = false) {
    const lease = active, receipt = rollback ? lease?.rollback : lease?.prepared;
    if (!receipt || receipt.token !== token || !['before', 'installing', 'after'].includes(phase)) return false;
    if (!safeCheck(lease, receipt.before, receipt.after, 'installing')) return retire(lease);
    return safeCheck(lease, receipt.before, receipt.after, phase) && active === lease && !lease.retired;
  }
  function adopt(token, rollback = false) {
    const lease = active, receipt = rollback ? lease?.rollback : lease?.prepared;
    if (!receipt || receipt.token !== token || !receiptCurrent(token, 'after', rollback)) return null;
    lease.snapshot = receipt.after;receipt.adopted = true;
    return receipt.after;
  }
  return Object.freeze({
    capture(paintSnapshot, transfer, { isCurrent } = {}) {
      const revision = ++entranceRevision;pending = null;
      if (disposed || typeof isCurrent !== 'function' || isCurrent() !== true) return null;
      const value = snapshot(paintSnapshot, transfer);
      if (!value) return null;
      const lease = { snapshot: value, retired: false, prepared: null, rollback: null };
      if (!safeCheck(lease, value, value, 'after') || isCurrent() !== true || revision !== entranceRevision) return null;
      const token = `paint-definition-entrance:${++sequence}`;pending = { token, lease };return token;
    },
    consumeEntrance(token) {
      const entry = pending;pending = null;
      if (!entry || entry.token !== token || !safeCheck(entry.lease, entry.lease.snapshot, entry.lease.snapshot, 'after')) return null;
      if (active) retire(active);active = entry.lease;return active.snapshot;
    },
    current,
    prepare(value, changes) {
      if (!current(value)) return null;
      const lease = active, after = makeAfter(value, changes);
      if (!after || !current(value)) return null;
      const token = `paint-definition-prepared:${++sequence}`;
      lease.prepared = { token, before: value, after, adopted: false };lease.rollback = null;
      return token;
    },
    preparedCurrent: (token, phase) => receiptCurrent(token, phase),
    successor: token => adopt(token),
    validateSuccessor(token, value) {
      return active?.prepared?.token === token && active.prepared.adopted && value === active.prepared.after
        && receiptCurrent(token, 'after');
    },
    prepareRollback(token, changes) {
      const lease = active, prepared = lease?.prepared;
      if (!prepared || prepared.token !== token || !receiptCurrent(token, 'installing')) return null;
      const after = makeAfter(prepared.after, changes, true);
      if (!after || after.sources.length !== prepared.before.sources.length || after.dependencies.length !== prepared.before.dependencies.length
        || after.sources.some(row => row.record !== prepared.before.sources.find(old => key(old) === key(row))?.record)
        || after.dependencies.some(row => row.record !== prepared.before.dependencies.find(old => key(old) === key(row))?.record)
        || after.slots.some(row => { const old = prepared.before.slots.find(item => slotKey(item) === slotKey(row));return !old || row.exists !== old.exists || row.item !== old.item; })) return null;
      // Capture only already-declared partial successor states, not a new target.
      const liveRows = (a, b, dependency) => [...new Map([...a, ...b].map(row => [key(row), row])).values()]
        .flatMap(row => { const live = read(row, prepared.before.context, dependency);return live ? [{ ...row, ...live }] : []; });
      const sources = liveRows(prepared.before.sources, prepared.after.sources, false);
      const dependencies = liveRows(prepared.before.dependencies, prepared.after.dependencies, true);
      const catalogRecords = native.readCatalog(prepared.before.context), catalog = {};
      for (const [name, owner] of [['styles', 'style'], ['variables', 'variable'], ['collections', 'collection']]) {
        catalog[name] = catalogRecords[name].map(record => (name === 'collections' ? dependencies : sources)
          .find(row => (row.owner ?? row.kind) === owner && row.id === record.id));
      }
      const before = snapshot({ ...prepared.before, sources, slots: prepared.before.slots.map(row => ({ ...row,
        ...native.readSlot(row, prepared.before.context) })) }, { ...prepared.before, dependencies, catalog });
      if (!before || !receiptCurrent(token, 'installing')) return null;
      // If the native version advanced, rollback cannot rewind it. Local records
      // may retain a version across replacement: exact record identity then owns
      // the transition, and restoring that reference needs no invented epoch.
      for (const row of [...after.sources, ...after.dependencies]) {
        const old = [...prepared.before.sources, ...prepared.before.dependencies].find(value => key(value) === key(row));
        const installed = [...prepared.after.sources, ...prepared.after.dependencies].find(value => key(value) === key(row));
        if (old && installed && installed.version !== old.version && (row.version === old.version
          || typeof row.version === 'number' && typeof installed.version === 'number' && row.version <= installed.version)) return null;
      }
      const rollbackToken = `paint-definition-rollback:${++sequence}`;
      lease.rollback = { token: rollbackToken, before, after, adopted: false };
      return rollbackToken;
    },
    rollbackCurrent: (token, phase) => receiptCurrent(token, phase, true),
    rollbackSuccessor: token => adopt(token, true),
    validateRollback(token, value) {
      return active?.prepared?.token === token && active.rollback?.adopted && active.rollback.after === value
        && receiptCurrent(active.rollback.token, 'after', true);
    },
    release(value) { if (active?.snapshot === value) retire(active); },
    releaseEntrance(token) { if (pending?.token === token) pending = null; },
    dispose() { entranceRevision++;disposed = true;if (active) retire(active);pending = null; },
  });
}
import { isPaintDefinitionConsumer, isPencilPaintDefinitionConsumer, paintDefinitionCollectionAllowed } from './paint-definition-consumer-policy.js';
