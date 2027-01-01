import {
  applyTypographyDraftToLocalTextRecord,
  fontWeightForStyle,
} from './typography-mutation-utils.js';
import { normalizeTextAutoResizeMode } from './native-text-tool-utils.js';
import { createDrawPresetsData } from './draw-presets-data.js';

const LOCAL_DRAW_BRUSH_PRESET_BY_ID = createDrawPresetsData().DRAW_BRUSH_PRESET_BY_ID;

function relativeLuminanceForBackground(backgroundColor, rgbaParts) {
  const parts = rgbaParts(backgroundColor, 'rgba(30, 30, 30, 1)');
  return ((parts.r / 255) * 0.2126) + ((parts.g / 255) * 0.7152) + ((parts.b / 255) * 0.0722);
}

export function adaptiveInkColorForBackground(backgroundColor, rgbaParts) {
  return relativeLuminanceForBackground(backgroundColor, rgbaParts) < 0.45
    ? '#FFFFFF'
    : '#1F1F1F';
}

export function adaptiveInkColorForBackgrounds(backgroundColors, rgbaParts) {
  const colors = (Array.isArray(backgroundColors) ? backgroundColors : [])
    .filter((color) => typeof color === 'string' && color.trim());
  if (!colors.length) {
    return adaptiveInkColorForBackground(undefined, rgbaParts);
  }
  const darkestColor = colors.reduce((darkest, color) => {
    return relativeLuminanceForBackground(color, rgbaParts) < relativeLuminanceForBackground(darkest, rgbaParts)
      ? color
      : darkest;
  });
  return adaptiveInkColorForBackground(darkestColor, rgbaParts);
}

