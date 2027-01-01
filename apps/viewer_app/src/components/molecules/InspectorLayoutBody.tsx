import type { CSSProperties } from 'react';
import type {
  LayoutChoice,
  LayoutCommand,
  LayoutSnapshot,
} from '../../features/inspector-layout/types';
import { inspectorLayoutStore } from '../../features/inspector-layout/store';
import { InspectorLayoutButton, InspectorLayoutMenuTrigger } from '../atoms/InspectorLayoutButton';
import { InspectorLayoutField } from '../atoms/InspectorLayoutField';
import { InspectorLayoutIcon } from '../atoms/InspectorLayoutIcon';
function Choices({
  rows,
  label,
  enabled,
  command,
  className = '',
}: {
  rows: readonly LayoutChoice[];
  label: string;
  enabled: boolean;
  command: (value: string) => LayoutCommand;
  className?: string;
}) {
  const active = rows.findIndex((row) => row.selected && !row.disabled && !row.placeholder),
    first = rows.findIndex((row) => !row.disabled && !row.placeholder);
  return (
    <div
      className={`design-layout-segmented${className ? ` ${className}` : ''}`}
      role="radiogroup"
      aria-label={label}
      style={{ '--segment-columns': rows.length } as CSSProperties}
    >
      {rows.map((row, index) =>
        row.placeholder ? (
          <span className="design-layout-segmented-empty-slot" key={row.value} aria-hidden="true" />
        ) : (
          <button
            key={row.value}
            type="button"
            className={row.selected ? 'is-active' : ''}
            role="radio"
            aria-label={row.label}
            title={row.label}
            aria-checked={row.selected}
            disabled={!enabled || row.disabled}
            tabIndex={index === (active < 0 ? first : active) ? 0 : -1}
            onClick={() => inspectorLayoutStore.getState().execute(command(row.value))}
            onKeyDown={(event) => {
              if (
                !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(
                  event.key,
                )
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              const available = rows.filter((value) => !value.disabled && !value.placeholder),
                current = available.indexOf(row),
                delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1,
                next =
                  available[
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? available.length - 1
                        : (current + delta + available.length) % available.length
                  ];
              if (next && inspectorLayoutStore.getState().execute(command(next.value))) {
                const buttons =
                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button');
                [...(buttons || [])]
                  .find((button) => button.getAttribute('aria-label') === next.label)
                  ?.focus();
              }
            }}
          >
            <InspectorLayoutIcon name={row.icon} />
          </button>
        ),
      )}
    </div>
  );
}
export function InspectorLayoutAlignment({
  snapshot,
  enabled,
}: {
  snapshot: LayoutSnapshot;
  enabled: boolean;
}) {
  return (
    <div
      className={`design-layout-alignment${snapshot.spaceBetween ? ' is-space-between' : ''}`}
      data-layout-direction={snapshot.direction}
      data-layout-spacing={snapshot.spaceBetween ? 'space-between' : 'packed'}
    >
      <div className="design-layout-alignment-dot-grid" aria-hidden="true">
        {Array.from({ length: 9 }, (_, index) => (
          <span key={index} className="design-layout-alignment-dot-cell">
            <span className="design-layout-alignment-dot" />
          </span>
        ))}
      </div>
      <div
        className={`design-layout-alignment-controls design-layout-alignment-controls--${snapshot.spaceBetween ? 'space-between' : 'grid'}`}
        role="radiogroup"
        aria-label="Alignment"
      >
        {snapshot.alignment.map((row) => (
          <button
            key={row.value}
            className={`design-layout-alignment-cell${snapshot.spaceBetween ? ' design-layout-alignment-space-cell' : ''}${row.selected ? ' is-active' : ''}`}
            type="button"
            role="radio"
            aria-label={row.label}
            title={row.label}
            aria-checked={row.selected}
            disabled={!enabled || row.disabled}
            onClick={(event) =>
              inspectorLayoutStore
                .getState()
                .execute({ kind: 'alignment', value: row.value, toggleSpacing: event.detail >= 2 })
            }
          >
            <span
              className={`design-layout-alignment-indicator${snapshot.spaceBetween ? ' design-layout-alignment-indicator--space-between' : ''}`}
              aria-hidden="true"
            >
              <span />
              <span />
              <span />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
export function InspectorLayoutBody({
  snapshot,
  enabled,
}: {
  snapshot: LayoutSnapshot;
  enabled: boolean;
}) {
  const fields = (row: string) => snapshot.fields.filter((field) => field.row === row),
    renderFields = (row: string) =>
      fields(row).map((field) => <InspectorLayoutField key={field.id} field={field}
        mixedTextDimension={snapshot.variant === 'text-multi' && row === 'dimensions' && !field.menu} />);
  return (
    <>
      <div className="design-layout-section-header">
        <h2 className="design-layout-section-title">{snapshot.title}</h2>
        <div className="design-layout-section-actions">
          {snapshot.fit && (
            <InspectorLayoutButton
              icon="resizeToFit"
              label="Resize to fit"
              command={{ kind: 'fit' }}
            />
          )}
          {snapshot.toggle && (
            <InspectorLayoutButton
              icon={snapshot.toggle.checked ? 'toggleAutoLayoutOn' : 'toggleAutoLayoutOff'}
              label="Toggle auto layout"
              checked={snapshot.toggle.checked}
              disabled={!snapshot.toggle.enabled}
              command={{ kind: 'toggle-auto-layout' }}
            />
          )}
        </div>
      </div>
      <div className="design-layout-section-body">
        {snapshot.textResize.length > 0 && (
          <div className="design-layout-row design-layout-row--text-resize" role="group" aria-label="Resizing">
            <span className="design-layout-row-label design-text-layout-label">Resizing</span>
            <Choices
              rows={snapshot.textResize}
              label="Resizing"
              className="design-text-resize-segment"
              enabled={enabled}
              command={(value) => ({
                kind: 'text-resize',
                value: value as 'Auto width' | 'Auto height' | 'Fixed size',
              })}
            />
          </div>
        )}
        {snapshot.flow.length > 0 && (
          <>
            <div className="design-layout-row-label">Flow</div>
            <div
              className="design-layout-row design-layout-row--flow"
              role="group"
              aria-label="Flow"
            >
              <Choices
                rows={snapshot.flow}
                label="Layout"
                enabled={enabled}
                command={(value) => ({
                  kind: 'flow',
                  value: value as 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID',
                })}
              />
              {snapshot.wrap !== null && (
                <InspectorLayoutButton
                  icon="layoutWrap"
                  label="Wrap"
                  checked={snapshot.wrap}
                  command={{ kind: 'wrap' }}
                />
              )}
              {snapshot.gridAutoPosition !== null && (
                <label
                  className={`design-layout-icon-button design-grid-auto-position${snapshot.gridAutoPosition ? ' is-active' : ''}`}
                  title="Toggle automatic positioning"
                >
                  <input
                    className="design-grid-auto-position-input"
                    type="checkbox"
                    aria-label="Toggle automatic positioning"
                    checked={snapshot.gridAutoPosition}
                    disabled={!enabled}
                    onChange={() =>
                      inspectorLayoutStore.getState().execute({ kind: 'grid-auto-position' })
                    }
                  />
                  <span aria-hidden="true">
                    <InspectorLayoutIcon name="gridAutoPosition" />
                  </span>
                </label>
              )}
            </div>
          </>
        )}
        {snapshot.showDimensionLabel && (
          <div className={`design-layout-row-label${snapshot.variant === 'text' || snapshot.variant === 'text-multi' ? ' design-text-layout-dimensions-label' : ''}`}>
            {snapshot.dimensionLabel}
          </div>
        )}
        <div
          className="design-layout-row design-layout-row--dimensions"
          role="group"
          aria-label={snapshot.dimensionLabel}
        >
          {renderFields('dimensions')}
          {snapshot.aspect && (
            <InspectorLayoutButton
              icon="lockAspectRatio"
              label="Lock aspect ratio"
              checked={snapshot.aspect.checked}
              disabled={!snapshot.aspect.enabled}
              command={{ kind: 'aspect' }}
            />
          )}
        </div>
        {(['min', 'max'] as const).map((row) => {
          const rowFields = fields(row);
          if (!rowFields.length) return null;
          const pair = (['Width', 'Height'] as const).map((axis) =>
            rowFields.find((field) => field.id.endsWith(axis)),
          );
          return (
            <div
              key={row}
              className="design-layout-constraint-group"
              role="group"
              aria-label={pair.flatMap((field) => field ? [field.label] : []).join(' + ')}
            >
              <div className="design-layout-row-label design-layout-constraint-row-label">
                <span>{pair[0]?.label}</span>
                <span>{pair[1]?.label}</span>
                <span aria-hidden="true" />
              </div>
              <div className="design-layout-row design-layout-row--constraints">
                {pair.map((field, index) => field ? (
                  <InspectorLayoutField key={field.id} field={field} />
                ) : (
                  <span key={index} aria-hidden="true" />
                ))}
                <span aria-hidden="true" />
              </div>
            </div>
          );
        })}
        {fields('span').length > 0 && (
          <>
            <div className="design-layout-row-label design-layout-row-label--pair design-grid-child-span-labels">
              <span>Column span</span>
              <span>Row span</span>
              <span aria-hidden="true" />
            </div>
            <div
              className="design-layout-row design-layout-row--dimensions design-layout-row--grid-child-spans"
              role="group"
              aria-label="Grid span"
            >
              {renderFields('span')}
              <span aria-hidden="true" />
            </div>
          </>
        )}
        {fields('spacing').length > 0 && (
          <>
            <div className={`design-layout-row-label${snapshot.fields.some((value) => value.target.kind === 'list-spacing' && value.target.owner === 'selection') ? ' design-layout-row-label--multi-spacing' : ''}`}>Spacing</div>
            <div
              className={`design-layout-row design-layout-row--spacing${snapshot.fields.some((value) => value.target.kind === 'list-spacing' && value.target.owner === 'component-set') ? ' design-layout-row--component-set-spacing' : snapshot.fields.some((value) => value.target.kind === 'list-spacing' && value.target.owner === 'selection') ? ' design-layout-row--multi-spacing' : ''}`}
            >
              {renderFields('spacing')}
            </div>
          </>
        )}
        {snapshot.grid ? (
          <>
            <div className="design-layout-row-label" aria-hidden="true" />
            <div className="design-layout-row design-layout-row--grid">
              <InspectorLayoutMenuTrigger
                menu={{ kind: 'grid-dimensions' }}
                popup="dialog"
                className="design-grid-dimensions"
                label={`Open grid dimensions picker. Current grid dimensions: ${snapshot.grid.columns} columns and ${snapshot.grid.rows ?? 'Auto'} rows`}
              >
                <span
                  className="design-grid-dimensions-preview"
                  style={
                    {
                      '--grid-preview-columns': Math.min(snapshot.grid.columns, 4),
                    } as CSSProperties
                  }
                >
                  {Array.from({ length: Math.min(snapshot.grid.columns, 4) }, (_, index) => (
                    <span key={index} />
                  ))}
                </span>
                <span className="design-grid-dimensions-label">
                  <span>{snapshot.grid.columns}</span>
                  <span aria-hidden="true">×</span>
                  <span>{snapshot.grid.rows ?? 'Auto'}</span>
                </span>
              </InspectorLayoutMenuTrigger>
              <div className="design-auto-layout-gap-stack">{renderFields('gap')}</div>
              <InspectorLayoutMenuTrigger
                menu={{ kind: 'settings' }}
                popup="dialog"
                label="Auto layout settings"
              >
                <InspectorLayoutIcon name="sliders" />
              </InspectorLayoutMenuTrigger>
            </div>
          </>
        ) : (
          snapshot.alignment.length > 0 && (
            <>
              <div className="design-layout-row-label design-layout-row-label--pair"><span>Alignment</span><span>Gap</span><span aria-hidden="true" /></div>
              <div className="design-layout-row design-layout-row--alignment">
                <InspectorLayoutAlignment snapshot={snapshot} enabled={enabled} />
                <div className="design-auto-layout-gap-stack">{renderFields('gap')}</div>
                <InspectorLayoutMenuTrigger
                  menu={{ kind: 'settings' }}
                  popup="dialog"
                  label="Auto layout settings"
                >
                  <InspectorLayoutIcon name="sliders" />
                </InspectorLayoutMenuTrigger>
              </div>
            </>
          )
        )}
        {snapshot.padding && (
          <>
            <div className="design-layout-row-label design-layout-row-label--padding">Padding</div>
            <div
              className={`design-layout-row design-layout-row--padding${snapshot.padding.independent ? ' is-independent' : ''}`}
            >
              <div
                className={`design-auto-layout-fields design-auto-layout-fields--${snapshot.padding.independent ? 'quad' : 'double'}`}
              >
                {renderFields(snapshot.padding.independent ? 'padding-side' : 'padding-pair')}
              </div>
              <InspectorLayoutButton
                icon="paddingIndependent"
                label="Individual padding"
                checked={snapshot.padding.independent}
                focusKey="padding-toggle"
                onClick={() => inspectorLayoutStore.getState().togglePadding()}
              />
            </div>
          </>
        )}
        {snapshot.clip && (
          <label className="design-layout-checkbox">
            <input
              className="design-layout-checkbox-input"
              type="checkbox"
              checked={snapshot.clip.checked}
              disabled={!enabled || !snapshot.clip.enabled}
              onChange={() => inspectorLayoutStore.getState().execute({ kind: 'clip' })}
            />
            <span
              className={`design-layout-checkbox-control${snapshot.clip.checked ? ' is-checked' : ''}`}
              aria-hidden="true"
            >
              <span className="design-layout-checkbox-check design-layout-checkbox-check--shadow">
                <InspectorLayoutIcon name="checkboxCheck" />
              </span>
              <span className="design-layout-checkbox-check">
                <InspectorLayoutIcon name="checkboxCheck" />
              </span>
            </span>
            <span className="design-layout-checkbox-label">Clip content</span>
          </label>
        )}
      </div>
    </>
  );
}
