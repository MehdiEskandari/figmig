import { useStore } from 'zustand';
import { Button, Input } from '@figmig/ui';
import { passwordHint, tokenExpirations, validSettingsDraft } from '../../features/settings/form-policy';
import type { createSettingsFormStore } from '../../features/settings/form-store';
import type { SettingsFormHost } from '../../features/settings/form-types';
import { SettingsFormField } from '../molecules/SettingsFormField';
import { TokenScopes } from '../molecules/TokenScopes';
import { SettingsFormTemplate } from '../templates/SettingsFormTemplate';

export function SettingsForm({ store, dismiss, external }: { store: ReturnType<typeof createSettingsFormStore>; dismiss(): void; external: SettingsFormHost['external'] }) {
  const { model, draft, emailSent, busy, error, edit, toggleScope, submit } = useStore(store);
  if (!model) return null;
  const { kind } = model;
  const hint = error || (kind === 'password' ? passwordHint(draft) : '');
  const fieldProps = { readOnly: busy, 'aria-invalid': !!hint, 'aria-describedby': hint ? 'files-settings-form-error' : undefined };
  const title = { email: 'Change email', community: 'Create a Community profile', password: 'Change password', token: 'Generate new token', 'two-factor': model.twoFactorAction === 'disable' ? 'Disable two-factor authentication' : 'Set up two-factor authentication' }[kind];
  const label = { email: busy ? 'Saving…' : emailSent ? 'Confirm email' : 'Send code', community: busy ? 'Creating…' : 'Create profile', password: busy ? 'Updating…' : 'Change password', token: busy ? 'Generating…' : 'Generate token', 'two-factor': busy ? 'Continuing…' : 'Continue' }[kind];
  const focus = kind === 'email' && emailSent ? '[data-settings-email-code]' : 'input';
  const graphic = kind === 'community' ? <div className="files-community-claim-graphic" aria-hidden="true"><div className="files-community-claim-grid" /><span className="files-community-claim-rect" /><span className="files-community-claim-triangle" /><span className="files-community-claim-at">@yournamehere</span></div> : undefined;
  return <SettingsFormTemplate kind={kind} title={title} busy={busy} focus={focus} graphic={graphic} dismiss={dismiss} submit={() => { void submit(); }} actions={<>
    {(kind === 'password' || kind === 'two-factor') && <Button className="files-settings-subdialog-link is-leading" data-settings-action="forgot-password" disabled={busy} onClick={() => external('forgot-password')}>Forgot password?</Button>}
    {kind !== 'password' && <Button className="files-settings-subdialog-button is-secondary" data-close-settings-subdialog="" aria-disabled={busy} onClick={dismiss}>Cancel</Button>}
    <Button type="submit" className="files-settings-subdialog-button is-primary" data-settings-subdialog-submit={kind} disabled={!busy && !validSettingsDraft(model, draft, emailSent)} aria-disabled={busy}>{label}</Button>
  </>}>
    {kind === 'community' && <>
      <h3 className="files-community-claim-title">Create your Figmig Community profile</h3>
      <p className="files-settings-subdialog-hint">Your name, avatar, and handle will be public. Your email and private files stay private.</p>
      <label className="files-settings-subdialog-label" htmlFor="files-community-handle-input">Choose your Community handle</label>
      <div className="files-community-handle-field"><span>@</span><Input id="files-community-handle-input" data-settings-community-handle="" type="text" maxLength={15} autoComplete="off" value={draft.handle} placeholder="handle" {...fieldProps} onChange={event => edit('handle', event.target.value)} /></div>
      <p className="files-settings-subdialog-hint">Use up to 15 letters, numbers, or underscores.</p>
      <Button className="files-settings-subdialog-link" data-settings-action="community-guidelines" disabled={busy} onClick={() => external('community-guidelines')}>Community guidelines</Button>
    </>}
    {kind === 'email' && (emailSent ? <>
      <p className="files-settings-subdialog-copy">Enter the six-digit code sent to {draft.email}.</p>
      <SettingsFormField label="Confirmation code" data-settings-email-code="" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={draft.code} {...fieldProps} onChange={event => edit('code', event.target.value)} />
    </> : <>
      <p className="files-settings-subdialog-copy">Confirm your password, then verify your new email address.</p>
      <SettingsFormField label="New email" data-settings-email-address="" type="email" autoComplete="email" value={draft.email} {...fieldProps} onChange={event => edit('email', event.target.value)} />
      <SettingsFormField label="Current password" data-settings-email-password="" type="password" autoComplete="current-password" value={draft.password} {...fieldProps} onChange={event => edit('password', event.target.value)} />
    </>)}
    {kind === 'password' && <>
      <SettingsFormField label="Current password" data-settings-password-current="" type="password" autoComplete="current-password" value={draft.password} {...fieldProps} onChange={event => edit('password', event.target.value)} />
      <SettingsFormField label="New password" data-settings-password-next="" type="password" autoComplete="new-password" value={draft.newPassword} {...fieldProps} onChange={event => edit('newPassword', event.target.value)} />
      <SettingsFormField label="Confirm new password" data-settings-password-confirm="" type="password" autoComplete="new-password" value={draft.confirmPassword} {...fieldProps} onChange={event => edit('confirmPassword', event.target.value)} />
    </>}
    {kind === 'two-factor' && <>
      <p className="files-settings-subdialog-copy">For security purposes, please re-enter your password below.</p>
      <SettingsFormField label="Current password" data-settings-two-factor-password="" type="password" autoComplete="current-password" value={draft.password} {...fieldProps} onChange={event => edit('password', event.target.value)} />
    </>}
    {kind === 'token' && <>
      <p className="files-settings-subdialog-copy">Personal access tokens allow third-party tools to access your Figmig account. Keep tokens secret.</p>
      <SettingsFormField label="Token name" data-settings-token-name="" type="text" autoComplete="off" value={draft.tokenName} {...fieldProps} onChange={event => edit('tokenName', event.target.value)} />
      <label className="files-settings-subdialog-label">Expiration<select className="files-settings-subdialog-input" data-settings-token-expiration="" value={draft.expiration} disabled={busy} onChange={event => edit('expiration', event.target.value)}>{tokenExpirations.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
      <p className="files-settings-subdialog-hint">This token will expire based on the selected duration.</p>
      <TokenScopes selected={draft.scopes} busy={busy} toggle={toggleScope} />
    </>}
    {hint && <p id="files-settings-form-error" className="files-settings-subdialog-error" role="alert">{hint}</p>}
  </SettingsFormTemplate>;
}
