export type GuideField = 'size' | 'count' | 'margin' | 'gutter' | 'hex' | 'opacity';
export interface GuideTarget { readonly index: number; readonly field: GuideField }
export interface GuideRow {
  readonly type: 'GRID' | 'COLUMNS' | 'ROWS'; readonly alignment: string; readonly visible: boolean;
  readonly label: string; readonly color: string; readonly hex: string; readonly opacity: number;
  readonly fields: Readonly<Record<GuideField, Readonly<{ value: string; numeric: number | null; bound: boolean; bindingId: string }>>>;
}
export interface GuidesSnapshot {
  readonly visible: boolean; readonly editable: boolean; readonly mixed: boolean; readonly styleName: string;
  readonly rows: readonly GuideRow[];
  readonly styles: readonly Readonly<{ id: string; name: string; active: boolean }>[];
  readonly variables: readonly Readonly<{ id: string; name: string; collection: string; value: string }>[];
  readonly canApplyStyle: boolean;
}
export type GuideCommand = Readonly<{ kind: 'add' | 'detach-style' }>
  | Readonly<{ kind: 'remove' | 'visibility'; index: number }>
  | Readonly<{ kind: 'type' | 'alignment'; index: number; value: string }>
  | Readonly<{ kind: 'apply-style'; id: string }>
  | Readonly<{ kind: 'bind'; index: number; field: GuideField; id: string }>
  | Readonly<{ kind: 'detach-variable'; index: number; field: GuideField }>;
export interface GuideMenu { readonly kind: 'settings' | 'type' | 'alignment' | 'variables' | 'styles'; readonly index: number; readonly field?: GuideField; readonly parent?: boolean }
export interface GuideOperation { readonly sectionToken: string; readonly signal: AbortSignal; isCurrent(): boolean }
export interface GuidePlacement { readonly left: number; readonly top: number; readonly width: number; readonly height: number }
export interface GuideVariableDraft { readonly collectionId: string; readonly name: string; readonly value: string }
export interface GuideVariableCreation extends GuideVariableDraft {
  readonly id: string; readonly index: number; readonly field: GuideField;
  readonly collections: readonly Readonly<{ id: string; name: string }>[];
}
export type GuideVariableCreateError = 'retired' | 'collection' | 'name' | 'duplicate' | 'value' | 'binding';
export interface GuideVariableCreateResult { readonly accepted: boolean; readonly error: GuideVariableCreateError | null }
export interface GuidesEngine {
  capture(): string | null; isCurrent(token: string): boolean; read(token: string): GuidesSnapshot | null;
  execute(token: string, command: GuideCommand, operation: GuideOperation): boolean;
  begin(token: string, target: GuideTarget, operation: GuideOperation): string | null;
  preview(token: string, gesture: string, value: string | number, operation: GuideOperation): boolean;
  finish(token: string, gesture: string, phase: 'commit' | 'cancel', operation: GuideOperation): boolean;
  parse(token: string, target: GuideTarget, value: string, operation: GuideOperation): number | string | null;
  placeMenu(token: string, menu: GuideMenu, rect: DOMRect, operation: GuideOperation): GuidePlacement | null;
  openNative(token: string, kind: 'color', index: number, field: GuideField | null, anchor: HTMLElement, operation: GuideOperation): boolean;
  openVariableCreation(token: string, index: number, field: GuideField, operation: GuideOperation): GuideVariableCreation | null;
  isVariableCreationCurrent(token: string, id: string, operation: GuideOperation): boolean;
  commitVariableCreation(token: string, id: string, draft: GuideVariableDraft, operation: GuideOperation): GuideVariableCreateResult;
  closeVariableCreation(token: string, id: string): void;
  release(token: string): void;
}
