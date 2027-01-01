/** Immutable scalar presentation only. Native records, paints, tracks' values,
 * samplers, clock, history and source authority are private native owners. */
export type MotionNumericProperty =
  | 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation'
  | 'width' | 'height' | 'opacity' | 'cornerRadius';

export type MotionAdvancedProperty = 'fill' | 'strokePaint' | 'strokeWeight' | 'dropShadow';
export type MotionProperty = MotionNumericProperty | MotionAdvancedProperty;
export type MotionNumericAuthoringProperty = MotionNumericProperty | 'strokeWeight';
export type MotionTargetKind = 'document' | 'local' | 'page' | 'none' | 'unsupported';
export type MotionNumericGroup = 'transform' | 'layout' | 'appearance';
export type MotionAdvancedGroup = 'fill' | 'stroke' | 'effects';

export interface MotionTargetSnapshot {
  readonly kind: MotionTargetKind;
  readonly id: string;
  readonly title: string;
  readonly selectionCount: number;
  readonly primaryOnly: boolean;
}

export interface MotionTransportSnapshot {
  readonly playing: boolean;
  readonly currentTimeMs: number;
  readonly currentTimeText: string;
  readonly durationMs: number;
  readonly durationText: string;
  readonly zoomPercent: number;
  readonly loop: boolean;
  readonly autoKeyframe: boolean;
}

export interface MotionControlsSnapshot {
  readonly play: boolean;
  readonly seek: boolean;
  readonly duration: boolean;
  readonly zoom: boolean;
  readonly loop: boolean;
  readonly auto: boolean;
  readonly collapse: boolean;
  readonly addAnimation: boolean;
}

export interface MotionNumericFieldSnapshot {
  readonly property: MotionNumericProperty;
  readonly group: MotionNumericGroup;
  readonly label: string;
  readonly suffix: string;
  readonly valueText: string;
  readonly keyframeLabel: string;
  readonly keyframeActive: boolean;
  readonly canSetValue: boolean;
  readonly canAddKeyframe: boolean;
}

export interface MotionAdvancedFieldSnapshot {
  readonly property: MotionAdvancedProperty;
  readonly group: MotionAdvancedGroup;
  readonly label: string;
  readonly keyframeCount: number;
  readonly stateText: string;
  readonly keyframeLabel: string;
  readonly keyframeActive: boolean;
  readonly canAddKeyframe: boolean;
}

export interface MotionMarkerSnapshot {
  readonly timeMs: number;
  readonly label: string;
  readonly xRatio: number;
  readonly rowIndex: number;
}

export interface MotionTrackSnapshot {
  /** Unknown imported properties remain decorative rows, not authoring keys. */
  readonly property: string;
  readonly label: string;
  readonly count: number;
  readonly markers: readonly MotionMarkerSnapshot[];
}

export interface MotionTickSnapshot {
  readonly timeMs: number;
  readonly label: string;
  readonly xRatio: number;
}

export interface MotionTimelineSnapshot {
  readonly visible: boolean;
  readonly timelineVisible: boolean;
  readonly inspectorVisible: boolean;
  readonly available: boolean;
  readonly editable: boolean;
  readonly target: MotionTargetSnapshot;
  readonly transport: MotionTransportSnapshot;
  readonly controls: MotionControlsSnapshot;
  readonly numericFields: readonly MotionNumericFieldSnapshot[];
  readonly advancedFields: readonly MotionAdvancedFieldSnapshot[];
  readonly tracks: readonly MotionTrackSnapshot[];
  readonly ticks: readonly MotionTickSnapshot[];
  readonly progressRatio: number;
  readonly stageWidthPercent: number;
  /** Observation counters, never source authority or lease receipts. */
  readonly displayVersion: number;
  readonly frameVersion: number;
}

export type MotionFieldKey = MotionNumericProperty | 'currentTime' | 'duration';
export type MotionRangeKey = 'seek' | 'zoom';
export type MotionSlot = 'timeline' | 'inspector';
export type MotionLeaseKind = 'author' | 'transport';
/** Exact native object identity is private to the feature lease. */
export interface MotionNativeToken { readonly id: string; readonly kind: MotionLeaseKind }
export type MotionCommand =
  | { readonly kind: 'value'; readonly property: MotionNumericProperty; readonly value: string }
  | { readonly kind: 'keyframe'; readonly property: MotionProperty; readonly value?: string }
  | { readonly kind: 'add-animation'; readonly value: string }
  | { readonly kind: 'time' | 'seek' | 'duration' | 'zoom'; readonly value: string }
  | { readonly kind: 'play' | 'loop' | 'auto' | 'collapse' };
export type MotionUiCommand =
  | { readonly kind: 'keyframe'; readonly property: MotionProperty; readonly value?: string }
  | { readonly kind: 'add-animation'; readonly value: string }
  | { readonly kind: 'play' | 'loop' | 'auto' | 'collapse' };

/** This guard is private UI lifetime only. Native owns source/receipt checks
 * while installation legitimately changes canonical records and preferences. */
export interface MotionOperation {
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
}
export interface MotionTimelineEngine {
  capture(kind: MotionLeaseKind): { readonly token: MotionNativeToken; readonly snapshot: MotionTimelineSnapshot } | null;
  /** One-use native proof from the exact accepted author/transport completion. Missing
   * support denies a follow-up; generic capture is never a substitute. */
  captureSuccessor?(completedToken: MotionNativeToken, kind: MotionLeaseKind): { readonly token: MotionNativeToken; readonly snapshot: MotionTimelineSnapshot } | null;
  read(token: MotionNativeToken): MotionTimelineSnapshot | null;
  isCurrent(token: MotionNativeToken): boolean;
  release(token: MotionNativeToken): void;
  /** Author true consumes the token after native accepts its private receipt.
   * Transport true pins its exact owned successor into the same token. */
  execute(token: MotionNativeToken, command: MotionCommand, operation: MotionOperation): boolean;
}

export interface MotionUiField {
  /** Locally issued receipt only; never a native token or source ID. */
  readonly receipt: string;
  readonly value: string;
}
export type MotionUiFields = Readonly<Partial<Record<MotionFieldKey, MotionUiField>>>;
export interface MotionRangeActions {
  begin(field: MotionRangeKey): string | null;
  input(receipt: string, value: string): boolean;
  finish(receipt: string, reason: 'end' | 'cancel'): boolean;
}
export interface MotionUiActions {
  begin(field: MotionFieldKey, value: string): string | null;
  input(receipt: string, value: string): boolean;
  finish(receipt: string, reason: 'blur' | 'enter' | 'escape', value: string): boolean;
  composition(receipt: string, active: boolean, value: string): boolean;
  beginCommand(command: MotionUiCommand): string | null;
  cancelCommand(receipt: string): void;
  command(command: MotionUiCommand, receipt?: string): boolean;
  readonly range: MotionRangeActions;
}
export interface MotionUiProps {
  readonly snapshot: MotionTimelineSnapshot;
  readonly fields: MotionUiFields;
  readonly ranges: Readonly<Partial<Record<MotionRangeKey, MotionUiField>>>;
  readonly actions: MotionUiActions;
}
