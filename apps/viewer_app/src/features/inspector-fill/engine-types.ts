import type { InspectorFillSnapshot, InspectorPaintCommand, InspectorPaintField, InspectorPaintTarget } from './presentation-types';

export type InspectorFillCompletion = Readonly<{
  status: 'committed' | 'unchanged' | 'cancelled' | 'released' | 'rejected'; accepted: boolean;
}>;
export type InspectorFillFinish = 'blur' | 'enter' | 'escape' | 'step' | 'pointer-up' | 'pointer-cancel' | 'cancel';
export interface InspectorFillOperation {
  readonly sectionToken: string;
  readonly signal: AbortSignal;
  isCurrent(): boolean;
}
export interface InspectorFillUi {
  readonly open: boolean | null;
  readonly autocomplete: InspectorPaintTarget | null;
}
export interface InspectorFillAutocomplete {
  readonly formatted: Readonly<{ label: string; color: string }>;
  readonly variables: readonly Readonly<{ id: string; label: string; color: string; enabled: boolean }>[];
}
export type InspectorFillNativeCommand = Exclude<InspectorPaintCommand, { kind: 'disclosure' }> |
  { readonly kind: 'reorder'; readonly target: InspectorPaintTarget; readonly toSourceIndex: number } |
  { readonly kind: 'bind-variable'; readonly target: InspectorPaintTarget; readonly variableId: string };
export type InspectorFillPicker =
  { readonly kind: 'editor'; readonly target: InspectorPaintTarget } |
  { readonly kind: 'library'; readonly collection: 'fills' | 'strokes' };
export interface InspectorFillPreview {
  readonly accepted: boolean;
  readonly valid: boolean;
  /** Native normalization only. Hex preview validates but does not commit. */
  readonly draft?: string;
}
/** Native capture owns source/slot identities, record versions and acknowledgments
 * for its own writes. isCurrent must include page/actor ABA, selection, permission,
 * source replacement and route retirement. UI never stores a node or paint. */
export interface InspectorFillEngine {
  capture(): string | null;
  isCurrent(sectionToken: string): boolean;
  read(sectionToken: string, ui: InspectorFillUi): InspectorFillSnapshot | null;
  release(sectionToken: string): void;
  begin(sectionToken: string, target: InspectorPaintTarget, field: InspectorPaintField,
    kind: 'field' | 'scrub', operation: InspectorFillOperation): Readonly<{ sessionToken: string; value: string | number }> | null;
  preview(sectionToken: string, sessionToken: string, value: string | number, operation: InspectorFillOperation): InspectorFillPreview;
  step(sectionToken: string, sessionToken: string, direction: -1 | 1, shift: boolean, operation: InspectorFillOperation): InspectorFillPreview;
  /** Hex Escape cancels. Opacity Escape commits, matching the actual row policy.
   * Invalid blur restores the captured value; cancellation restores only owned
   * preview records. A no-write release is unchanged, never a fake commit. */
  finish(sectionToken: string, sessionToken: string, reason: InspectorFillFinish, operation: InspectorFillOperation): InspectorFillCompletion;
  execute(sectionToken: string, command: InspectorFillNativeCommand, operation: InspectorFillOperation): boolean | Readonly<{ accepted:boolean; pickerToken?:string }>;
  autocomplete(sectionToken: string, target: InspectorPaintTarget, raw: string, operation: InspectorFillOperation): InspectorFillAutocomplete | null;
  /** Single-use native capture, validated against this exact selection and slot
   * again when the host opens it. Never a wrapper around a later selection lookup. */
  releasePicker(capturedToken:string):void;
  capturePicker(sectionToken: string, picker: InspectorFillPicker, operation: InspectorFillOperation): string | null;
}
