// Native preset catalog shared by captured Paint and Effect entrances.
export const DESIGN_SHADER_FILL_PRESETS = Object.freeze([
  { id: 'mesh-gradient', name: 'Mesh gradient', preview: 'radial-gradient(circle at 24% 28%, #ffb6e6 0 12%, transparent 36%), radial-gradient(circle at 76% 32%, #8be9ff 0 10%, transparent 38%), linear-gradient(135deg, #6d49ff, #ff65a8 52%, #ffd07c)' },
  { id: 'water-caustic', name: 'Water caustic', preview: 'repeating-radial-gradient(ellipse at 35% 40%, rgba(255,255,255,.82) 0 1px, transparent 2px 10px), linear-gradient(145deg, #18b8d4, #1f6fbf)' },
  { id: 'nebula', name: 'Nebula', preview: 'radial-gradient(circle at 30% 38%, #ff7cc8, transparent 28%), radial-gradient(circle at 70% 60%, #5f79ff, transparent 35%), #171331' },
  { id: 'moire', name: 'Moire', preview: 'repeating-radial-gradient(circle at 35% 45%, #f8f8f8 0 1px, #242424 2px 5px)' },
  { id: 'fractal-noise', name: 'Fractal noise', preview: 'repeating-linear-gradient(33deg, rgba(255,255,255,.16) 0 1px, transparent 1px 4px), repeating-linear-gradient(121deg, #5f5f65 0 2px, #2c2c30 2px 5px)' },
  { id: 'clouds', name: 'Clouds', preview: 'radial-gradient(ellipse at 30% 55%, rgba(255,255,255,.9), transparent 42%), radial-gradient(ellipse at 70% 35%, rgba(255,255,255,.7), transparent 46%), #79a7db' },
  { id: 'glowing-wave', name: 'Glowing wave', preview: 'radial-gradient(ellipse at 50% 65%, transparent 28%, #4bfff0 29% 31%, transparent 32% 40%, #9b70ff 41% 44%, transparent 45%), #111426' },
  { id: 'concentric-patterns', name: 'Concentric patterns', preview: 'repeating-radial-gradient(circle at 50% 50%, #fd7aa8 0 3px, #532c75 4px 8px, #1e1636 9px 13px)' },
  { id: 'pattern-grid', name: 'Pattern grid', preview: 'linear-gradient(90deg, rgba(255,255,255,.24) 1px, transparent 1px), linear-gradient(rgba(255,255,255,.24) 1px, transparent 1px), #294767', previewSize: '12px 12px' },
 ].map(preset => Object.freeze(preset)));
