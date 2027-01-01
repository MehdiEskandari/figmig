import { inspectorPositionStore as store } from '../../features/inspector-position/store';
import { POSITION_MIRROR_MODES } from '../../features/inspector-position/policy';
import type { PositionSnapshot } from '../../features/inspector-position/types';
import { InspectorPositionField } from '../atoms/InspectorPositionField';
import { InspectorPositionIcon } from '../atoms/InspectorPositionIcon';
import { InspectorPositionAlignment } from './InspectorPositionAlignment';

export function InspectorPositionVector({
  snapshot,
  enabled,
  moreOpen,
}: {
  snapshot: PositionSnapshot;
  enabled: boolean;
  moreOpen: boolean;
}) {
  const vector = snapshot.vector;
  if (!vector) return null;
  const radius = snapshot.fields.find((field) => field.property === 'cornerRadius');
  return (
    <>
      <div className="design-vector-header-row">
        <span className="design-section-heading">
          <span className="design-component-header-title-shell">
            <h1 className="design-component-header-title">Vector</h1>
          </span>
        </span>
        {vector.source !== 'document' && (
          <div className="design-frame-header-actions">
            <button
              className={`design-icon-button design-icon-button--ghost${vector.editing ? ' is-open' : ''}`}
              type="button"
              title={vector.editing ? 'Done editing path' : 'Edit path'}
              aria-label={vector.editing ? 'Done editing path' : 'Edit path'}
              aria-pressed={vector.editing}
              disabled={!enabled || !vector.editToggle}
              onClick={() => store.getState().execute({ kind: 'vector-edit-toggle' })}
            >
              <InspectorPositionIcon name="editObject" />
            </button>
          </div>
        )}
      </div>
      <div className="design-vector-geometry design-position">
        <InspectorPositionAlignment snapshot={snapshot} enabled={enabled} moreOpen={moreOpen} />
        <div className="design-position-row">
          {snapshot.fields
            .filter((field) => field.property === 'x' || field.property === 'y')
            .map((field) => (
              <InspectorPositionField key={field.property} field={field} vector />
            ))}
        </div>
        <div className="design-position-row design-vector-mirroring-row">
          <fieldset className="design-vector-mirroring-options" aria-label="Vector mirroring">
            {POSITION_MIRROR_MODES.map(([mode, label], index) => (
              <button
                key={mode}
                className={`design-vector-mirroring-option${vector.mirrorMode === mode ? ' is-active' : ''}`}
                type="button"
                role="radio"
                aria-checked={vector.mirrorMode === mode}
                aria-label={label}
                title={label}
                disabled={!enabled || !vector.mirrorEnabled}
                onClick={() => store.getState().execute({ kind: 'vector-mirror', mode })}
              >
                <span aria-hidden="true">
                  <InspectorPositionIcon
                    name={
                      (
                        [
                          'vectorMirrorNone',
                          'vectorMirrorAngle',
                          'vectorMirrorAngleAndLength',
                        ] as const
                      )[index]!
                    }
                  />
                </span>
                <span className="inspector-visually-hidden">{label}</span>
              </button>
            ))}
          </fieldset>
        </div>
        {radius && (
          <div className="design-position-row design-vector-corner-radius-row">
            <InspectorPositionField field={radius} vector />
          </div>
        )}
      </div>
    </>
  );
}
