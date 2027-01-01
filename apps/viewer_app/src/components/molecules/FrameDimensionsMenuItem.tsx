import { FrameDimensionsMenuIcon } from '../atoms/FrameDimensionsMenuIcon';

export function FrameDimensionsMenuItem({ label, value, kind, active, disabled, dimensions, choose }:
  { label: string; value: string; kind: 'layout' | 'preset'; active: boolean; disabled: boolean;
    dimensions?: readonly [number, number]; choose(): void }) {
  return <li role="none"><button className={`design-frame-menu-item${active ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}`}
    type="button" role={kind === 'layout' ? 'menuitemradio' : 'menuitemcheckbox'} aria-checked={active} aria-disabled={disabled}
    disabled={disabled} tabIndex={-1} data-design-frame-choice={disabled ? undefined : kind} data-design-frame-value={disabled ? undefined : value}
    onClick={event => { event.stopPropagation(); choose(); }}>
    <span className="design-frame-menu-item-text"><span className={`design-frame-menu-select-icon${active ? '' : ' is-empty'}`}><FrameDimensionsMenuIcon name="check" /></span>
      <span className="design-frame-menu-preset-option"><span className="design-frame-menu-label">{label}</span>
        {dimensions && <span className="design-frame-menu-meta">{dimensions[0]}<span>{'\u2009×\u2009'}</span>{dimensions[1]}</span>}
      </span></span>
  </button></li>;
}
