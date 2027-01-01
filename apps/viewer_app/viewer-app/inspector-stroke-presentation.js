import { createInspectorFillPresentation } from './inspector-fill-presentation.js';
import { STROKE_ALIGN_OPTIONS, STROKE_ENDPOINT_OPTIONS } from './inspector-options-data.js';
import { NATIVE_LINE_BRUSH_GROUPS, nativeLineBrushIsScatter, nativeLineBrushPreset, nativeLineBrushPreviewUrl } from './native-line-brush-presets.js';

const freeze = value => {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.values(value).forEach(freeze);return Object.freeze(value);
};
const routes = new Set(['node', 'mixed', 'mixed-text', 'vector-point', 'local-vector-point', 'connector', 'line',
  'local-frame', 'local-primitive', 'local-vector', 'local-section', 'text', 'component-set', 'instance', 'vector',
  'primitive', 'freeform-frame', 'auto-layout-frame', 'component', 'fallback']);
const absent = freeze({ visible: false, title: 'Stroke', rows: [], fields: [], choices: [], settings: null,
  header: null, endpoints: null, individual: null, disclosure: null, multi: false, emptyLabel: '' });
const token = (value, fallback) => String(value || fallback).trim().toUpperCase();
const styleOptions = [['SOLID', 'Solid'], ['DASHED', 'Dashed'], ['CUSTOM', 'Custom']];
const profiles = [['UNIFORM', 'Uniform'], ['WEDGE', 'Wedge'], ['TAPER', 'Taper'], ['QUARTER_TAPER', 'Quarter taper'], ['EYE', 'Eye'], ['MIRRORED_TAPER', 'Mirrored taper']];
const sides = [['ALL', 'All'], ['TOP', 'Top'], ['BOTTOM', 'Bottom'], ['LEFT', 'Left'], ['RIGHT', 'Right'], ['CUSTOM', 'Custom']];

/** Detached presentation only. Input node is the native resolved selection;
 * activePenDraftEndpoint is captured by its native owner. No state lookup,
 * parsing, mutation, history or HTML transport occurs here. */
