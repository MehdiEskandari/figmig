export type EffectField = 'offset.x' | 'offset.y' | 'radius' | 'spread' | 'progressiveStart'
  | 'noiseSize.x' | 'noiseSize.y' | 'density' | 'textureSize.x' | 'textureSize.y'
  | 'lightAngle' | 'lightIntensity' | 'refraction' | 'depth' | 'dispersion' | 'frost' | 'splay' | 'hex' | 'opacity';
export interface EffectTarget { readonly index: number; readonly field: EffectField }
export interface EffectRow {
  readonly type: string; readonly label: string; readonly visible: boolean; readonly blendMode: string;
  readonly hex: string; readonly opacity: number;
  readonly fields: Readonly<Record<EffectField, Readonly<{ value: number; label: string }>>>;
  readonly blurType: string; readonly noiseType: string; readonly showShadowBehindNode: boolean; readonly clipToShape: boolean;
}
export interface EffectsSnapshot {
  readonly visible: boolean; readonly editable: boolean; readonly mixedNumericOnly: boolean; readonly styleName: string; readonly stylesOpen: boolean;
  readonly nativeSettingsIndex: number | null;
  readonly rows: readonly EffectRow[];
  readonly types: readonly Readonly<{ value: string; label: string; separatorBefore?: boolean }>[];
  readonly shaderPresets: readonly Readonly<{ id: string; name: string; preview: string; previewSize: string }>[];
  readonly blends: readonly (readonly Readonly<{ value: string; label: string }>[])[];
}
export type EffectsCommand = Readonly<{ kind: 'add' | 'detach-style' | 'remove-style' }>
  | Readonly<{ kind: 'remove' | 'visibility'; index: number }>
  | Readonly<{ kind: 'reorder'; index: number; toIndex: number }>
  | Readonly<{ kind: 'type' | 'blend'; index: number; value: string }>
  | Readonly<{ kind: 'shader-preset'; index: number; id: string }>
  | Readonly<{ kind: 'choice'; index: number; field: 'blurType' | 'noiseType'; value: string }>
  | Readonly<{ kind: 'checkbox'; index: number; field: 'showShadowBehindNode' | 'clipToShape'; value: boolean }>;
export interface EffectsOperation { readonly sectionToken: string; readonly signal: AbortSignal; isCurrent(): boolean }
export interface EffectsMenu { readonly kind: 'settings' | 'type' | 'blend'; readonly index: number; readonly anchor?: 'effect-style-create' }
export interface EffectsPlacement { readonly left: number; readonly top: number; readonly width: number; readonly height?: number }
export interface EffectsEngine {
  capture(): string | null; isCurrent(token: string): boolean; read(token: string): EffectsSnapshot | null;
  canRetainMenu?(previousToken: string, nextToken: string, menu: EffectsMenu): boolean;
  canInspectMenu?(token: string, menu: EffectsMenu): boolean;
  hasColorEditor?(token: string, index: number): boolean;
  execute(token: string, command: EffectsCommand, operation: EffectsOperation): boolean;
  begin(token: string, target: EffectTarget, operation: EffectsOperation): string | null;
  preview(token: string, gesture: string, value: string | number, operation: EffectsOperation): boolean;
  finish(token: string, gesture: string, phase: 'commit' | 'cancel', operation: EffectsOperation): boolean;
  parse(token: string, target: EffectTarget, value: string, operation: EffectsOperation): string | number | null;
  step(token: string, target: EffectTarget, value: number, direction: number, shift: boolean, operation: EffectsOperation): number | null;
  placeMenu(token: string, menu: EffectsMenu, rect: DOMRect, operation: EffectsOperation): EffectsPlacement | null;
  shaderAction?(token: string, action: 'agents' | 'upgrade', operation: EffectsOperation): boolean;
  openNative(token: string, kind: 'styles' | 'color', index: number | null, anchor: HTMLElement, operation: EffectsOperation): boolean;
  closeTransient(token: string, operation: EffectsOperation): boolean;
  release(token: string): void;
}
