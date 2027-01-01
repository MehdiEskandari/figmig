const DEFAULT_FRAME_FILL = '#FFFFFF';
const DEFAULT_SHAPE_FILL = '#D9D9D9';
const DEFAULT_LINE_STROKE = '#000000';

function solidPaint(color) {
  return {
    type: 'SOLID',
    color,
    opacity: 1,
    visible: true,
    blendMode: 'NORMAL',
  };
}

function clearLayoutSemantics(node) {
  [
    'layoutSizingHorizontal',
    'layoutSizingVertical',
    'layoutAlign',
    'layoutGrow',
    'layoutPositioning',
    'layoutWrap',
    'primaryAxisSizingMode',
    'counterAxisSizingMode',
    'primaryAxisAlignItems',
    'counterAxisAlignItems',
    'itemSpacing',
    'counterAxisSpacing',
    'paddingLeft',
    'paddingRight',
    'paddingTop',
    'paddingBottom',
  ].forEach((field) => {
    delete node[field];
  });
}

function setZeroCornerGeometry(node) {
  delete node.rectangleCornerRadii;
  node.cornerRadius = 0;
  node.cornerRadii = {
    topLeft: 0,
    topRight: 0,
    bottomRight: 0,
    bottomLeft: 0,
  };
}

function clearCornerGeometry(node) {
  delete node.cornerRadius;
  delete node.cornerRadii;
  delete node.rectangleCornerRadii;
}

export function applyNativeNodeStableDefaults(node, kind) {
  if (!node || typeof node !== 'object') {
    return node;
  }
  const normalizedKind = String(kind || node.nativeToolKind || '').trim().toLowerCase();

  node.visible = true;
  node.locked = false;
  node.opacity = 1;
  node.blendMode = 'NORMAL';
  node.mask = false;
  node.isMask = false;
  node.effects = [];
  node.constraints = { horizontal: 'MIN', vertical: 'MIN' };
  node.layoutGrids = [];
  node.exportSettings = [];
  node.reactions = [];
  clearLayoutSemantics(node);

  if (normalizedKind === 'frame') {
    node.type = 'FRAME';
    node.kind = 'FRAME';
    delete node.shapeType;
    node.fills = [solidPaint(DEFAULT_FRAME_FILL)];
    node.strokes = [];
    node.strokeWeight = 0;
    node.strokeAlign = 'INSIDE';
    node.layoutMode = 'NONE';
    node.stackMode = null;
    node.clipsContent = true;
    node.frameMaskDisabled = false;
    setZeroCornerGeometry(node);
  } else if (normalizedKind === 'rectangle') {
    node.type = 'RECTANGLE';
    node.kind = 'SHAPE';
    node.shapeType = 'RECTANGLE';
    node.fills = [solidPaint(DEFAULT_SHAPE_FILL)];
    node.strokes = [];
    node.strokeWeight = 0;
    node.strokeAlign = 'INSIDE';
    delete node.layoutMode;
    delete node.stackMode;
    delete node.clipsContent;
    delete node.frameMaskDisabled;
    setZeroCornerGeometry(node);
  } else if (normalizedKind === 'ellipse') {
    node.type = 'ELLIPSE';
    node.kind = 'SHAPE';
    node.shapeType = 'ELLIPSE';
    node.fills = [solidPaint(DEFAULT_SHAPE_FILL)];
    node.strokes = [];
    node.strokeWeight = 0;
    node.strokeAlign = 'INSIDE';
    delete node.layoutMode;
    delete node.stackMode;
    delete node.clipsContent;
    delete node.frameMaskDisabled;
    clearCornerGeometry(node);
  } else if (normalizedKind === 'line') {
    node.type = 'LINE';
    node.kind = 'SHAPE';
    node.shapeType = 'LINE';
    node.fills = [];
    node.strokes = [solidPaint(DEFAULT_LINE_STROKE)];
    node.strokeWeight = 1;
    node.strokeAlign = 'CENTER';
    node.strokeCap = 'NONE';
    node.strokeStartCap = 'NONE';
    node.strokeEndCap = 'NONE';
    node.strokeJoin = 'MITER';
    delete node.layoutMode;
    delete node.stackMode;
    delete node.clipsContent;
    delete node.frameMaskDisabled;
    clearCornerGeometry(node);
  } else if (normalizedKind === 'arrow') {
    node.type = 'LINE';
    node.kind = 'SHAPE';
    node.shapeType = 'ARROW';
    node.fills = [];
    node.strokes = [solidPaint(DEFAULT_LINE_STROKE)];
    node.strokeWeight = 2;
    node.strokeAlign = 'INSIDE';
    node.strokeCap = 'NONE';
    node.strokeStartCap = 'NONE';
    node.strokeEndCap = 'ARROW_LINES';
    node.strokeJoin = 'MITER';
    delete node.layoutMode;
    delete node.stackMode;
    delete node.clipsContent;
    delete node.frameMaskDisabled;
    clearCornerGeometry(node);
  }

  node.nativeToolKind = normalizedKind;
  return node;
}

export const NATIVE_NODE_DEFAULT_COLORS = Object.freeze({
  frameFill: DEFAULT_FRAME_FILL,
  shapeFill: DEFAULT_SHAPE_FILL,
  lineStroke: DEFAULT_LINE_STROKE,
});
