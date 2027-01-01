import type { ImageDialogContext, ImageVectorMode } from './types';
export const IMAGE_PROMPT_SUGGESTIONS = Object.freeze([
  'Remove the background', 'Make it brighter and sharper',
  'Convert to black and white', 'Add a warm vintage look',
]);
export const sameImageDialogOwner = (a: ImageDialogContext, b: ImageDialogContext) =>
  a.scopeKey === b.scopeKey && a.pageId === b.pageId && a.ownerKey === b.ownerKey;
export const sameImageDialogSource = (a: ImageDialogContext, b: ImageDialogContext) =>
  sameImageDialogOwner(a, b) && a.sourceKey === b.sourceKey;
export const imageVectorMode = (value: string): ImageVectorMode =>
  value === 'grayscale' || value === 'black-white' ? value : 'full-color';
export const boundedImageDialogNumber = (value: number, min: number, max: number, fallback: number) =>
  Number.isFinite(value) ? Math.round(Math.min(max, Math.max(min, value))) : fallback;
