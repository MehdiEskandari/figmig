export type VectorToolbeltKind = 'simplify' | 'offset';
export type VectorOffsetJoin = 'miter' | 'round';
/** ownerKey includes selection/route/page epoch, but not the preview's own
 * record replacement; the native transaction separately guards record identity. */
export interface VectorToolbeltContext { readonly scopeKey: string; readonly pageId: string; readonly ownerKey: string; readonly available: boolean }
export interface VectorToolbeltSession { readonly id: number; readonly kind: VectorToolbeltKind }
export interface VectorToolbeltDescriptor extends VectorToolbeltSession {
  readonly range: Readonly<{ min: number; max: number; step: number }>;
  readonly value: number; readonly join: VectorOffsetJoin; readonly canConfirm: boolean;
}
export interface VectorToolbeltOperation extends VectorToolbeltContext { isCurrent(): boolean }
export interface VectorToolbeltEngine {
  context(): VectorToolbeltContext; beforeOpen(): void;
  begin(kind: VectorToolbeltKind, operation: VectorToolbeltOperation): VectorToolbeltDescriptor | null;
  read(id: number): VectorToolbeltDescriptor | null;
  preview(id: number, controls: Readonly<{value: number; join: VectorOffsetJoin}>, operation: VectorToolbeltOperation): VectorToolbeltDescriptor | null;
  confirm(id: number, operation: VectorToolbeltOperation): boolean;
  cancel(id: number, options: {quiet: boolean}): boolean;
  failed?(error: unknown): void;
}
export interface VectorToolbeltOpenOptions { returnFocus?: HTMLElement | null }
export interface VectorToolbeltCancelOptions { quiet?: boolean; restoreFocus?: boolean }
