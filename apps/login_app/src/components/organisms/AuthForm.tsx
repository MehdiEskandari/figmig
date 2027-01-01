import { useEffect, useRef } from 'react';
import { Button } from '@figmig/ui';
import { useStore } from 'zustand';
import type { AuthStore } from '../../features/auth/auth-store';
import { translate, type MessageKey } from '../../features/auth/messages';
import type { DraftField, Feedback } from '../../features/auth/types';
import { passwordStrength } from '../../features/auth/validation';
import { AuthField } from '../molecules/AuthField';
import { PasswordFields } from '../molecules/PasswordFields';
import { OAuthButtons } from '../molecules/OAuthButtons';
import { AuthSubmit } from '../molecules/AuthSubmit';
export function AuthForm({ store, onOAuth }: { store: AuthStore; onOAuth(provider: 'google' | 'github'): void }) {
  const s = useStore(store);
  const form = useRef<HTMLFormElement>(null);
  const mounted = useRef(false);
  const t = (key: MessageKey, params?: Record<string, string | number>) => translate(s.lang, key, params);
  const feedback = (value: Feedback) => 'text' in value ? value.text : t(value.key, value.params);
  const field = (name: DraftField) => ({ value: s[name], readOnly: s.submitting, onChange: (event: React.ChangeEvent<HTMLInputElement>) => s.setField(name, event.target.value) });
  useEffect(() => {
    if (mounted.current) form.current?.querySelector('input')?.focus({ preventScroll: true });
    mounted.current = true;
  }, [s.mode, s.credentialMode]);
  useEffect(() => {
    if (s.mode !== 'otp') return;
    s.tick(); const timer = window.setInterval(() => store.getState().tick(), 500);
    return () => window.clearInterval(timer);
  }, [s.mode, store]);
  const password = s.mode === 'reset' ? s.resetPassword : s.signupPassword;
  const confirmation = s.mode === 'reset' ? s.resetConfirmPassword : s.signupConfirmPassword;
  const passwordInvalid = (s.mode === 'reset' || s.mode === 'signup_details') && !!password && (passwordStrength(password, s.lang).score < 2 || password !== confirmation);
  const label: MessageKey = s.mode === 'signup' ? 'continueEmail' : s.mode === 'signup_details' ? 'createAccount' : s.mode === 'forgot' || s.mode === 'reset' ? 'resetPassword' : s.mode === 'otp' || s.mode === 'totp_challenge' ? 'verifyCode' : 'login';
  return <>
    <form ref={form} className="q-form animate-fade-in" noValidate aria-busy={s.submitting} onSubmit={event => { event.preventDefault(); void s.submit(); }}>
      {(s.mode === 'username' || s.mode === 'signup') && <OAuthButtons lang={s.lang} onStart={onOAuth} busy={s.submitting}/>}
      {s.mode === 'username' && (s.credentialMode === 'phone' ? <AuthField id="login-phone-input" name="phone" label={t('phone')} aria-label={t('phoneAria')} inputMode="tel" maxLength={20} autoComplete="tel" {...field('phone')}/> : <>
        <AuthField id="login-username-input" name="email" label={t('email')} aria-label={t('emailAria')} type="email" autoComplete="username" {...field('username')}/>
        <AuthField id="login-password-input" name="password" label={t('password')} aria-label={t('passwordAria')} type="password" autoComplete="current-password" {...field('password')}/>
        <div className="login-reset-row"><Button data-login-action="forgot" className="login-link-button" onClick={() => s.setMode('forgot')}>{t('resetPassword')}</Button></div>
      </>)}
      {s.mode === 'signup_details' && <AuthField id="signup-name-input" name="display_name" label={t('displayName')} aria-label={t('signupNameAria')} autoComplete="name" {...field('signupDisplayName')}/>}
      {(s.mode === 'signup' || s.mode === 'signup_details') && <AuthField id="signup-email-input" name="email" label={t('email')} aria-label={t('signupEmailAria')} type="email" autoComplete="email" {...field('signupEmail')}/>}
      {s.mode === 'reset' && <p className="login-auth-note">{t('resetNote')}</p>}
      {(s.mode === 'signup_details' || s.mode === 'reset') && <PasswordFields kind={s.mode === 'reset' ? 'reset' : 'signup'} password={password} confirmation={confirmation} lang={s.lang} busy={s.submitting} onPassword={value => s.setField(s.mode === 'reset' ? 'resetPassword' : 'signupPassword', value)} onConfirmation={value => s.setField(s.mode === 'reset' ? 'resetConfirmPassword' : 'signupConfirmPassword', value)}/>}
      {s.mode === 'forgot' && <AuthField id="forgot-email-input" name="email" label={t('email')} aria-label={t('emailAria')} type="email" autoComplete="email" {...field('forgotEmail')}/>}
      {s.mode === 'totp_challenge' && <>
        <p className="login-auth-note">{t('totpNote')}</p>
        <AuthField id="totp-code-input" name="totp_code" label={t('totpCode')} aria-label={t('totpAria')} inputMode="numeric" autoComplete="one-time-code" maxLength={6} style={{ textAlign: 'center', letterSpacing: 8, fontSize: 18 }} {...field('totpCode')}/>
      </>}
      {s.mode === 'otp' && <>
        <p className="otp-phone-summary">{t('phoneSummary', { phone: s.lang === 'fa' ? s.phone.replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] || d) : s.phone })}</p>
        <AuthField id="login-otp-input" name="code" label={t('otp')} aria-label={t('otpAria')} inputMode="numeric" autoComplete="one-time-code" maxLength={6} style={{ textAlign: 'center', letterSpacing: 8 }} {...field('otp')}/>
        <p className="login-note-inline" data-login-otp-countdown="true">{t('otpCountdown', { seconds: s.countdown })}</p>
        <Button data-login-otp-resend="true" className="login-underlink" disabled={s.countdown > 0} aria-disabled={s.submitting || undefined} onClick={() => void s.resend()}>{t(s.countdown ? 'resendCodeIn' : 'resendCode', { seconds: s.countdown })}</Button>
      </>}
      <AuthSubmit label={t(label)} busy={s.submitting} invalid={passwordInvalid}/>
      {s.mode === 'username' && <div className="login-credential-switch-row"><Button className="login-underlink" data-login-credential-mode={s.credentialMode === 'phone' ? 'email' : 'phone'} onClick={() => s.setCredentialMode(s.credentialMode === 'phone' ? 'email' : 'phone')}>{t(s.credentialMode === 'phone' ? 'emailPasswordLogin' : 'phoneLogin')}</Button></div>}
      {s.error && <p className="login-note-inline auth-error" data-login-error="true" role="alert" aria-live="assertive">{feedback(s.error)}</p>}
      {s.success && <p className="login-note-inline auth-success" data-login-success="true" role="status" aria-live="polite">{feedback(s.success)}</p>}
      {s.forgotDevToken && <Button className="login-underlink" data-development-reset="true" onClick={s.continueDevelopmentReset}>{t('forgotContinueDev')}</Button>}
    </form>
    {s.mode === 'username' ? <p className="login-signup-row"><span>{t('noAccount')}</span><Button className="login-underlink" data-login-mode-action="signup" onClick={() => s.setMode('signup')}>{t('createOne')}</Button></p> : <div className="login-back-row"><Button className="login-underlink" data-login-mode-action={s.mode === 'otp' ? 'phone' : 'back-to-login'} onClick={() => s.setMode('username')}>{t(s.mode === 'otp' ? 'changePhone' : s.mode === 'forgot' || s.mode === 'totp_challenge' ? 'cancel' : 'backToLogin')}</Button></div>}
  </>;
}
