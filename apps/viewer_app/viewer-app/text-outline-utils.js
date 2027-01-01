const fontPromiseByUrl = new Map();

function normalizedFamily(value) {
  return String(value || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .toLowerCase();
}

function numericFontWeight(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'normal') return 400;
  if (normalized === 'bold') return 700;
  const numeric = Number.parseInt(normalized, 10);
  return Number.isFinite(numeric) ? numeric : 400;
}

export function fontFaceUrlFromSource(source) {
  const match = String(source || '').match(/url\(\s*(['"]?)(.*?)\1\s*\)/i);
  return String(match?.[2] || '').trim();
}

export function selectFontFaceDescriptor(descriptors, request = {}, normalizeFamily = normalizedFamily) {
  const family = normalizeFamily(request.family);
  if (!family) return null;
  const familyMatches = (Array.isArray(descriptors) ? descriptors : [])
    .filter((descriptor) => normalizeFamily(descriptor?.family) === family);
  if (!familyMatches.length) return null;

  const requestedStyle = String(request.style || 'normal').trim().toLowerCase();
  const requestedWeight = numericFontWeight(request.weight);
  return familyMatches
    .map((descriptor, index) => {
      const style = String(descriptor?.style || 'normal').trim().toLowerCase();
      return {
        descriptor,
        index,
        stylePenalty: style === requestedStyle ? 0 : 1,
        weightDistance: Math.abs(numericFontWeight(descriptor?.weight) - requestedWeight),
      };
    })
    .sort((a, b) => (
      a.stylePenalty - b.stylePenalty
      || a.weightDistance - b.weightDistance
      || a.index - b.index
    ))[0]?.descriptor || null;
}

export async function loadOpenTypeFont(url, options = {}) {
  const resolvedUrl = String(url || '').trim();
  if (!resolvedUrl) return null;
  if (!fontPromiseByUrl.has(resolvedUrl)) {
    const moduleLoader = options.moduleLoader || (() => {
      const source = '/vendor/opentype.js/dist/opentype.module.js';
      return import(globalThis.FigmigAssets?.resolve(source) || source);
    });
    const fetchImpl = options.fetchImpl || globalThis.fetch;
    fontPromiseByUrl.set(resolvedUrl, (async () => {
      if (typeof fetchImpl !== 'function') {
        throw new Error('Font outline loading requires fetch.');
      }
      const [module, response] = await Promise.all([
        moduleLoader(),
        fetchImpl(resolvedUrl),
      ]);
      if (!response?.ok) {
        throw new Error(`Unable to load font outline source: ${resolvedUrl}`);
      }
      const opentype = module?.default || module;
      if (typeof opentype?.parse !== 'function') {
        throw new Error('OpenType parser is unavailable.');
      }
      return opentype.parse(await response.arrayBuffer());
    })().catch((error) => {
      fontPromiseByUrl.delete(resolvedUrl);
      throw error;
    }));
  }
  return fontPromiseByUrl.get(resolvedUrl);
}

export function textOutlineAdvanceWidth(font, text, fontSize, letterSpacingPx = 0) {
  const label = String(text || '');
  if (!label || typeof font?.getAdvanceWidth !== 'function') return 0;
  const spacing = Number(letterSpacingPx) || 0;
  return font.getAdvanceWidth(label, Math.max(Number(fontSize) || 0, 1), { kerning: true })
    + (Math.max(Array.from(label).length - 1, 0) * spacing);
}

function translatePath(path, dx, dy) {
  for (const command of path?.commands || []) {
    for (const key of ['x', 'x1', 'x2']) {
      if (Number.isFinite(command[key])) command[key] += dx;
    }
    for (const key of ['y', 'y1', 'y2']) {
      if (Number.isFinite(command[key])) command[key] += dy;
    }
  }
}

function roundedMetric(value) {
  return Math.round((Number(value) || 0) * 10000) / 10000;
}

export function buildTextOutlineGeometry(entries) {
  const outlined = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const entry of Array.isArray(entries) ? entries : []) {
    const text = String(entry?.text || '');
    if (!text || typeof entry?.font?.getPath !== 'function') continue;
    const path = entry.font.getPath(
      text,
      Number(entry.x) || 0,
      Number(entry.baselineY) || 0,
      Math.max(Number(entry.fontSize) || 0, 1),
      { kerning: true },
    );
    if (!path?.commands?.length || typeof path.getBoundingBox !== 'function') continue;
    const bounds = path.getBoundingBox();
    if (![bounds?.x1, bounds?.y1, bounds?.x2, bounds?.y2].every(Number.isFinite)) continue;
    minX = Math.min(minX, bounds.x1);
    minY = Math.min(minY, bounds.y1);
    maxX = Math.max(maxX, bounds.x2);
    maxY = Math.max(maxY, bounds.y2);
    outlined.push({ path, paint: entry.paint || null });
  }

  if (!outlined.length || ![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
  const width = Math.max(maxX - minX, 0.01);
  const height = Math.max(maxY - minY, 0.01);
  const vectorPaths = outlined.map(({ path, paint }) => {
    translatePath(path, -minX, -minY);
    return {
      svgPath: path.toPathData(4),
      windingRule: 'NONZERO',
      ...(paint ? { paint } : {}),
    };
  }).filter((path) => path.svgPath);
  if (!vectorPaths.length) return null;
  return {
    x: roundedMetric(minX),
    y: roundedMetric(minY),
    width: roundedMetric(width),
    height: roundedMetric(height),
    vectorPaths,
  };
}

export function buildTextGlyphOutlineGeometries(entries) {
  const geometries = [];
  for (const [entryIndex, entry] of (Array.isArray(entries) ? entries : []).entries()) {
    const text = String(entry?.text || '');
    const font = entry?.font;
    if (!text || typeof font?.getPath !== 'function' || typeof font?.getAdvanceWidth !== 'function') {
      continue;
    }
    const characters = Array.from(text);
    const fontSize = Math.max(Number(entry.fontSize) || 0, 1);
    const letterSpacingPx = Number(entry.letterSpacingPx) || 0;
    let prefix = '';
    for (const [glyphIndex, character] of characters.entries()) {
      const previousPrefix = prefix;
      prefix += character;
      const glyphAdvance = font.getAdvanceWidth(character, fontSize, { kerning: true });
      const prefixAdvance = font.getAdvanceWidth(prefix, fontSize, { kerning: true });
      if (/^\s$/u.test(character)) {
        continue;
      }
      const glyphX = (Number(entry.x) || 0)
        + (prefixAdvance - glyphAdvance)
        + (glyphIndex * letterSpacingPx);
      const path = font.getPath(
        character,
        glyphX,
        Number(entry.baselineY) || 0,
        fontSize,
        { kerning: true },
      );
      if (!path?.commands?.length || typeof path.getBoundingBox !== 'function') {
        continue;
      }
      const bounds = path.getBoundingBox();
      if (![bounds?.x1, bounds?.y1, bounds?.x2, bounds?.y2].every(Number.isFinite)) {
        continue;
      }
      const width = Math.max(bounds.x2 - bounds.x1, 0.01);
      const height = Math.max(bounds.y2 - bounds.y1, 0.01);
      translatePath(path, -bounds.x1, -bounds.y1);
      const svgPath = path.toPathData(4);
      if (!svgPath) continue;
      geometries.push({
        character,
        entryIndex,
        glyphIndex,
        sourceIndex: previousPrefix.length,
        x: roundedMetric(bounds.x1),
        y: roundedMetric(bounds.y1),
        width: roundedMetric(width),
        height: roundedMetric(height),
        vectorPaths: [{
          svgPath,
          windingRule: 'NONZERO',
          ...(entry.paint ? { paint: entry.paint } : {}),
        }],
      });
    }
  }
  return geometries;
}

export function clearTextOutlineFontCache() {
  fontPromiseByUrl.clear();
}
