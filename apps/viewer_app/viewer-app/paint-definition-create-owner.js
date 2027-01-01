import { createPaintDefinitionCreateCapture } from './paint-definition-create-capture.js';
import { createPaintDefinitionCreatePlan } from './paint-definition-create-plan.js';
import { createPaintDefinitionCreateLifecycle } from './paint-definition-create-lifecycle.js';
import { createPaintDefinitionCustomEngine } from './paint-definition-custom-engine.js';
import { createPaintEditorNestedPresentation } from './paint-editor-nested-presentation.js';
import { createPaintEditorPresentation } from './paint-editor-presentation.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver } from '../data/variable-resolver.js';
import { createCapturedPaintVariableModes } from './captured-paint-variable-modes.js';
import { createPaintDefinitionCustomResources } from './paint-definition-custom-resources.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { isPencilPaintDefinitionConsumer, pencilPaintCollection } from './paint-definition-consumer-policy.js';
import { createLayoutGuideColorPolicy } from './layout-guide-color-policy.js';

const key = row => JSON.stringify([row.owner, row.id]);
const fields = { red: 'r', green: 'g', blue: 'b', hue: 'h', saturation: 's', brightness: 'b', lightness: 'l' };

/** Native composition for independent definition creation. No current selection
 * is read here. Original sources, concrete slots, owner-qualified parents and
 * catalogs transfer once from Paint; own structural edits adopt exact successors.
 * React sees only the limited definition/custom engine namespace below.
 * Canonical records, resolved modes and draft paints never enter UI state.
 */
