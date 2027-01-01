import type {
  PositionCommand,
  PositionContext,
  PositionMenu,
  PositionProperty,
  PositionSnapshot,
} from './types';
export const POSITION_ALIGNMENTS = [
  ['left', 'Align left', 'positionLeft'],
  ['center-x', 'Align horizontal centers', 'positionCenterX'],
  ['right', 'Align right', 'positionRight'],
  ['top', 'Align top', 'positionTop'],
  ['center-y', 'Align vertical centers', 'positionCenterY'],
  ['bottom', 'Align bottom', 'positionBottom'],
] as const;
export const POSITION_CONSTRAINTS = {
  horizontal: [
    ['LEFT', 'Left'],
    ['RIGHT', 'Right'],
    ['LEFT_RIGHT', 'Left + Right'],
    ['CENTER', 'Center'],
    ['SCALE', 'Scale'],
  ],
  vertical: [
    ['TOP', 'Top'],
    ['BOTTOM', 'Bottom'],
    ['TOP_BOTTOM', 'Top + Bottom'],
    ['CENTER', 'Center'],
    ['SCALE', 'Scale'],
  ],
} as const;
export const POSITION_MORE = [
  ['tidy-up', 'Tidy up', '⌃⌥T'],
  ['distribute-vertical-spacing', 'Distribute vertical spacing', '⌃⌥V'],
  ['distribute-horizontal-spacing', 'Distribute horizontal spacing', '⌃⌥H'],
] as const;
export const POSITION_MIRROR_MODES = [
  ['NONE', 'No mirroring'],
  ['ANGLE', 'Mirror angle'],
  ['ANGLE_AND_LENGTH', 'Mirror angle and length'],
] as const;
export function samePositionScope(a: PositionContext, b: PositionContext) {
  return a.scopeKey === b.scopeKey && a.pageId === b.pageId && a.selectionKey === b.selectionKey;
}
export function positionCommandAllowed(
  snapshot: PositionSnapshot | null,
  command: PositionCommand,
) {
  if (!snapshot?.visible) return false;
  switch (command.kind) {
    case 'align':
      return (
        snapshot.alignmentEnabled &&
        POSITION_ALIGNMENTS.some(([value]) => value === command.alignment)
      );
    case 'rotate':
      return snapshot.mode !== 'vector-point' && snapshot.rotateEnabled;
    case 'flip':
      return (
        snapshot.mode !== 'vector-point' &&
        snapshot.flipEnabled &&
        (command.axis === 'horizontal' || command.axis === 'vertical')
      );
    case 'constraint':
      return (
        snapshot.mode !== 'vector-point' &&
        !!snapshot.constraints &&
        POSITION_CONSTRAINTS[command.axis]?.some(([value]) => value === command.value)
      );
    case 'layout-positioning':
      return (
        snapshot.mode !== 'vector-point' &&
        snapshot.layoutPositioning !== null &&
        command.value !== snapshot.layoutPositioning
      );
    case 'more':
      return (
        snapshot.more !== 'none' &&
        POSITION_MORE.some(([value]) => value === command.action) &&
        !(snapshot.more === 'variant' && command.action === 'tidy-up')
      );
    case 'history':
      return command.direction === 'undo' || command.direction === 'redo';
    case 'vector-mirror':
      return (
        snapshot.mode === 'vector-point' &&
        snapshot.vector?.mirrorEnabled === true &&
        POSITION_MIRROR_MODES.some(([mode]) => mode === command.mode)
      );
    case 'vector-edit-toggle':
      return (
        snapshot.mode === 'vector-point' &&
        snapshot.vector?.source !== 'document' &&
        snapshot.vector?.editToggle === true
      );
  }
}
export function positionMenuEnabled(snapshot: PositionSnapshot | null, menu: PositionMenu) {
  return (
    !!snapshot?.visible &&
    (menu === 'more'
      ? snapshot.more !== 'none'
      : snapshot.mode !== 'vector-point' && !!snapshot.constraints)
  );
}
export function positionMenuIndices(snapshot: PositionSnapshot, menu: PositionMenu) {
  return menu === 'more' ? (snapshot.more === 'variant' ? [1, 2] : [0, 1, 2]) : [0, 1, 2, 3, 4];
}
export function positionArrowDelta(property: PositionProperty, key: string, shift = false) {
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;
  return (
    (key === 'ArrowUp' ? 1 : -1) * (property === 'rotation' ? (shift ? -15 : -1) : shift ? 10 : 1)
  );
}
/** Only radius uses native non-transform modifier scaling. No scene geometry is copied here. */
export function positionScrubValue(
  property: PositionProperty,
  initial: number,
  delta: number,
  modifiers: { shiftKey?: boolean; altKey?: boolean } = {},
) {
  const step =
    property === 'cornerRadius' ? (modifiers.shiftKey ? 10 : modifiers.altKey ? 0.1 : 1) : 1;
  return initial + ((property === 'rotation' ? -delta : delta) * step) / 2;
}
export function positionRadiusScrubSpeed(movement: number) {
  const speed = Math.abs(movement);
  return speed >= 16 ? 16 : speed >= 8 ? 8 : speed >= 4 ? 4 : speed >= 2 ? 2 : 1;
}
export function isolatePositionButtonKey(event: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  isComposing?: boolean;
  stopPropagation(): void;
}) {
  if (event.isComposing || event.metaKey || event.ctrlKey || !['Enter', ' '].includes(event.key))
    return false;
  event.stopPropagation();
  return true;
}
/** A menu owns all editor shortcuts while open; Tab keeps its browser default. */
export function handlePositionMenuKey(
  event: {
    key: string;
    metaKey?: boolean;
    ctrlKey?: boolean;
    nativeEvent?: { isComposing?: boolean };
    stopPropagation(): void;
    preventDefault(): void;
  },
  menuKey: (key: string) => boolean,
) {
  event.stopPropagation();
  if (event.nativeEvent?.isComposing) return false;
  if (event.metaKey || event.ctrlKey) {
    event.preventDefault();
    return true;
  }
  const handled = menuKey(event.key);
  if (handled) event.preventDefault();
  return handled;
}

export function positionScrubCursor(x: number, y: number, width: number, height: number) {
  const min = 8,
    maxX = Math.max(width - min, min),
    maxY = Math.max(height - min, min),
    span = Math.max(maxX - min, 1);
  const wrapped = x > maxX ? min + ((x - maxX) % span) : x < min ? maxX - ((min - x) % span) : x;
  return { x: Math.round(wrapped), y: Math.round(Math.min(Math.max(y, min), maxY) - 8) };
}