export function createInspectorStrokePresentation(native) {
  const paints = createInspectorFillPresentation(native);
  function read(input, ui = {}) {
    if (input?.active !== true || !routes.has(input.route || 'node') || !input.node) return absent;
    const node = input.node, multi = node.__mixedSelection === true;
    if (multi && node.__mixedSelectionValues?.strokes?.compatible !== true) return absent;
    const editable = input.editable === true && input.inert !== true, interactive = input.inert !== true;
    const strokes = Array.isArray(node.strokes) ? node.strokes : [], fields = [], choices = [];
    const format = value => String(native.formatMetric(value));
    function field(id, label, value, options = {}) {
      const raw = value == null ? '' : String(value);
      return { id, label, value: typeof value === 'number' && Number.isFinite(value) ? value : null,
        draft: raw + (options.unit || ''), display: options.mixed ? 'Mixed' : typeof value === 'number' ? format(value) : raw,
        placeholder: options.placeholder || '', unit: options.unit || '', mixed: options.mixed === true,
        enabled: editable && options.enabled !== false, scrubbable: editable && options.scrubbable === true,
        live: options.live === true };
    }
    function choice(id, label, value, options, enabled = true) {
      const rows = [];let dividerBefore = false;
      for (const row of options) {
        if (row.divider) { dividerBefore = true;continue; }
        rows.push({ value: String(row.value ?? row[0]), label: String(row.label ?? row[1]),
          ...(row.icon ? { icon: row.icon } : {}), ...(dividerBefore ? { dividerBefore: true } : {}) });
        dividerBefore = false;
      }
      return { id, label, value: String(value), enabled: editable && enabled,
        options: rows };
    }
    const type = token(node.type || node.kind, ''), activePen = input.activePenDraftEndpoint === true && !!node.sourceLocalObjectId;
    const endpointAvailable = activePen || !multi && (['LINE', 'ARROW', 'CONNECTOR'].includes(type)
      || token(node.kind, '') === 'PEN' && node.closed !== true && Array.isArray(node.points) && node.points.length >= 2
      || Array.isArray(node.vectorPaths) && node.vectorPaths.some(path => path?.closed === false));
    const start = token(node.strokeStartCap || node.strokeCap, 'NONE'), end = token(node.strokeEndCap || node.strokeCap, 'NONE');
    const weights = native.strokeSideWeights(node), explicitSide = token(node.strokeSideMode, '');
    const enabledSides = ['top', 'bottom', 'left', 'right'].filter(side => weights[side] > 0);
    const individualMode = sides.some(([value]) => value === explicitSide) ? explicitSide
      : !weights.usesIndividual ? 'ALL' : enabledSides.length === 1 ? enabledSides[0].toUpperCase() : 'CUSTOM';
    if (strokes.length) {
      const selected = multi ? (node.__mixedSelectionEntries || []).map(entry => {
        const record = entry.inspectorNode || entry.node || entry.record || entry;
        return typeof record.strokeWeight === 'number' && Number.isFinite(record.strokeWeight) ? Math.max(record.strokeWeight, 0) : 0;
      }) : [];
      const first = selected.length ? selected[0] : typeof node.strokeWeight === 'number' && Number.isFinite(node.strokeWeight) ? node.strokeWeight : 0;
      const mixed = selected.some(value => Math.abs(value - first) >= .001);
      fields.push(field('strokeWeight', 'Stroke weight', mixed ? '' : first, { mixed, scrubbable: !multi }));
      choices.push(choice('set-stroke-align', 'Stroke align', token(node.strokeAlign, 'INSIDE'), STROKE_ALIGN_OPTIONS, type !== 'CONNECTOR'));
      if (!endpointAvailable && individualMode === 'CUSTOM') for (const [side, label] of [['left', 'Left'], ['top', 'Top'], ['right', 'Right'], ['bottom', 'Bottom']]) {
        fields.push(field(`stroke${label}Weight`, `${label} stroke weight`, weights[side], { scrubbable: true }));
      }
    }
    let settings = null;
    if (strokes.length) {
      const mode = ['DYNAMIC', 'BRUSH'].includes(token(node.strokeType, 'BASIC')) ? token(node.strokeType, 'BASIC') : 'BASIC';
      const explicitStyle = token(node.strokeStyleMode, ''), count = node.dashPattern?.length || 0;
      const style = styleOptions.some(([value]) => value === explicitStyle) ? explicitStyle : !count ? 'SOLID' : count <= 2 ? 'DASHED' : 'CUSTOM';
      const pencil = node.__pencilToolPanel === true, profile = token(node.strokeWidthProfile, 'UNIFORM');
      const settingFields = [], settingChoices = [choice('set-stroke-type', 'Stroke Type', mode, [['BASIC', 'Basic'], ['DYNAMIC', 'Dynamic'], ['BRUSH', 'Brush']])];
      if (mode === 'BASIC') {
        settingChoices.push(choice('set-stroke-style', 'Style', style, styleOptions));
        if (style === 'DASHED') {
          settingFields.push(field('dashLength', 'Dash', node.dashPattern?.[0] ?? (pencil ? 4 : 2)),
            field('dashGap', 'Gap', node.dashPattern?.[1] ?? '', { placeholder: String(node.dashPattern?.[0] ?? (pencil ? 4 : 2)) }));
        } else if (style === 'CUSTOM') settingFields.push(field('dashPattern', 'Dashes', node.dashPattern?.length
          ? node.dashPattern.join(', ') : pencil ? '4, 8, 12, 16' : '2, 4, 6, 8'));
        if (!pencil && style !== 'SOLID') settingChoices.push(choice('set-stroke-dash-cap', 'Dash cap', token(node.strokeDashCap, 'NONE'), [['NONE', 'No dash cap'], ['SQUARE', 'Dash cap square'], ['ROUND', 'Dash cap round']]));
        if (!pencil) {
          const join = token(node.strokeJoin, 'MITER');
          settingChoices.push(choice('set-stroke-join', 'Join', join, [['MITER', 'Miter'], ['BEVEL', 'Bevel'], ['ROUND', 'Round']], !activePen));
          if (!activePen && join === 'MITER') settingFields.push(field('miterAngle', 'Miter angle', Number(format((2 * Math.asin(1 / Math.max(Number(node.miterLimit) || 4, 1.0001)) * 180) / Math.PI)), { unit: '°' }));
        }
      } else if (mode === 'DYNAMIC') {
        for (const [id, label, fallback] of [['dynamicFrequency', 'Frequency', 75], ['dynamicWiggle', 'Wiggle', 30], ['dynamicSmoothen', 'Smoothen', 50]]) {
          settingFields.push(field(id, label, node[`stroke${id[0].toUpperCase()}${id.slice(1)}`] ?? fallback, { unit: '%' }));
        }
      } else {
        const brush = String(node.strokeBrush || 'Heist'), preset = nativeLineBrushPreset(brush);
        const brushOptions = NATIVE_LINE_BRUSH_GROUPS.flatMap(([, names]) => names);
        settingChoices.push(choice('set-stroke-brush', 'Brush', brush, brushOptions.map(value => [typeof value === 'string' ? value : value.name, typeof value === 'string' ? value : value.name])));
        if (nativeLineBrushIsScatter(brush)) {
          for (const [id, label, unit] of [['brushGap', 'Gap', '%'], ['brushWiggle', 'Wiggle', '%'], ['brushSizeJitter', 'Size jitter', '%'], ['brushAngularJitter', 'Angular jitter', '°'], ['brushRotation', 'Rotation', '°']]) {
            const key = id.slice(5), prop = `stroke${id[0].toUpperCase()}${id.slice(1)}`;
            settingFields.push(field(id, label, node[prop] ?? preset[key[0].toLowerCase() + key.slice(1)], { unit, live: true }));
          }
        } else settingChoices.push(choice('set-stroke-brush-direction', 'Direction', token(node.strokeBrushDirection, 'FORWARD'), [['REVERSE', 'Backward'], ['FORWARD', 'Forward']]));
      }
      if (mode !== 'DYNAMIC') settingChoices.push(choice('set-stroke-width-profile', 'Width profile', profile, profiles, style === 'SOLID' && !pencil));
      settings = { open: ui.settingsOpen === true, enabled: interactive, mode, fields: settingFields, choices: settingChoices,
        flipProfile: { visible: mode !== 'DYNAMIC', enabled: editable && profile !== 'UNIFORM' && style === 'SOLID' && !pencil },
        brushPreview: mode === 'BRUSH' ? nativeLineBrushPreviewUrl(String(node.strokeBrush || 'Heist')) : null,
        brushGroups: mode === 'BRUSH' ? NATIVE_LINE_BRUSH_GROUPS.map(([label, brushes]) => ({ label,
          options: brushes.map(value => ({ value, label: value, preview: nativeLineBrushPreviewUrl(value) })) })) : [],
        endpoints: mode !== 'BRUSH' && endpointAvailable && (mode === 'DYNAMIC' || !pencil) ? [choice('set-stroke-start-cap', 'Start point', start, STROKE_ENDPOINT_OPTIONS), choice('set-stroke-end-cap', 'End point', end, STROKE_ENDPOINT_OPTIONS)] : [] };
    }
    return freeze({ visible: true, title: 'Stroke', multi, rows: paints.paintRows(input, 'strokes', ui), fields, choices, settings,
      emptyLabel: strokes.length ? '' : 'Add a stroke for borders and outlines.',
      header: { addLabel: strokes.length ? 'Add stroke fill' : 'Add stroke', add: editable, openLibrary: interactive },
      disclosure: { defaultOpen: strokes.length > 0, fixedOpen: strokes.length > 0 },
      individual: strokes.length && !endpointAvailable ? choice('set-stroke-sides', 'Individual strokes', individualMode, sides) : null,
      endpoints: strokes.length && endpointAvailable ? { controls: activePen
        ? [choice('set-stroke-end-cap', 'End point', end, STROKE_ENDPOINT_OPTIONS)]
        : [choice('set-stroke-start-cap', 'Start point', start, STROKE_ENDPOINT_OPTIONS), choice('set-stroke-end-cap', 'End point', end, STROKE_ENDPOINT_OPTIONS)],
      swap: !activePen && start !== end, enabled: editable } : null });
  }
  return Object.freeze({ read });
}
