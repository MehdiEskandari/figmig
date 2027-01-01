import type { PaintDefinitionSnapshot, PaintDefinitionAliasSnapshot } from './nested-presentation-types';
import type { PaintNestedControl, PaintNestedCommand, PaintNestedEdit } from './components/nested/types';
import type { PaintEditorCollection, PaintEditorSnapshot, PaintEditorUi } from './presentation-types';

export type { PaintEditorCollection } from './presentation-types';
export interface PaintEditorTarget {
  readonly collection: Exclude<PaintEditorCollection, 'gradientStopColor'>;
  readonly index: number;
  /** Exact opaque Selection Colors row identity from its native capture. */
  readonly key?: string;
  readonly gradientStopIndex?: number;
  /** Only the native apply-style entrance may authorize a missing index0. */
  readonly entrance?: 'paint' | 'apply-style' | 'pencil-variable' | 'pencil-detached';
  /** Single-use native section capture; raw records never enter the UI store. */
  readonly captureToken?: string;
}
export type PaintEditorType = 'SOLID' | 'GRADIENT_LINEAR' | 'GRADIENT_RADIAL'
  | 'GRADIENT_ANGULAR' | 'GRADIENT_DIAMOND' | 'IMAGE' | 'VIDEO' | 'PATTERN' | 'CUSTOM';
export type PaintEditorControl = PaintEditorControlKind & Readonly<{ gradientStopIndex?: number }>;
type PaintEditorControlKind =
  | { readonly kind: 'field'; readonly field: 'hex' | 'opacity' | 'css' | 'red' | 'green' | 'blue'
      | 'hue' | 'saturation' | 'brightness' | 'lightness' | 'rotation' | 'scale' | 'width' | 'height' | 'x' | 'y' }
  | { readonly kind: 'gradient-field'; readonly stopIndex: number; readonly field: 'color' | 'position' | 'opacity' }
  | { readonly kind: 'gradient'; readonly field: 'angle' | 'scale' }
  | { readonly kind: 'spectrum' | 'hue' | 'alpha' }
  | { readonly kind: 'gradient-stop'; readonly stopIndex: number }
  | { readonly kind: 'pattern-field'; readonly field: 'scale' | 'spacing-x' | 'spacing-y' }
  | { readonly kind: 'media-adjustment'; readonly field: string };
export type PaintEditorValue = string | number | Readonly<{ x: number; y: number }>;
export type PaintEditorFinish = 'enter' | 'blur' | 'escape' | 'cancel' | 'pointer-up' | 'pointer-cancel';
export type PaintEditorCommand = PaintEditorCommandKind & Readonly<{ gradientStopIndex?: number }>;
type PaintEditorCommandKind =
  | { readonly kind: 'select-tab'; readonly tab: 'custom' | 'libraries' }
  | { readonly kind: 'paint-type'; readonly value: PaintEditorType }
  | { readonly kind: 'blend'; readonly value: string }
  | { readonly kind: 'swatch'; readonly color: string; readonly opacity: number }
  | { readonly kind: 'gradient-add'; readonly position?: number }
  | { readonly kind: 'gradient-remove' | 'gradient-select'; readonly stopIndex: number }
  | { readonly kind: 'gradient-reverse' | 'gradient-rotate' }
  | { readonly kind: 'media-mode'; readonly value: 'FILL' | 'FIT' | 'CROP' | 'TILE' }
  | { readonly kind: 'media-reset' | 'media-crop' | 'detach-variable' | 'detach-style' }
  | { readonly kind: 'media-rotate' | 'make-image' | 'contrast-autocorrect' | 'pattern-pick-source' }
  | { readonly kind: 'media-flip'; readonly axis: 'horizontal' | 'vertical' }
  | { readonly kind: 'library-selection'; readonly entryType: 'style' | 'variable'; readonly id: string }
  | { readonly kind: 'open-definition' | 'edit-definition'; readonly entryType: 'style' | 'variable'; readonly id: string }
  | { readonly kind: 'create-definition'; readonly entryType: 'style' | 'variable' }
  | { readonly kind: 'pattern-setting'; readonly field: string; readonly value: string | number | boolean }
  | { readonly kind: 'shader-preset'; readonly id: string }
  | { readonly kind: 'shader-action'; readonly action: 'create' | 'agents' | 'upgrade' };
export type PaintEditorRequest = PaintEditorRequestKind & Readonly<{ gradientStopIndex?: number }>;
type PaintEditorRequestKind =
  | { readonly kind: 'media-file'; readonly file: File; readonly media: 'image' | 'video' }
  | { readonly kind: 'eyedropper' }
  | { readonly kind: 'library'; readonly sourceId: string };
