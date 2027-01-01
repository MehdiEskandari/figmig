export type ScaleField = 'width' | 'height' | 'factor';
export interface ScaleSnapshot {
  readonly editable: boolean;
  readonly values: Readonly<Record<ScaleField, number>>;
  readonly display: Readonly<Record<ScaleField, string>>;
  readonly anchorIndex: number;
  readonly anchors: readonly { readonly id: number; readonly label: string }[];
  readonly factorOptions: readonly number[];
}
export type ScaleCommand = { readonly kind: 'field'; readonly field: ScaleField; readonly value: number }
  | { readonly kind: 'factor'; readonly value: number } | { readonly kind: 'anchor'; readonly index: number }
  | { readonly kind: 'close' | 'interact' };
export interface ScaleOperation { readonly anchor: HTMLElement; isCurrent(): boolean }
export interface ScaleEngine {
  capture(): string | null; isCurrent(token: string): boolean; read(token: string): ScaleSnapshot | null;
  parse(field: ScaleField, value: string): number | null;
  execute(token: string, command: ScaleCommand, operation: ScaleOperation): boolean;
  release(token: string): void;
}
export interface ScaleMenu { readonly left: number; readonly top: number; readonly active: number }
