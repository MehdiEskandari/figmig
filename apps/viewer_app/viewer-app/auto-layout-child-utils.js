function token(value) {
  return String(value || '').trim().toUpperCase();
}

function axisToken(axis) {
  return token(axis) === 'HEIGHT' || token(axis) === 'VERTICAL' || token(axis) === 'Y'
    ? 'height'
    : 'width';
}

export function normalizeAutoLayoutChildSizingMode(value) {
  const valueToken = token(value);
  if ([
    'HUG',
    'HUG_CONTENT',
    'HUG_CONTENTS',
    'AUTO',
    'MIN',
    'RESIZE_TO_FIT',
    'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
  ].includes(valueToken)) {
    return 'HUG';
  }
  if (['FILL', 'FILL_CONTAINER', 'STRETCH', 'MAX'].includes(valueToken)) {
    return 'FILL';
  }
  return 'FIXED';
}

export function explicitAutoLayoutMode(node) {
  const mode = token(node?.layoutMode || node?.stackMode);
  if (mode === 'ROW') return 'HORIZONTAL';
  if (mode === 'COLUMN') return 'VERTICAL';
  if (['HORIZONTAL', 'VERTICAL', 'WRAP', 'GRID'].includes(mode)) return mode;
  return '';
}

export function autoLayoutParentOrientation(parent) {
  const mode = explicitAutoLayoutMode(parent);
  if (mode === 'VERTICAL') return 'VERTICAL';
  if (mode === 'HORIZONTAL' || mode === 'WRAP' || mode === 'GRID') return 'HORIZONTAL';
  return '';
}

function autoLayoutNodeOrientation(node) {
  const mode = explicitAutoLayoutMode(node);
  if (mode === 'VERTICAL') return 'VERTICAL';
  if (mode === 'HORIZONTAL' || mode === 'WRAP' || mode === 'GRID') return 'HORIZONTAL';
  return '';
}

function axesForOrientation(orientation) {
  return orientation === 'VERTICAL'
    ? { primaryAxis: 'height', counterAxis: 'width' }
    : { primaryAxis: 'width', counterAxis: 'height' };
}

export function resolveAutoLayoutChildContext(node, parent) {
  const parentOrientation = autoLayoutParentOrientation(parent);
  const axes = axesForOrientation(parentOrientation || 'HORIZONTAL');
  return {
    isAutoLayoutChild: !!(node && parent && parentOrientation),
    isAbsolute: token(node?.layoutPositioning || node?.positioning) === 'ABSOLUTE',
    parentOrientation,
    ...axes,
  };
}

function explicitAxisSizing(node, axis) {
  const property = axis === 'height' ? 'layoutSizingVertical' : 'layoutSizingHorizontal';
  const value = node?.[property];
  return value == null || value === ''
    ? ''
    : normalizeAutoLayoutChildSizingMode(value);
}

function intrinsicAxisSizing(node, axis) {
  const orientation = autoLayoutNodeOrientation(node);
  if (!orientation) return '';
  const { primaryAxis } = axesForOrientation(orientation);
  const value = axis === primaryAxis
    ? node?.primaryAxisSizingMode
    : node?.counterAxisSizingMode;
  return value == null || value === ''
    ? ''
    : normalizeAutoLayoutChildSizingMode(value);
}

export function effectiveAutoLayoutChildSizingMode(node, parent, axis) {
  const normalizedAxis = axisToken(axis);
  const childContext = resolveAutoLayoutChildContext(node, parent);
  if (childContext.isAutoLayoutChild && !childContext.isAbsolute) {
    if (normalizedAxis === childContext.primaryAxis && Number(node?.layoutGrow) > 0) {
      return 'FILL';
    }
    if (normalizedAxis === childContext.counterAxis && token(node?.layoutAlign) === 'STRETCH') {
      return 'FILL';
    }
  }
  return explicitAxisSizing(node, normalizedAxis)
    || intrinsicAxisSizing(node, normalizedAxis)
    || 'FIXED';
}

function setIntrinsicAxisSizing(node, axis, mode) {
  const orientation = autoLayoutNodeOrientation(node);
  if (!orientation) return;
  const { primaryAxis } = axesForOrientation(orientation);
  if (axis === primaryAxis) {
    node.primaryAxisSizingMode = mode;
  } else {
    node.counterAxisSizingMode = mode;
  }
}

export function setAutoLayoutChildSizingMode(node, parent, axis, sizingMode) {
  if (!node || typeof node !== 'object') return node;
  const normalizedAxis = axisToken(axis);
  const mode = normalizeAutoLayoutChildSizingMode(sizingMode);
  const next = { ...node };
  const childContext = resolveAutoLayoutChildContext(node, parent);
  const sizingProperty = normalizedAxis === 'height'
    ? 'layoutSizingVertical'
    : 'layoutSizingHorizontal';

  if (childContext.isAutoLayoutChild && !childContext.isAbsolute) {
    if (normalizedAxis === childContext.primaryAxis) {
      if (mode === 'FILL') {
        next.layoutGrow = Number(node.layoutGrow) > 0 ? Number(node.layoutGrow) : 1;
        delete next[sizingProperty];
        return next;
      }
      delete next.layoutGrow;
    } else if (normalizedAxis === childContext.counterAxis) {
      if (mode === 'FILL') {
        next.layoutAlign = 'STRETCH';
        delete next[sizingProperty];
        return next;
      }
      if (token(next.layoutAlign) === 'STRETCH') {
        delete next.layoutAlign;
      }
    }
  }

  next[sizingProperty] = mode;
  setIntrinsicAxisSizing(next, normalizedAxis, mode);
  return next;
}

export function materializeCanvasResizeFixedSizing(source, draft, parent = null, options = {}) {
  if (!source || !draft) return draft;
  const epsilon = Math.max(Number(options.epsilon) || 0.001, 0);
  const childContext = resolveAutoLayoutChildContext(source, parent);
  if (!autoLayoutNodeOrientation(source) && !childContext.isAutoLayoutChild) {
    return draft;
  }
  let next = draft;
  for (const axis of ['width', 'height']) {
    const before = Number(source?.[axis]);
    const after = Number(draft?.[axis]);
    if (
      !Number.isFinite(before)
      || !Number.isFinite(after)
      || Math.abs(after - before) <= epsilon
    ) {
      continue;
    }
    next = setAutoLayoutChildSizingMode(next, parent, axis, 'FIXED');
  }
  return next;
}

export function normalizeAutoLayoutChildPositioning(value) {
  return token(value) === 'ABSOLUTE' || token(value) === 'IGNORE_AUTO_LAYOUT'
    ? 'ABSOLUTE'
    : 'FLOW';
}

export function setAutoLayoutChildPositioning(node, positioning) {
  if (!node || typeof node !== 'object') return node;
  const next = { ...node };
  if (normalizeAutoLayoutChildPositioning(positioning) === 'ABSOLUTE') {
    next.layoutPositioning = 'ABSOLUTE';
    delete next.positioning;
  } else {
    delete next.layoutPositioning;
    delete next.positioning;
  }
  return next;
}
