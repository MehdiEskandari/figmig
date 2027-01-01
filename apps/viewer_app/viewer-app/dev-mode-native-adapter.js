const LANGUAGES = ['css', 'swiftui', 'uikit', 'compose', 'xml', 'json'];
const UNITS = ['px', 'rem', 'pt', 'dp', 'sp'];
const PLUGINS = ['figma-to-code', 'variables-to-css', 'design-lint', 'anima'];
const GLYPHS = ['mask', 'section', 'slice', 'frame', 'auto-layout-vertical', 'auto-layout-horizontal-center',
  'auto-layout-horizontal', 'auto-layout-grid', 'component-set', 'component', 'variant', 'instance', 'text',
  'text-on-path', 'group', 'ellipse', 'polygon', 'star', 'rectangle', 'line', 'boolean', 'vector', 'image', 'video', 'shape'];
const TEXT_COMMANDS = ['copy-code', 'copy-colors', 'copy-link', 'copy-code-connect', 'copy-plugin-result'];
const INDEX_COMMANDS = ['copy-color', 'copy-property', 'download-asset'];

function string(value) { if (typeof value !== 'string') throw new TypeError('Expected Dev string');return value; }
function boolean(value) { if (typeof value !== 'boolean') throw new TypeError('Expected Dev boolean');return value; }
function number(value) { if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Expected Dev number');return value; }
function index(value) { number(value);if (!Number.isSafeInteger(value) || value < 0) throw new TypeError('Invalid Dev index');return value; }
function choice(value, values) { if (!values.includes(value)) throw new TypeError('Invalid Dev option');return value; }
function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TypeError('Invalid Dev presentation');
  return value;
}
function fields(value, schema) {
  object(value);
  return Object.freeze(Object.fromEntries(Object.entries(schema).map(([key, copy]) => [key, copy(value[key])])));
}
function nullable(value, copy) { return value === null ? null : copy(value); }
function list(value, copy) { if (!Array.isArray(value)) throw new TypeError('Invalid Dev list');return Object.freeze(value.map(copy)); }
function unique(value, key) { if (new Set(value.map(entry => entry[key])).size !== value.length) throw new TypeError('Duplicate Dev key');return value; }
const option = value => fields(value, { value: string, label: string });
const context = value => fields(value, { scopeKey: string, pageId: string, selectionKey: string,
  available: boolean, inspectorVisible: boolean, readyVisible: boolean });
const ui = value => fields(value, { view: v => choice(v, ['list', 'code']), language: v => choice(v, LANGUAGES),
  unit: v => choice(v, UNITS), query: string });

function glyph(value) {
  object(value);
  if (value.kind === 'static') return fields(value, { kind: v => choice(v, ['static']), key: v => choice(v, GLYPHS) });
  return fields(value, { kind: v => choice(v, ['vector']), key: v => choice(v, ['vector']),
    viewBox(v) { const result = list(v, number);if (result.length !== 4) throw new TypeError('Invalid Dev view box');return result; },
    paths: v => list(v, p => fields(p, { d: string, strokeWidth: number })) });
}

/** Whitelist only detached display data. Canonical records, service handles,
 * plugin copy payloads and private command receipts never enter React/Zustand. */
export function copyDevModeSnapshot(value) {
  return fields(value, { version: index, context,
    inspector: v => fields(v, { visible: boolean, tab: x => choice(x, ['inspect', 'plugins']), empty: boolean,
      emptyTitle: string, targetId: string, name: string, type: string, glyph: string,
      view: x => choice(x, ['list', 'code']), language: x => choice(x, LANGUAGES), unit: x => choice(x, UNITS),
      languages: x => unique(list(x, option), 'value'), units: x => unique(list(x, option), 'value'),
      code: string, codeLabel: string,
      properties: x => list(x, group => fields(group, { title: string,
        rows: y => list(y, row => fields(row, { index, property: string, value: string })) })),
      colors: x => unique(list(x, row => fields(row, { index, css: string, source: string })), 'index'),
      assets: x => unique(list(x, row => fields(row, { index, name: string, detail: string, type: string })), 'index'),
      box: x => fields(x, Object.fromEntries(['x', 'y', 'width', 'height', 'top', 'right', 'bottom', 'left', 'border', 'gap'].map(key => [key, string]))),
      handoff: x => fields(x, { tone: y => choice(y, ['unpinned', 'stale', 'pinned']), title: string, detail: string }),
      codeConnect: x => nullable(x, y => fields(y, { componentName: string, source: string, snippet: string })),
      plugins: x => unique(list(x, p => fields(p, { id: y => choice(y, PLUGINS), name: string, description: string, tone: string })), 'id'),
      pluginResult: x => nullable(x, y => fields(y, { title: string, lines: z => list(z, string), canCopy: boolean })),
      canCopyCode: boolean, canCopyLink: boolean, canCopyColors: boolean, canRunPlugin: boolean }),
    ready: v => fields(v, { visible: boolean, empty: x => nullable(x, y => choice(y, ['no-page', 'no-ready'])),
      rows: x => unique(list(x, row => fields(row, { id: string, parentId: y => nullable(y, string), depth: index,
        name: string, iconClass: string, glyph, selected: boolean,
        status: y => nullable(y, z => choice(z, ['ready', 'completed'])), hasChildren: boolean })), 'id') }) });
}

