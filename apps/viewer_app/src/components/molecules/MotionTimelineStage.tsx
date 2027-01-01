import type { CSSProperties } from 'react';
import type { MotionTimelineSnapshot, MotionRangeActions, MotionUiField } from '../../features/motion-timeline/types';
import { MotionRange } from '../atoms/MotionRange';

export function MotionTimelineStage({ snapshot, opening, actions }: {
  readonly snapshot: MotionTimelineSnapshot;
  readonly opening?: MotionUiField;
  readonly actions: MotionRangeActions;
}) {
  return <div className="motion-timeline-stage" role="region"
    aria-label="Keyframes timeline. Use the slider or arrow keys to move through time.">
    <div className="motion-timeline-stage-content" style={{
      width: `calc(${snapshot.stageWidthPercent}% - 19px)`, '--motion-progress': snapshot.progressRatio,
    } as CSSProperties}>
      <div className="motion-timeline-ruler" data-motion-ticks="true">
        {snapshot.ticks.map(tick => <span key={tick.timeMs} style={{ '--motion-tick': tick.xRatio } as CSSProperties}>{tick.label}</span>)}
      </div>
      <MotionRange className="motion-timeline-scrubber" min="0" max={snapshot.transport.durationMs} step="1"
        value={snapshot.transport.currentTimeMs} opening={opening} field="seek" actions={actions}
        data-motion-scrubber="true" aria-label="Timeline scrubber" disabled={!snapshot.controls.seek} />
      <div className="motion-timeline-playhead" data-motion-playhead="true" aria-hidden="true"><i /></div>
      <div className="motion-timeline-markers" data-motion-markers="true" aria-hidden="true">
        {snapshot.tracks.flatMap(track => track.markers.map((marker, index) => <i key={`${track.property}:${index}`}
          title={marker.label} style={{ '--motion-marker': marker.xRatio, '--motion-track': marker.rowIndex } as CSSProperties} />))}
      </div>
    </div>
  </div>;
}
