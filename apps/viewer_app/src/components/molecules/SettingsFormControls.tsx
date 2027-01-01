import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { editorSettingsStore } from '../../features/editor-settings/store';
import { fieldLocked, settingsFieldLocks } from '../../features/editor-settings/policy';
import type { SecretSource } from '../../features/editor-settings/types';
import { SettingsLock, SettingsSource } from '../atoms/SettingsIndicators';
function useField(name: string) {
  const { data, activeTab, draft, busy, change } = useStore(editorSettingsStore);
  const locked = fieldLocked(data, activeTab, name);
  return { value: draft[name], disabled: locked || busy, locked, env: locked ? settingsFieldLocks[activeTab][name] : undefined, change };
}
export function SettingsField({ label, name, type = 'text', hint, min, max, placeholder = '', required = false, wide = false, source }: { label: string; name: string; type?: string; hint?: ReactNode; min?: number; max?: number; placeholder?: string; required?: boolean; wide?: boolean; source?: SecretSource }) {
  const field = useField(name);
  return <label className={`editor-settings-field${wide ? ' is-wide' : ''}`}>
    <span className="editor-settings-label"><strong>{label}</strong><SettingsLock env={field.env}/>{source && <SettingsSource source={source}/>}</span>
    <input name={name} type={type} value={typeof field.value === 'string' ? field.value : ''} placeholder={placeholder} autoComplete={type === 'password' ? 'new-password' : 'off'} min={min} max={max} required={required} disabled={field.disabled} data-env-locked={field.locked ? 'true' : undefined} onChange={event => field.change(name, event.target.value)}/>
    {hint && <small>{hint}</small>}
  </label>;
}
export function SettingsToggle({ name, title, description }: { name: string; title: string; description: string }) {
  const field = useField(name);
  return <label className={`editor-settings-toggle${field.locked ? ' is-locked' : ''}`}><span><strong>{title}</strong><small>{description}</small><SettingsLock env={field.env}/></span><span className="editor-settings-switch"><input name={name} type="checkbox" checked={field.value === true} disabled={field.disabled} data-env-locked={field.locked ? 'true' : undefined} onChange={event => field.change(name, event.target.checked)}/><i aria-hidden="true"/></span></label>;
}
export function SettingsClearSecret({ name, label, className }: { name: string; label: string; className?: string }) {
  const field = useField(name);
  return <label className={className}><input type="checkbox" name={name} checked={field.value === true} disabled={field.disabled} onChange={event => field.change(name, event.target.checked)}/> {label}</label>;
}
export function SettingsCardHeader({ number, title, subtitle }: { number: string; title: string; subtitle: string }) { return <header><span>{number}</span><div><h3>{title}</h3><p>{subtitle}</p></div></header>; }
export function SettingsFooter({ label, note = 'Changes apply to the next request.' }: { label: string; note?: string }) {
  const { status, busy } = useStore(editorSettingsStore);
  return <footer className="editor-settings-footer"><span data-editor-settings-status="" data-tone={status?.tone || ''} role="status">{status?.message || note}</span><button className="editor-settings-button is-primary" type="submit" disabled={busy}>{label}</button></footer>;
}
export function SettingsTestResult({ section }: { section: string }) { const result = useStore(editorSettingsStore, state => state.result); return <div className="editor-settings-result" data-editor-settings-result={section} data-tone={result?.tone || ''} hidden={!result} role="status">{result?.message}</div>; }
