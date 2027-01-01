import { Button } from '@figmig/ui';
import { notificationPreferenceSections } from '../../features/settings/panel-policy';
import type { SettingsPanelCommands, SettingsPanelModel } from '../../features/settings/panel-types';
import { SettingsCheckbox, SettingsLink } from '../molecules/SettingsControls';

export function NotificationsSettingsPanel({ model, commands }: { model: SettingsPanelModel; commands: SettingsPanelCommands }) {
  return <div className="files-settings-notifications-panel" id="files-settings-panel-notifications" role="tabpanel" aria-labelledby="files-settings-tab-notifications">
    <section className="files-settings-notification-section files-settings-notification-section--browser"><h3 className="files-settings-notification-title files-settings-notification-title--compact">Browser notifications</h3><div className="files-settings-notification-link-row"><SettingsLink label={model.browserNotificationsLabel} action="enable-browser-notifications" commands={commands} /></div></section>
    <section className="files-settings-notification-section files-settings-notification-section--email"><h3 className="files-settings-notification-title">Email notifications</h3><SettingsCheckbox name="emailNotifications" label="Send notifications by email" checked={model.toggles.emailNotifications} commands={commands} /><p className="files-settings-notification-copy files-settings-notification-copy--checkbox">You&apos;ll still get other emails from Figmig, like important account or billing info.</p></section>
    <div className={`files-settings-pref-stack files-settings-pref-stack--notifications${model.toggles.emailNotifications ? '' : ' is-muted'}`}>
      {notificationPreferenceSections.map(section => <section key={section.id} className="files-settings-pref-section"><h3 className="files-settings-pref-legend">{section.label}</h3><div className="files-settings-choice-group" role="radiogroup" aria-label={section.label} onKeyDown={event => {
        if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault(); const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1) + buttons.length) % buttons.length;
        buttons[index]?.focus(); buttons[index]?.click();
      }}>{section.options.map(option => <Button key={option.value} className={`files-settings-choice${model.preferences[section.id] === option.value ? ' is-selected' : ''}`} role="radio" aria-checked={model.preferences[section.id] === option.value} tabIndex={model.preferences[section.id] === option.value ? 0 : -1} data-settings-choice={section.id} data-settings-value={option.value} onClick={() => commands.choose(section.id, option.value)}><span className="files-settings-choice-indicator" aria-hidden="true" /><span className="files-settings-choice-label">{option.label}</span></Button>)}</div></section>)}
      <section className="files-settings-pref-section files-settings-pref-section--activity"><h3 className="files-settings-pref-legend">Activity digests</h3><SettingsCheckbox name="activityDigests" label="Activity on my Community resources · Weekly" checked={model.toggles.activityDigests} commands={commands} /></section>
    </div>
    <section className="files-settings-notification-section files-settings-notification-section--product"><h3 className="files-settings-notification-title">Product tips and news</h3><SettingsCheckbox name="productTips" label="Send me occasional emails with updates and promotions from Figmig" checked={model.toggles.productTips} commands={commands} /></section>
    <p className="files-settings-notification-copy files-settings-notification-disclaimer">You can unsubscribe from Figmig emails any time. For more information, review our <SettingsLink label="Privacy Policy" action="privacy-policy" commands={commands} />.</p>
  </div>;
}
