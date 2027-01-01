import { inspectorPositionStore } from '../../features/inspector-position/store';
import {
  POSITION_CONSTRAINTS,
  isolatePositionButtonKey,
} from '../../features/inspector-position/policy';
import type {
  PositionAxis,
  PositionConstraint,
  PositionSnapshot,
} from '../../features/inspector-position/types';
import {
  InspectorPositionIcon,
  type InspectorPositionIconName,
} from '../atoms/InspectorPositionIcon';
export function InspectorPositionConstraintPreview({
  horizontal,
  vertical,
}: {
  horizontal: PositionConstraint;
  vertical: PositionConstraint;
}) {
  const lines = [
    [
      'left',
      'M6.5 10 L4.5 12 L6.5 14',
      horizontal === 'LEFT' || horizontal === 'LEFT_RIGHT' || horizontal === 'SCALE',
    ],
    [
      'right',
      'M17.5 10 L19.5 12 L17.5 14',
      horizontal === 'RIGHT' || horizontal === 'LEFT_RIGHT' || horizontal === 'SCALE',
    ],
    [
      'top',
      'M10 6.5 L12 4.5 L14 6.5',
      vertical === 'TOP' || vertical === 'TOP_BOTTOM' || vertical === 'SCALE',
    ],
    [
      'bottom',
      'M10 17.5 L12 19.5 L14 17.5',
      vertical === 'BOTTOM' || vertical === 'TOP_BOTTOM' || vertical === 'SCALE',
    ],
    ['horizontal', 'M12 9 L12 15', horizontal === 'CENTER'],
    ['vertical', 'M9 12 L15 12', vertical === 'CENTER'],
  ] as const;
  return (
    <svg className="design-position-constraint-preview-icon" viewBox="0 0 24 24">
      {lines.map(([direction, d, selected], index) => (
        <path
          key={direction}
          className={`design-position-constraint-preview-line${selected ? ' is-selected' : ''}`}
          data-constraint-direction={index < 4 ? direction : undefined}
          data-constraint-center-axis={index >= 4 ? direction : undefined}
          d={d}
        />
      ))}
    </svg>
  );
}
function constraintIcon(axis: PositionAxis, value: PositionConstraint): InspectorPositionIconName {
  if (axis === 'horizontal')
    return value === 'CENTER'
      ? 'constraintCenterX'
      : value === 'RIGHT'
        ? 'constraintRight'
        : value === 'SCALE' || value === 'LEFT_RIGHT'
          ? 'constraintScaleX'
          : 'constraintLeft';
  return value === 'CENTER'
    ? 'constraintCenterY'
    : value === 'BOTTOM'
      ? 'constraintBottom'
      : value === 'SCALE' || value === 'TOP_BOTTOM'
        ? 'constraintScaleY'
        : 'constraintTop';
}
export function InspectorPositionConstraints({
  constraints,
  open,
  menu,
  enabled,
}: {
  constraints: NonNullable<PositionSnapshot['constraints']>;
  open: boolean;
  menu: string | undefined;
  enabled: boolean;
}) {
  function select(axis: PositionAxis) {
    const value = constraints[axis];
    return (
      <button
        className={`design-position-constraint-select design-position-constraint-select--${axis}`}
        type="button"
        role="combobox"
        aria-label={`${axis === 'horizontal' ? 'Horizontal' : 'Vertical'} constraints`}
        aria-haspopup="menu"
        aria-expanded={menu === axis}
        disabled={!enabled}
        data-inspector-position-trigger={axis}
        onKeyDown={(event) => {
          isolatePositionButtonKey(event);
          if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            inspectorPositionStore
              .getState()
              .openMenu(axis, event.currentTarget.getBoundingClientRect(), true);
          }
        }}
        onClick={(event) =>
          inspectorPositionStore
            .getState()
            .openMenu(axis, event.currentTarget.getBoundingClientRect(), event.detail === 0)
        }
      >
        <span className="design-position-constraint-icon" aria-hidden="true">
          <InspectorPositionIcon name={constraintIcon(axis, value)} />
        </span>
        <span className="design-position-constraint-label">
          {POSITION_CONSTRAINTS[axis].find(([token]) => token === value)?.[1]}
        </span>
        <span className="design-position-constraint-caret" aria-hidden="true">
          <InspectorPositionIcon name="caretDown" />
        </span>
      </button>
    );
  }
  function target(axis: PositionAxis, value: PositionConstraint, label: string, variant: string) {
    const selected =
      constraints[axis] === value ||
      ((value === 'LEFT' || value === 'RIGHT') &&
        (constraints.horizontal === 'LEFT_RIGHT' || constraints.horizontal === 'SCALE')) ||
      ((value === 'TOP' || value === 'BOTTOM') &&
        (constraints.vertical === 'TOP_BOTTOM' || constraints.vertical === 'SCALE'));
    return (
      <button
        type="button"
        className={`design-position-constraint-diagram-target design-position-constraint-diagram-target--${variant}`}
        aria-label={label}
        disabled={!enabled}
        onKeyDown={isolatePositionButtonKey}
        onClick={() =>
          inspectorPositionStore.getState().execute({ kind: 'constraint', axis, value })
        }
      >
        <span
          className={`design-position-constraint-diagram-handle design-position-constraint-diagram-handle--${variant}${selected ? ' is-selected' : ''}`}
        />
      </button>
    );
  }
  return (
    <div className={`design-position-constraints-row${open ? '' : ' is-hidden'}`}>
      {select('horizontal')}
      <div className="design-position-constraints-preview">
        <span
          className="design-position-constraint-diagram"
          data-horizontal={constraints.horizontal}
          data-vertical={constraints.vertical}
        >
          <span className="design-position-constraint-diagram-row design-position-constraint-diagram-row--outer">
            {target('vertical', 'TOP', 'Top constraint', 'outer-y')}
          </span>
          <span className="design-position-constraint-diagram-row design-position-constraint-diagram-row--inner">
            {target('horizontal', 'LEFT', 'Left constraint', 'outer-x')}
            <span className="design-position-constraint-diagram-box">
              {target('horizontal', 'CENTER', 'Center horizontal constraint', 'inner-x')}
              {target('vertical', 'CENTER', 'Center vertical constraint', 'inner-y')}
            </span>
            {target('horizontal', 'RIGHT', 'Right constraint', 'outer-x')}
          </span>
          <span className="design-position-constraint-diagram-row design-position-constraint-diagram-row--outer">
            {target('vertical', 'BOTTOM', 'Bottom constraint', 'outer-y')}
          </span>
        </span>
      </div>
      {select('vertical')}
    </div>
  );
}
