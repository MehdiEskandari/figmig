export type StrokeEndpointValue = 'NONE' | 'ROUND' | 'SQUARE' | 'ARROW_LINES' | 'ARROW_EQUILATERAL' | 'TRIANGLE_FILLED' | 'CIRCLE_FILLED' | 'DIAMOND_FILLED';
export interface StrokeEndpointPath {
  readonly fill: string;
  readonly d: string;
  readonly 'fill-rule'?: 'evenodd' | 'nonzero';
  readonly 'clip-rule'?: 'evenodd' | 'nonzero';
}
export const STROKE_ENDPOINT_PREVIEW_SHAPES: Readonly<Record<StrokeEndpointValue, Readonly<{ label: string; paths: readonly StrokeEndpointPath[] }>>>;
export type StrokeEndpointMenuIconName = 'strokeEndpointNone' | 'strokeEndpointRound' | 'strokeEndpointSquare' | 'strokeEndpointArrowLines' | 'strokeEndpointArrowEquilateral' | 'strokeEndpointTriangleFilled' | 'strokeEndpointCircleFilled' | 'strokeEndpointDiamondFilled';
export const STROKE_ENDPOINT_MENU_SHAPES: Readonly<Record<StrokeEndpointMenuIconName, Readonly<{ paths: readonly StrokeEndpointPath[] }>>>;
export const STROKE_ENDPOINT_PREVIEW_SVGS: Readonly<Record<StrokeEndpointValue, string>>;
export const STROKE_ENDPOINT_MENU_SVGS: Readonly<Record<string, string>>;
export function strokeEndpointPreviewSvg(value: unknown): string;
