import type { SelectionColorField, SelectionColorsSnapshot } from './presentation-types';
export interface SelectionColorsUi { readonly open: boolean | null; }
export interface SelectionColorsOperation { readonly sectionToken: string; readonly signal: AbortSignal; isCurrent(): boolean; }
export type SelectionColorsFinish = 'enter' | 'escape' | 'blur' | 'cancel';
export type SelectionColorsCompletion = Readonly<{ accepted: boolean; status: 'committed' | 'unchanged' | 'cancelled' | 'released' | 'rejected' }>;
export type SelectionColorsCommand = 'picker' | 'library' | 'detach' | 'select';
/** Complete canonical records/paint cohorts stay private in the native owner. */
export interface SelectionColorsEngine {
  capture(): string | null;
  isCurrent(token: string): boolean;
  read(token: string, ui: SelectionColorsUi): SelectionColorsSnapshot | null;
  release(token: string): void;
  begin(token: string, key: string, field: SelectionColorField, operation: SelectionColorsOperation): Readonly<{sessionToken: string; value: string}> | null;
  prepareField(token: string, key: string, field: SelectionColorField, operation: SelectionColorsOperation): string | null;
  beginPrepared(ticket: string, operation: SelectionColorsOperation): Readonly<{sessionToken: string; value: string}> | null;
  preview(session: string, raw: string, operation: SelectionColorsOperation): Readonly<{accepted: boolean; valid: boolean}>;
  step(session: string, raw: string, event: Readonly<{key: string; shiftKey: boolean}>, operation: SelectionColorsOperation): Readonly<{draft: string}> | null;
  finish(session: string, raw: string, reason: SelectionColorsFinish, operation: SelectionColorsOperation): SelectionColorsCompletion;
  prepareCommand(token: string, key: string, kind: SelectionColorsCommand, operation: SelectionColorsOperation): string | null;
  executeCommand(ticket: string, anchor: HTMLElement, operation: SelectionColorsOperation): boolean;
  releaseCommand(ticket: string): void;
}
