export type PositionProperty = 'x' | 'y' | 'rotation' | 'cornerRadius';
export type PositionMirrorMode = 'NONE' | 'ANGLE' | 'ANGLE_AND_LENGTH';
export interface PositionVector {
  readonly source: 'document' | 'local' | 'pen-draft';
  readonly editing: boolean;
  readonly editToggle: boolean;
  readonly mirrorMode: PositionMirrorMode;
  readonly mirrorEnabled: boolean;
}
export type PositionAxis = 'horizontal' | 'vertical';
export type PositionConstraint =
  'LEFT' | 'RIGHT' | 'LEFT_RIGHT' | 'TOP' | 'BOTTOM' | 'TOP_BOTTOM' | 'CENTER' | 'SCALE';
export type PositionMenu = 'more' | PositionAxis;
export type PositionMoreAction =
  'tidy-up' | 'distribute-horizontal-spacing' | 'distribute-vertical-spacing';
export type PositionAlignment = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';
export interface PositionContext {
  readonly scopeKey: string;
  readonly pageId: string;
  readonly selectionKey: string;
  readonly available: boolean;
  readonly editable: boolean;
}
export interface PositionField {
  readonly property: PositionProperty;
  readonly value: number | null;
  readonly display: string;
  readonly editorValue: string;
  readonly mixed: boolean;
  readonly editable: boolean;
  readonly scrubbable: boolean;
}
export interface PositionSnapshot {
  readonly mode: 'node' | 'vector-point';
  readonly vector: PositionVector | null;
  readonly visible: boolean;
  readonly multi: boolean;
  readonly kicker: string;
  readonly note: string;
  readonly fields: readonly PositionField[];
  readonly alignmentEnabled: boolean;
  readonly rotateEnabled: boolean;
  readonly flipEnabled: boolean;
  readonly more: 'none' | 'selection' | 'variant';
  readonly layoutPositioning: 'FLOW' | 'ABSOLUTE' | null;
  readonly autoLayoutChild: boolean;
  readonly constraints: Readonly<{
    horizontal: PositionConstraint;
    vertical: PositionConstraint;
    forcedOpen: boolean;
  }> | null;
}
export interface PositionCommandContext extends PositionContext {
  isCurrent(): boolean;
}
export interface PositionUi {
  readonly constraintsPreviewOpen: boolean;
  readonly menu: PositionMenu | null;
}
export type PositionCommand =
  | { kind: 'align'; alignment: PositionAlignment }
  | { kind: 'rotate' }
  | { kind: 'flip'; axis: PositionAxis }
  | { kind: 'constraint'; axis: PositionAxis; value: PositionConstraint }
  | { kind: 'layout-positioning'; value: 'FLOW' | 'ABSOLUTE' }
  | { kind: 'more'; action: PositionMoreAction }
  | { kind: 'vector-mirror'; mode: PositionMirrorMode }
  | { kind: 'vector-edit-toggle' }
  | { kind: 'history'; direction: 'undo' | 'redo' };
/** The engine owns records, baseline geometry, history and conflict checks. */
export interface PositionEngine {
  context(): PositionContext;
  read(): PositionSnapshot;
  uiChanged(value: PositionUi, context: PositionCommandContext): void;
  parse(value: string): number | null;
  format(property: PositionProperty, value: number): string;
  begin(
    property: PositionProperty,
    kind: 'input' | 'scrub',
    context: PositionCommandContext,
  ): string | null;
  preview(token: string, value: number, context: PositionCommandContext): boolean;
  /** Retired contexts permit resource release only, never rollback into a new selection. */
  finish(token: string, phase: 'commit' | 'cancel', context: PositionCommandContext): void;
  execute(command: PositionCommand, context: PositionCommandContext): boolean;
}
export interface PositionEdit {
  readonly dirty: boolean;
  readonly property: PositionProperty;
  readonly token: string | null;
  readonly draft: string;
  readonly invalid: boolean;
  readonly lastValue: number | null;
  readonly composing: boolean;
}
export interface PositionScrub {
  readonly sequence: number;
  readonly property: PositionProperty;
  readonly pointerId: number;
  readonly startX: number;
  readonly x: number;
  readonly y: number;
  readonly initialValue: number;
  readonly active: boolean;
  readonly accumulatedDelta: number;
  readonly weightedDelta: number;
  readonly speedMultiplier: number;
}
export interface PositionScrubModifiers {
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly movementX?: number;
  readonly pointerLocked?: boolean;
}
export interface PositionAnchor {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}
export interface PositionFocus {
  readonly sequence: number;
  readonly target: 'field' | 'menu' | 'trigger';
  readonly property: PositionProperty | null;
  readonly index: number;
  readonly menu: PositionMenu | null;
  readonly select: boolean;
}
