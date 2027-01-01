import type { CSSProperties, KeyboardEvent } from 'react';
import type { PrototypeCommand, PrototypeMenu, PrototypeSettings } from '../../features/inspector-prototype/types';
import { InspectorPrototypeField } from '../atoms/InspectorPrototypeField';
import { InspectorPrototypeIcon } from '../atoms/InspectorPrototypeIcon';

export type PrototypeUiCommand = (command: PrototypeCommand, anchor?: HTMLElement) => boolean;
export type PrototypeUiMenu = (menu: PrototypeMenu, anchor: HTMLElement, preference?: 'selected' | 'first' | 'last') => void;
export function prototypeMenuTriggerKey(event: KeyboardEvent<HTMLButtonElement>, menu: PrototypeMenu, open: PrototypeUiMenu) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault(); event.stopPropagation(); open(menu, event.currentTarget, event.key === 'ArrowUp' ? 'last' : 'selected');
  }
}
export function InspectorPrototypeSettings({ settings, editable, menu, open, command }: {
  settings: PrototypeSettings; editable: boolean; menu: PrototypeMenu | null; open: PrototypeUiMenu; command: PrototypeUiCommand;
}) {
  return <section className="prototype-section prototype-settings-section" data-prototype-section="settings">
    <div className="prototype-section-header"><h2 className="prototype-section-title">Prototype settings</h2></div>
    <div className="prototype-settings-field"><label className="prototype-settings-accessible-label" htmlFor="prototype-device-select">Device</label>
      <button id="prototype-device-select" className="prototype-select-button" type="button" role="combobox" aria-label="Device" aria-haspopup="listbox" aria-expanded={menu === 'device'} data-prototype-control="device" disabled={!editable}
        onClick={event => open('device', event.currentTarget)} onKeyDown={event => prototypeMenuTriggerKey(event, 'device', open)}>
        <span>{settings.value}</span><InspectorPrototypeIcon name="caretDown" /></button></div>
    {settings.mode === 'PRESET' && settings.models.length > 0 && <div className="prototype-settings-field prototype-preset-device-row">
      <label className="prototype-settings-accessible-label" htmlFor="prototype-device-model-select">Model</label>
      <button id="prototype-device-model-select" className="prototype-select-button prototype-device-model-select" type="button" role="combobox" aria-label="Model" aria-haspopup="listbox" aria-expanded={menu === 'model'} data-prototype-control="device-model" disabled={!editable}
        onClick={event => open('model', event.currentTarget)} onKeyDown={event => prototypeMenuTriggerKey(event, 'model', open)}><span>{settings.model}</span><InspectorPrototypeIcon name="caretDown" /></button>
      <fieldset className="prototype-device-rotation" role="radiogroup" aria-label="Rotation" disabled={!editable}><legend className="prototype-settings-accessible-label">Rotation</legend>
        {(['PORTRAIT', 'LANDSCAPE'] as const).map(value => <label key={value} className="prototype-device-rotation-option" title={value === 'PORTRAIT' ? 'Portrait' : 'Landscape'}>
          <input type="radio" name="prototype-device-rotation" value={value} aria-label={value === 'PORTRAIT' ? 'Portrait' : 'Landscape'} data-prototype-preset-device-rotation="" checked={settings.orientation === value}
            onChange={() => command({ kind: 'preset', field: 'rotation', value })} /><span aria-hidden="true"><InspectorPrototypeIcon name={value === 'PORTRAIT' ? 'portrait' : 'landscape'} /></span></label>)}
      </fieldset></div>}
    {settings.mode === 'CUSTOM' && <><div className="prototype-settings-field" data-prototype-custom-device-settings=""><label className="design-form-field" style={{ width: '100%' }}><span className="design-label">Rotation</span>
      <select aria-label="Rotation" data-prototype-custom-device-orientation="" value={settings.orientation} disabled={!editable}
        onChange={event => command({ kind: 'custom', field: 'orientation', value: event.currentTarget.value })}><option value="PORTRAIT">Portrait</option><option value="LANDSCAPE">Landscape</option></select></label></div>
      <div className="prototype-settings-field" data-prototype-custom-device-dimensions=""><div className="design-grid" style={{ width: '100%' }}>
        {(['width', 'height'] as const).map(field => <label key={field} className="design-form-field"><span className="design-label">Device {field}</span>
          <InspectorPrototypeField kind="dimension" dimension={field} value={settings[field]} editable={editable} commit={value => command({ kind: 'custom', field, value })} /></label>)}
      </div></div></>}
    <div className="prototype-background-field">
      <button className="prototype-background-swatch" type="button" aria-label={`Solid color hex: ${settings.backgroundHex}`} data-prototype-background-swatch="" disabled={!editable}
        style={{ '--prototype-background-color': `#${settings.backgroundHex}` } as CSSProperties}
        onClick={event => { const input = event.currentTarget.parentElement?.querySelector<HTMLInputElement>('[data-prototype-background-input]'); input?.focus({ preventScroll: true }); input?.select(); }} />
      <label className="prototype-settings-accessible-label" htmlFor="prototype-background-color">Background color</label>
      <InspectorPrototypeField kind="background" value={settings.backgroundHex} editable={editable} commit={value => command({ kind: 'background', value })} />
    </div>
    {settings.mode === 'PRESET' && settings.thumbnailUrl && <div className="prototype-device-preview" data-prototype-device-preview="" style={{ '--prototype-device-preview-background': `#${settings.backgroundHex}` } as CSSProperties}>
      <img src={settings.thumbnailUrl} alt={settings.thumbnailLabel} style={settings.orientation === 'LANDSCAPE' ? { transform: 'rotate(-90deg)' } : undefined} data-prototype-device-preview-image="" /></div>}
  </section>;
}
