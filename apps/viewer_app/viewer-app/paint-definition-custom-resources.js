import { createImageUploadController } from './image-upload-controller.js';
import { imagePaintForCropReset, imagePaintForScaleMode } from './image-paint-editor-lifecycle.js';

const referenceFields = new Set(['imageRef', 'imageHash', 'assetRef', 'videoRef', 'posterRef']);
const emptyMap = Object.freeze({});

/** Creation resources belong to the private definition draft, never data.imageMap.
 * The real upload controller converts a guarded server asset against scratch data.
 * accept stages that map before the draft's synchronous UI publication; failed
 * installs restore only this exact private map, preserving a reentrant successor.
 * planResources returns ONLY URLs referenced by the final created style. Root's
 * silent definition installer must accept those mappings with the complete batch.
 * Cancel/tab replacement drops drafts; server assets have no deletion lease API.
 *
 * Native ports: prepareMediaAsset(file,{documentId,signal,isCurrent}),
 * mediaKindForBlob(file), hint(message,ms). Crop/reset reuse native pure policies.
 * Pattern source has no native completion writer: it arms canonical UI and shows
 * the existing hint only. No flip math, canvas crop owner, or generated image is
 * invented here; none is emitted by the current Custom media component.
 */
export function createPaintDefinitionCustomResources(native) {
  let byDraft = new WeakMap(), pending = new WeakMap();
  const mappings = draft => byDraft.get(draft) || emptyMap;
  const current = operation => !operation.signal?.aborted && operation.isCurrent() === true;

  async function request(value, request, operation) {
    if (request.kind !== 'media-file' || request.gradientStopIndex !== undefined
      || typeof native.prepareMediaAsset !== 'function' || typeof native.mediaKindForBlob !== 'function'
      || !current(operation)) return null;
    const type = request.media === 'image' ? 'IMAGE' : request.media === 'video' ? 'VIDEO' : '';
    if (!type || value.paint.type !== type || native.mediaKindForBlob(request.file) !== type || !current(operation)) return null;
    const asset = await native.prepareMediaAsset(request.file, { documentId: value.snapshot.context.documentId,
      signal: operation.signal, isCurrent: operation.isCurrent });
    if (!current(operation) || asset?.mediaType !== type || typeof asset.assetUrl !== 'string' || !asset.assetUrl) return null;
    const scratch = { imageMap: Object.create(null) };
    const controller = createImageUploadController({ data: scratch });
    const nextPaint = controller.mediaPaintFromAsset(asset, value.paint);
    if (!current(operation)) return null;
    const result = Object.freeze({ valid: true, changed: true, nextPaint });
    pending.set(result, { value, imageMap: Object.freeze({ ...scratch.imageMap }) });
    return result;
  }

  function accept(value, result, install) {
    const prepared = pending.get(result);
    if (!prepared) return false;
    pending.delete(result);
    const expected = prepared.value;
    if (expected.snapshot !== value.snapshot || expected.draft !== value.draft || expected.paint !== value.paint
      || expected.version !== value.version || expected.definitionToken !== value.definitionToken) return false;
    const previous = byDraft.get(value.draft), next = Object.freeze({ ...previous, ...prepared.imageMap });
    byDraft.set(value.draft, next);
    let accepted = false;
    try { accepted = install() === true;return accepted; }
    finally {
      if (!accepted && byDraft.get(value.draft) === next) {
        if (previous) byDraft.set(value.draft, previous);else byDraft.delete(value.draft);
      }
    }
  }

  function planResources(draft, plan) {
    if (plan?.definition?.kind !== 'style') return null;
    const available = mappings(draft), selected = {};
    function visit(value) {
      if (!value || typeof value !== 'object') return;
      for (const [field, item] of Object.entries(value)) {
        if (referenceFields.has(field) && typeof item === 'string' && Object.hasOwn(available, item)) selected[item] = available[item];
        else if (item && typeof item === 'object') visit(item);
      }
    }
    visit(plan.definition.record.fills);
    return Object.keys(selected).length ? Object.freeze({ imageMap: Object.freeze(selected) }) : null;
  }

  function command(value, command, operation) {
    if (!current(operation)) return null;
    const media = ['IMAGE', 'VIDEO'].includes(value.paint.type);
    if (command.kind === 'media-reset' || command.kind === 'media-crop') {
      if (!media || command.gradientStopIndex !== undefined) return null;
      return { valid: true, nextPaint: command.kind === 'media-reset'
        ? imagePaintForCropReset(value.paint) : imagePaintForScaleMode(value.paint, 'CROP') };
    }
    if (command.kind === 'make-image' && value.paint.type === 'IMAGE' && typeof native.hint === 'function') {
      native.hint('Figmig Make image generation is not available in this local viewer yet.', 1800);
      return current(operation) ? { accepted: true, ui: { mediaScaleMenuOpen: false } } : null;
    }
    if (command.kind === 'pattern-pick-source' && value.paint.type === 'PATTERN' && typeof native.hint === 'function') {
      native.hint('Click a canvas layer to choose a pattern source.', 1600);
      return current(operation) ? { accepted: true, ui: { patternSourcePicking: true } } : null;
    }
    return null;
  }
  return Object.freeze({ request, accept, mappings, planResources, command,
    dispose() { byDraft = new WeakMap();pending = new WeakMap(); } });
}
