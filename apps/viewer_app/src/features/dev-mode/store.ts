import { createStore } from 'zustand/vanilla';
import type { LayerGlyph, LayerGlyphKey } from '../layers/types';
import type { DevModeCommand, DevModeContext, DevModeEngine, DevModeSnapshot, DevModeUi, DevNativeToken, DevLanguage, DevUnit } from './types';

export interface DevModeState {
  snapshot: DevModeSnapshot | null;
  ui: DevModeUi;
  pending: boolean;
  install(engine: DevModeEngine): void;
  disconnect(): void;
  publish(snapshot?: DevModeSnapshot | null): void;
  begin(command: DevModeCommand, version: number): string | null;
  cancel(receipt?: string): void;
  run(command: DevModeCommand, version: number, receipt?: string): Promise<boolean>;
  changeUi(patch: Partial<DevModeUi>): boolean;
  beforeTransition(): boolean;
}
interface Lease {
  readonly owner: DevModeEngine; readonly epoch: number; readonly token: DevNativeToken;
  readonly receipt: string; readonly command: DevModeCommand; readonly version: number;
  readonly abort: AbortController; released: boolean; consumed: boolean;
}
const initialUi = (): DevModeUi => Object.freeze({ view: 'code', language: 'css', unit: 'px', query: '' });
const languages = new Set<DevLanguage>(['css', 'swiftui', 'uikit', 'compose', 'xml', 'json']);
const units: Readonly<Record<DevLanguage, readonly DevUnit[]>> = { css: ['px', 'rem'], swiftui: ['pt', 'px'], uikit: ['pt', 'px'], compose: ['dp', 'sp', 'px'], xml: ['dp', 'sp', 'px'], json: ['px'] };
const text = (value: unknown): string => { if (typeof value !== 'string') throw new TypeError('Invalid Dev text');return value; };
const flag = (value: unknown): boolean => { if (typeof value !== 'boolean') throw new TypeError('Invalid Dev flag');return value; };
const number = (value: unknown): number => { if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Invalid Dev number');return value; };
const index = (value: unknown): number => { const result = number(value);if (!Number.isSafeInteger(result) || result < 0) throw new TypeError('Invalid Dev index');return result; };
function context(value: DevModeContext): DevModeContext {
  return Object.freeze({ scopeKey: text(value.scopeKey), pageId: text(value.pageId), selectionKey: text(value.selectionKey),
    available: flag(value.available), inspectorVisible: flag(value.inspectorVisible), readyVisible: flag(value.readyVisible) });
}
function glyph(value: LayerGlyph): LayerGlyph {
  if (value.kind === 'static') return Object.freeze({ kind: 'static', key: text(value.key) as LayerGlyphKey });
  if (value.kind !== 'vector' || value.viewBox.length !== 4) throw new TypeError('Invalid Dev glyph');
  return Object.freeze({ kind: 'vector', key: 'vector', viewBox: Object.freeze(value.viewBox.map(number)) as readonly [number, number, number, number],
    paths: Object.freeze(value.paths.map(path => Object.freeze({ d: text(path.d), strokeWidth: number(path.strokeWidth) }))) });
}
/** Copy the declared display fields only. Native records, callback functions and
 * private export/clipboard/plugin receipts never enter Zustand. */
export function copyDevModePresentation(value: DevModeSnapshot): DevModeSnapshot {
  const source = value.inspector, box = source.box, handoff = source.handoff, ready = value.ready;
  if (!languages.has(source.language) || !['list', 'code'].includes(source.view) || !['inspect', 'plugins'].includes(source.tab)
    || !units[source.language].includes(source.unit) || !['unpinned', 'stale', 'pinned'].includes(handoff.tone)
    || ready.empty !== null && !['no-page', 'no-ready'].includes(ready.empty)) throw new TypeError('Invalid Dev presentation');
  const ids = new Set<string>();
  return Object.freeze({ version: index(value.version), context: context(value.context), inspector: Object.freeze({
    visible: flag(source.visible), tab: source.tab, empty: flag(source.empty), emptyTitle: text(source.emptyTitle),
    targetId: text(source.targetId), name: text(source.name), type: text(source.type), glyph: text(source.glyph),
    view: source.view, language: source.language, unit: source.unit,
    languages: Object.freeze(source.languages.map(option => Object.freeze({ value: text(option.value), label: text(option.label) }))),
    units: Object.freeze(source.units.map(option => Object.freeze({ value: text(option.value), label: text(option.label) }))),
    code: text(source.code), codeLabel: text(source.codeLabel),
    properties: Object.freeze(source.properties.map(group => Object.freeze({ title: text(group.title), rows: Object.freeze(group.rows.map(row => Object.freeze({ index: index(row.index), property: text(row.property), value: text(row.value) }))) }))),
    colors: Object.freeze(source.colors.map(color => Object.freeze({ index: index(color.index), css: text(color.css), source: text(color.source) }))),
    assets: Object.freeze(source.assets.map(asset => Object.freeze({ index: index(asset.index), name: text(asset.name), detail: text(asset.detail), type: text(asset.type) }))),
    box: Object.freeze({ x: text(box.x), y: text(box.y), width: text(box.width), height: text(box.height),
      top: text(box.top), right: text(box.right), bottom: text(box.bottom), left: text(box.left), border: text(box.border), gap: text(box.gap) }),
    handoff: Object.freeze({ tone: handoff.tone, title: text(handoff.title), detail: text(handoff.detail) }),
    codeConnect: source.codeConnect ? Object.freeze({ componentName: text(source.codeConnect.componentName), source: text(source.codeConnect.source), snippet: text(source.codeConnect.snippet) }) : null,
    plugins: Object.freeze(source.plugins.map(plugin => {
      if (!['figma-to-code', 'variables-to-css', 'design-lint', 'anima'].includes(plugin.id)) throw new TypeError('Invalid Dev plugin');
      return Object.freeze({ id: plugin.id, name: text(plugin.name), description: text(plugin.description), tone: text(plugin.tone) });
    })),
    pluginResult: source.pluginResult ? Object.freeze({ title: text(source.pluginResult.title), lines: Object.freeze(source.pluginResult.lines.map(text)), canCopy: flag(source.pluginResult.canCopy) }) : null,
    canCopyCode: flag(source.canCopyCode), canCopyLink: flag(source.canCopyLink), canCopyColors: flag(source.canCopyColors), canRunPlugin: flag(source.canRunPlugin),
  }), ready: Object.freeze({ visible: flag(ready.visible), empty: ready.empty, rows: Object.freeze(ready.rows.map(row => {
    const id = text(row.id), parentId = row.parentId === null ? null : text(row.parentId), depth = index(row.depth);
    if (!id || ids.has(id) || depth === 0 && parentId !== null || depth > 0 && (!parentId || !ids.has(parentId))
      || row.status !== null && !['ready', 'completed'].includes(row.status)) throw new TypeError('Invalid Dev Ready tree');
    ids.add(id);
    return Object.freeze({ id, parentId, depth, name: text(row.name), iconClass: text(row.iconClass), glyph: glyph(row.glyph),
      selected: flag(row.selected), status: row.status, hasChildren: flag(row.hasChildren) });
  })) }) });
}
function captureCommand(command: DevModeCommand, snapshot: DevModeSnapshot): DevModeCommand | null {
  if (!command || !snapshot.context.available) return null;
  const inspector = snapshot.inspector;
  if (command.kind === 'ready-select' || command.kind === 'ready-context-menu') {
    if (!snapshot.context.readyVisible || !snapshot.ready.visible || !snapshot.ready.rows.some(row => row.id === command.id)) return null;
    if (command.kind === 'ready-select') return typeof command.additive === 'boolean' && typeof command.range === 'boolean'
      ? Object.freeze({ kind: command.kind, id: command.id, additive: command.additive, range: command.range }) : null;
    return Number.isFinite(command.x) && Number.isFinite(command.y) ? Object.freeze({ kind: command.kind, id: command.id, x: command.x, y: command.y }) : null;
  }
  if (!snapshot.context.inspectorVisible || !inspector.visible || inspector.empty) return null;
  switch (command.kind) {
    case 'copy-code': return inspector.canCopyCode ? Object.freeze({ kind: command.kind }) : null;
    case 'copy-colors': return inspector.canCopyColors ? Object.freeze({ kind: command.kind }) : null;
    case 'copy-link': return inspector.canCopyLink ? Object.freeze({ kind: command.kind }) : null;
    case 'copy-code-connect': return inspector.codeConnect?.snippet ? Object.freeze({ kind: command.kind }) : null;
    case 'copy-plugin-result': return inspector.pluginResult?.canCopy ? Object.freeze({ kind: command.kind }) : null;
    case 'run-plugin': return inspector.canRunPlugin && inspector.plugins.some(plugin => plugin.id === command.id) ? Object.freeze({ kind: command.kind, id: command.id }) : null;
    case 'copy-color': case 'copy-property': case 'download-asset': {
      if (!Number.isSafeInteger(command.index) || command.index < 0) return null;
      const allowed = command.kind === 'copy-color' ? inspector.colors.some(row => row.index === command.index)
        : command.kind === 'download-asset' ? inspector.assets.some(row => row.index === command.index)
          : inspector.properties.some(group => group.rows.some(row => row.index === command.index));
      return allowed ? Object.freeze({ kind: command.kind, index: command.index }) : null;
    }
    default: return null;
  }
}

/** One presentation/preferences owner for both retained Dev slots. Executing
 * operation guards describe private UI lifetime only; native owns source and
 * accepted selection/export/version successors, including publication reentry. */
export function createDevModeStore(report: (error: unknown) => void = error => console.warn('Dev command failed', error)) {
  let engine: DevModeEngine | null = null, held: Lease | null = null, executing: Lease | null = null;
  let epoch = 0, sequence = 0, receiptSequence = 0, scopeKey = '', serialized = '', reading = false, capturing = false;
  let queued = false, queuedValue: DevModeSnapshot | null | undefined;
  const error = (value: unknown) => { try { report(value); } catch { /* Reporting cannot keep a lease alive. */ } };
  const own = (lease: Lease) => engine === lease.owner && epoch === lease.epoch && !lease.released && !lease.abort.signal.aborted;
  function release(lease: Lease) {
    if (lease.released) return;lease.released = true;lease.abort.abort();
    try { lease.owner.release(lease.token); } catch (value) { error(value); }
  }
  function retire() {
    epoch++;const previous = new Set([held, executing]);held = null;executing = null;
    for (const lease of previous) if (lease) release(lease);
    if (store.getState().pending) store.setState({ pending: false });
  }
  function drain() {
    if (!queued || reading || executing) return;
    const value = queuedValue;queued = false;queuedValue = undefined;store.getState().publish(value);
  }
  function apply(value: DevModeSnapshot | null) {
    if (!value) { if (held) { release(held);held = null; }serialized = '';if (store.getState().snapshot) store.setState({ snapshot: null });return; }
    const snapshot = copyDevModePresentation(value);
    if (scopeKey !== snapshot.context.scopeKey) {
      retire();scopeKey = snapshot.context.scopeKey;serialized = '';store.setState({ ui: initialUi() });
      // The first display must be generated with this scope's reset preferences.
      queued = true;queuedValue = undefined;return;
    }
    const key = JSON.stringify(snapshot) + JSON.stringify(store.getState().ui);
    if (key === serialized) return;
    if (held) { release(held);held = null; }
    serialized = key;store.setState({ snapshot: Object.freeze({ ...snapshot, version: ++sequence }) });
  }
  const store = createStore<DevModeState>((set, get) => ({
    snapshot: null, ui: initialUi(), pending: false,
    install(next) { retire();engine = next;scopeKey = '';serialized = '';queued = false;queuedValue = undefined;set({ snapshot: null, ui: initialUi() });get().publish(); },
    disconnect() { retire();engine = null;scopeKey = '';serialized = '';queued = false;queuedValue = undefined;set({ snapshot: null, ui: initialUi() }); },
    publish(value) {
      if (!engine) return;
      if (executing) {
        const lease = executing;
        try {
          // Only a dynamic publication rechecks the held native opening. The
          // native owner recognizes its exact own Ready-selection successor;
          // a foreign Page/selection/route drops stale display immediately.
          if (lease.owner.current(lease.token) !== true || !own(lease)) {
            if (executing === lease) retire();
          }
        } catch (failure) { error(failure);if (executing === lease) retire(); }
        if (!engine) return;
      }
      // A same-scope ready-select publication is queued. An explicit actor or
      // document scope replacement must abort even an outstanding async copy.
      if (executing && !value) {
        try {
          const next = context(engine.context());
          if (next.scopeKey !== scopeKey) { retire();scopeKey = next.scopeKey;serialized = '';set({ snapshot: null, ui: initialUi() }); }
        } catch (failure) { error(failure);retire();set({ snapshot: null }); }
      }
      if (value && value.context.scopeKey !== scopeKey) {
        retire();scopeKey = value.context.scopeKey;serialized = '';set({ snapshot: null, ui: initialUi() });
        value = undefined;
      }
      if (reading || executing) { queued = true;queuedValue = value;return; }
      reading = true;const owner = engine, stamp = epoch;
      try {
        const before = context(owner.context());
        if (before.scopeKey !== scopeKey) { retire();scopeKey = before.scopeKey;serialized = '';set({ snapshot: null, ui: initialUi() }); }
        const readStamp = epoch, result = value === undefined ? owner.read(get().ui) : value;
        if (owner !== engine || readStamp !== epoch) return;
        const after = context(owner.context());
        if (JSON.stringify(before) !== JSON.stringify(after) || result && JSON.stringify(context(result.context)) !== JSON.stringify(after)) {
          retire();set({ snapshot: null });queued = true;queuedValue = undefined;return;
        }
        apply(result);
      } catch (value) { error(value);if (owner === engine && (stamp === epoch || !executing)) { retire();serialized = '';set({ snapshot: null }); } }
      finally { reading = false;drain(); }
    },
    begin(command, version) {
      if (reading || capturing || executing || !engine || get().snapshot?.version !== version) return null;
      const snapshot = get().snapshot!, captured = captureCommand(command, snapshot);if (!captured) return null;
      if (held) { release(held);held = null; }
      const owner = engine, stamp = epoch;let token: DevNativeToken | null = null, lease: Lease | null = null, tokenReleased = false;
      const releaseCaptured = () => { if (!token || tokenReleased) return;tokenReleased = true;try { owner.release(token); } catch (failure) { error(failure); } };
      capturing = true;
      try {
        const expected = context(owner.context());
        if (JSON.stringify(expected) !== JSON.stringify(snapshot.context)) return null;
        token = owner.capture(captured, get().ui, snapshot.context);
        if (!token || typeof token !== 'object' || typeof token.id !== 'string' || !token.id) { releaseCaptured();return null; }
        if (owner !== engine || stamp !== epoch || get().snapshot?.version !== version) { releaseCaptured();return null; }
        lease = { owner, epoch: stamp, token, command: captured, version, receipt: `dev-ui-${++receiptSequence}`, abort: new AbortController(), consumed: false, released: false };
        held = lease;
        if (owner.current(token) !== true || !own(lease) || held !== lease) { held = null;release(lease);return null; }
        return lease.receipt;
      } catch (value) { error(value);if (lease) { if (held === lease) held = null;release(lease); } else releaseCaptured();return null; }
      finally { capturing = false; }
    },
    cancel(receipt) {
      if (receipt !== undefined && held?.receipt !== receipt && executing?.receipt !== receipt) return;
      // Native idle preparation may announce old-scope cancellation without a
      // displayed lease; it must not defeat a genuine current capture.
      if (!held && !executing) return;
      retire();
    },
    async run(command, version, receipt) {
      if (reading || capturing || executing) return false;
      const received = receipt === undefined ? get().begin(command, version) : receipt;
      const lease = held, snapshot = get().snapshot;
      if (!received || !lease || lease.receipt !== received || lease.consumed || lease.version !== version
        || !snapshot || snapshot.version !== version || !own(lease)) return false;
      const captured = captureCommand(command, snapshot);
      if (!captured || JSON.stringify(captured) !== JSON.stringify(lease.command)) { held = null;release(lease);return false; }
      try { if (lease.owner.current(lease.token) !== true || !own(lease) || held !== lease) { held = null;release(lease);return false; } }
      catch (value) { error(value);held = null;release(lease);return false; }
      // Consume the pointer/keyboard terminal before native dispatch and before
      // any synchronous selection publication can revisit this action.
      lease.consumed = true;held = null;executing = lease;set({ pending: true });
      const operation = Object.freeze({ signal: lease.abort.signal, isCurrent: () => executing === lease && own(lease) });
      try {
        const result = await lease.owner.execute(lease.token, lease.command, operation);
        return result === true && operation.isCurrent();
      } catch (value) { if (operation.isCurrent()) error(value);return false; }
      finally {
        const current = executing === lease;
        if (current) { executing = null;set({ pending: false }); }
        release(lease);
        if (current && engine === lease.owner && epoch === lease.epoch) { queued = false;queuedValue = undefined;get().publish(); }
        else drain();
      }
    },
    changeUi(patch) {
      if (!engine || !get().snapshot?.context.available || !patch || typeof patch !== 'object') return false;
      const previous = get().ui;
      if (patch.view !== undefined && !['list', 'code'].includes(patch.view)
        || patch.language !== undefined && !languages.has(patch.language)
        || patch.query !== undefined && typeof patch.query !== 'string') return false;
      const language = patch.language ?? previous.language;
      const unit = patch.unit ?? (language !== previous.language ? units[language][0]! : previous.unit);
      if (!units[language].includes(unit)) return false;
      const ui: DevModeUi = Object.freeze({ view: patch.view ?? previous.view, language, unit, query: patch.query ?? previous.query });
      if (JSON.stringify(ui) === JSON.stringify(previous)) return true;
      retire();serialized = '';set({ ui });get().publish();return true;
    },
    beforeTransition() { get().cancel();return true; },
  }));
  return store;
}
export const devModeStore = createDevModeStore();
