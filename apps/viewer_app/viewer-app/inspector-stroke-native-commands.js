import { nodeWithoutAppearanceVariableBindings } from '../inspector/appearance-variable-binding-utils.js';
import { nodeWithStrokeSidePreset } from './stroke-side-preset.js';
import { nativeLineBrushPresetNodeFields, NATIVE_LINE_BRUSH_GROUPS } from './native-line-brush-presets.js';
import { STROKE_ENDPOINT_OPTIONS } from './inspector-options-data.js';

export const STROKE_WEIGHT_FIELDS = Object.freeze(['strokeWeight', 'strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']);
const weights = new Set(STROKE_WEIGHT_FIELDS);
const brushes = new Set(NATIVE_LINE_BRUSH_GROUPS.flatMap(([, names]) => names));
const endpoints = new Set(STROKE_ENDPOINT_OPTIONS.filter(row => !row.divider).map(row => row.value));
const profileValues = new Set(['UNIFORM', 'WEDGE', 'TAPER', 'QUARTER_TAPER', 'EYE', 'MIRRORED_TAPER']);
const sideFields = ['strokeSideMode', ...STROKE_WEIGHT_FIELDS, 'strokeAlign', 'variableBindings'];
const typeFields = ['strokeType', 'strokeDynamicFrequency', 'strokeDynamicWiggle', 'strokeDynamicSmoothen', 'strokeBrush', 'strokeBrushDirection', 'strokeWidthProfile', 'strokeWidthProfileFlipped'];
const capFields = ['strokeStartCap', 'strokeEndCap', 'strokeCap', 'strokeEndpointCustomized'];
const brushFields = ['strokeBrush', 'strokeBrushGap', 'strokeBrushWiggle', 'strokeBrushSizeJitter', 'strokeBrushAngularJitter', 'strokeBrushRotation', 'brushPreset'];
const endpointAvailable = node => ['LINE', 'ARROW', 'CONNECTOR'].includes(String(node.type || node.kind || '').toUpperCase())
  || String(node.kind || '').toUpperCase() === 'PEN' && node.closed !== true && node.points?.length >= 2
  || node.vectorPaths?.some(path => path.closed === false);

/** Pure captured-node policies extracted from commitNumericScrubValue,
 * commitStrokePopoverField and setNodeChoice. All normalizer/variable/layout
 * ports are existing native authorities. No source lookup, DOM, history or
 * write occurs here. The caller must validate the actual projected capability.
 *
 * Document weight/endpoints retain the COMPLETE result of native geometry
 * normalization (including generated line strokeVectorPaths and transforms).
 * ownedFields is only the local metadata copy/delete footprint. Active Pen is
 * a separate draft+provisional owner; this ordinary-record factory rejects it.
 */
