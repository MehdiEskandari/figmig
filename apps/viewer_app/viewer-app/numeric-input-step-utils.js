const NUMERIC_ARROW_PROPERTIES = new Set([
  'x',
  'y',
  'width',
  'height',
  'itemSpacing',
  'counterAxisSpacing',
  'gridColumnGap',
  'gridRowGap',
  'gridColumnSpan',
  'gridRowSpan',
  'horizontal',
  'vertical',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'paddingBottom',
  'cornerRadius',
  'topLeft',
  'topRight',
  'bottomLeft',
  'bottomRight',
  'opacity',
  'strokeWeight',
  'strokeTopWeight',
  'strokeRightWeight',
  'strokeBottomWeight',
  'strokeLeftWeight',
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'paragraphSpacing',
  'paragraphIndent',
  'constraintValue',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
]);

const NUMERIC_ARROW_ACTIONS = new Set([
  'layout-padding-pair',
  'component-set-list-spacing',
  'paint-opacity',
  'export-setting-number',
]);

export function inspectorNumericArrowAdjustment(event, descriptor = {}) {
  if (event?.key !== 'ArrowUp' && event?.key !== 'ArrowDown') {
    return null;
  }
  if (event.metaKey === true || event.ctrlKey === true) {
    return null;
  }
  const property = String(descriptor.property || '');
  const action = String(descriptor.action || '');
  // Rotation is an angle control rather than an ordinary scalar. Its existing
  // Figma-specific direction/step lifecycle is owned by the Rotation handler.
  if (property === 'rotation') {
    return null;
  }
  if (action === 'export-setting-number') {
    const scale = String(descriptor.ariaValueText || '').trim().toLowerCase().endsWith('x');
    const step = scale
      ? (event.shiftKey === true ? 1 : 0.5)
      : (event.shiftKey === true ? 10 : 1);
    return {
      delta: (event.key === 'ArrowUp' ? 1 : -1) * step,
      step,
    };
  }
  if (!NUMERIC_ARROW_PROPERTIES.has(property) && !NUMERIC_ARROW_ACTIONS.has(action)) {
    return null;
  }
  const step = event.shiftKey === true ? 10 : 1;
  return {
    delta: (event.key === 'ArrowUp' ? 1 : -1) * step,
    step,
  };
}
