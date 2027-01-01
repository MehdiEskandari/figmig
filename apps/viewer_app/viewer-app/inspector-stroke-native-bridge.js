import { createInspectorStrokeNativeCommands } from './inspector-stroke-native-commands.js';
import { createInspectorStrokeLocalRecord } from './inspector-stroke-local-record.js';
import { createInspectorStrokeRecordPlan } from './inspector-stroke-record-plan.js';
import { createInspectorStrokePresentation } from './inspector-stroke-presentation.js';
import { createInspectorStrokeReactAdapter } from './inspector-stroke-react-adapter.js';
import { createInspectorStrokePenAdapter } from './inspector-stroke-pen-adapter.js';
import { createInspectorPaintDependencies } from './inspector-paint-dependencies.js';
import { createInspectorRecordHistory } from './inspector-record-history.js';

const key = value => `${value.owner}:${value.id ?? value.sourceId}`;
const nodeOwner = value => ['document', 'local'].includes(value.owner);

/** The mounted native Stroke boundary. Native ports own hierarchy, parsing,
 * geometry, history, publication and persistence. Resource captures retain the
 * selected subset separately from the full geometry closure; no ancestor or
 * unselected sibling is treated as a selected paint consumer. */
export function createInspectorStrokeNativeBridge(native) {
  const local = createInspectorStrokeLocalRecord(native.local);
  const projectTarget = (owner, record) => owner === 'local' ? local.read(record) : record;
  const commands = createInspectorStrokeNativeCommands(native.commands);
  const currentContext = expected => {
    const actual = native.getContext();
    return actual.available && Object.keys(expected).every(name => actual[name] === expected[name]);
  };
  function resources(selection, targets = selection.entries.map(entry => ({ owner: entry.owner, id: entry.sourceId }))) {
    const context = native.getContext();if (!context.available) return null;
    const descriptors = new Map(targets.map(target => [key(target), { owner: target.owner, id: target.id }]));
    const sources = [...descriptors.values()].map(target => native.readSource(target.owner, target.id, context));
    if (sources.some(source => !source)) return null;
    const selected = selection.entries.map(entry => ({ owner: entry.owner, id: entry.sourceId }));
    const request = { collection: 'strokes', index: 0 };
    const slots = selected.map(target => {
      const source = sources.find(value => key(value) === key(target));
      return source && { ...target, ...request, ...native.readSlot(source, { ...target, ...request }, context) };
    });
    if (slots.some(slot => !slot)) return null;
    const dependencies = createInspectorPaintDependencies({ ...native, projectLocal: local.read, readPage: native.readPageRecord,
      capturePrimary: () => ({ owner: selection.primary.owner, id: selection.primary.sourceId }) });
    const extra = dependencies.dependencies({ request, targets: selected, sources, slots }, context);
    if (!extra) return null;
    for (const target of extra.sources) descriptors.set(key(target), { owner: target.owner, id: target.id });
    const auxiliary = [...descriptors.values()].filter(target => !nodeOwner(target))
      .map(target => native.readSource(target.owner, target.id, context));
    const guard = () => currentContext(context) && extra.guard() && auxiliary.every(source => {
      const live = native.readSource(source.owner, source.id, context);
      return live?.record === source.record && live.version === source.version;
    });
    if (!guard()) return null;
    return {
      descriptors: [...descriptors.values()], isCurrent: guard,
      project() {
        if (!guard()) return null;
        const actualSources = [...descriptors.values()].map(target => native.readSource(target.owner, target.id, context));
        if (actualSources.some(source => !source)) return null;
        const actualSlots = selected.map(target => {
          const source = actualSources.find(value => key(value) === key(target));
          return { ...target, ...request, ...native.readSlot(source, { ...target, ...request }, context) };
        });
        return dependencies.projectInput({ context, request, sources: actualSources, slots: actualSlots }, request,
          { isCurrent: guard, sectionOnly: true });
      },
    };
  }
  const records = createInspectorStrokeRecordPlan({ ...native.records, readTarget: native.readTarget,
    projectTarget, localRecords: local, dependencyLease: selection => resources(selection) });
  const history = createInspectorRecordHistory(native.history);
  const ports = {
    ...native, records, commands, history, projectTarget,
    parse: (field, value, kind, descriptor) => field.startsWith('stroke') ? native.parse(field, value, kind, descriptor)
      : { valid: !!commands.field(field, String(value)), value: String(value) },
    canEdit: captured => native.getContext().editable && captured.selection.entries.every(entry =>
      !entry.locked && !entry.layerVirtual && !native.readTarget(entry.owner, entry.sourceId)?.record?.locked),
    captureSection(context) {
      const selection = native.readSelection();if (!selection?.primary || !currentContext(context)) return null;
      const mutation = commands.numeric('strokeWeight', 0, { nodes: selection.entries.map(entry => projectTarget(entry.owner, entry.record)) });
      const captured = records.capture(selection, mutation, { isCurrent: () => currentContext(context), inspectOnly: true });
      if (!captured) return null;
      const resource = resources(selection, captured.targets);if (!resource) return null;
      const targets = resource.descriptors.filter(nodeOwner).map(target => ({ ...target, ...native.readTarget(target.owner, target.id) }));
      return { selection, targets, dependency: resource, resource };
    },
    project(selection, ui, section) {
      const prepared = section.resource.project();if (!prepared) return null;
      const input = native.presentationInput(prepared, selection);
      return createInspectorStrokePresentation(native.presentation(prepared.resources)).read({ ...input,
        active: true, editable: native.getContext().editable && !selection.entries.some(entry => entry.locked || entry.layerVirtual) }, ui);
    },
    beginPreview(captured, metadata) {
      const sources = captured.targets.map(target => ({ ...target }));
      return native.preview.beginPreview({ context: native.getContext(), sources,
        slots: sources.map(({ owner, id }) => ({ owner, id, collection: 'strokes', index: 0 })) },
      { ...metadata, collection: 'strokes', index: 0, batchPresentation: true });
    },
    present: (_captured, plan, metadata) => native.preview.present(plan, metadata),
    finish: (_captured, metadata) => native.preview.finishPreview(metadata),
    persist: (_captured, metadata) => native.preview.persist(metadata),
    release: (_captured, metadata) => native.preview.releasePreview(metadata),
  };
  const ordinary = createInspectorStrokeReactAdapter(ports), pen = createInspectorStrokePenAdapter(ports);
  let active = null;
  const update = (method, args, fallback) => {
    const result = active?.[method](...args) ?? fallback;
    // A geometry write replaces the complete source record. Republish the row
    // lease after ACK so the next swatch/hex gesture uses its successor directly.
    // The typed geometry store fences this synchronous publication while busy.
    native.publishUi?.();return result;
  };
  return Object.freeze({
    records, commands, projectTarget,
    engine: Object.freeze({
      capture() { active = native.activePen() ? pen : ordinary;return active.capture(); },
      isCurrent: token => active?.isCurrent(token) === true,
      read: (...args) => active?.read(...args) ?? null,
      begin: (...args) => update('begin', args, null),
      preview: (...args) => update('preview', args, { accepted: false, valid: false }),
      step: (...args) => update('step', args, { accepted: false, valid: false }),
      finish: (...args) => update('finish', args, { status: 'rejected', accepted: false }),
      execute: (...args) => update('execute', args, false) === true,
      release: token => active?.release(token), interaction: () => active?.interaction() ?? null,
      dispose() { ordinary.dispose();pen.dispose();active = null; },
    }),
  });
}
