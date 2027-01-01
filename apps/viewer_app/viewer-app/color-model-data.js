export const COLOR_MODELS = [
  ['hex', 'Hex'],
  ['rgb', 'RGB'],
  ['css', 'CSS'],
  ['hsl', 'HSL'],
  ['hsb', 'HSB'],
];

export function colorModelLabelForValue(model) {
  return (COLOR_MODELS.find(([value]) => value === model) || COLOR_MODELS[0])[1];
}

// RGB loses hue at zero saturation and both hue and saturation at black.
// Keep the exact picker position for the current RGB only. A different color
// from undo, an external edit or a label entry must take precedence.
export function pickerHsv(rgb, position, rgbToHsv) {
  return position && position.r === rgb.r && position.g === rgb.g && position.b === rgb.b
    ? position.hsv : rgbToHsv(rgb);
}

export function pickerPointerHsv(hsv, kind, input, clamp) {
  return kind === 'spectrum'
    ? { h: hsv.h, s: clamp(input.x, 0, 1), v: clamp(1 - input.y, 0, 1) }
    : { ...hsv, h: clamp(input, 0, 1) * 359 };
}