export function createInspectorStrokeNativeCommands({ normalizeGeometry, isNativeLine, resolveNode, strokeAncestorConsumes, clamp }) {
  for (const port of [normalizeGeometry, isNativeLine, resolveNode, strokeAncestorConsumes, clamp]) {
    if (typeof port !== 'function') throw new TypeError('Stroke commands require native geometry, variables and layout policy');
  }
  function plan(mutate, ownedFields, options = {}) {
    return Object.freeze({ mutate, ownedFields: Object.freeze(ownedFields),
      reflow: options.reflow === true, geometry: options.geometry === true,
      options: Object.freeze({ kind: 'appearance', historyDomain: 'inspector-stroke',
        historyLabel: options.label || 'change stroke', preserveSceneDocumentRaster: true,
        preservePendingSceneDocumentRaster: true, preserveCurrentCanvasOnPendingRaster: true,
        separateHistoryStep: options.discrete === true }) });
  }
  function numeric(field, value, { nodes = [], activePen = false } = {}) {
    if (activePen || !weights.has(field) || !Number.isFinite(value)) return null;
    const next = Math.max(value, 0), reflow = nodes.some(node => strokeAncestorConsumes(node, 'stroke') === true);
    return plan(node => {
      const draft = { ...nodeWithoutAppearanceVariableBindings(node, field), [field]: next };
      return field === 'strokeWeight' ? normalizeGeometry(draft) : draft;
    }, [field, 'variableBindings'], { geometry: field === 'strokeWeight', reflow, label: reflow ? 'change auto layout' : 'change stroke weight' });
  }
  function field(id, raw, { activePen = false } = {}) {
    if (activePen) return null;
    if (id === 'dashPattern') {
      const text = String(raw || '').trim();
      const dashPattern = text ? text.split(/[\s,]+/).map(part => Number.parseFloat(part)).filter(value => Number.isFinite(value) && value >= 0) : [];
      return plan(node => ({ ...node, dashPattern: dashPattern.slice() }), ['dashPattern']);
    }
    if (id === 'miterLimit' && !String(raw || '').trim()) return plan(node => ({ ...node, miterLimit: undefined }), ['miterLimit']);
    const value = Number.parseFloat(String(raw || '').replace(/[^0-9+-.]/g, ''));
    if (!Number.isFinite(value)) return null;
    if (id === 'miterLimit') return plan(node => ({ ...node, miterLimit: Math.max(value, 0) }), ['miterLimit']);
    if (id === 'miterAngle') {
      const limit = 1 / Math.sin((clamp(value, .1, 180) * Math.PI / 180) / 2);
      return plan(node => ({ ...node, miterLimit: limit }), ['miterLimit']);
    }
    if (id === 'dashLength' || id === 'dashGap') {
      if (value < 0) return null;
      return plan(node => {
        const pattern = Array.isArray(node.dashPattern) && node.dashPattern.length >= 2 ? node.dashPattern.slice(0, 2) : [2, 2];
        pattern[id === 'dashLength' ? 0 : 1] = value;
        return { ...node, strokeStyleMode: 'DASHED', dashPattern: pattern };
      }, ['strokeStyleMode', 'dashPattern']);
    }
    const limits = { dynamicFrequency: [1, Infinity], dynamicWiggle: [0, Infinity], dynamicSmoothen: [0, 100],
      brushGap: [25, Infinity], brushWiggle: [0, Infinity], brushSizeJitter: [0, 300], brushRotation: [-180, 180] };
    const bounds = limits[id];
    if (!bounds && id !== 'brushAngularJitter') return null;
    const next = id === 'brushAngularJitter' ? value <= -180 ? 180 : Math.min(value, 180) : clamp(value, bounds[0], bounds[1]);
    const property = `stroke${id[0].toUpperCase()}${id.slice(1)}`;
    return plan(node => ({ ...node, [property]: next }), [property]);
  }
  function command(command, { activePen = false, mixed = false, nodes = [] } = {}) {
    if (activePen || !command) return null;
    const action = command.kind === 'choice' ? command.id : command.kind === 'swap-endpoints' ? 'swap-stroke-endpoints'
      : command.kind === 'flip-profile' ? 'flip-stroke-width-profile' : '';
    const value = command.value;
    const includedStrokeReflow = () => nodes.some(node => strokeAncestorConsumes(node, 'stroke') === true);
    if (action === 'set-stroke-align' && ['CENTER', 'INSIDE', 'OUTSIDE'].includes(value))
      return plan(node => String(node.type || '').toUpperCase() === 'CONNECTOR' ? null : ({ ...node, strokeAlign: value }), ['strokeAlign'],
        { label: 'change stroke alignment', reflow: includedStrokeReflow() });
    if (action === 'set-stroke-sides' && ['ALL', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT', 'CUSTOM'].includes(value))
      return plan(node => endpointAvailable(node) ? null : nodeWithStrokeSidePreset(node, value, resolveNode(node)), sideFields,
        { reflow: includedStrokeReflow() });
    if (action === 'set-stroke-type' && ['BASIC', 'DYNAMIC', 'BRUSH'].includes(value))
      return plan(node => ({ ...node, strokeType: value, strokeDynamicFrequency: node.strokeDynamicFrequency ?? 75,
        strokeDynamicWiggle: node.strokeDynamicWiggle ?? 30, strokeDynamicSmoothen: node.strokeDynamicSmoothen ?? 50,
        strokeBrush: node.strokeBrush || 'Heist', strokeBrushDirection: node.strokeBrushDirection || 'FORWARD',
        strokeWidthProfile: value === 'BASIC' ? node.strokeWidthProfile || 'UNIFORM' : 'UNIFORM',
        strokeWidthProfileFlipped: value === 'BASIC' && node.strokeWidthProfileFlipped === true }), typeFields);
    if (action === 'set-stroke-style' && ['SOLID', 'DASHED', 'CUSTOM'].includes(value))
      return plan(node => {
        const pattern = Array.isArray(node.dashPattern) ? node.dashPattern : [];
        return { ...node, strokeStyleMode: value, dashPattern: value === 'SOLID' ? [] : value === 'DASHED'
          ? pattern.length >= 1 && pattern.length <= 2 ? pattern : [2] : pattern.length > 2 ? pattern : [2, 4, 6, 8],
        strokeWidthProfile: value === 'SOLID' ? node.strokeWidthProfile || 'UNIFORM' : 'UNIFORM',
        strokeWidthProfileFlipped: value === 'SOLID' && node.strokeWidthProfileFlipped === true };
      }, ['strokeStyleMode', 'dashPattern', 'strokeWidthProfile', 'strokeWidthProfileFlipped']);
    if (action === 'set-stroke-width-profile' && profileValues.has(value))
      return plan(node => ({ ...node, strokeWidthProfile: value, strokeWidthProfileFlipped: false }), ['strokeWidthProfile', 'strokeWidthProfileFlipped']);
    if (action === 'flip-stroke-width-profile') return plan(node => ({ ...node, strokeWidthProfileFlipped: node.strokeWidthProfileFlipped !== true }), ['strokeWidthProfileFlipped']);
    if (action === 'set-stroke-dash-cap' && ['NONE', 'SQUARE', 'ROUND'].includes(value)) return plan(node => ({ ...node, strokeDashCap: value }), ['strokeDashCap']);
    if (action === 'set-stroke-join' && ['MITER', 'ROUND', 'BEVEL'].includes(value)) return plan(node => ({ ...node, strokeJoin: value }), ['strokeJoin']);
    if (action === 'set-stroke-brush' && brushes.has(value)) return plan(node => ({ ...node, strokeBrush: value, ...nativeLineBrushPresetNodeFields(value) }), brushFields);
    if (action === 'set-stroke-brush-direction' && ['REVERSE', 'FORWARD'].includes(value)) return plan(node => ({ ...node, strokeBrushDirection: value }), ['strokeBrushDirection']);
    if (!mixed && (action === 'swap-stroke-endpoints' || ['set-stroke-start-cap', 'set-stroke-end-cap'].includes(action) && endpoints.has(value))) {
      return plan(node => {
        if (!endpointAvailable(node)) return null;
        const beforeStart = node.strokeStartCap || node.strokeCap || 'NONE', beforeEnd = node.strokeEndCap || node.strokeCap || 'NONE';
        const start = action === 'swap-stroke-endpoints' ? beforeEnd : action === 'set-stroke-start-cap' ? value : beforeStart;
        const end = action === 'swap-stroke-endpoints' ? beforeStart : action === 'set-stroke-end-cap' ? value : beforeEnd;
        const draft = { ...node, strokeStartCap: start, strokeEndCap: end, strokeCap: start === end ? start : 'NONE',
          strokeEndpointCustomized: node.strokeEndpointCustomized === true || start !== beforeStart || end !== beforeEnd };
        return isNativeLine(draft) ? normalizeGeometry(draft) : draft;
      }, capFields, { geometry: true, discrete: true, reflow: includedStrokeReflow() });
    }
    return null;
  }
  return Object.freeze({ numeric, field, command });
}
