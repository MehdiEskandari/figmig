export type NativeCropRatio = '16:9' | '4:3' | '3:2' | '9:16' | '3:4' | '2:3';
export interface NativeCropRatioPreset { value: NativeCropRatio; label: string; ratio: number }
export type NativeCropPreset =
  | { value: 'custom'; label: string; icon: 'custom' }
  | { value: 'original'; label: string; icon: 'image' }
  | { value: 'square'; label: string; icon: 'square' }
  | { value: 'landscape'; label: string; icon: 'landscape'; submenu: NativeCropRatioPreset[] }
  | { value: 'portrait'; label: string; icon: 'portrait'; submenu: NativeCropRatioPreset[] };
export const IMAGE_TOOLBAR_CROP_PRESETS: NativeCropPreset[];
export function imageEditorScaleMode(paint?: { imageScaleMode?: string; scaleMode?: string } | null): 'FILL' | 'FIT' | 'CROP' | 'TILE';