export function createPaintDefinitionCreateOwner(native) {
  const capture = createPaintDefinitionCreateCapture({ ...native,
    readSlot: (slot, context) => native.readSlot(native.readSource(slot.owner, slot.id, context), slot, context),
    canEdit: (source, snapshot) => native.canEdit(source, { kind: 'create-definition' }, snapshot.context),
  });
  const cached = new WeakMap();
  function resources(snapshot) {
    if (!capture.current(snapshot)) return null;
    if (cached.has(snapshot)) return cached.get(snapshot);
    const sources = new Map(snapshot.sources.map(source => [key(source), source.record]));
    const documentById = new Map(), localById = new Map(), pageById = new Map();
    for (const source of snapshot.sources) {
      ({ document: documentById, local: localById, page: pageById })[source.owner]?.set(source.id, source.record);
    }
    for (const source of snapshot.dependencies) {
      if (source.kind === 'document') { documentById.set(source.id, source.record);sources.set(key({ owner: 'document', id: source.id }), source.record); }
      if (source.kind === 'page') pageById.set(source.id, source.record);
    }
    const variableRecords = snapshot.catalog.variables.map(row => row.record);
    const collectionRecords = snapshot.catalog.collections.map(row => row.record);
    const styleRecords = snapshot.catalog.styles.map(row => row.record);
    const variableById = createVariableIdentityMap(variableRecords);
    const variableCollectionById = createVariableCollectionIdentityMap(collectionRecords);
    const variableResolver = createVariableResolver({ variableCollections: collectionRecords, variables: variableRecords });
    const projected = new Map(), modeByNode = new WeakMap();
    const resolveModes = createCapturedPaintVariableModes({ sources, parents: snapshot.parents, pageById });
    function project(source) {
      if (!source || !capture.current(snapshot)) return null;
      if (projected.has(key(source))) return projected.get(key(source));
      const raw = sources.get(key(source));if (!raw) return null;
      const tool = isPencilPaintDefinitionConsumer({ ...source, record: raw }, native.pencilToolId);
      const node = tool ? { id: source.id, pageId: snapshot.context.pageId, type: 'VECTOR', __pencilToolPanel: true,
        strokes: raw, [pencilPaintCollection]: raw } : source.owner === 'local' ? { ...native.projectLocal(raw),
        ...(raw.variableModeBySet ? { variableModeBySet: raw.variableModeBySet } : {}) } : raw;
      const modes = tool ? resolveActiveVariableModes(node, { nodeById: new Map(), pageById }) : resolveModes(source, node);
      if (!modes) return null;
      const display = { ...node };
      for (const collection of ['fills', 'strokes', ...(tool ? [pencilPaintCollection] : [])]) if (Array.isArray(node[collection])) display[collection] = node[collection].map(paint => {
        const id = paintColorVariableId(paint), color = id && variableResolver.resolveColor(id, modes);
        return color ? { ...paint, color } : paint;
      });
      if (snapshot.primary.collection === 'layoutGrids' && Array.isArray(node.layoutGrids)) {
        const guides = createLayoutGuideColorPolicy(native);
        display.layoutGrids = node.layoutGrids.map(guide => {
          const id = paintColorVariableId(guide), color = id && variableResolver.resolveColor(id, modes);
          return color ? guides.project(guide, color) : guide;
        });
      }
      const value = { node, display, modes };modeByNode.set(node, modes);modeByNode.set(display, modes);
      projected.set(key(source), value);return value;
    }
    const primary = project(snapshot.primary);
    if (!primary || !capture.current(snapshot)) return null;
    const value = { project, modeByNode, variableById, variableCollectionById, variableResolver,
      documentById, localById, pageById, variableRecords, collectionRecords,
      localStyleRecords: styleRecords.filter(row => row.catalogOnly !== true),
      providerFillStyles: styleRecords.filter(row => row.catalogOnly === true),
      providerFillStyleById: new Map(styleRecords.filter(row => row.catalogOnly === true).map(row => [row.id, row])),
      contrastNode: primary.display, activeModes: primary.modes };
    cached.set(snapshot, value);return value;
  }
  const policy = { ...native,
    projectSource: (source, snapshot) => resources(snapshot)?.project(source)?.node || null,
    canEdit: (source, snapshot) => native.canEdit(source, { kind: 'create-definition' }, snapshot.context),
    variableState: snapshot => ({ collections: snapshot.catalog.collections.map(row => row.record),
      variables: snapshot.catalog.variables.map(row => row.record) }),
    activeModes: (node, snapshot) => resources(snapshot)?.modeByNode.get(node) || null,
  };
  const draftResources = createPaintDefinitionCustomResources(native);
  const basePlan = createPaintDefinitionCreatePlan(policy);
  const plan = { ...basePlan,
    create(snapshot, draft, options) {
      const result = basePlan.create(snapshot, draft, options);
      if (!result) return null;
      const resources = draftResources.planResources(draft, result);
      return resources ? { ...result, resources } : result;
    },
  };
  const transaction = native.createTransaction(capture);
  function input(snapshot, draft) {
    const value = resources(snapshot), node = value?.project(snapshot.primary)?.display;
    return value && node ? { resources: value, input: { active: true, current: true,
      editable: snapshot.context.editable, node, draft, librariesGrid: draft.aliasGrid === true } } : null;
  }
  function projectCustom(value, ui, options = {}) {
    const prepared = input(value.snapshot, value.draft);if (!prepared) return null;
    let paint = value.paint;
    const nested = Number.isSafeInteger(options.gradientStopIndex) && options.gradientStopIndex >= 0;
    if (nested) {
      if (!String(paint?.type).startsWith('GRADIENT')) return null;
      const stop = native.gradientStopsForPaint(paint)[options.gradientStopIndex];if (!stop) return null;
      const parts = native.rgbaParts(stop.color);
      paint = { ...native.defaultPaintForType('SOLID'), color: native.rgbaFromParts({ ...parts, a: 1 }), opacity: parts.a ?? 1 };
    }
    const presentation = native.presentation(prepared.resources);
    const imageMap = draftResources.mappings(value.draft);
    const mediaUrl = kind => native.resolveCustomMediaUrl
      ? paint => native.resolveCustomMediaUrl(paint, { kind, imageMap })
      : kind === 'preview' ? presentation.assetPreviewUrlForPaint : presentation.videoPreviewUrlForPaint;
    return createPaintEditorPresentation({ ...presentation,
      assetPreviewUrlForPaint: mediaUrl('preview'), videoPreviewUrlForPaint: mediaUrl('video'),
    }).read({
      active: true, editable: value.snapshot.context.editable, node: { ...prepared.input.node, styleVariableDraft: [paint] },
      editor: { collection: 'styleVariableDraft', index: 0 }, itemOverride: paint, activePickerTabOverride: 'custom',
      ...(nested ? { dataCollection: 'styleVariableDraft', dataIndex: 0, gradientStopIndex: options.gradientStopIndex } : {}),
      variantOverride: { name: nested ? 'gradientStop' : 'styleVariableDraft', showLibrariesTab: !nested, showCreateStyleAction: false,
        showPaintTypeControls: false, showBlendControls: false, showContrastControls: false,
        allowColorModelMenu: true, allowNonSolidPaintTypes: false, customHeight: 496 },
    }, ui);
  }
  function nested(snapshot, draft) {
    const prepared = input(snapshot, draft);if (!prepared) return null;
    const { resources: value } = prepared;
    const imageMap = draftResources.mappings(draft);
    const imageUrlForPaint = native.resolveCustomMediaUrl
      ? paint => native.resolveCustomMediaUrl(paint, { kind: 'preview', imageMap })
      : native.assetPreviewUrlForPaint;
    const projector = createPaintEditorNestedPresentation({ ...native,
      // The native stack preview helper must see the same private signed URL
      // overlay as Custom, including after Custom closes before final Create.
      selectionColorStackPreview: paints => native.colorStylePreviewBackground(paints, {
        imageUrlForPaint,
        backgroundForPaint: paint => String(paint?.type || 'SOLID').toUpperCase() === 'SOLID'
          ? native.paintCssColorWithOpacity(paint, 'transparent')
          : native.paintPreviewBackground(paint, native.paintDisplayColor(paint, 'transparent')),
      }) || 'transparent',
      variableById: value.variableById, variableResolver: value.variableResolver,
      activeVariableModesForNode: node => value.modeByNode.get(node) || value.activeModes,
      collectionRows: () => native.collectionRows(value.collectionRecords, value.variableRecords)
        .filter(row => native.collectionWritable(row) && !row.isSoftDeleted && !row.catalogOnly && !row.readOnly && row.modes?.length),
      readDraftPicker(_node, currentDraft) {
        const paint = currentDraft.tab === 'style' ? currentDraft.stylePaints[currentDraft.stylePaintIndex] : currentDraft.draftPaint;
        return paint && projectCustom({ snapshot, draft: currentDraft, paint }, { tab: 'custom', model: 'hex' });
      },
    });
    return { projector, input: prepared.input };
  }
  const lifecycle = createPaintDefinitionCreateLifecycle({ ...policy,
    consumeEntrance: capture.consumeEntrance, current: capture.current, release: capture.release,
    // Seed the visual draft from captured mode-resolved colors while the pure
    // consumer planner above retains raw authored fields outside its footprint.
    projectSource: (source, snapshot) => resources(snapshot)?.project(source)?.display || null,
    plan, transaction, publish: native.publishUi,
    project(snapshot, draft) { const value = nested(snapshot, draft);return value?.projector.readCreate(value.input) || null; },
    projectAlias(snapshot, draft) { const value = nested(snapshot, draft);return value?.projector.readAlias(value.input) || null; },
    resolveAlias(snapshot, id) {
      const value = resources(snapshot), variable = value?.variableById.get(id);
      const color = variable && value.variableResolver.resolveColor(variable.id, value.activeModes);
      return color ? { id: variable.id, color } : null;
    },
  });
  const values = createPaintEditorValues(native);
  const custom = createPaintDefinitionCustomEngine({ lifecycle, auxiliary: native, values,
    readUi: native.readCustomUi, project: projectCustom, report: native.report,
    command: draftResources.command,
    acceptRequest(value, request, result, install) {
      return request.kind === 'media-file' ? draftResources.accept(value, result, install) : install();
    },
    allowed(view, intent) {
      if (!view.editable) return false;
      if (intent.control === 'field' && intent.field === 'scale') return view.media?.tileScale.visible === true && view.media.tileScale.enabled;
      if (intent.control === 'media-adjustment') return view.media?.adjustments.some(field => field.key === intent.field && field.enabled) === true;
      if (intent.control === 'pattern-field') return view.pattern?.fields.some(field => field.key === intent.field && field.enabled) === true;
      if (intent.control === 'field') return view.color.visible
        && view.color.model.fields.some(field => field.key === (fields[intent.field] || intent.field) && field.enabled);
      if (['spectrum', 'hue', 'alpha'].includes(intent.control)) return view.color.visible && view.color[intent.control]?.enabled === true;
      if (['gradient-field', 'gradient-stop'].includes(intent.control)) return view.gradient?.stops.some(stop => stop.index === intent.stopIndex && stop.editable) === true;
      if (intent.command === 'select-tab') return view.tabs.some(tab => tab.value === intent.tab && tab.enabled);
      if (intent.command === 'swatch') return view.swatches.visible;
      if (intent.command === 'gradient-select') return view.gradient?.stops.some(stop => stop.index === intent.stopIndex && stop.editable) === true;
      if (intent.command === 'media-mode') return view.media?.scaleOptions.some(row => row.value === intent.value && row.enabled) === true;
      if (intent.command === 'media-rotate') return view.media?.rotate === true;
      if (['media-reset', 'media-crop'].includes(intent.command)) return !!view.media && intent.gradientStopIndex === undefined;
      if (intent.command === 'make-image') return view.media?.makeImage === true;
      if (intent.command === 'pattern-pick-source') return view.pattern?.sourceEnabled === true;
      if (intent.command === 'pattern-setting') return (intent.field === 'tile-type' ? view.pattern?.tileTypes : intent.field === 'anchor' ? view.pattern?.anchors : [])?.some(row => row.value === intent.value && row.enabled) === true;
      if (intent.command === 'gradient-remove') return view.gradient?.stops.some(stop => stop.index === intent.stopIndex && stop.remove) === true;
      if (intent.command?.startsWith('gradient-')) return view.gradient?.[intent.command.slice(9)] === true;
      if (intent.command === 'paint-type') return view.gradient?.types.some(type => type.value === intent.value && type.enabled) === true;
      if (intent.request === 'media-file') return view.media?.upload === true
        && (intent.media === 'image' ? view.media.kind === 'IMAGE' : intent.media === 'video' && view.media.kind === 'VIDEO');
      return intent.request === 'eyedropper' && native.canSampleColor() && view.color.visible && view.color.eyedropper;
    },
    async request(value, request, operation) {
      if (request.kind === 'media-file') return draftResources.request(value, request, operation);
      if (request.kind !== 'eyedropper' || !native.canSampleColor()) return null;
      const result = await native.sampleColor(operation);
      return operation.isCurrent() && typeof result?.sRGBHex === 'string'
        ? values.value(value.paint, { kind: 'field', field: 'hex' }, result.sRGBHex, { collection: 'styleVariableDraft', model: 'hex' }) : null;
    },
  });
  const definition = Object.freeze({ isCurrent: lifecycle.isCurrent, read: lifecycle.read,
    input: lifecycle.input, fieldKey: lifecycle.fieldKey, command: lifecycle.command,
    close: lifecycle.close, captureCustom: lifecycle.captureCustom, custom });
  return Object.freeze({ definition, interaction: transaction.interaction,
    open(snapshot, transfer, command, protocol) {
      if (!transfer?.primary || command.kind !== 'create-definition' || !['style', 'variable'].includes(command.entryType)
        || !snapshot.slots.length || snapshot.slots.some(slot => !slot.exists)) return false;
      const targets = transfer.targets.map(target => ({ ...target, usages: snapshot.slots
        .filter(slot => key(slot) === key(target)).map(slot => ({ collection: slot.collection, index: slot.index })) }));
      const primary = snapshot.slots.find(slot => key(slot) === key(transfer.primary));
      if (!primary) return false;
      const ticket = capture.capture(snapshot, { ...transfer, targets, primary }, { isCurrent: protocol.isCurrent });
      if (!ticket) return false;
      if (!protocol.acceptUnchanged()) { capture.releaseEntrance(ticket);return false; }
      const token = lifecycle.open(ticket);
      if (!token) return false;
      if (command.entryType === 'style' && !lifecycle.command(token, { kind: 'definition-tab', tab: 'style' }).accepted) {
        lifecycle.close(token);return false;
      }
      return { accepted: true, definitionToken: token };
    },
    dispose() { custom.dispose();lifecycle.dispose();transaction.dispose();capture.dispose();draftResources.dispose(); },
  });
}
