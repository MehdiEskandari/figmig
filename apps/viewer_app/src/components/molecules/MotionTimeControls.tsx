import type { MotionUiProps } from '../../features/motion-timeline/types';
import { MotionField } from '../atoms/MotionField';
import { MotionIcon } from '../atoms/MotionIcon';
import { MotionCommandButton, useMotionCommandGesture } from '../atoms/MotionCommandButton';

export function MotionTimeControls({ snapshot, fields, actions }: MotionUiProps) {
  const { transport, controls } = snapshot;
  const auto = useMotionCommandGesture(actions, { kind: 'auto' }, !controls.auto);
  return <div className="motion-timeline-controls">
    <MotionCommandButton className={`motion-timeline-icon${transport.playing ? ' is-active' : ''}`}
      data-motion-play="true" aria-label={transport.playing ? 'Pause' : 'Play'} aria-pressed={transport.playing}
      disabled={!controls.play} actions={actions} command={{ kind: 'play' }}><MotionIcon name="play" /></MotionCommandButton>
    <label className="motion-timeline-auto" title="Toggle auto-keyframing">
      <input type="checkbox" data-motion-auto="true" checked={transport.autoKeyframe} disabled={!controls.auto}
        onPointerDown={auto.begin} onPointerCancel={auto.cancel}
        onChange={event => {
          const detail = (event.nativeEvent as Event & { detail?: number }).detail;
          auto.run(typeof detail === 'number' && detail > 0);
        }} /><span><MotionIcon name="keyframe" /></span>
    </label>
    <label className="motion-timeline-number"><span className="motion-visually-hidden">Current time</span>
      <MotionField type="number" min="0" step="1" data-motion-current="true" field="currentTime"
        value={String(Math.round(transport.currentTimeMs))} opening={fields.currentTime} actions={actions} disabled={!controls.seek} />
      <em data-motion-current-padded="true">{transport.currentTimeText}</em>
    </label>
    <label className="motion-timeline-number"><span className="motion-visually-hidden">Duration</span>
      <MotionField type="number" min="100" max="60000" step="100" data-motion-duration="true" field="duration"
        value={transport.durationText} opening={fields.duration} actions={actions} disabled={!controls.duration} />
    </label>
    <button className="motion-timeline-format" type="button" data-motion-format="true" disabled>ms</button>
    <MotionCommandButton className={`motion-timeline-icon${transport.loop ? ' is-active' : ''}`}
      data-motion-loop="true" aria-label="Loop" aria-pressed={transport.loop} disabled={!controls.loop}
      actions={actions} command={{ kind: 'loop' }}><MotionIcon name="loop" /></MotionCommandButton>
  </div>;
}
