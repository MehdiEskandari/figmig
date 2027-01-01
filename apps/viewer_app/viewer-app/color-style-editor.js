import {
  documentStyleNodeWithDescription,
} from './document-style-metadata.js';

function clonePaint(paint) {
  if (!paint || typeof paint !== 'object') {
    return null;
  }
  return {
    ...paint,
    ...(Array.isArray(paint.gradientStops)
      ? { gradientStops: paint.gradientStops.map((stop) => ({ ...stop })) }
      : {}),
    ...(paint.transform && typeof paint.transform === 'object'
      ? { transform: Array.isArray(paint.transform) ? [...paint.transform] : { ...paint.transform } }
      : {}),
  };
}

export function colorStyleEditorSourceSignature(styleNode) {
  return styleNode ? JSON.stringify(styleNode) : '';
}



export function defaultColorStylePaint() {
  return {
    type: 'SOLID',
    visible: true,
    opacity: 0.2,
    blendMode: 'NORMAL',
    color: 'rgba(0, 0, 0, 1)',
  };
}

export function colorStylePreviewBackground(paints, options = {}) {
  const imageUrlForPaint = typeof options.imageUrlForPaint === 'function'
    ? options.imageUrlForPaint
    : () => '';
  const backgroundForPaint = typeof options.backgroundForPaint === 'function'
    ? options.backgroundForPaint
    : () => 'transparent';
  return (Array.isArray(paints) ? paints : [])
    .filter((paint) => paint && paint.visible !== false)
    .map((paint) => {
      const paintType = String(paint.type || 'SOLID').toUpperCase();
      if (paintType === 'IMAGE') {
        const imageUrl = String(imageUrlForPaint(paint) || '');
        return imageUrl ? `url(${JSON.stringify(imageUrl)}) center / cover no-repeat` : '';
      }
      const background = String(backgroundForPaint(paint) || 'transparent');
      return paintType.startsWith('GRADIENT') || paintType === 'CUSTOM'
        ? background
        : `linear-gradient(${background}, ${background})`;
    })
    .filter(Boolean)
    // Figma paint arrays are back-to-front while CSS background lists are
    // top-first, so reverse only when serializing the preview.
    .reverse()
    .join(', ');
}

export function colorStylePaintsAfterAction(paints, action, index, value) {
  const current = Array.isArray(paints)
    ? paints.map((paint) => clonePaint(paint)).filter(Boolean)
    : [];
  if (action === 'add') {
    return [...current, defaultColorStylePaint()];
  }
  if (!Number.isInteger(index) || index < 0 || index >= current.length) {
    return current;
  }
  if (action === 'remove') {
    return current.filter((_paint, paintIndex) => paintIndex !== index);
  }
  if (action === 'toggle') {
    return current.map((paint, paintIndex) => (
      paintIndex === index ? { ...paint, visible: value === true } : paint
    ));
  }
  if (action === 'opacity') {
    const parsed = Number.parseFloat(String(value || '').replace(/[^0-9+-.]/g, ''));
    if (!Number.isFinite(parsed)) {
      return current;
    }
    const opacity = Math.min(Math.max(parsed / 100, 0), 1);
    return current.map((paint, paintIndex) => (
      paintIndex === index ? { ...paint, opacity } : paint
    ));
  }
  if (action === 'color') {
    const hex = String(value || '')
      .trim()
      .replace(/^#/, '')
      .replace(/[^0-9a-f]/gi, '')
      .slice(0, 6)
      .toUpperCase();
    if (hex.length !== 6 || String(current[index]?.type || '').toUpperCase() !== 'SOLID') {
      return current;
    }
    const red = Number.parseInt(hex.slice(0, 2), 16);
    const green = Number.parseInt(hex.slice(2, 4), 16);
    const blue = Number.parseInt(hex.slice(4, 6), 16);
    return current.map((paint, paintIndex) => (
      paintIndex === index
        ? { ...paint, color: `rgba(${red}, ${green}, ${blue}, 1)` }
        : paint
    ));
  }
  return current;
}

export function colorStyleNodeWithEditorField(styleNode, field, value) {
  if (String(styleNode?.styleType || '').toUpperCase() !== 'FILL') {
    return styleNode;
  }
  if (field === 'name') {
    return {
      ...styleNode,
      name: String(value || '').trim() || String(styleNode.name || '') || 'Color style',
    };
  }
  if (field === 'description') {
    return documentStyleNodeWithDescription(styleNode, String(value || '').trim());
  }
  return styleNode;
}