function command(value) {
  object(value);
  if (TEXT_COMMANDS.includes(value.kind)) return fields(value, { kind: v => choice(v, TEXT_COMMANDS) });
  if (INDEX_COMMANDS.includes(value.kind)) return fields(value, { kind: v => choice(v, INDEX_COMMANDS), index });
  if (value.kind === 'run-plugin') return fields(value, { kind: v => choice(v, ['run-plugin']), id: v => choice(v, PLUGINS) });
  if (value.kind === 'ready-select') return fields(value, { kind: v => choice(v, ['ready-select']), id: string, additive: boolean, range: boolean });
  return fields(value, { kind: v => choice(v, ['ready-context-menu']), id: string, x: number, y: number });
}
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Native ports retain exact canonical sources and actual completed receipts.
 * Returning true/void/truthy data from an effect is never an acknowledgement.
 * release() retires a pending provider result without blocking a new scope. */
export function createDevModeNativeAdapter(ports) {
  const leases = new Map();let sequence = 0, writer = null;
  function current(lease) {
    return leases.get(lease.token) === lease && !lease.closed
      && ports.sourceCurrent(lease.source, lease.receipt) === true;
  }
  function release(token) {
    const lease = leases.get(token);if (!lease) return;
    lease.closed = true;leases.delete(token);
    if (writer === lease) writer = null;
    ports.release?.(lease.source);
  }
  return Object.freeze({
    context() { return context(ports.context()); },
    read(preferences) {
      try { const value = ports.presentation(ui(preferences));return value === null ? null : copyDevModeSnapshot(value); }
      catch { return null; }
    },
    capture(input, preferences, expected) {
      try {
        const capturedCommand = command(input), capturedUi = ui(preferences), expectedContext = context(expected);
        const actual = context(ports.context());
        if (!actual.available || !equal(actual, expectedContext)
          || (capturedCommand.kind.startsWith('ready-') ? !actual.readyVisible : !actual.inspectorVisible)) return null;
        const source = ports.captureSource(capturedCommand, capturedUi, expectedContext);
        if (!source || ports.sourceCurrent(source) !== true || !equal(context(ports.context()), expectedContext)) return null;
        const token = Object.freeze({ id: `dev-native-${++sequence}` });
        leases.set(token, { token, source, command: capturedCommand, closed: false, receipt: null });return token;
      } catch { return null; }
    },
    current(token) { const lease = leases.get(token);return !!lease && current(lease); },
    async execute(token, input, operation) {
      const lease = leases.get(token);let captured;
      try { captured = command(input); } catch { return false; }
      if (!lease || writer || !equal(captured, lease.command) || !current(lease)
        || operation?.signal?.aborted || operation?.isCurrent?.() !== true) return false;
      writer = lease;
      const guarded = Object.freeze({ signal: operation.signal,
        // Native sourceCurrent may recognize only its exact held own successor
        // during a synchronous Ready selection; it must reject foreign changes.
        isCurrent: () => writer === lease && !operation.signal.aborted && operation.isCurrent() === true && current(lease) });
      try {
        const receipt = await ports.run(lease.source, lease.command, guarded);
        if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return false;
        lease.receipt = receipt;
        return guarded.isCurrent() && ports.acknowledge(lease.source, lease.command, receipt, guarded) === true;
      } catch { return false; }
      finally { if (writer === lease) writer = null; }
    },
    release,
    dispose() { for (const token of [...leases.keys()]) release(token); },
  });
}
