import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorStrokePresentation } from './inspector-stroke-presentation.js';
import { createStrokeSectionRenderer } from '../inspector/stroke-section.js';
import { createFillSectionRenderer } from '../inspector/fill-section.js';
import * as catalogs from './inspector-options-data.js';
import * as utils from '../core/utils.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
export const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export const strokePaint = (color = '#123456', extra = {}) => ({ type: 'SOLID', color, opacity: 1, visible: true, ...extra });
export const strokeNode = (extra = {}) => ({ id: 'stroke', type: 'RECTANGLE', strokeWeight: 1, strokes: [strokePaint()], ...extra });
/** Current source functions, current native renderer and current scalar presenter.
 * DOM layout, engine mutation/history and browser performance are not simulated. */
export function createStrokePresentationFixture(state = {}) {
  const env = { utils, paintColorVariableId, variableById: new Map(),
    designVariableDisplayName: variable => variable.name,
    shortType: value => String(value).toLowerCase().replaceAll('_', ' ').replace(/^./, value => value.toUpperCase()),
    sceneDocumentImageHref: paint => paint?.imageUrl || paint?.posterUrl || '' };
  for (const name of ['strokeSideWeights', 'rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'colorHexToken',
    'paintDisplayColor', 'paintPreviewBackground', 'paintKindLabel', 'designVariableNameForPaint',
    'designVariableInspectorLabel', 'assetPreviewUrlForPaint']) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  }
  const deps = { ...env, formatMetric: utils.formatMetric, clamp: utils.clamp };
  const common = { ...deps, ...catalogs, state, escapeHtml: escape,
    selectedId: () => 'stroke', figmaIconMarkup: name => `<svg data-icon="${name}"></svg>`,
    designSectionMarkup: (_id, _title, _subtitle, body, actions) => `${actions}${body}`,
    designControlDataAttrs: ({ property, min }) => `data-design-property="${property}" data-design-min="${min}"`,
    designSelectMenuOptionMarkup: option => `<button>${option.label}</button>`,
    designMenuIsOpen: () => false,
    designFlyoutPosition: () => ({ left: 100, top: 120 }),
    strokeSettingsPopoverPosition: () => ({ left: 100, top: 120 }),
  };
  const fill = createFillSectionRenderer(common);
  return { native: createStrokeSectionRenderer({ ...common, getFillSectionRenderer: () => fill }),
    deps, presenter: createInspectorStrokePresentation(deps), state };
}
