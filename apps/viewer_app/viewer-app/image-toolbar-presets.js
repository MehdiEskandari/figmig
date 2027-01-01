export const IMAGE_TOOLBAR_CROP_PRESETS = [
  { value: 'custom', label: 'Custom', icon: 'custom' },
  { value: 'original', label: 'Original', icon: 'image' },
  { value: 'square', label: 'Square (1:1)', icon: 'square' },
  { value: 'landscape', label: 'Landscape', icon: 'landscape', submenu: [
    { value: '16:9', label: '16:9', ratio: 16 / 9 },
    { value: '4:3', label: '4:3', ratio: 4 / 3 },
    { value: '3:2', label: '3:2', ratio: 3 / 2 },
  ] },
  { value: 'portrait', label: 'Portrait', icon: 'portrait', submenu: [
    { value: '9:16', label: '9:16', ratio: 9 / 16 },
    { value: '3:4', label: '3:4', ratio: 3 / 4 },
    { value: '2:3', label: '2:3', ratio: 2 / 3 },
  ] },
];

const IMAGE_EDITOR_SCALE_MODES = new Set(['FILL', 'FIT', 'CROP', 'TILE']);

export function imageEditorScaleMode(paint = null) {
  const decodedMode = String(paint?.imageScaleMode || paint?.scaleMode || 'FILL').trim().toUpperCase();
  // fig-kiwi stores Figma's editable crop state as STRETCH plus a normalized
  // transform. Figma's picker exposes that same record as Crop; STRETCH is not
  // a user-facing option in the image scale menu.
  if (decodedMode === 'STRETCH') {
    return 'CROP';
  }
  return IMAGE_EDITOR_SCALE_MODES.has(decodedMode) ? decodedMode : 'FILL';
}
