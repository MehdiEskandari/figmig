import { useLayoutEffect, useRef } from 'react';
import type { MotionNumericFieldSnapshot, MotionUiActions, MotionUiField, MotionUiCommand } from '../../features/motion-timeline/types';
import { MotionField } from '../atoms/MotionField';
import { MotionKeyframeButton } from '../atoms/MotionKeyframeButton';

export function MotionNumericField({ field, opening, actions }: {
  readonly field: MotionNumericFieldSnapshot;
  readonly opening?: MotionUiField;
  readonly actions: MotionUiActions;
}) {
  const input = useRef<HTMLInputElement>(null);
  const gesture = useRef<{ command: MotionUiCommand | null; receipt: string | null; actions: MotionUiActions } | null>(null);
  const cancelGesture = () => {
    const held = gesture.current; gesture.current = null;
    if (held?.receipt) held.actions.cancelCommand(held.receipt);
  };
  useLayoutEffect(() => cancelGesture, []);
  return <label className="motion-inspector-field">
    <span>{field.label}</span><span className="motion-inspector-input-shell">
      <MotionField field={field.property} value={field.valueText} opening={opening} actions={actions}
        inputRef={input} type="text" inputMode="decimal" data-motion-field={field.property}
        disabled={!field.canSetValue} />
      {field.suffix ? <em>{field.suffix}</em> : null}
    </span>
    <MotionKeyframeButton property={field.property} label={field.keyframeLabel}
      active={field.keyframeActive} disabled={!field.canAddKeyframe}
      onPointerDown={() => {
        cancelGesture();
        const command: MotionUiCommand | null = field.canAddKeyframe && input.current
          ? { kind: 'keyframe', property: field.property, value: input.current.value } : null;
        gesture.current = { command, receipt: command ? actions.beginCommand(command) : null, actions };
      }}
      onPointerCancel={cancelGesture}
      onKeyframe={(property, pointer) => {
        const held = gesture.current; gesture.current = null;
        if (pointer) return held?.receipt && held.command ? held.actions.command(held.command, held.receipt) : false;
        if (held?.receipt) held.actions.cancelCommand(held.receipt);
        if (input.current) return actions.command({ kind: 'keyframe', property, value: input.current.value });
        return false;
      }} />
  </label>;
}
