import type { MotionUiProps } from '../../features/motion-timeline/types';
import { MotionIcon } from '../atoms/MotionIcon';
import { MotionRange } from '../atoms/MotionRange';
import { MotionCommandButton } from '../atoms/MotionCommandButton';
import { MotionTimeControls } from '../molecules/MotionTimeControls';
import { MotionTimelineStage } from '../molecules/MotionTimelineStage';
import { MotionTracks } from '../molecules/MotionTracks';

/** The native section is the CSS grid carrier. No wrapper is inserted between
 * that section and its four legacy grid children. */
export function MotionTimeline(props: MotionUiProps) {
  const { snapshot, actions, ranges } = props;
  return <>
    <MotionTimeControls {...props} />
    <MotionTracks tracks={snapshot.tracks} />
    <MotionTimelineStage snapshot={snapshot} opening={ranges.seek} actions={actions.range} />
    <div className="motion-timeline-zoom">
      <MotionRange min="25" max="400" step="5" value={snapshot.transport.zoomPercent} field="zoom"
        opening={ranges.zoom} actions={actions.range} data-motion-zoom="true" aria-label="Timeline zoom level" disabled={!snapshot.controls.zoom} />
      <MotionCommandButton aria-label="Collapse timeline" data-motion-collapse="true" disabled={!snapshot.controls.collapse}
        actions={actions} command={{ kind: 'collapse' }}><MotionIcon name="collapse" /></MotionCommandButton>
    </div>
  </>;
}
