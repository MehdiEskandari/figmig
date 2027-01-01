export const viewToggles = ['pixel-grid', 'snap-pixel-grid', 'layout-guides', 'rulers', 'multiplayer-cursors', 'property-labels', 'comments', 'show-outlines', 'outlines-hidden-layers', 'outlines-object-bounds'] as const;
export type ViewToggle = typeof viewToggles[number];
export type PixelPreview = 'disabled' | '1x' | '2x';
export type ViewSubmenu = '' | 'pixel-preview' | 'outlines';
export type ZoomAction = 'zoom-in' | 'zoom-out' | 'zoom-fit' | 'zoom-50' | 'zoom-100' | 'zoom-200';
export interface ViewSnapshot {
  percent: number;
  pixelPreview: PixelPreview;
  toggles: Record<ViewToggle, boolean>;
}
// The UI owns no camera, document, rendering or persistence state. Commands
// execute in the current editor session and publish its authoritative snapshot.
export interface ViewOptionsEngine {
  snapshot(): ViewSnapshot;
  closeOtherMenus(): void;
  zoom(action: ZoomAction): void;
  setPercent(percent: number): void;
  toggle(option: ViewToggle): void;
  preview(mode: PixelPreview): void;
}
