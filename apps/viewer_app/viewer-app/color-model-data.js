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
