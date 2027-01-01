import type { EffectRow, EffectsPlacement } from '../inspector-effects/types';
export interface EffectStyleRow {
  readonly id: string; readonly name: string; readonly description: string; readonly sortPosition: string; readonly active: boolean;
}
export interface EffectStylesSnapshot {
  readonly editable: boolean; readonly canCreate: boolean; readonly common: boolean;
  readonly styles: readonly EffectStyleRow[]; readonly rows: readonly EffectRow[]; readonly preview: string;
  readonly editor: Readonly<{ id: string; name: string; description: string; rows: readonly EffectRow[] }> | null;
  readonly types: readonly Readonly<{ value: string; label: string }>[];
}
export type EffectStylesIntent = Readonly<{ kind: 'apply' | 'delete'; styleId: string }>
  | Readonly<{ kind: 'create'; name: string; description: string }>
  | Readonly<{ kind: 'property'; action: 'add' | 'remove' | 'visibility'; index?: number; type?: string }>
  | Readonly<{ kind: 'edit-field'; styleId: string; field: 'name' | 'description'; value: string }>
  | Readonly<{ kind: 'edit-property'; styleId: string; action: 'add' | 'remove' | 'visibility'; index?: number }>;
export interface EffectStylesOperation { readonly token: string; readonly signal: AbortSignal; isCurrent(): boolean }
export interface EffectStylesEngine {
  capture(): string | null; isCurrent(token: string): boolean;
  library(token: string): boolean;
  read(token: string, styleId?: string | null): EffectStylesSnapshot | null;
  execute(token: string, intent: EffectStylesIntent, operation: EffectStylesOperation): boolean;
  armChild(token: string, index: number | null, operation: EffectStylesOperation): boolean;
  place(token: string, kind: 'picker' | 'create' | 'edit', rect: DOMRect, expanded?: boolean, styleId?: string | null): EffectsPlacement | null;
  release(token: string): void; dispose(): void;
}
