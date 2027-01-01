import type { CSSProperties, ReactNode, RefObject, KeyboardEvent } from 'react';
import type { StoreApi } from 'zustand';
import type { EffectsState } from '../../features/inspector-effects/store';
import type { EffectField, EffectRow, EffectsMenu, EffectsSnapshot } from '../../features/inspector-effects/types';
import { InspectorEffectsIcon, type InspectorEffectsIconName } from '../atoms/InspectorEffectsIcon';
import { InspectorEffectsField } from '../molecules/InspectorEffectsField';

function MetricIcon({ field }: { field: EffectField }) {
  if (field === 'radius') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 6.5h10M7 9h10M7 11.5h10M7 14h10M7 16.5h10" fill="none" stroke="currentColor" strokeWidth="1" opacity=".65" /></svg>;
  if (field === 'spread') return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2.5" fill="none" stroke="currentColor" /><path d="M11 5h2m3.25 2.25 1.5 1.5M18 12h2m-3.75 4.25 1.5 1.5M11 19h2m-6.75-2.75 1.5 1.5M4 12h2m.25-4.75 1.5 1.5" fill="none" stroke="currentColor" strokeLinecap="round" /></svg>;
  return null;
}
export function InspectorEffectsSettings({ store, token, snapshot, menu, style, settingsRef, childRef, open, close }: {
  store: StoreApi<EffectsState>; token: string; snapshot: EffectsSnapshot; menu: EffectsMenu; style: CSSProperties;
  settingsRef: RefObject<HTMLDivElement | null>; childRef: RefObject<HTMLDivElement | null>;
  open(menu: EffectsMenu, element: HTMLElement): void; close(parent?: boolean): void;
}) {
  const row: EffectRow | undefined = snapshot.rows[menu.index];if (!row) return null;
  const index = menu.index, editable = snapshot.editable;
  const field = (name: EffectField, label: string, tag = '', className?: string) => <label className="design-effect-settings-input-shell">
    <span className={`design-effect-settings-input-tag${tag ? '' : ' is-icon'}`}>{tag || <MetricIcon field={name} />}</span>
    <InspectorEffectsField store={store} token={token} row={row} index={index} field={name} label={label} className={className} />
  </label>;
  const setting = (label: string, control: ReactNode, className = '') => <div className={`design-effect-settings-row${className ? ` ${className}` : ''}`}>
    <span className="design-effect-settings-label">{label}</span><div className="design-effect-settings-control">{control}</div>
  </div>;
  const segmented = (name: 'blurType' | 'noiseType', options: readonly (readonly [string, string])[]) => <div className="design-effect-settings-segmented" role="radiogroup" aria-label={name}>
    {options.map(([value, label]) => <button key={value} className={`design-effect-settings-segment${row[name] === value ? ' is-active' : ''}`} type="button" role="radio" aria-checked={row[name] === value}
      data-design-effect-choice={name} data-design-effect-choice-value={value} data-design-index={index} disabled={!editable}
      onClick={() => store.getState().command(token, { kind: 'choice', index, field: name, value })}>{label}</button>)}
  </div>;
  const checkbox = (name: 'showShadowBehindNode' | 'clipToShape', label: string) => <label className="design-effect-settings-checkbox-row">
    <input type="checkbox" checked={row[name]} data-design-effect-checkbox={name} data-design-index={index} disabled={!editable}
      onChange={event => store.getState().command(token, { kind: 'checkbox', index, field: name, value: event.currentTarget.checked })} /><span>{label}</span>
  </label>;
  const color = <div className="design-effect-settings-color-control">
    <button className="design-effect-settings-color-swatch" type="button" style={{ '--effect-swatch-color': `#${row.hex}`, '--effect-swatch-opacity': row.opacity / 100 } as CSSProperties}
      aria-label={`Solid color hex: ${row.hex}`} data-design-effect-color-open={index} data-design-collection="effects" data-design-index={index}
      disabled={!editable} onClick={event => store.getState().openNative(token, 'color', index, event.currentTarget)} />
    <InspectorEffectsField store={store} token={token} row={row} index={index} field="hex" label="Effect color" className="design-effect-settings-color-input" />
    <label className="design-effect-settings-opacity-shell"><InspectorEffectsField store={store} token={token} row={row} index={index} field="opacity" label="Effect opacity" className="design-effect-settings-opacity-input" />
      <span className="design-effect-settings-input-tag">%</span></label>
  </div>;
  const shadow = ['DROP_SHADOW', 'INNER_SHADOW'].includes(row.type), blur = ['LAYER_BLUR', 'BACKGROUND_BLUR'].includes(row.type), progressive = row.blurType === 'PROGRESSIVE';
  const noise = row.type === 'NOISE', texture = row.type === 'GRAIN', glass = row.type === 'GLASS';
  const showBlend = shadow || noise;
  function menuKey(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]:not([disabled]),[role="menuitemcheckbox"]:not([aria-disabled="true"])'));
    const current = items.indexOf(event.target as HTMLElement);if (!items.length) return;
    event.stopPropagation();let target = -1;
    if (event.key === 'Escape') { event.preventDefault();close(true);return; }
    if (event.key === 'ArrowDown') target = (current + 1) % items.length;
    if (event.key === 'ArrowUp') target = (current - 1 + items.length) % items.length;
    if (event.key === 'Home') target = 0;if (event.key === 'End') target = items.length - 1;
    if (target >= 0) { event.preventDefault();items[target]?.focus({ preventScroll: true }); }
    if (['Enter', ' '].includes(event.key) && current >= 0) { event.preventDefault();items[current]?.click(); }
  }
  function choose(value: string, element: HTMLElement) {
    if (value === 'SHADER') { store.getState().openShader(token, index);return; }
    if (store.getState().command(token, { kind: menu.kind === 'blend' ? 'blend' : 'type', index, value })) close(true);
  }
  return <div ref={settingsRef} className={`design-flyout-popover design-effect-settings-popover design-effect-settings-popover--${row.type.toLowerCase().replaceAll('_', '-')}`}
    style={style} role="dialog" aria-label="Effect settings" data-design-effect-settings-picker="true" data-design-readonly-allowed="true"
    onKeyDown={event => { event.stopPropagation();if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault();close(menu.kind !== 'settings'); } }}>
    <div className="design-effect-settings-header">
      <div className="design-effect-settings-type-wrap">
        <button className={`design-effect-type-button design-effect-type-button--settings${menu.kind === 'type' ? ' is-open' : ''}`} type="button" aria-haspopup="menu" aria-expanded={menu.kind === 'type'}
          aria-label="Effect settings" data-design-effect-type={row.type} data-design-effect-settings-submenu="type" data-design-index={index} data-design-readonly-allowed="true"
          onClick={event => open({ kind: 'type', index }, event.currentTarget)}>
          <span className="design-effect-type-icon" aria-hidden="true"><InspectorEffectsIcon name={row.type as InspectorEffectsIconName} /></span><span className="design-effect-type-label">{row.label}</span>
          <span className="design-effect-type-caret" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="currentColor" fillRule="evenodd" d="M9.146 11.146a.5.5 0 0 1 .708 0L12 13.293l2.146-2.147a.5.5 0 0 1 .708.708l-2.5 2.5a.5.5 0 0 1-.708 0l-2.5-2.5a.5.5 0 0 1 0-.708" clipRule="evenodd" /></svg></span>
        </button>
        {menu.kind === 'type' && <div ref={childRef} className="design-effect-inline-menu design-effect-inline-menu--select menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp" role="listbox" aria-label="Effect type" data-effect-settings-menu={`effect-settings-type-${index}`} onKeyDown={menuKey} tabIndex={-1}>
          <div className="design-effect-type-menu-list" role="menu" aria-label="Effect type">{snapshot.types.map(option => <div key={option.value}>
            {option.separatorBefore && <div className="design-effect-type-menu-separator" role="separator" />}
            <button className={`design-effect-type-option${row.type === option.value ? ' is-active' : ''}`} type="button" role="menuitemradio" aria-checked={row.type === option.value} tabIndex={row.type === option.value ? 0 : -1}
              data-design-menu-option="true" data-design-index={index} data-design-value={option.value} disabled={!editable} onClick={event => choose(option.value, event.currentTarget)}>
              <span className="design-effect-type-option-check" aria-hidden="true"><InspectorEffectsIcon name={option.value as InspectorEffectsIconName} /></span><span className="design-effect-type-option-label">{option.label}</span>
            </button>
          </div>)}</div>
        </div>}
      </div>
      {showBlend && <div className="design-effect-settings-blend-wrap">
        <button className={`design-effect-settings-blend-button${menu.kind === 'blend' ? ' is-open' : ''}`} type="button" aria-label="Blend mode" aria-haspopup="menu" aria-expanded={menu.kind === 'blend'}
          data-design-effect-settings-submenu="blend" data-design-index={index} data-design-readonly-allowed="true" onClick={event => open({ kind: 'blend', index }, event.currentTarget)}><InspectorEffectsIcon name="appearanceBlendMode" /></button>
        {menu.kind === 'blend' && <div ref={childRef} className="design-effect-inline-menu design-effect-inline-menu--blend menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp"
          role="presentation" data-effect-settings-menu={`effect-settings-blend-${index}`} onKeyDown={menuKey} tabIndex={-1}>
          <ul className="menu-primitive__list__i3VRn" tabIndex={-1} role="menu" aria-label="Effect blend mode" aria-orientation="vertical">{snapshot.blends.map((group, groupIndex) =>
            <ul key={groupIndex} className="menu__group__KwU4I" role="none">{group.map(option => <li key={option.value} role="menuitemcheckbox" aria-checked={row.blendMode === option.value} aria-disabled={!editable}
              tabIndex={row.blendMode === option.value ? 0 : -1} className="menu__item__Tl2MO menu__selectItem__I9GzL" data-design-menu-option="true" data-design-index={index} data-design-value={option.value}
              onClick={event => { if (editable) choose(option.value, event.currentTarget); }}><span className="menu__itemText__qcxtq menu__selectItemText__m9o3C"><span className="menu__selectIcon__zD-Q-" aria-hidden="true"><InspectorEffectsIcon name="checkSmall" /></span>{option.label}</span></li>)}</ul>)}</ul>
        </div>}
      </div>}
      <button className="design-effect-settings-close" type="button" aria-label="Close" data-design-effect-settings-close="true" data-design-readonly-allowed="true" onClick={() => close()}><InspectorEffectsIcon name="close" /></button>
    </div>
    <div className="design-effect-settings-body">
      {shadow && <><div className="design-effect-settings-rows design-effect-settings-rows--shadow">
        {setting('Position', field('offset.x', 'Position X', 'X'))}{setting('', field('offset.y', 'Position Y', 'Y'))}
        {setting('Blur', field('radius', 'Blur radius'))}{setting('Spread', field('spread', 'Spread'))}{setting('Color', color, 'design-effect-settings-row--color')}
      </div>{checkbox('showShadowBehindNode', 'Show behind transparent areas')}</>}
      {blur && <div className={`design-effect-settings-rows design-effect-settings-rows--blur${progressive ? ' is-progressive' : ''}`}>
        <div className="design-effect-settings-segment-row design-effect-settings-segment-row--three"><span className="inspector-visually-hidden">Type</span>{segmented('blurType', [['NORMAL', 'Uniform'], ['PROGRESSIVE', 'Progressive']])}</div>
        {progressive ? <>{setting('Start', field('progressiveStart', 'Start'))}{setting('End', field('radius', 'End'))}</> : setting('Blur', field('radius', 'Blur radius'))}
      </div>}
      {noise && <div className="design-effect-settings-rows design-effect-settings-rows--noise">
        <div className="design-effect-settings-segment-row design-effect-settings-segment-row--three">{segmented('noiseType', [['MONOTONE', 'Mono'], ['DUOTONE', 'Duo'], ['MULTITONE', 'Multi']])}</div>
        {setting('Noise size', field('noiseSize.x', 'Noise size X', 'X'))}{setting('', field('noiseSize.y', 'Noise size Y', 'Y'))}{setting('Density', field('density', 'Density'))}{setting('Color', color, 'design-effect-settings-row--color')}
      </div>}
      {texture && <><div className="design-effect-settings-rows design-effect-settings-rows--texture">
        {setting('Size', field('textureSize.x', 'Size X', 'X'))}{setting('', field('textureSize.y', 'Size Y', 'Y'))}{setting('Radius', field('radius', 'Radius'))}
      </div>{checkbox('clipToShape', 'Clip to shape')}</>}
      {glass && <><div className="design-effect-glass-light-row"><span className="design-effect-glass-orb" aria-hidden="true" /><span>Light</span>
        <label aria-label="Angle"><InspectorEffectsField store={store} token={token} row={row} index={index} field="lightAngle" label="Angle" className="" /></label>
        <label aria-label="Intensity"><InspectorEffectsField store={store} token={token} row={row} index={index} field="lightIntensity" label="Intensity" className="" /></label>
      </div><div className="design-effect-glass-sliders">{(['refraction', 'depth', 'dispersion', 'frost', 'splay'] as const).map(name => {
        const label = name.charAt(0).toUpperCase() + name.slice(1), value = row.fields[name].value;
        return <div key={name} className="design-effect-glass-slider-row"><span>{label}</span><div className="design-effect-glass-slider" role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
          <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div><label aria-label={label}><InspectorEffectsField store={store} token={token} row={row} index={index} field={name} label={label} className="" /></label></div>;
      })}</div></>}
    </div>
  </div>;
}
