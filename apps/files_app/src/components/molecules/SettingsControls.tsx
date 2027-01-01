import type { ReactNode } from 'react';
import { Button } from '@figmig/ui';
import type { SettingsAction, SettingsPanelCommands, SettingsToggle } from '../../features/settings/panel-types';

export function SettingsLink({ label, action, commands, center = false, danger = false }: { label: string; action: SettingsAction; commands: SettingsPanelCommands; center?: boolean; danger?: boolean }) {
  return <Button className={`files-settings-link${center ? ' files-settings-link--center' : ''}${danger ? ' files-settings-link--danger' : ''}`} data-settings-action={action} onClick={event => commands.action(action, event.currentTarget)}>{label}</Button>;
}
export function SettingsField({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return <section className="files-settings-field"><h3 className="files-settings-field-label">{label}</h3><div className="files-settings-field-value">{value}</div>{children}</section>;
}
export function SettingsCheckbox({ name, label, checked, commands }: { name: SettingsToggle; label: string; checked: boolean; commands: SettingsPanelCommands }) {
  return <Button className={`files-settings-checkbox-row${checked ? ' is-checked' : ''}`} role="checkbox" aria-checked={checked} aria-label={label} data-settings-toggle={name} onClick={() => commands.toggle(name, !checked)}><span className="files-settings-checkbox-indicator" aria-hidden="true" /><span className="files-settings-checkbox-label">{label}</span></Button>;
}
export function SettingsDivider() { return <div className="files-settings-divider" role="separator" />; }
