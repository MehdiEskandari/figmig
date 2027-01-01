import type { MotionTrackSnapshot } from '../../features/motion-timeline/types';

/** Imported unknown tracks remain labelled decoration; there are no native
 * marker selection/drag/reorder commands to invent here. */
export function MotionTracks({ tracks }: { readonly tracks: readonly MotionTrackSnapshot[] }) {
  return <div className="motion-timeline-track-list" role="treegrid" aria-label="Motion tracks" data-motion-tracks="true">
    {tracks.length ? tracks.map(track => <div key={track.property} className="motion-timeline-track-row" role="row">
      <span>{track.label}</span><em>{track.count}</em>
    </div>) : <div className="motion-timeline-empty">No keyframes yet</div>}
  </div>;
}
