import { STROKE_BRUSH_FIELD_ICONS } from '../../../../../inspector/stroke-brush-field-icons.js';

export type StrokeBrushFieldIconName = keyof typeof STROKE_BRUSH_FIELD_ICONS;
export function StrokeBrushFieldIcon({ name }: { name: StrokeBrushFieldIconName }) {
  const icon = STROKE_BRUSH_FIELD_ICONS[name];
  return <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" d={icon.path} fillRule={icon.evenOdd ? 'evenodd' : undefined} clipRule={icon.evenOdd ? 'evenodd' : undefined} />
  </svg>;
}
