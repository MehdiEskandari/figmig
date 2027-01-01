export function createNodeTypeUtils({
  nodeById,
  childrenById,
  state,
  hasVectorData,
  BOOLEAN_OPERATION_VALUES = new Set(),
  SHAPE_TOOL_CONFIG = {},
  currentShapeTool,
  localObjectKindLabel = () => '',
  toolTipFormatter = defaultNumberFormatter,
}) {
  if (!nodeById || typeof nodeById.get !== 'function') {
    throw new TypeError('createNodeTypeUtils requires nodeById map');
  }
  if (!state) {
    throw new TypeError('createNodeTypeUtils requires state');
  }

  function fmt(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString() : '-';
  }

  function shortType(value) {
    return value ? value.replace(/_/g, ' ') : 'UNKNOWN';
  }

  function nodeKindValue(node) {
    return node?.kind || '';
  }

  function symbolChildIds(nodeId) {
    return (childrenById?.get?.(nodeId) || []).filter((childId) => nodeById.get(childId)?.type === 'SYMBOL');
  }

  function isComponentSetNode(node) {
    return !!(
      node &&
      (
        nodeKindValue(node) === 'COMPONENT_SET' ||
        (
          node.type === 'FRAME' &&
          (node.componentPropDefs || []).length &&
          symbolChildIds(node.id).length
        )
      )
    );
  }

  function isVariantNode(node) {
    return !!(
      node &&
      (
        nodeKindValue(node) === 'VARIANT' ||
        (
          node.type === 'SYMBOL' &&
          isComponentSetNode(node.parentId ? nodeById.get(node.parentId) : null)
        )
      )
    );
  }

  function isPersistentComponentLabelNode(node) {
    return !!(
      node
      && (
        isComponentSetNode(node)
        || node.type === 'COMPONENT'
        || node.type === 'COMPONENT_SET'
        || (node.type === 'SYMBOL' && !isVariantNode(node))
      )
    );
  }

  function restingSelectionMetadataVisible(node) {
    // Live Figma keeps an imported instance's resting canvas selection to its
    // purple bounds/handles. The instance name and dimensions remain available
    // in Layers/Design, but are not duplicated as canvas label/badge chrome.
    return String(node?.type || '').trim().toUpperCase() !== 'INSTANCE';
  }

  function normalizeBooleanOperation(value) {
    const token = String(value || '').trim().toUpperCase();
    // fig-kiwi stores Figma's UI-facing Exclude operation as XOR. Keep one
    // canonical editor/render token so decoded and locally-created Boolean
    // groups take the same recursive composition path.
    if (token === 'XOR') {
      return 'EXCLUDE';
    }
    return BOOLEAN_OPERATION_VALUES?.has?.(token) ? token : 'UNION';
  }

  function booleanOperationLabel(value) {
    const operation = normalizeBooleanOperation(value);
    if (operation === 'SUBTRACT') {
      return 'Subtract';
    }
    if (operation === 'INTERSECT') {
      return 'Intersect';
    }
    if (operation === 'EXCLUDE') {
      return 'Exclude';
    }
    return 'Union';
  }

  function booleanOperationNodeName(value) {
    return booleanOperationLabel(value);
  }

  function isBooleanGroupNode(node) {
    return !!(node && (node.type === 'BOOLEAN_OPERATION' || node.isBooleanGroup === true));
  }

  function booleanOperationOwnsVisualResult(node) {
    return !!(
      isBooleanGroupNode(node)
      && (hasVectorData?.(node) || node.booleanVisualResult === true)
    );
  }

  function isShapeNode(node) {
    return !!node && (
      nodeKindValue(node) === 'SHAPE' ||
      ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'LINE', 'ELLIPSE', 'RECTANGLE', 'ROUNDED_RECTANGLE'].includes(node.type)
    );
  }

  function isFrameToolTarget(node) {
    return !!node && ['FRAME', 'CANVAS'].includes(node.type);
  }

  function isPenToolTarget(node) {
    return !!node && (node.type === 'VECTOR' || node.type === 'BOOLEAN_OPERATION' || hasVectorData?.(node));
  }

  function isShapeToolTarget(node, shapeId = state.activeShape) {
    const shape = SHAPE_TOOL_CONFIG?.[shapeId];
    if (!node || !shape || shape.drawable === false) {
      return false;
    }
    const shapeType = String(node.shapeType || node.nativeToolKind || '').trim().toUpperCase();
    if (shapeId === 'arrow') {
      return node.type === 'LINE' || shapeType === 'ARROW';
    }
    return shape.matches.has(node.type) || shape.matches.has(shapeType);
  }

  function findMatchingAncestor(nodeId, matcher) {
    let current = nodeId ? nodeById.get(nodeId) : null;
    while (current) {
      if (matcher(current)) {
        return current.id;
      }
      current = current.parentId ? nodeById.get(current.parentId) : null;
    }
    return null;
  }

  function resolveSelectionForActiveTool(nodeId) {
    if (!nodeId) {
      return null;
    }
    if (state.activeTool === 'move') {
      return nodeId;
    }
    if (state.activeTool === 'frame') {
      return findMatchingAncestor(nodeId, isFrameToolTarget);
    }
    if (state.activeTool === 'shape') {
      if (currentShapeTool?.().drawable === false) {
        return nodeId;
      }
      return findMatchingAncestor(nodeId, (node) => isShapeToolTarget(node, state.activeShape));
    }
    if (state.activeTool === 'pen') {
      return findMatchingAncestor(nodeId, isPenToolTarget);
    }
    if (state.activeTool === 'text') {
      return findMatchingAncestor(nodeId, (node) => node.type === 'TEXT');
    }
    return nodeId;
  }

  function toolMissMessage() {
    if (state.activeTool === 'shape') {
      if (currentShapeTool?.().drawable === false) {
        return 'Image/video placement is not available in this local viewer yet.';
      }
      const shapeName = currentShapeTool?.().label || toolTipFormatter('shape');
      return `No ${String(shapeName).toLowerCase()} layer under the cursor.`;
    }
    return {
      frame: 'No frame or page container was found for that click.',
      pen: 'No vector path was found under the cursor.',
      text: 'No text layer was found under the cursor.',
    }[state.activeTool] || 'Nothing matched the active tool.';
  }

  function nodeKind(node) {
    if (!node) {
      return 'LAYER';
    }
    if (node.kind) {
      const localKindLabel = localObjectKindLabel(node.kind);
      return localKindLabel === 'Object' ? shortType(node.kind) : localKindLabel;
    }
    if (isComponentSetNode(node)) {
      return 'COMPONENT SET';
    }
    if (isVariantNode(node)) {
      return 'VARIANT';
    }
    if (node.type === 'SYMBOL') {
      return 'COMPONENT';
    }
    if (node.type === 'INSTANCE') {
      return 'INSTANCE';
    }
    if (isBooleanGroupNode(node)) {
      return 'BOOLEAN';
    }
    if (node.type === 'TEXT') {
      return 'TEXT';
    }
    if (node.type === 'GROUP') {
      return 'GROUP';
    }
    if (node.type === 'FRAME') {
      return 'FRAME';
    }
    if (isShapeNode(node)) {
      return 'SHAPE';
    }
    return shortType(node.type);
  }

  function layerGlyph(node) {
    const glyphs = {
      'COMPONENT SET': 'CS',
      VARIANT: 'VR',
      COMPONENT: 'CP',
      INSTANCE: 'IN',
      BOOLEAN: 'BO',
      FRAME: 'FR',
      GROUP: 'GR',
      TEXT: 'TX',
      SHAPE: 'SH',
      IMAGE: 'IM',
    };
    return glyphs[nodeKind(node)] || 'LY';
  }

  function textAutoResizeLabel(value) {
    if (value === 'WIDTH_AND_HEIGHT') {
      return 'Auto width';
    }
    if (value === 'HEIGHT') {
      return 'Auto height';
    }
    return 'Fixed';
  }

  function nodeHasVideoPaint(node) {
    return !!(
      node
      && Array.isArray(node.fills)
      && node.fills.some((paint) => String(paint?.type || '').trim().toUpperCase() === 'VIDEO')
    );
  }

  function layerIconKey(node) {
    if (!node) {
      return 'shape';
    }
    if (node.mask === true || node.isMask === true) {
      return 'mask';
    }
    const shapeType = String(node.shapeType || node.nativeToolKind || '').trim().toUpperCase();
    if (isComponentSetNode(node)) {
      return 'component-set';
    }
    if (isVariantNode(node)) {
      return 'variant';
    }
    if (node.type === 'SYMBOL') {
      return 'component';
    }
    if (node.type === 'INSTANCE') {
      return 'instance';
    }
    if (isBooleanGroupNode(node)) {
      return 'boolean';
    }
    if (node.type === 'TEXT' && (node.textOnPath === true || String(node.shapeType || '').toUpperCase() === 'TEXT_ON_PATH')) {
      return 'text-on-path';
    }
    if (node.type === 'TEXT' || node.fontFamily) {
      return 'text';
    }
    const layoutMode = String(node.layoutMode || node.stackMode || '').toUpperCase();
    if (layoutMode === 'VERTICAL') {
      return 'auto-layout-vertical';
    }
    if (layoutMode === 'HORIZONTAL' || layoutMode === 'WRAP') {
      if (String(node.counterAxisAlignItems || '').toUpperCase() === 'CENTER') {
        return 'auto-layout-horizontal-center';
      }
      return 'auto-layout-horizontal';
    }
    if (layoutMode === 'GRID') {
      return 'auto-layout-grid';
    }
    if (node.type === 'SECTION' || node.kind === 'section') {
      return 'section';
    }
    if (node.type === 'SLICE' || node.kind === 'slice') {
      return 'slice';
    }
    if (node.type === 'FRAME') {
      return 'frame';
    }
    if (node.type === 'GROUP') {
      return 'group';
    }
    if (nodeHasVideoPaint(node)) {
      return 'video';
    }
    if (
      node.type === 'IMAGE'
      || (Array.isArray(node.fills) && node.fills.some((paint) => (
        paint?.visible !== false
        && String(paint?.type || '').trim().toUpperCase() === 'IMAGE'
      )))
    ) {
      return 'image';
    }
    if (node.type === 'ELLIPSE') {
      return 'ellipse';
    }
    if (shapeType === 'POLYGON') {
      return 'polygon';
    }
    if (shapeType === 'STAR') {
      return 'star';
    }
    if (shapeType === 'LINE' || shapeType === 'ARROW') {
      return 'line';
    }
    if (node.type === 'RECTANGLE' || node.type === 'ROUNDED_RECTANGLE' || node.kind === 'rectangle') {
      return 'rectangle';
    }
    if (node.type === 'LINE') {
      return 'line';
    }
    if (node.type === 'VECTOR' || node.type === 'BOOLEAN_OPERATION') {
      return 'vector';
    }
    return 'shape';
  }

  return {
    fmt,
    shortType,
    nodeKindValue,
    symbolChildIds,
    isComponentSetNode,
    isVariantNode,
    isPersistentComponentLabelNode,
    restingSelectionMetadataVisible,
    normalizeBooleanOperation,
    booleanOperationLabel,
    booleanOperationNodeName,
    isBooleanGroupNode,
    booleanOperationOwnsVisualResult,
    isShapeNode,
    isFrameToolTarget,
    isPenToolTarget,
    isShapeToolTarget,
    findMatchingAncestor,
    resolveSelectionForActiveTool,
    toolMissMessage,
    nodeKind,
    layerGlyph,
    textAutoResizeLabel,
    nodeHasVideoPaint,
    layerIconKey,
  };
}

function defaultNumberFormatter(value) {
  return String(value || '').toLowerCase();
}