export interface PaintEditorOperation {
  readonly editorToken: string;
  readonly signal: AbortSignal;
  /** Synchronous native navigation only; never copied into UI state/intent. */
  readonly anchor?: HTMLElement;
  isCurrent(): boolean;
}
export interface PaintEditorCompletion {
  readonly status: 'committed' | 'unchanged' | 'cancelled' | 'released' | 'rejected';
  readonly accepted: boolean;
}
export interface PaintDefinitionRead {
  readonly snapshot: PaintDefinitionSnapshot;
  readonly edit: PaintNestedEdit | null;
  readonly edits: readonly PaintNestedEdit[];
  readonly alias?: PaintDefinitionAliasSnapshot | null;
}
export type PaintDefinitionFocus = Readonly<{ kind: 'dialog' }> | Readonly<{ kind: 'field'; control: PaintNestedControl }>;
export interface PaintDefinitionResult {
  readonly accepted: boolean;
  readonly valid?: boolean;
  readonly handled?: boolean;
  readonly closed?: boolean;
  readonly focus?: PaintDefinitionFocus;
}
export interface PaintDefinitionEngine {
  /** One-use draft entrance; Custom owns no document paint or parent picker lease. */
  captureCustom?(token: string): string | null;
  readonly custom?: PaintEditorEngine;
  isCurrent(token: string): boolean;
  read(token: string): PaintDefinitionRead | null;
  input(token: string, control: PaintNestedControl, value: string, options: Readonly<{ composing: boolean }>): PaintDefinitionResult;
  fieldKey(token: string, control: PaintNestedControl, event: Readonly<{ key: string; shiftKey: boolean; isComposing: boolean }>): PaintDefinitionResult;
  command(token: string, command: PaintNestedCommand): PaintDefinitionResult;
  close(token: string, reason?: 'close' | 'replace' | 'retire' | 'disconnect'): boolean | void;
}
export type PaintEditorCommandResult = boolean | Readonly<{
  accepted: boolean;
  /** Acknowledged Pencil library apply; retire before publishing a removed row. */
  closed?: true;
  /** Only an acknowledged command may request a change to the single UI owner. */
  ui?: Partial<PaintEditorUi>;
  /** Accepted creation only; router registers an independent definition lease. */
  definitionToken?: string;
  /** One-use destination ticket; consumed synchronously outside UI state. */
  navigationToken?: string;
}>;
export interface PaintEditorNavigation {
  isCurrent(token: string): boolean;
  /** True only after the intended destination owns its native lifetime/focus. */
  open(token: string, anchor: HTMLElement): boolean;
  close(token: string): void;
}
/** Native ports retain captured source/slot records, transaction/history owners
 * and async checkpoints. Tokens are opaque; typed UI never resolves current
 * selection to finish an old command. Publish only after native acknowledgment. */
export interface PaintEditorEngine {
  readonly definition?: PaintDefinitionEngine;
  readonly navigation?: PaintEditorNavigation;
  open(target: PaintEditorTarget): string | null;
  /** Seed the single UI owner from the captured paint once on open. */
  initialUi?(editorToken: string): PaintEditorUi;
  isCurrent(editorToken: string): boolean;
  read(editorToken: string, ui: PaintEditorUi): PaintEditorSnapshot | null;
  /** Same accepted source lease; nested callbacks carry this explicit stop index. */
  readNested?(editorToken: string, ui: PaintEditorUi, gradientStopIndex: number): PaintEditorSnapshot | null;
  /** Release every native gesture/resource for this token. Normal Close follows
   * native commit policy; replacement/retirement cancels only still-owned writes. */
  close(editorToken: string, reason: 'close' | 'replace' | 'retire' | 'disconnect'): void;
  begin(editorToken: string, control: PaintEditorControl, kind: 'field' | 'pointer', operation: PaintEditorOperation):
    Readonly<{ token: string; value: string }> | null;
  preview(editorToken: string, interactionToken: string, value: PaintEditorValue, operation: PaintEditorOperation):
    Readonly<{ valid: boolean; accepted: boolean; ui?: Partial<PaintEditorUi>; control?: PaintEditorControl }>;
  /** Native policy distinguishes field Escape (commit/restore) from cancellation. */
  finish(editorToken: string, interactionToken: string, reason: PaintEditorFinish, operation: PaintEditorOperation): PaintEditorCompletion;
  execute(editorToken: string, command: PaintEditorCommand, operation: PaintEditorOperation): PaintEditorCommandResult;
  /** Capture a native checkpoint before starting I/O; check it before mutation.
   * Abort/retired/changed sources must not install an otherwise successful result. */
  request(editorToken: string, request: PaintEditorRequest, operation: PaintEditorOperation): Promise<boolean>;
}
