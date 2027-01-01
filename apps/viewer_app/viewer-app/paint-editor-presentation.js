import { COLOR_MODELS, colorModelLabelForValue, pickerHsv } from './color-model-data.js';
import { APPEARANCE_BLEND_MODE_GROUPS } from './inspector-options-data.js';
import { imageEditorScaleMode } from './image-toolbar-presets.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { canonicalColorVariableId, colorVariableCollectionsForFilter, colorVariableLibraryFilterOptions,
  colorVariableLibraryGridToggleLabel, colorVariableLibraryMenuSelectedOffset, colorVariableLibraryProviderControlWidth,
  normalizeColorVariableLibraryFilter } from './color-variable-library-picker.js';
import { providerFillStylesForFilter } from './provider-fill-style-catalogs.js';
import { normalizeStyleCatalogSearch, styleCatalogIdentityEntries, styleCatalogPathSegments } from './page-style-catalog-utils.js';
import { documentStyleDescription } from './document-style-metadata.js';
import { ASSET_LIBRARY_SWATCHES } from './assets-data.js';
import { DRAW_COLOR_SWATCHES } from './palette-data.js';

const freeze = value => {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.values(value).forEach(freeze);return Object.freeze(value);
};
const text = value => value == null ? '' : String(value);
const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const collections = new Set(['fills', 'strokes', 'selectionColors', 'pageBackground', 'drawColor', 'designPencilStrokes', 'effects', 'layoutGrids', 'styleVariableDraft', 'gradientStopColor']);
const types = [['SOLID', 'paintSolid', 'Solid'], ['GRADIENT_LINEAR', 'paintGradient', 'Gradient'], ['PATTERN', 'paintPattern', 'Pattern'], ['IMAGE', 'paintImage', 'Image'], ['VIDEO', 'paintVideo', 'Video'], ['CUSTOM', 'paintShader', 'Shader']];
const gradientTypes = [['GRADIENT_LINEAR', 'Linear'], ['GRADIENT_RADIAL', 'Radial'], ['GRADIENT_ANGULAR', 'Angular'], ['GRADIENT_DIAMOND', 'Diamond']];
const swatchSets = [{ value: 'page', label: 'On this page' }, { value: 'local', label: 'Created in this file' }, { value: 'ios', label: 'iOS and iPadOS 27', separatorBefore: true }, { value: 'team', label: "Masoud Pakbaz's team library" }, { value: 'material', label: 'Material 3 Design Kit' }, { value: 'simple', label: 'Simple Design System' }];
const adjustments = [['exposure', 'Exposure'], ['contrast', 'Contrast'], ['saturation', 'Saturation'], ['temperature', 'Temperature'], ['tint', 'Tint'], ['highlights', 'Highlights'], ['shadows', 'Shadows']];
const anchors = [['TOP_LEFT', 'Align top left'], ['TOP_CENTER', 'Align top center'], ['TOP_RIGHT', 'Align top right'], ['MIDDLE_LEFT', 'Align left'], ['MIDDLE_CENTER', 'Align center'], ['MIDDLE_RIGHT', 'Align right'], ['BOTTOM_LEFT', 'Align bottom left'], ['BOTTOM_CENTER', 'Align bottom center'], ['BOTTOM_RIGHT', 'Align bottom right']];

