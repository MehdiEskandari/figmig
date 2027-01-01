export type NativeDrawBrushId = 'heist' | 'blockbuster' | 'grindhouse' | 'biopic' | 'spaghetti-western' | 'slasher' | 'hardboiled' | 'verite' | 'epic' | 'screwball' | 'rom-com' | 'noir' | 'propaganda' | 'melodrama' | 'new-wave' | 'bubblegum' | 'witch-house' | 'shoegaze' | 'honky-tonk' | 'screamo' | 'drone' | 'doo-wop' | 'spoken-word' | 'vaporwave' | 'oi';
export type NativeDrawPencilId = 'smooth' | 'wiggle' | 'rough';
export interface NativeDrawBrushPreset {
  id: NativeDrawBrushId; label: string; previewImage: string; triggerImage?: string;
  previewPath: string; previewWidth: number; previewHeight: number;
  weightMultiplier: number; roughness: number; group?: 'scatter';
}
export interface NativeDrawPencilPreset {
  id: NativeDrawPencilId; label: string; previewImage: string;
  pointDistance: number; smoothing: number; roughness: number; cssClass: NativeDrawPencilId;
}
export interface NativeDrawPresets {
  DEFAULT_DRAW_BRUSH_PRESET_ID: NativeDrawBrushId; DEFAULT_DRAW_PENCIL_PRESET_ID: NativeDrawPencilId;
  DRAW_BRUSH_PRESETS: NativeDrawBrushPreset[]; DRAW_PENCIL_PRESETS: NativeDrawPencilPreset[];
  DRAW_BRUSH_PRESET_BY_ID: Map<NativeDrawBrushId, NativeDrawBrushPreset>;
  DRAW_PENCIL_PRESET_BY_ID: Map<NativeDrawPencilId, NativeDrawPencilPreset>;
}
/** Every caller owns fresh mutable native records; UI projections must copy them. */
export function createDrawPresetsData(): NativeDrawPresets;
