import type { MotionProperty } from '../../features/motion-timeline/types';
import type { PointerEventHandler } from 'react';
import { MotionIcon } from './MotionIcon';

export interface MotionKeyframeButtonProps {
  readonly property: MotionProperty;
  readonly active: boolean;
  readonly disabled: boolean;
  readonly label: string;
  readonly onKeyframe: (property: MotionProperty, pointer: boolean) => boolean | void;
  readonly onPointerDown?: PointerEventHandler<HTMLButtonElement>;
  readonly onPointerCancel?: PointerEventHandler<HTMLButtonElement>;
}

export function MotionKeyframeButton({ property, active, disabled, label, onKeyframe, onPointerDown, onPointerCancel }: MotionKeyframeButtonProps) {
  return <button className={`motion-keyframe-button${active ? ' is-active' : ''}`}
    type="button" data-motion-keyframe={property} aria-label={label} title="Add keyframe"
    disabled={disabled} onPointerDown={onPointerDown} onPointerCancel={onPointerCancel} onClick={event => {
      event.stopPropagation();
      if (!disabled) onKeyframe(property, event.detail > 0);
    }}><MotionIcon name="keyframe" /></button>;
}
