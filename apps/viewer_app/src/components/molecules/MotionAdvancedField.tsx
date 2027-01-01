import type { MotionAdvancedFieldSnapshot, MotionUiActions } from '../../features/motion-timeline/types';
import { MotionKeyframeButton } from '../atoms/MotionKeyframeButton';
import { useMotionCommandGesture } from '../atoms/MotionCommandButton';

export function MotionAdvancedField({ field, actions }: {
  readonly field: MotionAdvancedFieldSnapshot;
  readonly actions: MotionUiActions;
}) {
  const gesture = useMotionCommandGesture(actions, { kind: 'keyframe', property: field.property }, !field.canAddKeyframe);
  return <div className="motion-inspector-advanced-row">
    <span>{field.label}</span><em>{field.stateText}</em>
    <MotionKeyframeButton property={field.property} label={field.keyframeLabel}
      active={field.keyframeActive} disabled={!field.canAddKeyframe}
      onPointerDown={gesture.begin} onPointerCancel={gesture.cancel} onKeyframe={(_property, pointer) => gesture.run(pointer)} />
  </div>;
}