export function createLocalObjectRecordUtils({
  state = {},
  pageById,
  sanitizeLocalObjectParentId,
  currentPage,
  worldRectForItem,
  currentPageBackgroundColor,
  rgbaParts,
}) {
  function localObjectKindLabel(kind) {
    return {
      frame: 'Frame',
      section: 'Section',
      slice: 'Slice',
      rectangle: 'Rectangle',
      ellipse: 'Ellipse',
      line: 'Line',
      arrow: 'Arrow',
      polygon: 'Polygon',
      star: 'Star',
      pen: 'Path',
      text: 'Text',
    }[kind] || 'Object';
  }

  function localObjectTypeForKind(kind) {
    return {
      frame: 'FRAME',
      section: 'SECTION',
      slice: 'SLICE',
      rectangle: 'RECTANGLE',
      ellipse: 'ELLIPSE',
      line: 'LINE',
      arrow: 'LINE',
      polygon: 'POLYGON',
      star: 'STAR',
      pen: 'VECTOR',
      text: 'TEXT',
    }[kind] || 'NODE';
  }

  function clonePaintEntries(paints) {
    return Array.isArray(paints)
      ? paints.filter(Boolean).map((paint) => JSON.parse(JSON.stringify(paint)))
      : [];
  }

  function localDefaultInkColor(page = currentPage()) {
    return adaptiveInkColorForBackground(currentPageBackgroundColor(page), rgbaParts);
  }

  function localSolidPaint(color) {
    return {
      type: 'SOLID',
      color,
      opacity: 1,
      visible: true,
      blendMode: 'NORMAL',
    };
  }

  function localObjectDefaultsForKind(kind, page = currentPage()) {
    if (kind === 'frame') {
      return {
        type: 'FRAME',
        opacity: 1,
        cornerRadius: 0,
        fills: [
          localSolidPaint('#FFFFFF'),
        ],
        strokes: [],
        strokeWeight: 0,
        strokeAlign: 'INSIDE',
        clipsContent: true,
      };
    }
    if (kind === 'section') {
      return {
        type: 'SECTION',
        opacity: 1,
        cornerRadius: 2,
        fills: [
          localSolidPaint('#444444'),
        ],
        strokes: [
          {
            ...localSolidPaint('#FFFFFF'),
            opacity: 0.1,
          },
        ],
        strokeWeight: 1,
        strokeAlign: 'INSIDE',
      };
    }
    if (kind === 'slice') {
      return {
        type: 'SLICE',
        opacity: 1,
        cornerRadius: 0,
        fills: [],
        strokes: [
          localSolidPaint('#0D99FF'),
        ],
        strokeWeight: 1,
        strokeAlign: 'CENTER',
      };
    }
    if (kind === 'rectangle') {
      return {
        type: 'RECTANGLE',
        opacity: 1,
        cornerRadius: 0,
        fills: [
          localSolidPaint('#D9D9D9'),
        ],
        strokes: [],
        strokeWeight: 0,
        strokeAlign: 'INSIDE',
      };
    }
    if (kind === 'ellipse') {
      return {
        type: 'ELLIPSE',
        opacity: 1,
        fills: [
          localSolidPaint('#D9D9D9'),
        ],
        strokes: [],
        strokeWeight: 0,
        strokeAlign: 'INSIDE',
      };
    }
    if (kind === 'line') {
      return {
        type: 'LINE',
        opacity: 1,
        fills: [],
        strokes: [localSolidPaint(localDefaultInkColor(page))],
        strokeWeight: 1,
        strokeAlign: 'CENTER',
      };
    }
    if (kind === 'arrow') {
      return {
        type: 'LINE',
        opacity: 1,
        fills: [],
        strokes: [localSolidPaint(localDefaultInkColor(page))],
        strokeWeight: 2,
        strokeAlign: 'CENTER',
      };
    }
    if (kind === 'polygon') {
      return {
        type: 'POLYGON',
        opacity: 1,
        pointCount: 3,
        fills: [
          localSolidPaint('#D9D9D9'),
        ],
        strokes: [],
        strokeWeight: 0,
        strokeAlign: 'INSIDE',
      };
    }
    if (kind === 'star') {
      return {
        type: 'STAR',
        opacity: 1,
        pointCount: 5,
        innerRatio: 0.382,
        fills: [
          localSolidPaint('#D9D9D9'),
        ],
        strokes: [],
        strokeWeight: 0,
        strokeAlign: 'INSIDE',
      };
    }
    if (kind === 'pen') {
      return {
        type: 'VECTOR',
        opacity: 1,
        fills: [],
        strokes: [
          localSolidPaint(localDefaultInkColor(page)),
        ],
        strokeWeight: 1,
        strokeAlign: 'CENTER',
      };
    }
    if (kind === 'text') {
      return {
        type: 'TEXT',
        opacity: 1,
        fontFamily: 'Inter',
        fontStyle: 'Regular',
        fontSize: 16,
        lineHeight: 24,
        lineHeightPx: 24,
        lineHeightUnit: 'PIXELS',
        fontWeight: 400,
        letterSpacing: 0,
        letterSpacingUnit: 'PIXELS',
        textAlignHorizontal: 'LEFT',
        textAlignVertical: 'TOP',
        textAutoResize: 'WIDTH_AND_HEIGHT',
        textCase: 'ORIGINAL',
        fills: [
          {
            type: 'SOLID',
            color: localDefaultInkColor(page),
            opacity: 1,
            visible: true,
            blendMode: 'NORMAL',
          },
        ],
      };
    }
    return {
      type: localObjectTypeForKind(kind),
      opacity: 1,
    };
  }

  function normalizeLocalObjectRecord(item) {
    if (!item || !item.id || !item.pageId || !item.kind) {
      return null;
    }
    const defaults = localObjectDefaultsForKind(item.kind, pageById.get(item.pageId) || currentPage());
    const normalized = {
      ...item,
      type: item.type || defaults.type,
    };
    if (!(typeof normalized.opacity === 'number' && Number.isFinite(normalized.opacity))) {
      normalized.opacity = defaults.opacity;
    }
    if (['rectangle', 'frame', 'section', 'slice', 'ellipse', 'polygon', 'star', 'pen', 'text'].includes(normalized.kind)) {
      // An empty stack is an authored removal; only missing/invalid paint data
      // should receive creation defaults during normalization or reload.
      normalized.fills = Array.isArray(normalized.fills)
        ? clonePaintEntries(normalized.fills)
        : clonePaintEntries(defaults.fills);
    }
    if (['rectangle', 'frame', 'section', 'slice', 'ellipse', 'polygon', 'star', 'pen', 'line', 'arrow'].includes(normalized.kind)) {
      normalized.strokes = Array.isArray(normalized.strokes)
        ? clonePaintEntries(normalized.strokes)
        : clonePaintEntries(defaults.strokes);
      normalized.strokeWeight = Number.isFinite(Number(normalized.strokeWeight))
        ? Math.max(Number(normalized.strokeWeight), 0)
        : defaults.strokeWeight;
      normalized.strokeAlign = normalized.strokeAlign || defaults.strokeAlign;
    }
    if (normalized.kind === 'text') {
      normalized.fontFamily = String(normalized.fontFamily || defaults.fontFamily || 'Inter').trim() || 'Inter';
      normalized.fontStyle = String(normalized.fontStyle || defaults.fontStyle || 'Regular').trim() || 'Regular';
      normalized.fontSize = Number.isFinite(Number(normalized.fontSize))
        ? Math.max(Number(normalized.fontSize), 1)
        : defaults.fontSize;
      const lineHeightUnit = String(normalized.lineHeightUnit || defaults.lineHeightUnit || 'PIXELS').trim().toUpperCase();
      const percentLineHeight = Number.isFinite(Number(normalized.lineHeightPercent))
        ? Number(normalized.lineHeightPercent)
        : Number(normalized.lineHeight);
      if (lineHeightUnit === 'PERCENT' && Number.isFinite(percentLineHeight) && percentLineHeight > 0) {
        normalized.lineHeightUnit = 'PERCENT';
        normalized.lineHeightPercent = percentLineHeight;
        normalized.lineHeight = percentLineHeight;
        normalized.lineHeightPx = (normalized.fontSize * percentLineHeight) / 100;
      } else if (lineHeightUnit === 'AUTO') {
        normalized.lineHeightUnit = 'AUTO';
        normalized.lineHeight = undefined;
        normalized.lineHeightPercent = undefined;
        normalized.lineHeightPx = normalized.fontSize * (4 / 3);
      } else {
        const pixelLineHeight = Number.isFinite(Number(normalized.lineHeight)) && Number(normalized.lineHeight) > 0
          ? Number(normalized.lineHeight)
          : Number(normalized.lineHeightPx);
        normalized.lineHeightUnit = 'PIXELS';
        normalized.lineHeight = Number.isFinite(pixelLineHeight) && pixelLineHeight > 0
          ? pixelLineHeight
          : defaults.lineHeight;
        normalized.lineHeightPx = normalized.lineHeight;
        normalized.lineHeightPercent = undefined;
      }
      normalized.fontWeight = Number.isFinite(Number(normalized.fontWeight))
        ? Math.max(Number(normalized.fontWeight), 100)
        : fontWeightForStyle(normalized.fontStyle, defaults.fontWeight);
      normalized.textAutoResize = normalizeTextAutoResizeMode(
        normalized.textAutoResize,
        defaults.textAutoResize,
      );
      if (normalized.textAutoResize !== 'WIDTH_AND_HEIGHT') {
        normalized.width = Number.isFinite(Number(normalized.width)) && Number(normalized.width) > 0
          ? Number(normalized.width)
          : Math.max(normalized.fontSize, 1);
        normalized.height = Number.isFinite(Number(normalized.height)) && Number(normalized.height) > 0
          ? Number(normalized.height)
          : Math.max(normalized.lineHeightPx, 1);
      }
      normalized.letterSpacing = Number.isFinite(Number(normalized.letterSpacing))
        ? Number(normalized.letterSpacing)
        : defaults.letterSpacing;
      normalized.letterSpacingUnit = String(normalized.letterSpacingUnit || defaults.letterSpacingUnit || 'PIXELS').trim().toUpperCase();
      normalized.textAlignHorizontal = String(normalized.textAlignHorizontal || defaults.textAlignHorizontal || 'LEFT').trim().toUpperCase();
      normalized.textAlignVertical = String(normalized.textAlignVertical || defaults.textAlignVertical || 'TOP').trim().toUpperCase();
      normalized.textCase = String(normalized.textCase || defaults.textCase || 'ORIGINAL').trim().toUpperCase();
    }
    if (normalized.kind === 'polygon' || normalized.kind === 'star') {
      normalized.pointCount = Number.isFinite(Number(normalized.pointCount))
        ? Math.max(Math.round(Number(normalized.pointCount)), 3)
        : defaults.pointCount;
      normalized.innerRatio = Number.isFinite(Number(normalized.innerRatio))
        ? Math.max(Math.min(Number(normalized.innerRatio), 0.95), 0.05)
        : (defaults.innerRatio || 0.382);
    }
    if (['rectangle', 'frame', 'section', 'slice', 'ellipse'].includes(normalized.kind)) {
      normalized.cornerRadius = typeof normalized.cornerRadius === 'number' && Number.isFinite(normalized.cornerRadius)
        ? Math.max(normalized.cornerRadius, 0)
        : defaults.cornerRadius;
    }
    if (normalized.kind === 'frame') {
      normalized.clipsContent = typeof normalized.clipsContent === 'boolean'
        ? normalized.clipsContent
        : defaults.clipsContent === true;
    }
    normalized.parentId = sanitizeLocalObjectParentId(normalized.parentId, normalized.id);
    return normalized;
  }

  function normalizeLocalObjectsCollection(items) {
    return Array.isArray(items)
      ? items.map((item) => normalizeLocalObjectRecord(item)).filter(Boolean)
      : [];
  }

  function inspectorNodeForLocalObject(item) {
    if (!item) {
      return null;
    }
    const bounds = worldRectForItem(item);
    if (!bounds) {
      return null;
    }
    const defaults = localObjectDefaultsForKind(item.kind, pageById.get(item.pageId) || currentPage());
    const drawBrush = item.drawTool === 'brush'
      ? LOCAL_DRAW_BRUSH_PRESET_BY_ID.get(item.brushPreset || '') || null
      : null;
    return {
      id: `local-inspector:${item.id}`,
      sourceLocalObjectId: item.id,
      ...(Array.isArray(item.layoutGrids) ? { layoutGrids: JSON.parse(JSON.stringify(item.layoutGrids)) } : {}),
      ...(Object.hasOwn(item, 'gridStyleRef') ? { gridStyleRef: item.gridStyleRef, gridStyleName: item.gridStyleName || '' } : {}),
      ...(Array.isArray(item.exportSettings) ? { exportSettings: JSON.parse(JSON.stringify(item.exportSettings)) } : {}),
      pageId: item.pageId,
      parentId: item.parentId || null,
      name: item.label || localObjectKindLabel(item.kind),
      kind: item.kind,
      type: item.type || defaults.type,
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      rotation: item.rotation || 0,
      ...(item.localPathRotationBaked === true ? { localPathRotationBaked: true } : {}),
      opacity: typeof item.opacity === 'number' && Number.isFinite(item.opacity) ? item.opacity : 1,
      blendMode: item.blendMode || defaults.blendMode || 'NORMAL',
      visible: item.visible !== false,
      locked: !!item.locked,
      mask: item.mask === true,
      points: Array.isArray(item.points) ? item.points.map((point) => ({ ...point })) : undefined,
      closed: item.closed === true,
      fills: clonePaintEntries(item.fills || defaults.fills || []),
      strokes: clonePaintEntries(item.strokes || defaults.strokes || []),
      effects: Array.isArray(item.effects) ? item.effects.map((effect) => JSON.parse(JSON.stringify(effect))) : [],
      ...(Object.hasOwn(item, 'fillStyleRef') || Object.hasOwn(item, 'fillStyleName') ? {
        fillStyleRef: item.fillStyleRef ? JSON.parse(JSON.stringify(item.fillStyleRef)) : null,
        fillStyleName: item.fillStyleName || '',
      } : {}),
      ...(Object.hasOwn(item, 'strokeStyleRef') || Object.hasOwn(item, 'strokeStyleName') ? {
        strokeStyleRef: item.strokeStyleRef ? JSON.parse(JSON.stringify(item.strokeStyleRef)) : null,
        strokeStyleName: item.strokeStyleName || '',
      } : {}),
      effectStyleRef: item.effectStyleRef
        ? JSON.parse(JSON.stringify(item.effectStyleRef))
        : null,
      effectStyleName: item.effectStyleName || '',
      strokeWeight: typeof item.strokeWeight === 'number' && Number.isFinite(item.strokeWeight) ? item.strokeWeight : (defaults.strokeWeight || 0),
      strokeAlign: item.strokeAlign || defaults.strokeAlign || 'INSIDE',
      strokeCap: item.strokeCap || defaults.strokeCap || 'NONE',
      strokeStartCap: item.strokeStartCap || item.strokeCap || defaults.strokeStartCap || defaults.strokeCap || 'NONE',
      strokeEndCap: item.strokeEndCap || item.strokeCap || defaults.strokeEndCap || defaults.strokeCap || 'NONE',
      strokeJoin: item.strokeJoin || defaults.strokeJoin || 'MITER',
      strokeDashCap: item.strokeDashCap || defaults.strokeDashCap || 'NONE',
      strokeStyleMode: item.strokeStyleMode || defaults.strokeStyleMode || 'SOLID',
      strokeType: item.strokeType || defaults.strokeType || (drawBrush ? 'BRUSH' : 'BASIC'),
      strokeDynamicFrequency: Number(item.strokeDynamicFrequency ?? defaults.strokeDynamicFrequency ?? 75),
      strokeDynamicWiggle: Number(item.strokeDynamicWiggle ?? defaults.strokeDynamicWiggle ?? 30),
      strokeDynamicSmoothen: Number(item.strokeDynamicSmoothen ?? defaults.strokeDynamicSmoothen ?? 50),
      strokeBrush: item.strokeBrush || defaults.strokeBrush || drawBrush?.label || 'Heist',
      strokeBrushDirection: item.strokeBrushDirection || defaults.strokeBrushDirection || 'FORWARD',
      strokeBrushGap: Number(item.strokeBrushGap ?? defaults.strokeBrushGap ?? 25),
      strokeBrushWiggle: Number(item.strokeBrushWiggle ?? defaults.strokeBrushWiggle ?? 0),
      strokeBrushSizeJitter: Number(item.strokeBrushSizeJitter ?? defaults.strokeBrushSizeJitter ?? 0),
      strokeBrushAngularJitter: Number(item.strokeBrushAngularJitter ?? defaults.strokeBrushAngularJitter ?? 95),
      strokeBrushRotation: Number(item.strokeBrushRotation ?? defaults.strokeBrushRotation ?? 0),
      strokeWidthProfile: item.strokeWidthProfile || defaults.strokeWidthProfile || 'UNIFORM',
      strokeWidthProfileFlipped: item.strokeWidthProfileFlipped === true,
      miterLimit: typeof item.miterLimit === 'number' && Number.isFinite(item.miterLimit) ? item.miterLimit : 4,
      dashPattern: Array.isArray(item.dashPattern) ? [...item.dashPattern] : [],
      cornerRadius: typeof item.cornerRadius === 'number' && Number.isFinite(item.cornerRadius) ? item.cornerRadius : (defaults.cornerRadius || 0),
      cornerRadii: item.cornerRadii && typeof item.cornerRadii === 'object'
        ? { ...item.cornerRadii }
        : undefined,
      layoutMode: item.layoutMode || undefined,
      layoutWrap: item.layoutWrap || undefined,
      layoutAlign: item.layoutAlign || undefined,
      layoutGrow: typeof item.layoutGrow === 'number' && Number.isFinite(item.layoutGrow) ? item.layoutGrow : undefined,
      layoutPositioning: item.layoutPositioning || undefined,
      gridColumnCount: Number(item.gridColumnCount) > 0 ? Number(item.gridColumnCount) : undefined,
      gridRowCount: Number(item.gridRowCount) > 0 ? Number(item.gridRowCount) : undefined,
      gridAutoPosition: item.gridAutoPosition == null ? undefined : item.gridAutoPosition !== false,
      gridItemsPositioning: item.gridItemsPositioning || undefined,
      gridColumnSpan: Number(item.gridColumnSpan) > 0 ? Number(item.gridColumnSpan) : undefined,
      gridRowSpan: Number(item.gridRowSpan) > 0 ? Number(item.gridRowSpan) : undefined,
      gridColumnAnchorIndex: Number.isInteger(Number(item.gridColumnAnchorIndex)) ? Number(item.gridColumnAnchorIndex) : undefined,
      gridRowAnchorIndex: Number.isInteger(Number(item.gridRowAnchorIndex)) ? Number(item.gridRowAnchorIndex) : undefined,
      gridChildHorizontalAlign: item.gridChildHorizontalAlign || undefined,
      gridChildVerticalAlign: item.gridChildVerticalAlign || undefined,
      gridColumnTrackSize: Number(item.gridColumnTrackSize) > 0 ? Number(item.gridColumnTrackSize) : undefined,
      gridRowTrackSize: Number(item.gridRowTrackSize) > 0 ? Number(item.gridRowTrackSize) : undefined,
      gridColumnTracks: Array.isArray(item.gridColumnTracks) ? item.gridColumnTracks.map((track) => ({ ...track })) : undefined,
      gridRowTracks: Array.isArray(item.gridRowTracks) ? item.gridRowTracks.map((track) => ({ ...track })) : undefined,
      primaryAxisAlignItems: item.primaryAxisAlignItems || undefined,
      counterAxisAlignItems: item.counterAxisAlignItems || undefined,
      primaryAxisAlignment: item.primaryAxisAlignment || undefined,
      counterAxisAlignment: item.counterAxisAlignment || undefined,
      primaryAxisSizingMode: item.primaryAxisSizingMode || undefined,
      counterAxisSizingMode: item.counterAxisSizingMode || undefined,
      layoutSizingHorizontal: item.layoutSizingHorizontal || undefined,
      layoutSizingVertical: item.layoutSizingVertical || undefined,
      itemSpacing: typeof item.itemSpacing === 'number' ? item.itemSpacing : undefined,
      primaryAxisSpacing: typeof item.primaryAxisSpacing === 'number' ? item.primaryAxisSpacing : undefined,
      counterAxisSpacing: typeof item.counterAxisSpacing === 'number' ? item.counterAxisSpacing : undefined,
      paddingLeft: typeof item.paddingLeft === 'number' ? item.paddingLeft : undefined,
      paddingRight: typeof item.paddingRight === 'number' ? item.paddingRight : undefined,
      paddingTop: typeof item.paddingTop === 'number' ? item.paddingTop : undefined,
      paddingBottom: typeof item.paddingBottom === 'number' ? item.paddingBottom : undefined,
      layoutStrokesIncluded: item.layoutStrokesIncluded === true,
      strokesIncludedInLayout: item.strokesIncludedInLayout === true,
      includeStrokesInLayout: item.includeStrokesInLayout === true,
      itemReverseZIndex: item.itemReverseZIndex === true,
      layoutCanvasStacking: item.layoutCanvasStacking || undefined,
      canvasStacking: item.canvasStacking || undefined,
      layoutAlignTextBaseline: item.layoutAlignTextBaseline === true,
      alignTextBaseline: item.alignTextBaseline === true,
      textBaselineAlignment: item.textBaselineAlignment || undefined,
      clipsContent: item.clipsContent === true,
      text: item.text || '',
      fontFamily: item.fontFamily || '',
      fontStyle: item.fontStyle || '',
      ...(Object.hasOwn(item, 'fontStyleVariableId') ? { fontStyleVariableId: item.fontStyleVariableId } : {}),
      ...(Object.hasOwn(item, 'boundFontStyleVariableId') ? { boundFontStyleVariableId: item.boundFontStyleVariableId } : {}),
      ...(item.kind === 'text' && Array.isArray(item.variableBindings) ? { variableBindings: JSON.parse(JSON.stringify(item.variableBindings
        .filter(binding => String(binding?.field || '').trim().toUpperCase() === 'FONT_STYLE'))) } : {}),
      fontWeight: typeof item.fontWeight === 'number' ? item.fontWeight : undefined,
      ...(typeof item.fontSlant === 'number' ? { fontSlant: item.fontSlant } : {}),
      fontSize: typeof item.fontSize === 'number' ? item.fontSize : undefined,
      lineHeight: typeof item.lineHeight === 'number' ? item.lineHeight : undefined,
      lineHeightPx: typeof item.lineHeightPx === 'number' ? item.lineHeightPx : undefined,
      lineHeightUnit: item.lineHeightUnit || undefined,
      lineHeightPercent: typeof item.lineHeightPercent === 'number' ? item.lineHeightPercent : undefined,
      letterSpacing: typeof item.letterSpacing === 'number' ? item.letterSpacing : undefined,
      letterSpacingUnit: item.letterSpacingUnit || undefined,
      textAlignHorizontal: item.textAlignHorizontal || undefined,
      textAlignVertical: item.textAlignVertical || undefined,
      textAutoResize: item.textAutoResize || undefined,
      textMetricBaseline: item.textMetricBaseline && typeof item.textMetricBaseline === 'object'
        ? { ...item.textMetricBaseline }
        : undefined,
      textDecoration: item.textDecoration || undefined,
      textDecorationStyle: item.textDecorationStyle || undefined,
      textDecorationThickness: typeof item.textDecorationThickness === 'number' ? item.textDecorationThickness : undefined,
      textDecorationOffset: typeof item.textDecorationOffset === 'number' ? item.textDecorationOffset : undefined,
      textDecorationSkipInk: item.textDecorationSkipInk === true,
      textDecorationColor: item.textDecorationColor || undefined,
      textCase: item.textCase || undefined,
      textListStyle: item.textListStyle || undefined,
      textVerticalTrim: item.textVerticalTrim || undefined,
      textTruncateEnabled: item.textTruncateEnabled === true,
      textDirection: item.textDirection || undefined,
      paragraphDirection: item.paragraphDirection || undefined,
      paragraphIndent: typeof item.paragraphIndent === 'number' ? item.paragraphIndent : undefined,
      paragraphSpacing: typeof item.paragraphSpacing === 'number' ? item.paragraphSpacing : undefined,
      ...(typeof item.listSpacing === 'number' ? { listSpacing: item.listSpacing } : {}),
      ...(item.textFeatures && typeof item.textFeatures === 'object' ? { textFeatures: JSON.parse(JSON.stringify(item.textFeatures)) } : {}),
      ...(item.textNumberStyle ? { textNumberStyle: item.textNumberStyle } : {}),
      ...(item.textPosition ? { textPosition: item.textPosition } : {}),
      hangingPunctuation: item.hangingPunctuation === true,
      hangingList: item.hangingList === true,
      textStyleRef: item.textStyleRef || undefined,
      textStyleName: item.textStyleName || undefined,
      styleName: item.styleName || undefined,
    };
  }

  function nextLocalObjectLabel(kind, pageId) {
    const objects = Array.isArray(state.localObjects) ? state.localObjects : [];
    const nextIndex = (pageId ? objects.filter((item) => item.pageId === pageId && item.kind === kind).length : 0) + 1;
    return `${localObjectKindLabel(kind)} ${nextIndex}`;
  }

  function localTextDefaultFillColor(page = currentPage()) {
    return localDefaultInkColor(page);
  }

  function localTextDefaultFills(page = currentPage()) {
    return [
      {
        type: 'SOLID',
        color: localTextDefaultFillColor(page),
        opacity: 1,
        visible: true,
        blendMode: 'NORMAL',
      },
    ];
  }

  return {
    localObjectKindLabel,
    localObjectTypeForKind,
    localSolidPaint,
    localDefaultInkColor,
    localObjectDefaultsForKind,
    clonePaintEntries,
    normalizeLocalObjectRecord,
    normalizeLocalObjectsCollection,
    inspectorNodeForLocalObject,
    applyTypographyDraftToLocalTextRecord,
    nextLocalObjectLabel,
    localTextDefaultFillColor,
    localTextDefaultFills,
  };
}