/** Shared picker presentation, deliberately unmounted. read(input, ui) is cold
 * unless active + an eligible editor/node/item exists. It returns frozen JSON
 * scalar DTOs only. Native record identities, histories, source versions, active
 * mode resolution and all mutations remain outside this module. Math/asset/
 * variable/style helpers are injected native owners; no source objects escape.
 *
 * itemOverride is display-only: a missing ordinary Fill/Stroke slot cannot become
 * editable except explicitly allowed native apply-style index 0. Caller must
 * validate that capability again at command/capture time. Draw tab conversion is
 * a native command; its display conversion below never writes the source.
 *
 * input: {active,node,editor:{collection,index},editable,inert?,itemOverride?,
 * variantOverride?,allowMissingPaint?,dataCollection?,dataIndex?,gradientStopIndex?,
 * activePickerTabOverride?}. ui is the readonly PaintEditorUi projection contract.
 * The native caller supplies Draw/gradientStop variant overrides and normalized
 * Effect/Page/tool pseudo-paints exactly as the existing entrance does.
 *
 * deps groups: native color/HSV/gradient/media/contrast math; variable identity
 * map/resolver, activeVariableModesForNode and variableCollectionRows; local and
 * provider style catalogs + identity/preview readers; currentPageColorSwatches;
 * shaderPresets; variablesPreviewDefinitionsUnchanged (pure native signature
 * observation). Those dependencies stay private; the DTO never transports them.
 * Catalog caching belongs to that native adapter and must use definition/content
 * revisions plus effective modes/scope/query. This module adds no stale cache.
 *
 * Intrinsic dimensions are returned; viewport measurement/placement, anchors,
 * media resources, drafts and focus/listener leases belong to the typed UI owner.
 * Library/source IDs retain native meanings. Pattern/Shader metadata controls
 * are preserved, but never described as document-renderer support.
 */
