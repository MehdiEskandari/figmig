import type { CSSProperties } from 'react';
import { inspectorPositionStore as store } from '../../features/inspector-position/store';
import { POSITION_ALIGNMENTS } from '../../features/inspector-position/policy';
import type { PositionSnapshot } from '../../features/inspector-position/types';
import { InspectorPositionIcon } from '../atoms/InspectorPositionIcon';

export function InspectorPositionAlignment({
  snapshot,
  enabled,
  moreOpen,
}: {
  snapshot: PositionSnapshot;
  enabled: boolean;
  moreOpen: boolean;
}) {
  return (
    <div className="design-position-row design-position-row--align">
      {[POSITION_ALIGNMENTS.slice(0, 3), POSITION_ALIGNMENTS.slice(3)].map((group, index) => (
        <div
          className="design-position-segmented"
          key={index}
          style={{ '--position-segment-columns': 3 } as CSSProperties}
        >
          {group.map(([alignment, title, icon]) => (
            <button
              type="button"
              key={alignment}
              title={title}
              disabled={!enabled || !snapshot.alignmentEnabled}
              aria-disabled={!enabled || !snapshot.alignmentEnabled || undefined}
              onClick={() => store.getState().execute({ kind: 'align', alignment })}
            >
              <InspectorPositionIcon name={icon} />
            </button>
          ))}
        </div>
      ))}
      {snapshot.more !== 'none' && (
        <button
          className={`design-position-more-button${moreOpen ? ' is-open' : ''}`}
          type="button"
          title="More actions"
          aria-label="More actions"
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          data-inspector-position-trigger="more"
          disabled={!enabled}
          onClick={(event) =>
            store
              .getState()
              .openMenu('more', event.currentTarget.getBoundingClientRect(), event.detail === 0)
          }
          onKeyDown={(event) => {
            if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
              event.preventDefault();
              event.stopPropagation();
              store.getState().openMenu('more', event.currentTarget.getBoundingClientRect(), true);
            }
          }}
        >
          <InspectorPositionIcon name="positionMoreActions" />
        </button>
      )}
    </div>
  );
}
