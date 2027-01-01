import {
  fillInspectorPresentationEntries,
  frameSupportsBackgroundVisibleInExports,
} from '../inspector/fill-section.js';
import { paintColorVariableId as nativePaintColorVariableId } from '../data/paint-variable-bindings.js';

const freeze = value => {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.values(value).forEach(freeze);
  return Object.freeze(value);
};
const EMPTY_ROWS = Object.freeze([]);
const ABSENT = freeze({ visible: false, kind: 'absent', title: 'Fill', multi: false,
  rows: [], header: null, style: null, exportVisibility: null, disclosure: null, replacementText: '' });
const FILL_ROUTES = new Set(['node', 'mixed', 'mixed-text', 'vector-point', 'local-vector-point',
  'line', 'local-frame', 'local-primitive', 'local-vector', 'local-section', 'text',
  'component-set', 'instance', 'vector', 'primitive', 'freeform-frame', 'auto-layout-frame', 'component', 'fallback']);
const active = (input, collection = 'fills') => input?.active === true
  && (FILL_ROUTES.has(input.route || 'node') || collection === 'strokes' && input.route === 'connector')
  && !!input.node && typeof input.node === 'object';
const text = value => value == null ? '' : String(value);
const rowMatches = (descriptor, collection, index) => descriptor?.collection === collection && descriptor.sourceIndex === index;

/**
 * Native presentation boundary, not a record or command owner.
 *
 * read({active,node,route?,editable?,inert?}, ui?) -> a recursively frozen,
 * JSON-only Fill section. `node` is the native resolved selection/aggregate.
 * Caller owns route/permission eligibility, source identity and record versions.
 * ui is scalar only: {editor:{collection,sourceIndex}?,
 * autocomplete:{collection,sourceIndex}?, libraryCollection?}. Caller already
 * fences these descriptors to the current source; no global native UI is read.
 *
 * paintRows(input, collection='fills', ui?) reuses the exact row policy for
 * Stroke. Fill uses reverse display order, Stroke forward; sourceIndex never
 * changes. This method does not project Stroke geometry or section routing.
 *
 * DTOs contain only strings, finite numbers/null, booleans, arrays and plain
 * objects: labels, CSS preview strings/asset URLs, source/display indices,
 * visibility/binding presentation, and independent present/enabled controls.
 * No paints, nodes, style references, callbacks, HTML or source versions escape.
 * Opening a picker is inspection; editable gates mutations, inert also gates
 * inspection. Commands must still revalidate captured native capabilities.
 * All paint/color/asset/binding interpretation stays in injected native helpers.
 */