export function createPaintEditorPresentation(deps) {
  const clamp = (...args) => deps.utils.clamp(...args);
  const option = (value, label, selected, enabled = true, extra = {}) => ({ value, label, selected, enabled, ...extra });
  const field = (key, value, label, enabled, role = 'text') => ({ key, value: text(value), label, enabled, role });

  function catalog(node, editor, item, ui, variant, editable, interactive) {
    const query = text(ui.librarySearch), search = query.trim().toLowerCase();
    const sources = colorVariableLibraryFilterOptions(deps.variableLibraries || []);
    const sourceId = normalizeColorVariableLibraryFilter(ui.libraryFilter, sources);
    const sourceLabel = sources.find(entry => entry.value === sourceId)?.label || 'All libraries';
    const provider = sourceId !== 'all' && sourceId !== 'local';
    const nativeCollections = colorVariableCollectionsForFilter(deps.variableCollectionRows().filter(row => row.id !== 'unassigned' && row.isSoftDeleted !== true), sourceId);
    const modes = deps.activeVariableModesForNode(node);
    const variableId = canonicalColorVariableId(deps.variableById, paintColorVariableId(item));
    const scopes = editor.collection === 'strokes' ? ['ALL_SCOPES', 'STROKE'] : text(node.type).toUpperCase() === 'TEXT' ? ['ALL_SCOPES', 'ALL_FILLS', 'TEXT_FILL'] : deps.isPrimitiveShapeDesignSelection(node) ? ['ALL_SCOPES', 'ALL_FILLS', 'SHAPE_FILL'] : ['ALL_SCOPES', 'ALL_FILLS', 'FRAME_FILL'];
    const resolveColor = (variable, collection) => deps.variableResolver.resolveColor(variable.id, modes) || deps.variableValueColor(deps.variableValueForMode(variable, collection.modes?.[0]?.id));
    const sorted = variables => variables.slice().sort((a, b) => text(a.sortPosition) !== text(b.sortPosition) ? text(a.sortPosition) < text(b.sortPosition) ? -1 : 1 : text(a.name).localeCompare(text(b.name)));
    const groups = nativeCollections.flatMap(collection => {
      const rows = sorted(collection.variables.filter(variable => {
        if (deps.variableResolvedType(variable) !== 'COLOR' || variable.isSoftDeleted === true) return false;
        const ownScopes = Array.isArray(variable.scopes) ? variable.scopes.map(value => text(value).toUpperCase()) : [];
        const compatible = editor.collection === 'selectionColors' ? deps.selectionColorVariableIsCompatible(variable)
          : editor.collection === 'strokes' && !ownScopes.length ? variable.values?.some(entry => text(entry?.value?.type).toUpperCase() === 'ALIAS') === true
          : !ownScopes.length || ownScopes.some(value => scopes.includes(value));
        return compatible && (!search || `${collection.name || ''} ${deps.designVariableDisplayName(variable)}`.toLowerCase().includes(search));
      })).map(variable => {
        const name = text(deps.designVariableDisplayName(variable)), path = name.split('/').filter(Boolean);
        return { kind: 'variable', id: text(variable.id), group: path.slice(0, -1).join('/'), leaf: path.at(-1) || name,
          color: text(resolveColor(variable, collection) || 'rgba(255,255,255,1)'), selected: variableId === canonicalColorVariableId(deps.variableById, variable.id), enabled: editable };
      });
      return rows.length ? [{ id: text(collection.id), label: text(collection.name || 'Variables'), headingVisible: !search, rows }] : [];
    });
    const documentStyles = (provider ? [] : deps.localStyleNodes('FILL')).filter(style => sourceId !== 'local' || style.remote !== true).slice().sort((a, b) => number(a.index) - number(b.index));
    const styleSearch = normalizeStyleCatalogSearch(query);
    const styles = [...documentStyles, ...providerFillStylesForFilter(deps.providerFillStyles || [], sourceId)]
      .filter(style => variant.showLibraryStyles !== false && (!styleSearch || normalizeStyleCatalogSearch(style.name).includes(styleSearch)));
    const styleRows = styleCatalogIdentityEntries(styles).map(identity => {
      const style = identity.style, paints = deps.readPaintCollection(style, 'fills'), path = styleCatalogPathSegments(style.name || 'Color style');
      const leaf = path.at(-1) || text(style.name || 'Color style'), isProvider = style.catalogOnly === true;
      return { kind: 'style', id: text(style.id), group: path.slice(0, -1).join('/'), leaf,
        color: paints[0] ? text(deps.selectionColorStackPreview(paints)) : 'transparent', thumbnailUrl: text(style.thumbnailUrl).trim(), outlined: style.outlined === true,
        description: documentStyleDescription(style).trim(), identityMeta: text(identity.identityMeta),
        accessibleName: identity.duplicateCount > 1 ? text(identity.accessibleName) : leaf,
        provider: isProvider, applicationStatus: text(style.applicationStatus || 'preview-only'), enabled: editable,
        selected: deps.styleRefMatchesNode(editor.collection === 'selectionColors' ? node.__selectionColorStyleRef : editor.collection === 'strokes' ? node.strokeStyleRef : node.fillStyleRef, style),
        navigation: isProvider ? 'view' : 'edit', viewing: text(isProvider ? ui.providerStyleViewerId : ui.styleEditorId) === text(style.id) };
    });
    // Native 'Created in this file' swatches intentionally include the selected
    // catalog's COLOR definitions (not only variables eligible for this field).
    const localSwatches = [];
    const append = (rawColor, rawOpacity = 1) => {
      const color = deps.utils.parseColorString(rawColor, '');if (!color) return;
      const rgb = deps.rgbaParts(color), opacity = clamp((rgb.a ?? 1) * (Number.isFinite(Number(rawOpacity)) ? Number(rawOpacity) : 1), 0, 1), hex = deps.colorHexToken(color);
      localSwatches.push({ hex, ...(opacity < .999 ? { opacity, checker: true } : {}), ...(hex === '000000' ? { bordered: true } : {}) });
    };
    nativeCollections.forEach(collection => sorted(collection.variables.filter(variable => deps.variableResolvedType(variable) === 'COLOR' && variable.isSoftDeleted !== true)).forEach(variable => { const color = resolveColor(variable, collection);if (color) append(color); }));
    styles.forEach(style => deps.readPaintCollection(style, 'fills').forEach(paint => {
      if (!paint || paint.visible === false) return;
      const type = text(paint.type || 'SOLID').toUpperCase();
      if (type.startsWith('GRADIENT')) deps.gradientStopsForPaint(paint).forEach(stop => append(stop.color, paint.opacity ?? 1));
      else if (type === 'SOLID') append(deps.paintDisplayColor(paint, ''), paint.opacity ?? 1);
    }));
    const nativePreviewNames = new Set(nativeCollections.map(row => text(row.name)));
    const previewDocument = ['Primitive [ Level 1 ]', 'Tokens [ Level 3 ]', 'Mapped [ Defined Components - Level 4]', 'Theme [ State ]', 'Semantic [ Level 2 ]'].every(name => nativePreviewNames.has(name));
    return { dto: { query, sourceId, sourceLabel, sourceMenuOpen: ui.libraryMenuOpen === true,
      sourceOptions: sources.map(entry => option(entry.value, entry.label, entry.value === sourceId, interactive, { separatorBefore: entry.separatorBefore === true })),
      provider, providerControlWidth: provider ? colorVariableLibraryProviderControlWidth(sourceLabel) : null,
      selectedMenuOffset: colorVariableLibraryMenuSelectedOffset(sources, sourceId),
      grid: ui.librariesGrid === true && !search, gridToggleVisible: !search, gridRequested: ui.librariesGrid === true, gridToggleLabel: colorVariableLibraryGridToggleLabel(ui.librariesGrid === true),
      variableGroups: groups, styleRows, styleHeadingVisible: !search && styleRows.length > 0,
      emptyText: groups.length || styleRows.length ? '' : search ? 'No matching colors.' : provider ? 'No color variables in this library.' : 'No color variables in this file.',
      activeVariableId: variableId }, localSwatches, previewDocument };
  }

  function read(input, ui = {}) {
    if (input?.active !== true || !input.node || !collections.has(input.editor?.collection) || !Number.isInteger(input.editor.index) || input.editor.index < 0) return null;
    const { node, editor } = input;
    const variant = { ...deps.designColorPickerVariantForEditor(editor), ...input.variantOverride };
    const guide = editor.collection === 'layoutGrids';
    const list = guide ? deps.selectedLayoutGuides(node) : Array.isArray(node[editor.collection]) ? node[editor.collection] : [];
    const sourceItem = list[editor.index], raw = input.itemOverride || sourceItem;
    if (!raw) return null;
    const missingAllowed = input.allowMissingPaint === true && editor.index === 0 && ['fills', 'strokes'].includes(editor.collection);
    const editable = input.editable === true && input.inert !== true && (!!sourceItem || missingAllowed);
    const interactive = input.inert !== true;
    const tab = input.activePickerTabOverride || (variant.showLibrariesTab === false ? 'custom' : ui.tab || 'custom');
    const drawGradient = variant.name === 'drawColor' && tab === 'libraries';
    const item = drawGradient && !text(raw.type).toUpperCase().startsWith('GRADIENT') ? deps.defaultPaintForType('GRADIENT_LINEAR', raw) : raw;
    const color = guide ? deps.normalizeLayoutGuide(item).color : deps.paintDisplayColor(item, 'rgba(255,255,255,1)');
    const rgb = deps.rgbaParts(color), hsv = pickerHsv(rgb, ui.pickerPosition, deps.rgbToHsv), opacity = clamp(guide ? rgb.a : item.opacity ?? 1, 0, 1);
    const hueRgb = deps.hsvToRgb(hsv.h, 1, 1), thumbColor = deps.rgbaFromParts({ ...rgb, a: opacity });
    const rawType = text(guide ? 'SOLID' : item.type || 'SOLID').toUpperCase();
    const gradient = rawType.startsWith('GRADIENT'), type = gradient ? 'GRADIENT_LINEAR' : rawType, media = ['IMAGE', 'VIDEO'].includes(type), pattern = type === 'PATTERN', stopPicker = variant.name === 'gradientStop';
    const stops = deps.gradientStopsForPaint(item), stopListHeight = Math.max(64, stops.length * 32), gradientHeight = 152 + stopListHeight;
    const activeStop = clamp(Number(ui.activeGradientStop) || 0, 0, Math.max(stops.length - 1, 0));
    const model = variant.allowColorModelMenu === false ? 'hex' : ui.model || 'hex';
    const fields = [];
    if (model === 'rgb') fields.push(...[['r', rgb.r, 'Red'], ['g', rgb.g, 'Green'], ['b', rgb.b, 'Blue']].map(([key, value, label]) => field(key, value, label, editable, 'spinbutton')));
    else if (model === 'hsl') { const hsl = deps.utils.rgbToHsl(rgb);fields.push(field('h', Math.round(hsl.s ? hsl.h : hsv.h), 'Hue', editable, 'spinbutton'), field('s', Math.round(hsl.s * 100), 'Saturation', editable, 'spinbutton'), field('l', Math.round(hsl.l * 100), 'Lightness', editable, 'spinbutton')); }
    else if (model === 'hsb') fields.push(field('h', Math.round(hsv.h), 'Hue', editable, 'spinbutton'), field('s', Math.round(hsv.s * 100), 'Saturation', editable, 'spinbutton'), field('b', Math.round(hsv.v * 100), 'Brightness', editable, 'spinbutton'));
    else if (model === 'css') fields.push(field('css', opacity >= 1 ? `#${deps.colorHexToken(color)}` : thumbColor, 'CSS color', editable));
    else fields.push(field('hex', deps.colorHexToken(color), 'Color', editable, 'spinbutton'));
    if (model !== 'css') fields.push(field('opacity', Math.round(opacity * 100), 'Opacity', editable));
    const activeBlend = text(item.blendMode || 'NORMAL').toUpperCase();
    const blendGroups = APPEARANCE_BLEND_MODE_GROUPS.map(group => group.filter(entry => entry.value !== 'PASS_THROUGH').map(entry => option(entry.value, entry.label, entry.value === activeBlend, editable))).filter(group => group.length);
    const contrastNode = deps.contrastSelectionNode(node), background = deps.contrastBackgroundColorForNode(contrastNode);
    const context = { isText: text(contrastNode?.type).toUpperCase() === 'TEXT', fontSize: Number(contrastNode?.fontSize) || 0, fontWeight: Number(contrastNode?.fontWeight) || deps.fontWeightForStyle(contrastNode?.fontStyle, contrastNode?.fontWeight) };
    const category = ui.contrastCategory || 'auto', requestedLevel = ui.contrastLevel || 'AA';
    const level = deps.contrastLevelAvailable(requestedLevel, category, context) ? requestedLevel : 'AA';
    const threshold = deps.contrastThresholdForCategory(category, context, level), ratio = deps.colorContrastRatio(thumbColor, background), pass = ratio >= threshold;
    const showContrast = variant.showContrastControls !== false && !gradient && !pattern && !media;
    const assetUrl = text(deps.assetPreviewUrlForPaint(item)), videoUrl = type === 'VIDEO' ? text(deps.videoPreviewUrlForPaint(item)) : '';
    const scaleMode = imageEditorScaleMode(item), rotation = deps.imageTransformRotationDegrees(item);
    const library = catalog(node, editor, item, ui, variant, editable, interactive);
    const swatchSet = swatchSets.some(entry => entry.value === ui.swatchSet) ? ui.swatchSet : 'page';
    // This guarded native observation is read-only. Imported-signature recording
    // remains in the native catalog owner, never a projection-time UI mutation.
    const previewUnchanged = library.previewDocument && deps.variablesPreviewDefinitionsUnchanged() === true;
    const previewSwatches = key => (ASSET_LIBRARY_SWATCHES[key] || []).map(hex => ({ hex, bordered: hex === '000000' }));
    const swatches = variant.name === 'drawColor' ? DRAW_COLOR_SWATCHES : swatchSet === 'page' ? previewUnchanged ? previewSwatches('variablesPreviewPage') : deps.currentPageColorSwatches()
      : swatchSet === 'local' ? previewUnchanged ? previewSwatches('variablesPreviewLocal') : library.localSwatches.length ? library.localSwatches : deps.currentPageColorSwatches() : previewSwatches(swatchSet);
    const shaderQuery = text(ui.shaderSearch), shaderSearch = shaderQuery.trim().toLowerCase();
    const presets = (deps.shaderPresets || []).filter(preset => !shaderSearch || text(preset.name).toLowerCase().includes(shaderSearch));
    const shaderCreateVisible = !shaderSearch || 'create new'.includes(shaderSearch);
    const height = stopPicker ? 496 : drawGradient ? 81 + gradientHeight : tab === 'libraries' ? 427 : Number.isFinite(Number(variant.customHeight)) ? Number(variant.customHeight) : gradient ? 81 + gradientHeight : pattern ? 522 : media ? type === 'VIDEO' ? 453 : 577 : variant.name === 'selectionColors' ? ui.contrastOpen ? 521 : 473 : ui.contrastOpen ? 569 : 537;
    return freeze({
      target: { collection: input.dataCollection || editor.collection, sourceIndex: input.dataIndex ?? editor.index,
        gradientStopIndex: Number.isInteger(input.gradientStopIndex) ? Math.max(input.gradientStopIndex, 0) : null, createMissing: missingAllowed },
      editable, interactive, variant: { name: text(variant.name), className: text(variant.popoverClassName), nestedGradientStop: stopPicker },
      metrics: { width: 240, height, bottomGap: 16, gradientPanelHeight: gradientHeight, gradientStopsListHeight: stopListHeight },
      tabs: [option('custom', variant.customTabLabel || 'Custom', tab === 'custom', interactive), ...(variant.showLibrariesTab === false ? [] : [option('libraries', variant.librariesTabLabel || 'Libraries', tab === 'libraries', interactive)])], tab,
      body: drawGradient ? 'custom' : tab,
      create: { visible: variant.showCreateStyleAction !== false, enabled: editable, collection: ['selectionColors', 'strokes', 'layoutGrids'].includes(editor.collection) ? editor.collection : 'fills' },
      paintType: { value: rawType, visible: variant.showPaintTypeControls !== false && tab !== 'libraries', options: types.filter(([value]) => !variant.paintTypes || variant.paintTypes.includes(value)).map(([value, icon, label]) => option(value, label, value === type, editable && !(variant.allowNonSolidPaintTypes === false && value !== 'SOLID'), { icon })) },
      blend: { visible: variant.showBlendControls !== false, open: variant.showBlendControls !== false && ui.blendMenuOpen === true, value: activeBlend, groups: blendGroups },
      color: { visible: type === 'SOLID', value: text(color), opacity, hex: text(deps.colorHexToken(color)), thumbColor: text(thumbColor),
        spectrum: { x: clamp(hsv.s, 0, 1) * 208, y: (1 - clamp(hsv.v, 0, 1)) * 208, hueColor: text(deps.rgbaFromParts({ ...hueRgb, a: 1 })), thumbColor: text(deps.rgbaFromParts({ ...rgb, a: 1 })), enabled: editable },
        hue: { value: Math.round(hsv.h), min: 0, max: 359, fraction: Math.round(clamp(hsv.h, 0, 359)) / 359, enabled: editable },
        alpha: { value: Math.round(opacity * 100), min: 0, max: 100, fraction: opacity, rgb: `${rgb.r}, ${rgb.g}, ${rgb.b}`, enabled: editable },
        model: { value: model, label: colorModelLabelForValue(model), enabled: interactive && variant.allowColorModelMenu !== false, open: variant.allowColorModelMenu !== false && ui.modelMenuOpen === true, options: COLOR_MODELS.map(([value, label]) => option(value, label, value === model, interactive)), fields }, eyedropper: editable },
      contrast: { visible: showContrast, open: showContrast && ui.contrastOpen === true, detailsOpen: ui.contrastDetailsOpen === true, settingsOpen: ui.contrastSettingsOpen === true,
        foreground: text(thumbColor), background: text(background), foregroundHex: text(deps.colorHexToken(thumbColor)), backgroundHex: text(deps.colorHexToken(background)), ratio, ratioLabel: ratio.toFixed(2), threshold, pass, category, level,
        autocorrect: editable && !pass,
        categories: [['auto', deps.contrastCategoryLabel('auto', context)], ['large-text', 'Large text'], ['normal-text', 'Normal text'], ['graphics', 'Graphics']].map(([value, label]) => option(value, label, value === category, interactive)),
        levels: ['AA', 'AAA'].map(value => { const available = deps.contrastLevelAvailable(value, category, context);return option(value, deps.contrastLevelLabel(value, category, context), available && value === level, interactive && available); }) },
      gradient: gradient && !stopPicker ? { type: rawType, typeMenuOpen: ui.gradientTypeMenuOpen === true, types: gradientTypes.map(([value, label]) => option(value, label, value === rawType, editable)), activeStop,
        preview: `linear-gradient(90deg, ${stops.map(stop => `${stop.color} ${Math.round(stop.position * 100)}%`).join(', ')})`, add: editable, reverse: editable, rotate: editable,
        stops: stops.map((stop, index) => { const stopColor = stop.color || color, parts = deps.rgbaParts(stopColor);return { index, selected: index === activeStop, nestedOpen: ui.gradientStopColorOpen === index, position: number(stop.position), positionLabel: `${Math.round((stop.position || 0) * 100)}%`, color: text(stopColor), hex: text(deps.colorHexToken(stopColor)), opacity: clamp(parts.a ?? 1, 0, 1), opacityLabel: text(Math.round(clamp(parts.a ?? 1, 0, 1) * 100)), editable, remove: editable && stops.length > 1 }; }) } : null,
      media: media ? { kind: type, assetUrl, videoUrl, mediaName: text(item.mediaName), previewLabel: text(item.mediaName || 'Video preview'),
        scaleMode, scaleLabel: scaleMode.toLowerCase().replace(/^./, value => value.toUpperCase()), scaleMenuOpen: ui.mediaScaleMenuOpen === true, scaleOptions: ['FILL', 'FIT', 'CROP', 'TILE'].map(value => option(value, value.toLowerCase().replace(/^./, letter => letter.toUpperCase()), value === scaleMode, editable)),
        tileScale: { visible: type === 'IMAGE' && scaleMode === 'TILE', value: deps.roundMetric(clamp(Number(item.scale) || 1, .01, 10) * 100, 2), enabled: editable },
        filterStyle: text(deps.imageAdjustmentFilterStyle(item)), rotation: number(rotation), rotate: editable,
        uploadLabel: type === 'VIDEO' && videoUrl ? 'Replace video' : 'Upload from computer', upload: editable, makeImage: type === 'IMAGE' && interactive, makeImageAction: 'unavailable-hint',
        adjustments: type === 'VIDEO' ? [] : adjustments.map(([key, label]) => ({ key, label, value: clamp(Number(item.imageAdjustments?.[key] ?? item[`image${label}`] ?? 0) || 0, -100, 100), min: -100, max: 100, step: 1, enabled: editable })) } : null,
      pattern: pattern ? { assetUrl, color: text(color), sourcePicking: ui.patternSourcePicking === true, sourceEnabled: editable, rendererSupported: false,
        tileTypes: [['RECTANGULAR', 'Rectangular'], ['HEXAGONAL', 'Hexagonal']].map(([value, label]) => option(value, label, value === (text(item.patternTileType || item.patternTile || 'RECTANGULAR').toUpperCase() === 'HEXAGONAL' ? 'HEXAGONAL' : 'RECTANGULAR'), editable)),
        fields: [field('scale', `${Math.round(clamp(Number(item.patternScale) || 1, .01, 10) * 100)}%`, 'Scale', editable), field('spacing-x', `${Math.round(Number(item.patternSpacingX ?? item.patternSpacing?.x ?? 0) || 0)}%`, 'Spacing X', editable), field('spacing-y', `${Math.round(Number(item.patternSpacingY ?? item.patternSpacing?.y ?? 0) || 0)}%`, 'Spacing Y', editable)],
        anchors: anchors.map(([value, label]) => option(value, label, value === text(item.patternAnchor || 'TOP_LEFT').toUpperCase(), editable)) } : null,
      shader: { open: ui.shaderOpen === true, title: editor.collection === 'effects' ? 'Shader effects' : 'Shader fills', query: shaderQuery, rendererSupported: false,
        createVisible: shaderCreateVisible, createAction: 'upgrade-message', agentsAction: 'hint', upgradeOpen: ui.shaderUpgradeOpen === true,
        presets: presets.map(preset => ({ id: text(preset.id), name: text(preset.name), preview: text(preset.preview), previewSize: text(preset.previewSize), enabled: editable })), emptyText: presets.length || shaderCreateVisible ? '' : 'No matching shader fills.' },
      swatches: { visible: type === 'SOLID', set: swatchSet, label: swatchSets.find(entry => entry.value === swatchSet).label, menuOpen: ui.swatchMenuOpen === true,
        options: swatchSets.map(entry => option(entry.value, entry.label, entry.value === swatchSet, interactive, { separatorBefore: entry.separatorBefore === true })),
        rows: swatches.map(swatch => { const rgb = deps.rgbaParts(deps.utils.parseColorString(`#${swatch.hex}`, '#FFFFFF')), opacity = typeof swatch.opacity === 'number' ? swatch.opacity : 1;return { hex: text(swatch.hex), opacity, color: text(deps.rgbaFromParts({ r: rgb.r, g: rgb.g, b: rgb.b, a: opacity })), bordered: swatch.bordered === true, checker: swatch.checker === true, usageCount: Number.isFinite(Number(swatch.usageCount)) ? Number(swatch.usageCount) : null, enabled: editable }; }) },
      libraries: library.dto,
      nested: { gradientStopColorOpen: Number.isInteger(ui.gradientStopColorOpen) ? ui.gradientStopColorOpen : null,
        providerViewer: tab === 'libraries' ? providerViewer(ui.providerStyleViewerId) : null,
        styleEditorId: text(ui.styleEditorId), styleEditorDirty: ui.styleEditorDirty === true, definitionDraftOpen: ui.definitionDraftOpen === true,
        definitionKind: ui.definitionKind === 'variable' ? 'variable' : 'style', definitionAliasPickerOpen: ui.definitionAliasPickerOpen === true },
    });
  }
  function providerViewer(id) {
    const style = deps.providerFillStyleById?.get(text(id).trim());if (!style) return null;
    const paints = deps.readPaintCollection(style, 'fills'), description = text(style.description).trim();
    return { id: text(style.id), name: text(style.name), description, height: 267 + paints.length * 32 + (description ? 29 : 0), missingImageResource: style.definitionStatus === 'missing-image-resource',
      preview: paints.filter(paint => paint.visible !== false && text(paint.type).toUpperCase() !== 'IMAGE').map(paint => {
        const color = text(paint.type || 'SOLID').toUpperCase() === 'SOLID' ? deps.paintCssColorWithOpacity(paint, 'transparent') : deps.paintPreviewBackground(paint, deps.paintDisplayColor(paint, 'transparent'));
        return `linear-gradient(${color}, ${color})`;
      }).join(', ') || 'transparent',
      rows: paints.map(paint => ({ type: text(paint.type || 'SOLID').toUpperCase(), visible: paint.visible !== false, opacityLabel: text(Math.round(clamp(Number(paint.opacity ?? 1), 0, 1) * 100)), unresolvedVariable: paint.providerVariableBindingUnresolved === true,
        hex: text(deps.colorHexToken(deps.paintDisplayColor(paint, paint.providerVariableBindingUnresolved === true ? 'rgba(227,227,227,1)' : 'rgba(255,255,255,1)'))), inert: true })) };
  }
  return Object.freeze({ read });
}
