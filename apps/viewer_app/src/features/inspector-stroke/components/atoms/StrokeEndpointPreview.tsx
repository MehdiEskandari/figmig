import { STROKE_ENDPOINT_PREVIEW_SHAPES, STROKE_ENDPOINT_MENU_SHAPES, type StrokeEndpointValue, type StrokeEndpointPath, type StrokeEndpointMenuIconName } from '../../../../../inspector/stroke-endpoint-preview-icons.js';

const paths = (value: readonly StrokeEndpointPath[]) => value.map((path, index) =>
  <path key={index} fill={path.fill} d={path.d} fillRule={path['fill-rule']} clipRule={path['clip-rule']} />);

/** Shared exact path data, expressed as JSX; no native HTML transport. */
export function StrokeEndpointPreview({ value }: { value: string }) {
  const shape = STROKE_ENDPOINT_PREVIEW_SHAPES[value as StrokeEndpointValue] || STROKE_ENDPOINT_PREVIEW_SHAPES.NONE;
  return <svg width="200" height="24" fill="none" viewBox="0 0 200 24" aria-label={shape.label} data-fpl-icon-size="24">{paths(shape.paths)}</svg>;
}
export function StrokeEndpointMenuIcon({ name }: { name?: string }) {
  const shape = STROKE_ENDPOINT_MENU_SHAPES[(name || 'strokeEndpointNone') as StrokeEndpointMenuIconName] || STROKE_ENDPOINT_MENU_SHAPES.strokeEndpointNone;
  return <svg viewBox="0 0 24 24" aria-hidden="true">{paths(shape.paths)}</svg>;
}
