import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';
import { isFigmaNativeLineNode } from './native-line-geometry-utils.js';
import { nodeWithStrokeSidePreset } from './stroke-side-preset.js';
import { nativeLineBrushPresetNodeFields } from './native-line-brush-presets.js';
import { createDrawPresetsData } from './draw-presets-data.js';
import { createInspectorStrokeLocalRecord } from './inspector-stroke-local-record.js';
import { createInspectorStrokeNativeCommands } from './inspector-stroke-native-commands.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const { DRAW_BRUSH_PRESETS } = createDrawPresetsData();
const sources = new Map();
export function strokeNative(name, env) {
  if (!sources.has(name)) sources.set(name, viewerFunctionSource(source, name));
  return Function('env', `with(env){return (${sources.get(name)});}`)(env);
}
const choiceSource = `(${viewerFunctionSource(source, 'setNodeChoice')})`;
let choice;
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'CallExpression' && node.callee?.name === 'commitSelectedNodeMutation') {
    const arg = node.arguments[0], text = arg && choiceSource.slice(arg.start, arg.end);
    if (text?.includes("action === 'set-stroke-align'")) { assert.equal(choice, undefined);choice = text; }
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(choiceSource));
assert.ok(choice, 'actual current native choice callback');
export const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
export const copy = structuredClone;

/** Executes current native parser callbacks, line geometry and local converter.
 * Preview/raster/history are deliberately NOT claimed by this policy fixture. */
export function strokePolicyHarness(overrides = {}) {
  const page = { id: 'page', type: 'PAGE' };
  const env = { currentPage: () => page, nodeById: new Map(),
    localObjectForId: () => null, roundMetric: value => Math.round(value * 100) / 100,
    worldRectForItem: node => node, isFigmaNativeLineNode,
    utils: { clamp }, nodeWithStrokeSidePreset, nativeLineBrushPresetNodeFields,
    resolveNodeVariableBindings: node => node, activeVariableModesForNode: () => new Map(),
    DRAW_BRUSH_PRESETS, applyTypographyDraftToLocalTextRecord,
    ...overrides };
  const local = createLocalObjectRecordUtils({ state: { localObjects: [] }, currentPage: env.currentPage,
    pageById: new Map([[page.id, page]]), sanitizeLocalObjectParentId: id => id,
    worldRectForItem: env.worldRectForItem, currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) });
  Object.assign(env, local);
  for (const name of ['isNativeToolDocumentNode', 'nativeDocumentLocalPosition', 'nativeLineMetricsFromBox',
    'nativeVectorPathRecord', 'pathDataFromPoints', 'ellipsePathData', 'nativeLineStrokeVectorPaths',
    'normalizedNativeToolGeometryNode', 'localObjectFromInspectorDraft']) env[name] = strokeNative(name, env);
  const records = createInspectorStrokeLocalRecord({ projectLocal: local.inspectorNodeForLocalObject,
    normalizeLocal: local.normalizeLocalObjectRecord, convertLocal: env.localObjectFromInspectorDraft });
  const commands = createInspectorStrokeNativeCommands({ normalizeGeometry: env.normalizedNativeToolGeometryNode,
    isNativeLine: isFigmaNativeLineNode, resolveNode: node => env.resolveNodeVariableBindings(node, env.activeVariableModesForNode(node)),
    strokeAncestorConsumes: overrides.strokeAncestorConsumes || (() => false), clamp });
  return { env, commands, records, local,
    choice(node, action, value, property = '') {
      return Function('env', 'action', 'value', 'property', `with(env){return (${choice});}`)(env, action, value, property)(node);
    },
    field(node, field, raw) {
      let result = null;
      env.commitSelectedNodeMutation = mutate => { result = mutate(node);return result; };
      env.renderDesignFlyouts = () => {};
      strokeNative('commitStrokePopoverField', env)({ dataset: { designStrokeField: field }, value: raw });
      return result;
    },
  };
}
