import type { InspectorPaintRowSnapshot } from '../inspector-fill/presentation-types';

export type StrokeFieldId = 'strokeWeight' | 'strokeLeftWeight' | 'strokeTopWeight' | 'strokeRightWeight' | 'strokeBottomWeight'
  | 'dashLength' | 'dashGap' | 'dashPattern' | 'miterAngle' | 'dynamicFrequency' | 'dynamicWiggle' | 'dynamicSmoothen'
  | 'brushGap' | 'brushWiggle' | 'brushSizeJitter' | 'brushAngularJitter' | 'brushRotation';
export type StrokeChoiceId = 'set-stroke-align' | 'set-stroke-sides' | 'set-stroke-type' | 'set-stroke-style'
  | 'set-stroke-dash-cap' | 'set-stroke-join' | 'set-stroke-width-profile' | 'set-stroke-brush'
  | 'set-stroke-brush-direction' | 'set-stroke-start-cap' | 'set-stroke-end-cap';
export interface StrokeField {
  readonly id: StrokeFieldId;
  readonly label: string;
  readonly value: number | null;
  readonly draft: string;
  readonly display: string;
  readonly placeholder: string;
  readonly unit: string;
  readonly mixed: boolean;
  readonly enabled: boolean;
  readonly scrubbable: boolean;
  readonly live: boolean;
}
export interface StrokeChoice {
  readonly id: StrokeChoiceId;
  readonly label: string;
  readonly value: string;
  readonly enabled: boolean;
  readonly options: readonly Readonly<{ value: string; label: string; icon?: string; dividerBefore?: boolean }>[];
}
export interface StrokeSettings {
  readonly open: boolean;
  readonly enabled: boolean;
  readonly mode: 'BASIC' | 'DYNAMIC' | 'BRUSH';
  readonly fields: readonly StrokeField[];
  readonly choices: readonly StrokeChoice[];
  readonly endpoints: readonly StrokeChoice[];
  readonly flipProfile: Readonly<{ visible: boolean; enabled: boolean }>;
  readonly brushPreview: string | null;
  readonly brushGroups?: readonly Readonly<{
    label: string;
    options: readonly Readonly<{ value: string; label: string; preview: string }>[];
  }>[];
}
/** No record, paint, HTML, resolver, DOM element or mutation closure in this DTO. */
export interface StrokeSnapshot {
  readonly visible: boolean;
  readonly title: string;
  readonly multi: boolean;
  readonly rows: readonly InspectorPaintRowSnapshot[];
  readonly fields: readonly StrokeField[];
  readonly choices: readonly StrokeChoice[];
  readonly settings: StrokeSettings | null;
  readonly individual: StrokeChoice | null;
  readonly endpoints: Readonly<{ controls: readonly StrokeChoice[]; swap: boolean; enabled: boolean }> | null;
  readonly header: Readonly<{ addLabel: string; add: boolean; openLibrary: boolean }> | null;
  readonly disclosure: Readonly<{ defaultOpen: boolean; fixedOpen: boolean }> | null;
  readonly emptyLabel: string;
}
export interface StrokeUi {
  readonly open: boolean | null;
  readonly settingsOpen: boolean;
  readonly menu: StrokeChoiceId | null;
}
export type StrokeCommand = Readonly<{ kind: 'choice'; id: StrokeChoiceId; value: string }>
  | Readonly<{ kind: 'swap-endpoints' | 'flip-profile' }>;
export type StrokeFinishReason = 'enter' | 'blur' | 'escape' | 'cancel' | 'pointer-up' | 'pointer-cancel';
export interface StrokeOperation {
  readonly sectionToken: string;
  readonly signal: AbortSignal;
  isCurrent(): boolean;
}
export interface StrokeCompletion {
  readonly status: 'committed' | 'unchanged' | 'cancelled' | 'released' | 'rejected';
  /** True only for a native acknowledged terminal. Unchanged is a distinct release. */
  readonly accepted: boolean;
}
export interface StrokePreview { readonly accepted: boolean; readonly valid: boolean; readonly draft?: string }
/** Required native boundary, deliberately not implemented by old DOM callbacks.
 * Capture owns exact sources, geometry closure and scope epochs. Accepted writes
 * adopt only ACKed successors. Cancellation of a foreign source is release-only.
 * The native engine owns parsing, step units, preview/history/realtime/persist.
 * Shared paint-row editing/picker uses the existing captured Paint engine; this
 * interface owns only Stroke geometry and settings, with the same section lease. */
export interface StrokeEngine {
  capture(): string | null;
  isCurrent(token: string): boolean;
  read(token: string, ui: StrokeUi): StrokeSnapshot | null;
  release(token: string): void;
  begin(token: string, field: StrokeFieldId, kind: 'field' | 'scrub', operation: StrokeOperation): Readonly<{ sessionToken: string; value: string | number }> | null;
  preview(token: string, session: string, value: string | number, operation: StrokeOperation): StrokePreview;
  step(token: string, session: string, direction: -1 | 1, modifiers: Readonly<{ shift: boolean; alt: boolean }>, operation: StrokeOperation): StrokePreview;
  finish(token: string, session: string, reason: StrokeFinishReason, operation: StrokeOperation): StrokeCompletion;
  execute(token: string, command: StrokeCommand, operation: StrokeOperation): boolean;
}