export function createInspectorFillPresentation(deps) {
  function row(paint, sourceIndex, displayIndex, collection, input, ui) {
    const multi = input.node.__mixedSelection === true;
    const interactive = input.inert !== true, editable = interactive && input.editable === true;
    const label = collection === 'strokes' ? 'stroke' : 'fill';
    const color = text(deps.paintDisplayColor(paint, 'rgba(255,255,255,1)'));
    const background = text(deps.paintPreviewBackground(paint, color));
    const type = text(paint?.type).toUpperCase();
    const media = type === 'IMAGE' || type === 'VIDEO', gradient = type.startsWith('GRADIENT');
    const previewUrl = media ? text(deps.assetPreviewUrlForPaint(paint)) : '';
    const opacity = deps.clamp(paint?.opacity ?? 1, 0, 1), opacityPercent = Math.round(opacity * 100);
    const colorHex = text(deps.colorHexToken(color));
    const compactHex = colorHex.length === 6 && colorHex[0] === colorHex[1]
      && colorHex[2] === colorHex[3] && colorHex[4] === colorHex[5]
      ? `${colorHex[0]}${colorHex[2]}${colorHex[4]}` : colorHex;
    const variableId = text((deps.paintColorVariableId || nativePaintColorVariableId)(paint));
    const boundLabel = variableId ? text(deps.designVariableNameForPaint(paint, color)) : '';
    // Preserve native local Fill suppression. Shared Stroke rows do not apply it.
    const suppressed = collection === 'fills' && !!input.node.sourceLocalObjectId;
    const variableLabel = suppressed ? '' : boundLabel;
    const variablePaint = !!variableLabel && !media;
    const plain = !media && !gradient && !variablePaint;
    const gradientLabel = gradient ? text(deps.paintKindLabel(paint) || 'Gradient') : '';
    const carrier = media ? 'media' : gradient ? 'gradient' : variablePaint ? 'variable' : 'solid';
    const visible = paint?.visible !== false;
    const opacityPresent = !variablePaint;
    return freeze({
      collection, sourceIndex, displayIndex, type, multi, visible,
      active: rowMatches(ui.editor, collection, sourceIndex),
      autocompleteOpen: plain && rowMatches(ui.autocomplete, collection, sourceIndex),
      carrier, valueLabel: media ? type === 'VIDEO' ? 'Video' : 'Image'
        : gradient ? gradientLabel.replace(/\s+gradient$/i, '')
        : variablePaint ? text(deps.designVariableInspectorLabel(variableLabel)) : colorHex,
      valueAriaLabel: variablePaint ? `Color Variable ${variableLabel} with value #${compactHex} · ${opacityPercent}%`
        : gradient ? gradientLabel : media ? `Edit ${label}` : `Solid color hex: ${colorHex}`,
      title: `Edit ${label}`,
      preview: { color, background, assetUrl: previewUrl, placeholderIcon: media && !previewUrl ? type === 'VIDEO' ? 'paintVideo' : 'paintImage' : null },
      binding: variableId ? { id: variableId, label: boundLabel,
        displayLabel: variableLabel ? text(deps.designVariableInspectorLabel(variableLabel)) : '',
        suppressed, chipVisible: carrier === 'variable', detachVisible: variablePaint } : null,
      hex: { present: plain, value: colorHex, enabled: plain && editable },
      opacity: { present: opacityPresent, mode: variablePaint ? 'none' : multi ? 'picker' : 'input',
        placement: plain && !multi ? 'inline' : 'trailing',
        value: Number.isFinite(opacity) ? opacity : null, label: String(opacityPercent),
        ariaLabel: multi ? `${label} opacity ${opacityPercent}%` : 'Opacity',
        scrubStep: 0.004, min: 0, max: 1, enabled: opacityPresent && (multi ? interactive : editable),
        scrubbable: opacityPresent && !multi && editable },
      controls: { openEditor: interactive, toggleVisibility: editable, remove: editable,
        reorderVisible: collection === 'fills', reorder: collection === 'fills' && editable,
        detachVariable: variablePaint && editable },
    });
  }

  function paintRows(input, collection = 'fills', ui = {}) {
    if (!['fills', 'strokes'].includes(collection) || !active(input, collection)) return EMPTY_ROWS;
    const node = input.node, aggregate = node.__mixedSelectionValues?.[collection];
    if (node.__mixedSelection === true && aggregate?.compatible !== true) return EMPTY_ROWS;
    // Fill never paints its mixed aggregate's primary-only editing template.
    if (collection === 'fills' && aggregate?.kind === 'mixed') return EMPTY_ROWS;
    const paints = Array.isArray(node[collection]) ? node[collection] : [];
    const entries = collection === 'fills' ? fillInspectorPresentationEntries(paints)
      : paints.map((paint, index) => ({ paint, index }));
    return Object.freeze(entries.map(({ paint, index }, displayIndex) => row(paint, index, displayIndex, collection, input, ui)));
  }

  function read(input, ui = {}) {
    if (!active(input)) return ABSENT;
    const node = input.node, multi = node.__mixedSelection === true, aggregate = node.__mixedSelectionValues?.fills;
    const mixed = aggregate?.kind === 'mixed';
    // Match the mixed route gate, including its dedicated mixed-text replacement.
    if (multi && aggregate?.compatible !== true && !(input.route === 'mixed-text' && mixed)) return ABSENT;
    const interactive = input.inert !== true, editable = interactive && input.editable === true;
    const libraryOpen = ui.libraryCollection === 'fills';
    const header = { applyLabel: mixed ? 'Style' : 'Fill, Apply styles and variables',
      addLabel: 'Add fill', addMode: mixed ? 'replace' : 'append', libraryOpen,
      openLibrary: interactive, add: editable };
    const base = { visible: true, title: 'Fill', multi, rows: EMPTY_ROWS,
      style: null, exportVisibility: null, replacementText: '' };
    if (mixed) return freeze({ ...base, kind: 'mixed', header,
      disclosure: { defaultOpen: true, fixedOpen: false, forceClosed: false, semanticHeading: false },
      replacementText: 'Click + to replace mixed content' });
    const paints = Array.isArray(node.fills) ? node.fills : [];
    const styleName = node.fillStyleRef ? text(node.fillStyleName).trim() : '';
    if (styleName) {
      const paint = paints.find(value => value?.visible !== false) || paints[0] || null;
      const color = text(deps.paintDisplayColor(paint, 'rgba(255,255,255,1)'));
      return freeze({ ...base, kind: 'style', header: null,
        disclosure: { defaultOpen: true, fixedOpen: true, forceClosed: false, semanticHeading: true },
        style: { name: styleName, color, background: text(deps.paintPreviewBackground(paint, color)),
          sourceIndex: paint ? paints.indexOf(paint) : null, libraryOpen,
          openLibrary: interactive, remove: editable } });
    }
    return freeze({ ...base, kind: paints.length ? 'rows' : 'empty', header,
      rows: paintRows(input, 'fills', ui),
      disclosure: { defaultOpen: paints.length > 0, fixedOpen: paints.length > 0, forceClosed: !paints.length, semanticHeading: true },
      exportVisibility: frameSupportsBackgroundVisibleInExports(node)
        ? { label: 'Show in exports', title: 'Include the canvas or group background in exports',
          checked: node.backgroundVisible !== false, enabled: editable } : null });
  }
  return Object.freeze({ read, paintRows });
}
