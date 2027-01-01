import {
  DEV_MODE_PLUGINS,
  devModeAssets,
  devModeCodeText,
  devModeCssDeclarations,
  devModeSelectionColors,
} from './dev-mode-inspector.js';
import { devModeCodeConnectSnippet, normalizeDevModeCodeConnect } from './dev-mode-code-connect.js';

const LANGUAGES = Object.freeze([
  ['css', 'CSS · Web'], ['swiftui', 'SwiftUI · iOS'], ['uikit', 'UIKit · iOS'],
  ['compose', 'Compose · Android'], ['xml', 'XML · Android'], ['json', 'JSON · Data'],
]);
const text = (value, fallback = '') => typeof value === 'string' ? value
  : typeof value === 'number' || typeof value === 'boolean' ? String(value) : fallback;
const options = entries => Object.freeze(entries.map(([value, label]) => Object.freeze({ value, label })));

function unitOptions(language) {
  return options(language === 'css' ? [['px', 'px'], ['rem', 'rem']]
    : language === 'swiftui' || language === 'uikit' ? [['pt', 'pt'], ['px', 'px']]
      : language === 'compose' || language === 'xml' ? [['dp', 'dp'], ['sp', 'sp'], ['px', 'px']]
        : [['px', 'raw']]);
}

// Presentation formatting matches the old box-model labels. Native generators
// own authored units/code; this formatter does not change their parser/rounding.
function boxNumber(value) { return Math.round((Number(value) || 0) * 100) / 100; }

function boxModel(node) {
  const padding = [node?.paddingTop ?? node?.stackVerticalPadding ?? 0,
    node?.paddingRight ?? node?.stackHorizontalPadding ?? 0,
    node?.paddingBottom ?? node?.stackVerticalPadding ?? 0,
    node?.paddingLeft ?? node?.stackHorizontalPadding ?? 0].map(value => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  });
  return Object.freeze({
    x: String(boxNumber(node?.x)), y: String(boxNumber(node?.y)),
    width: String(boxNumber(node?.width)), height: String(boxNumber(node?.height)),
    top: String(padding[0]), right: String(padding[1]), bottom: String(padding[2]), left: String(padding[3]),
    border: String(Math.max(boxNumber(node?.strokeWeight), 0)),
    gap: String(boxNumber(node?.itemSpacing ?? node?.primaryAxisSpacing ?? 0)),
  });
}

function handoffPresentation(revision) {
  if (revision?.pinned !== true) return Object.freeze({ tone: 'unpinned', title: 'Live document',
    detail: 'Create a layer link to pin an immutable handoff version.' });
  const stale = revision.status === 'stale', unavailable = revision.status === 'unavailable';
  const requested = revision.requestedRevision == null ? '' : `Revision ${text(revision.requestedRevision)}`;
  const current = stale && revision.currentRevision != null ? ` · live revision ${text(revision.currentRevision)}` : '';
  const version = text(revision.versionId) ? ` · immutable ${text(revision.versionId)}` : '';
  return Object.freeze({ tone: stale ? 'stale' : 'pinned',
    title: stale ? 'Handoff version differs' : unavailable ? 'Pinned handoff version' : 'Handoff version is current',
    detail: `${requested}${current}${version}`.replace(/^ · /, '') });
}

function propertyGroups(declarations) {
  const groups = new Map();
  declarations.forEach(({ section, property, value }, index) => {
    if (!groups.has(section)) groups.set(section, []);
    groups.get(section).push(Object.freeze({ index, property: text(property), value: text(value) }));
  });
  return Object.freeze([...groups].map(([title, rows]) => Object.freeze({ title: text(title), rows: Object.freeze(rows) })));
}

function codeConnect(node) {
  const mapping = normalizeDevModeCodeConnect(node);
  return mapping ? Object.freeze({ componentName: text(mapping.componentName),
    source: text(mapping.filePath || mapping.sourceUrl || mapping.importPath, 'Mapped code component'),
    snippet: devModeCodeConnectSnippet(node) }) : null;
}

/** Explicit scalar whitelist only. ui is presentation-owned; node/Page,
 * handoff domain data and plugin output are private native inputs. Main applies
 * actual route/attachment/context availability to this content projection.
 * @returns {import('../src/features/dev-mode/types').DevInspectorSnapshot}
 */
export function readDevModeInspectorPresentation(ui = {}, node = null, page = null, tab = 'inspect', handoffRevision = null, pluginResult = null) {
  const language = LANGUAGES.some(([value]) => value === text(ui?.language).toLowerCase())
    ? text(ui.language).toLowerCase() : 'css';
  const units = unitOptions(language), requestedUnit = text(ui?.unit, 'px').toLowerCase();
  const unit = units.some(option => option.value === requestedUnit) ? requestedUnit : units[0].value;
  const view = ui?.view === 'list' ? 'list' : 'code';
  const targetId = node?.sourceLocalObjectId || node?.id || '';
  const code = devModeCodeText(node, language, unit);
  const colors = Object.freeze(devModeSelectionColors(node).map((color, index) => Object.freeze({
    index, css: text(color.css), source: text(color.source) })));
  const assets = Object.freeze(devModeAssets(node).map((asset, index) => Object.freeze({
    index, name: text(asset.name), detail: text(asset.detail), type: text(asset.type) })));
  const query = text(ui?.query).trim().toLowerCase();
  const plugins = Object.freeze(DEV_MODE_PLUGINS.filter(plugin => !query
    || `${plugin.name} ${plugin.description}`.toLowerCase().includes(query)).map(plugin => Object.freeze({
    id: plugin.id, name: plugin.name, description: plugin.description, tone: plugin.tone })));
  const result = pluginResult && pluginResult.nodeId === targetId ? Object.freeze({
    title: text(pluginResult.title), lines: Object.freeze((Array.isArray(pluginResult.lines) ? pluginResult.lines : [])
      .filter(line => typeof line === 'string').map(line => line)),
    canCopy: typeof pluginResult.copyText === 'string' && pluginResult.copyText.length > 0,
  }) : null;
  return Object.freeze({
    visible: true, tab: tab === 'plugins' ? 'plugins' : 'inspect', empty: !node,
    emptyTitle: text(page?.name, 'Nothing selected') || 'Nothing selected',
    targetId: text(targetId), name: text(node?.name, 'Layer') || 'Layer',
    type: text(node?.type || node?.kind, 'Layer') || 'Layer',
    glyph: text(node?.type || node?.kind, 'L').slice(0, 1).toUpperCase(),
    view, language, unit, languages: options(LANGUAGES), units,
    code, codeLabel: language.toUpperCase(), properties: propertyGroups(devModeCssDeclarations(node)),
    colors, assets, box: boxModel(node), handoff: handoffPresentation(handoffRevision), codeConnect: codeConnect(node),
    plugins, pluginResult: result,
    canCopyCode: !!node && code.length > 0, canCopyLink: !!targetId,
    canCopyColors: colors.length > 0, canRunPlugin: !!node,
  });
}
