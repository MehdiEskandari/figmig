import type { StrokeChoiceId, StrokeCommand, StrokeField, StrokeFieldId, StrokeSettings } from '../inspector-stroke/types';

export type PencilFieldTarget = Readonly<{ kind: 'setting'; field: StrokeFieldId }>
  | Readonly<{ kind: 'paint'; field: 'hex' | 'opacity'; index: number }>;
export type PencilCommand = StrokeCommand | Readonly<{ kind: 'cap'; value: 'NONE' | 'SQUARE' | 'ROUND' }>
  | Readonly<{ kind: 'add' }> | Readonly<{ kind: 'remove' | 'visibility' | 'detach'; index: number }>;
export interface PencilPaintRow {
  readonly index: number;
  readonly hex: string;
  readonly compactHex: string;
  readonly color: string;
  readonly opacity: string;
  readonly variableName: string;
  readonly variableLabel: string;
  readonly visible: boolean;
  readonly active: boolean;
  readonly boundOpen: boolean;
}
export interface PencilSnapshot {
  readonly visible: boolean;
  readonly editable: boolean;
  readonly rows: readonly PencilPaintRow[];
  readonly weight: StrokeField;
  readonly cap: 'NONE' | 'SQUARE' | 'ROUND';
  readonly libraryOpen: boolean;
  readonly settings: StrokeSettings;
}
export interface PencilUi { readonly settingsOpen: boolean; readonly menu: StrokeChoiceId | null }
export interface PencilOperation {
  readonly sectionToken: string;
  readonly signal: AbortSignal;
  /** Synchronous picker entrance only; never stored in the UI state. */
  readonly anchor?: HTMLElement;
  isCurrent(): boolean;
}
export type PencilFinish = 'enter' | 'blur' | 'escape' | 'cancel';
export interface PencilCompletion { readonly status: 'committed' | 'unchanged' | 'released' | 'rejected'; readonly accepted: boolean }
export interface PencilPickerRequest { readonly kind: 'color' | 'variable' | 'libraries' | 'detached'; readonly index: number }
export interface PencilEngine {
  capture(): string | null;
  isCurrent(token: string): boolean;
  read(token: string, ui: PencilUi): PencilSnapshot | null;
  begin(token: string, target: PencilFieldTarget, operation: PencilOperation): Readonly<{ sessionToken: string; value: string }> | null;
  preview(token: string, session: string, target: PencilFieldTarget, value: string, operation: PencilOperation): Readonly<{ accepted: boolean; valid: boolean; draft?: string }>;
  finish(token: string, session: string, reason: PencilFinish, operation: PencilOperation): PencilCompletion;
  execute(token: string, command: PencilCommand, operation: PencilOperation): boolean;
  openPicker(token: string, request: PencilPickerRequest, operation: PencilOperation): boolean;
  closePicker(token: string, operation: PencilOperation): boolean;
  release(token: string): void;
}
