import { useLayoutEffect, useRef, type ButtonHTMLAttributes } from 'react';
import type { MotionUiActions, MotionUiCommand } from '../../features/motion-timeline/types';

/** Pins the initiating UI gesture before a native blur can consume its field.
 * A rejected preparation cannot be replaced by a fresh click capture. */
export function useMotionCommandGesture(actions: MotionUiActions, command: MotionUiCommand, disabled: boolean) {
  const active = useRef<{ receipt: string | null; command: MotionUiCommand; actions: MotionUiActions } | null>(null);
  const cancel = () => {
    const held = active.current; active.current = null;
    if (held?.receipt) held.actions.cancelCommand(held.receipt);
  };
  useLayoutEffect(() => cancel, []);
  return {
    begin() {
      cancel();
      active.current = { command, receipt: disabled ? null : actions.beginCommand(command), actions };
    },
    cancel,
    run(pointer: boolean) {
      const held = active.current; active.current = null;
      if (disabled) { if (held?.receipt) held.actions.cancelCommand(held.receipt);return false; }
      if (pointer) return held?.receipt ? held.actions.command(held.command, held.receipt) : false;
      if (held?.receipt) held.actions.cancelCommand(held.receipt);
      return actions.command(command);
    },
  };
}

export interface MotionCommandButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'onPointerDown' | 'onPointerCancel'> {
  readonly command: MotionUiCommand;
  readonly actions: MotionUiActions;
}
export function MotionCommandButton({ command, actions, disabled = false, children, ...attributes }: MotionCommandButtonProps) {
  const gesture = useMotionCommandGesture(actions, command, disabled);
  return <button {...attributes} type="button" disabled={disabled}
    onPointerDown={gesture.begin} onPointerCancel={gesture.cancel}
    onClick={event => { event.stopPropagation();gesture.run(event.detail > 0); }}>{children}</button>;
}
