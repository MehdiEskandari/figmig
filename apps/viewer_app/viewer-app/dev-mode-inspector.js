
export const DEV_MODE_PLUGINS = Object.freeze([
  {
    id: 'figma-to-code',
    name: 'Figmig to Code',
    description: 'Generate production-ready HTML, CSS, React, and Tailwind.',
    tone: '#7c5cff',
  },
  {
    id: 'variables-to-css',
    name: 'Variables to CSS',
    description: 'Export local variables and selected colors as CSS tokens.',
    tone: '#ff7361',
  },
  {
    id: 'design-lint',
    name: 'Design Lint',
    description: 'Check spacing, color, type, and component consistency.',
    tone: '#19a974',
  },
  {
    id: 'anima',
    name: 'Anima',
    description: 'Inspect responsive behavior and developer-ready output.',
    tone: '#0d99ff',
  },
]);

function clamp(value, min, max) {
  return Math.min(Math.max(Number(value) || 0, min), max);
}

function round(value, precision = 2) {
  const multiplier = 10 ** precision;
  return Math.round((Number(value) || 0) * multiplier) / multiplier;
}

function px(value) {
  return `${round(value)}px`;
}


function colorChannels(value) {
  if (value && typeof value === 'object') {
    const raw = [value.r, value.g, value.b].map(Number);
    if (raw.every(Number.isFinite)) {
      const normalized = Math.max(...raw.map(Math.abs)) <= 1;
      return {
        r: clamp(normalized ? raw[0] * 255 : raw[0], 0, 255),
        g: clamp(normalized ? raw[1] * 255 : raw[1], 0, 255),
        b: clamp(normalized ? raw[2] * 255 : raw[2], 0, 255),
        a: clamp(value.a ?? value.alpha ?? 1, 0, 1),
      };
    }
  }
  const source = String(value || '').trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(source);
  if (hex) {
    let digits = hex[1];
    if (digits.length === 3 || digits.length === 4) {
      digits = digits.split('').map((digit) => digit + digit).join('');
    }
    if (digits.length === 6 || digits.length === 8) {
      return {
        r: Number.parseInt(digits.slice(0, 2), 16),
        g: Number.parseInt(digits.slice(2, 4), 16),
        b: Number.parseInt(digits.slice(4, 6), 16),
        a: digits.length === 8 ? Number.parseInt(digits.slice(6, 8), 16) / 255 : 1,
      };
    }
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(source);
  if (rgb) {
    const parts = rgb[1].split(',').map((part) => Number.parseFloat(part.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
      return {
        r: clamp(parts[0], 0, 255),
        g: clamp(parts[1], 0, 255),
        b: clamp(parts[2], 0, 255),
        a: clamp(Number.isFinite(parts[3]) ? parts[3] : 1, 0, 1),
      };
    }
  }
  return null;
}

function colorCss(value, opacity = 1) {
  const channels = colorChannels(value);
  if (!channels) {
    return '';
  }
  const alpha = clamp(channels.a * clamp(opacity, 0, 1), 0, 1);
  const bytes = [channels.r, channels.g, channels.b].map((channel) => Math.round(channel));
  if (alpha >= 0.999) {
    return `#${bytes.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  }
  return `rgba(${bytes[0]}, ${bytes[1]}, ${bytes[2]}, ${round(alpha, 3)})`;
}

function visiblePaints(paints) {
  return Array.isArray(paints) ? paints.filter((paint) => paint && paint.visible !== false) : [];
}

function paintCss(paint) {
  const type = String(paint?.type || 'SOLID').toUpperCase();
  if (type === 'SOLID') {
    return colorCss(paint.color, paint.opacity ?? 1);
  }
  if (type.startsWith('GRADIENT') && Array.isArray(paint?.stops) && paint.stops.length) {
    const stops = paint.stops
      .filter((stop) => stop && colorCss(stop.color, paint.opacity ?? 1))
      .map((stop, index, list) => `${colorCss(stop.color, paint.opacity ?? 1)} ${round((Number.isFinite(Number(stop.position)) ? Number(stop.position) : index / Math.max(list.length - 1, 1)) * 100)}%`);
    if (!stops.length) {
      return '';
    }
    if (type === 'GRADIENT_RADIAL' || type === 'GRADIENT_DIAMOND') {
      return `radial-gradient(circle, ${stops.join(', ')})`;
    }
    if (type === 'GRADIENT_ANGULAR') {
      return `conic-gradient(${stops.join(', ')})`;
    }
    return `linear-gradient(180deg, ${stops.join(', ')})`;
  }
  return '';
}

function normalizedCornerRadius(node) {
  if (node?.type === 'ELLIPSE' || String(node?.kind || '').toLowerCase() === 'ellipse') {
    return '50%';
  }
  const radii = node?.cornerRadii;
  const values = Array.isArray(radii)
    ? radii.slice(0, 4).map(Number)
    : radii && typeof radii === 'object'
      ? [radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft].map(Number)
      : [];
  if (values.length === 4 && values.every(Number.isFinite)) {
    return values.every((value) => Math.abs(value - values[0]) < 0.001)
      ? px(values[0])
      : values.map(px).join(' ');
  }
  return Number.isFinite(Number(node?.cornerRadius)) && Number(node.cornerRadius) !== 0
    ? px(node.cornerRadius)
    : '';
}

function paddingValues(node) {
  return [
    Number(node?.paddingTop ?? node?.stackVerticalPadding ?? 0),
    Number(node?.paddingRight ?? node?.stackHorizontalPadding ?? 0),
    Number(node?.paddingBottom ?? node?.stackVerticalPadding ?? 0),
    Number(node?.paddingLeft ?? node?.stackHorizontalPadding ?? 0),
  ].map((value) => Number.isFinite(value) ? value : 0);
}

function paddingCss(values) {
  const [top, right, bottom, left] = values;
  if (top === right && right === bottom && bottom === left) return px(top);
  if (top === bottom && right === left) return `${px(top)} ${px(right)}`;
  if (right === left) return `${px(top)} ${px(right)} ${px(bottom)}`;
  return values.map(px).join(' ');
}

function flexAlignment(value, axis = 'primary') {
  const normalized = String(value || '').toUpperCase();
  if (normalized === 'CENTER') return 'center';
  if (normalized === 'MAX' || normalized === 'END') return 'flex-end';
  if (normalized === 'SPACE_BETWEEN') return 'space-between';
  if (normalized === 'BASELINE' && axis === 'counter') return 'baseline';
  return 'flex-start';
}

function textAlign(value) {
  const normalized = String(value || 'LEFT').toLowerCase();
  return normalized === 'justified' ? 'justify' : normalized;
}

function firstVisibleColorPaint(paints) {
  return visiblePaints(paints).find((paint) => paintCss(paint)) || null;
}

function shadowCss(effect) {
  const type = String(effect?.type || '').toUpperCase();
  if (type !== 'DROP_SHADOW' && type !== 'INNER_SHADOW') return '';
  const offset = effect.offset || {};
  const inset = type === 'INNER_SHADOW' ? 'inset ' : '';
  return `${inset}${px(offset.x || 0)} ${px(offset.y || 0)} ${px(effect.radius || effect.blur || 0)} ${px(effect.spread || 0)} ${colorCss(effect.color || 'rgba(0,0,0,0.25)')}`;
}

function declaration(section, property, value) {
  return value === '' || value == null ? null : { section, property, value: String(value) };
}

export function devModeCssDeclarations(node) {
  if (!node) return [];
  const declarations = [];
  const add = (section, property, value) => {
    const next = declaration(section, property, value);
    if (next) declarations.push(next);
  };
  const hasPosition = Number.isFinite(Number(node.x)) || Number.isFinite(Number(node.y));
  if (hasPosition) {
    add('Layout', 'position', 'absolute');
    if (Number.isFinite(Number(node.x))) add('Layout', 'left', px(node.x));
    if (Number.isFinite(Number(node.y))) add('Layout', 'top', px(node.y));
  }
  if (Number.isFinite(Number(node.width))) add('Layout', 'width', px(node.width));
  if (Number.isFinite(Number(node.height))) add('Layout', 'height', px(node.height));

  const layoutMode = String(node.layoutMode || node.stackMode || '').toUpperCase();
  if (layoutMode === 'HORIZONTAL' || layoutMode === 'VERTICAL') {
    add('Layout', 'display', 'flex');
    add('Layout', 'flex-direction', layoutMode === 'VERTICAL' ? 'column' : 'row');
    add('Layout', 'gap', px(node.itemSpacing ?? node.primaryAxisSpacing ?? node.stackSpacing ?? 0));
    add('Layout', 'padding', paddingCss(paddingValues(node)));
    add('Layout', 'justify-content', flexAlignment(node.primaryAxisAlignItems, 'primary'));
    add('Layout', 'align-items', flexAlignment(node.counterAxisAlignItems, 'counter'));
  }
  if (node.clipsContent === true || node.overflow === 'HIDDEN') add('Layout', 'overflow', 'hidden');

  const fill = firstVisibleColorPaint(node.fills);
  if (fill) add('Colors', 'background', paintCss(fill));
  const stroke = firstVisibleColorPaint(node.strokes);
  if (stroke) {
    add('Colors', 'border', `${px(Math.max(Number(node.strokeWeight) || 1, 0))} solid ${paintCss(stroke)}`);
  }
  const radius = normalizedCornerRadius(node);
  if (radius) add('Appearance', 'border-radius', radius);
  if (Number.isFinite(Number(node.opacity)) && Number(node.opacity) < 0.999) {
    add('Appearance', 'opacity', round(clamp(node.opacity, 0, 1), 3));
  }
  if (Number.isFinite(Number(node.rotation)) && Math.abs(Number(node.rotation)) > 0.001) {
    add('Appearance', 'transform', `rotate(${round(node.rotation)}deg)`);
  }
  const shadows = (Array.isArray(node.effects) ? node.effects : [])
    .filter((effect) => effect && effect.visible !== false)
    .map(shadowCss)
    .filter(Boolean);
  if (shadows.length) add('Effects', 'box-shadow', shadows.join(', '));

  const isText = String(node.type || node.kind || '').toUpperCase() === 'TEXT';
  if (isText || Number.isFinite(Number(node.fontSize)) || node.fontFamily) {
    if (node.fontFamily) add('Typography', 'font-family', JSON.stringify(String(node.fontFamily)));
    if (Number.isFinite(Number(node.fontSize))) add('Typography', 'font-size', px(node.fontSize));
    if (node.fontWeight || node.fontStyle) add('Typography', 'font-weight', Number(node.fontWeight) || (/bold/i.test(String(node.fontStyle)) ? 700 : 400));
    if (node.fontStyle && /italic/i.test(String(node.fontStyle))) add('Typography', 'font-style', 'italic');
    if (Number.isFinite(Number(node.lineHeight)) && Number(node.lineHeight) > 0) {
      const raw = Number(node.lineHeight);
      add('Typography', 'line-height', px(raw <= 10 && node.fontSize ? raw * Number(node.fontSize) : raw));
    }
    if (Number.isFinite(Number(node.letterSpacing))) add('Typography', 'letter-spacing', px(node.letterSpacing));
    if (node.textAlignHorizontal) add('Typography', 'text-align', textAlign(node.textAlignHorizontal));
    const textPaint = firstVisibleColorPaint(node.fills);
    if (textPaint) add('Typography', 'color', paintCss(textPaint));
  }
  return declarations;
}

function codeSelector(node) {
  const safe = String(node?.name || node?.type || 'layer')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'layer';
  return `.${safe}`;
}

function declarationLookup(declarations) {
  return Object.fromEntries(declarations.map(({ property, value }) => [property, value]));
}

function numericCssValue(value, fallback = 0) {
  const parsed = Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function cssWithUnit(value, unit = 'px') {
  if (unit !== 'rem') return String(value);
  return String(value).replace(/(-?\d+(?:\.\d+)?)px\b/g, (_match, number) => `${round(Number(number) / 16, 4)}rem`);
}

function swiftColor(value) {
  const channels = colorChannels(value);
  if (!channels) return 'Color.clear';
  return `Color(red: ${round(channels.r / 255, 3)}, green: ${round(channels.g / 255, 3)}, blue: ${round(channels.b / 255, 3)}, opacity: ${round(channels.a, 3)})`;
}

function uiColor(value) {
  const channels = colorChannels(value);
  if (!channels) return 'UIColor.clear';
  return `UIColor(red: ${round(channels.r / 255, 3)}, green: ${round(channels.g / 255, 3)}, blue: ${round(channels.b / 255, 3)}, alpha: ${round(channels.a, 3)})`;
}

function composeColor(value) {
  const channels = colorChannels(value);
  if (!channels) return 'Color.Transparent';
  const bytes = [channels.a * 255, channels.r, channels.g, channels.b].map((channel) => Math.round(channel).toString(16).padStart(2, '0'));
  return `Color(0x${bytes.join('').toUpperCase()})`;
}

function swiftUiCode(node, properties) {
  const vertical = String(node.layoutMode || node.stackMode || '').toUpperCase() === 'VERTICAL';
  const isStack = ['HORIZONTAL', 'VERTICAL'].includes(String(node.layoutMode || node.stackMode || '').toUpperCase());
  const fill = firstVisibleColorPaint(node.fills);
  const padding = paddingValues(node);
  const lines = [isStack ? `${vertical ? 'VStack' : 'HStack'}(spacing: ${round(node.itemSpacing || 0)}) {` : 'ZStack {', '  // Layer content', '}'];
  if (Number.isFinite(Number(node.width)) || Number.isFinite(Number(node.height))) {
    lines.push(`.frame(width: ${round(node.width || 0)}, height: ${round(node.height || 0)})`);
  }
  if (padding.some((value) => value !== 0)) {
    lines.push(`.padding(EdgeInsets(top: ${padding[0]}, leading: ${padding[3]}, bottom: ${padding[2]}, trailing: ${padding[1]}))`);
  }
  if (fill) lines.push(`.background(${swiftColor(paintCss(fill))})`);
  if (properties['border-radius']) lines.push(`.clipShape(RoundedRectangle(cornerRadius: ${numericCssValue(properties['border-radius'])}))`);
  if (properties.opacity) lines.push(`.opacity(${properties.opacity})`);
  if (Number.isFinite(Number(node.rotation)) && Number(node.rotation)) lines.push(`.rotationEffect(.degrees(${round(node.rotation)}))`);
  if (Number.isFinite(Number(node.x)) || Number.isFinite(Number(node.y))) lines.push(`.position(x: ${round((Number(node.x) || 0) + (Number(node.width) || 0) / 2)}, y: ${round((Number(node.y) || 0) + (Number(node.height) || 0) / 2)})`);
  return lines.join('\n');
}

function uiKitCode(node, properties) {
  const fill = firstVisibleColorPaint(node.fills);
  const name = codeSelector(node).slice(1).replace(/-([a-z])/g, (_match, letter) => letter.toUpperCase()) || 'layer';
  const lines = [
    `let ${name} = UIView(frame: CGRect(x: ${round(node.x || 0)}, y: ${round(node.y || 0)}, width: ${round(node.width || 0)}, height: ${round(node.height || 0)}))`,
  ];
  if (fill) lines.push(`${name}.backgroundColor = ${uiColor(paintCss(fill))}`);
  if (properties['border-radius']) lines.push(`${name}.layer.cornerRadius = ${numericCssValue(properties['border-radius'])}`);
  if (properties.border) {
    lines.push(`${name}.layer.borderWidth = ${round(node.strokeWeight || 1)}`);
    const stroke = firstVisibleColorPaint(node.strokes);
    if (stroke) lines.push(`${name}.layer.borderColor = ${uiColor(paintCss(stroke))}.cgColor`);
  }
  if (properties.opacity) lines.push(`${name}.alpha = ${properties.opacity}`);
  if (Number.isFinite(Number(node.rotation)) && Number(node.rotation)) lines.push(`${name}.transform = CGAffineTransform(rotationAngle: ${round(Number(node.rotation) * Math.PI / 180, 4)})`);
  return lines.join('\n');
}

function composeCode(node, properties) {
  const fill = firstVisibleColorPaint(node.fills);
  const padding = paddingValues(node);
  const lines = ['Modifier'];
  if (Number.isFinite(Number(node.x)) || Number.isFinite(Number(node.y))) lines.push(`  .offset(x = ${round(node.x || 0)}.dp, y = ${round(node.y || 0)}.dp)`);
  if (Number.isFinite(Number(node.width)) && Number.isFinite(Number(node.height))) lines.push(`  .size(width = ${round(node.width)}.dp, height = ${round(node.height)}.dp)`);
  if (padding.some((value) => value !== 0)) lines.push(`  .padding(start = ${padding[3]}.dp, top = ${padding[0]}.dp, end = ${padding[1]}.dp, bottom = ${padding[2]}.dp)`);
  if (fill) {
    const radius = numericCssValue(properties['border-radius']);
    lines.push(`  .background(color = ${composeColor(paintCss(fill))}${radius ? `, shape = RoundedCornerShape(${radius}.dp)` : ''})`);
  }
  if (properties.opacity) lines.push(`  .alpha(${properties.opacity}f)`);
  if (Number.isFinite(Number(node.rotation)) && Number(node.rotation)) lines.push(`  .rotate(${round(node.rotation)}f)`);
  return lines.join('\n');
}

function androidXmlCode(node, properties) {
  const fill = firstVisibleColorPaint(node.fills);
  const attributes = [
    'android:layout_width="' + round(node.width || 0) + 'dp"',
    'android:layout_height="' + round(node.height || 0) + 'dp"',
  ];
  if (Number.isFinite(Number(node.x))) attributes.push(`android:translationX="${round(node.x)}dp"`);
  if (Number.isFinite(Number(node.y))) attributes.push(`android:translationY="${round(node.y)}dp"`);
  if (fill) attributes.push(`android:backgroundTint="${paintCss(fill)}"`);
  if (properties.opacity) attributes.push(`android:alpha="${properties.opacity}"`);
  if (Number.isFinite(Number(node.rotation)) && Number(node.rotation)) attributes.push(`android:rotation="${round(node.rotation)}"`);
  return `<View\n  ${attributes.join('\n  ')} />`;
}

export function devModeCodeText(node, language = 'css', unit = 'px') {
  if (!node) return '';
  const declarations = devModeCssDeclarations(node);
  const normalizedLanguage = String(language).toLowerCase();
  if (normalizedLanguage === 'json') {
    const sections = {};
    declarations.forEach(({ section, property, value }) => {
      sections[section] ||= {};
      sections[section][property] = value;
    });
    return JSON.stringify({
      id: node.sourceLocalObjectId || node.id || null,
      name: node.name || 'Layer',
      type: node.type || node.kind || 'LAYER',
      properties: sections,
    }, null, 2);
  }
  const properties = declarationLookup(declarations);
  if (normalizedLanguage === 'swiftui') return swiftUiCode(node, properties);
  if (normalizedLanguage === 'uikit') return uiKitCode(node, properties);
  if (normalizedLanguage === 'compose') return composeCode(node, properties);
  if (normalizedLanguage === 'xml') return androidXmlCode(node, properties);
  const lines = declarations.map(({ property, value }) => `  ${property}: ${cssWithUnit(value, unit)};`);
  return `${codeSelector(node)} {\n${lines.join('\n')}\n}`;
}

export function devModeSelectionColors(node) {
  if (!node) return [];
  const colors = [];
  const seen = new Set();
  const add = (source, value, opacity = 1) => {
    const css = colorCss(value, opacity);
    if (!css || seen.has(css)) return;
    seen.add(css);
    colors.push({ source, value: css, css });
  };
  const visitPaints = (label, paints) => visiblePaints(paints).forEach((paint) => {
    if (String(paint.type || 'SOLID').toUpperCase() === 'SOLID') {
      add(label, paint.color, paint.opacity ?? 1);
      return;
    }
    (paint.stops || []).forEach((stop) => add(`${label} gradient`, stop?.color, paint.opacity ?? 1));
  });
  visitPaints('Fill', node.fills);
  visitPaints('Stroke', node.strokes);
  (node.effects || []).forEach((effect) => {
    if (effect?.visible !== false && effect?.color) add('Effect', effect.color);
  });
  return colors;
}

export function devModeAssets(node) {
  const assets = [];
  visiblePaints(node?.fills).forEach((paint, index) => {
    const type = String(paint.type || '').toUpperCase();
    if (type === 'IMAGE' || type === 'VIDEO') {
      assets.push({
        name: paint.name || `${type === 'VIDEO' ? 'Video' : 'Image'} fill ${index + 1}`,
        detail: paint.imageRef || paint.imageHash || paint.videoRef || 'Embedded asset',
        type,
      });
    }
  });
  (node?.exportSettings || []).forEach((setting, index) => {
    assets.push({
      name: setting.name || `Export ${index + 1}`,
      detail: `${setting.format || 'PNG'} · ${setting.suffix || '1x'}`,
      type: 'EXPORT',
    });
  });
  if (!assets.length && node) {
    const vectorLike = String(node.type || node.kind || '').toUpperCase() === 'VECTOR'
      || Array.isArray(node.vectorPaths)
      || Array.isArray(node.fillGeometry)
      || Array.isArray(node.strokeGeometry);
    assets.push({
      name: node.name || 'Selected layer',
      detail: vectorLike ? 'Detected vector · SVG or PNG' : 'Rendered selection · PNG',
      type: vectorLike ? 'SVG' : 'PNG',
    });
  }
  return assets;
}
