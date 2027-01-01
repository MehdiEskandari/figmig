export const NATIVE_LINE_BRUSH_GROUPS = [
  ['Stretch brushes', [
    'Heist',
    'Blockbuster',
    'Grindhouse',
    'Biopic',
    'Spaghetti Western',
    'Slasher',
    'Hardboiled',
    'V\u00e9rit\u00e9',
    'Epic',
    'Screwball',
    'Rom-com',
    'Noir',
    'Propaganda',
    'Melodrama',
    'New Wave',
  ]],
  ['Scatter brushes', [
    'Bubblegum',
    'Witch house',
    'Shoegaze',
    'Honky-tonk',
    'Screamo',
    'Drone',
    'Doo-wop',
    'Spoken word',
    'Vaporwave',
    'Oi!',
  ]],
];

const SCATTER_PRESETS = Object.freeze({
  Bubblegum: { gap: 25, wiggle: 0, sizeJitter: 0, angularJitter: 95, rotation: 45 },
  'Witch house': { gap: 39, wiggle: 0, sizeJitter: 0, angularJitter: 61, rotation: 179 },
  Shoegaze: { gap: 37, wiggle: 0, sizeJitter: 11, angularJitter: 180, rotation: 0 },
  'Honky-tonk': { gap: 28, wiggle: 0, sizeJitter: 25, angularJitter: 180, rotation: 0 },
  Screamo: { gap: 45, wiggle: 0, sizeJitter: 0, angularJitter: 180, rotation: 179 },
  Drone: { gap: 51, wiggle: 6, sizeJitter: 65, angularJitter: 180, rotation: 0 },
  'Doo-wop': { gap: 31, wiggle: 0, sizeJitter: 0, angularJitter: 180, rotation: 0 },
  'Spoken word': { gap: 25, wiggle: 0, sizeJitter: 0, angularJitter: 30, rotation: 0 },
  Vaporwave: { gap: 25, wiggle: 0, sizeJitter: 30, angularJitter: 180, rotation: 0 },
  'Oi!': { gap: 25, wiggle: 0, sizeJitter: 0, angularJitter: 95, rotation: 45 },
});

export function nativeLineBrushIsScatter(brush) {
  return Object.prototype.hasOwnProperty.call(SCATTER_PRESETS, String(brush || ''));
}

export function nativeLineBrushPreset(brush) {
  const name = String(brush || 'Heist');
  return {
    brush: name,
    scatter: nativeLineBrushIsScatter(name),
    ...(SCATTER_PRESETS[name] || {}),
  };
}

export function nativeLineBrushPresetNodeFields(brush) {
  const preset = nativeLineBrushPreset(brush);
  if (!preset.scatter) {
    return {};
  }
  return {
    strokeBrushGap: preset.gap,
    strokeBrushWiggle: preset.wiggle,
    strokeBrushSizeJitter: preset.sizeJitter,
    strokeBrushAngularJitter: preset.angularJitter,
    strokeBrushRotation: preset.rotation,
  };
}

export function nativeLineBrushPreviewUrl(brush) {
  const slug = String(brush || 'Heist')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  // Source modules live in viewer-app/, while the production ESM bundle lives
  // at the route root. Resolve the application root in both actual locations.
  const directory = new URL('./', import.meta.url);
  const root = directory.pathname.endsWith('/viewer-app/') ? new URL('../', directory) : directory;
  return new URL(`assets/toolbar-draw/brushes/${slug || 'heist'}.png`, root).href;
}
