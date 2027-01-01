import { Button } from '@figmig/ui';
import type { SettingsPanelCommands, SettingsPanelModel } from '../../features/settings/panel-types';
import { CommunityProfileIllustration } from '../atoms/CommunityProfileIllustration';

export function CommunitySettingsPanel({ model, commands }: { model: SettingsPanelModel; commands: SettingsPanelCommands }) {
  const { profile, loaded, error } = model.community;
  return <div className="files-settings-community-panel" id="files-settings-panel-community" role="tabpanel" aria-labelledby="files-settings-tab-community"><div className="files-settings-community-copy">
    {profile ? <>
      <h3 className="files-settings-empty-title">{model.account.name}</h3><p className="files-settings-empty-copy">@{profile.handle}</p>
      <p className="files-settings-empty-copy">Your name, avatar, and handle are visible on your public profile.</p><a className="files-settings-primary-button" href={profile.url} target="_blank" rel="noopener noreferrer">View profile</a>
    </> : <>
      <div className="files-settings-community-icon" aria-hidden="true"><CommunityProfileIllustration /></div>
      <h3 className="files-settings-empty-title">Create your public profile</h3><p className="files-settings-empty-copy">Choose a unique handle for your public Figmig profile. Your profile shows your name and avatar.</p>
      {error ? <><p className="files-settings-subdialog-error" role="alert">{error}</p><Button className="files-settings-link" data-settings-action="retry-community" onClick={event => commands.action('retry-community', event.currentTarget)}>Try again</Button></> : <Button className="files-settings-primary-button" data-settings-action="claim-handle" disabled={!loaded} onClick={event => commands.action('claim-handle', event.currentTarget)}>{loaded ? 'Claim your handle' : 'Loading…'}</Button>}
    </>}
  </div></div>;
}
