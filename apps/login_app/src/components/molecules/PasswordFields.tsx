import { AuthField } from './AuthField';
import { passwordStrength } from '../../features/auth/validation';
import { translate, type Language } from '../../features/auth/messages';
export function PasswordFields({ kind, password, confirmation, lang, busy, onPassword, onConfirmation }: {
  kind: 'signup' | 'reset'; password: string; confirmation: string; lang: Language; busy: boolean;
  onPassword(value: string): void; onConfirmation(value: string): void;
}) {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const strength = passwordStrength(password, lang);
  const mismatch = !!password && !!confirmation && password !== confirmation;
  return <>
    <AuthField id={`${kind}-password-input`} name="new-password" label={t(kind === 'signup' ? 'password' : 'newPassword')} aria-label={t(kind === 'signup' ? 'signupPasswordAria' : 'resetPasswordAria')} type="password" autoComplete="new-password" readOnly={busy} value={password} onChange={event => onPassword(event.target.value)}/>
    <div className="pwd-strength" id={`${kind}-pwd-strength`} hidden={!password}>
      <div className="pwd-strength-bar"><span style={{ width: `${strength.score / 5 * 100}%`, background: strength.color }}/></div>
      <small className="pwd-strength-label" style={{ color: strength.color }}>{strength.label}</small>
    </div>
    <AuthField id={`${kind}-password-confirm-input`} name="confirm-password" label={t(kind === 'signup' ? 'confirmPassword' : 'confirmNewPassword')} aria-label={t(kind === 'signup' ? 'signupConfirmAria' : 'resetConfirmAria')} type="password" autoComplete="new-password" readOnly={busy} value={confirmation} onChange={event => onConfirmation(event.target.value)} aria-describedby={`${kind}-pwd-match`} aria-invalid={mismatch || undefined}/>
    <div className="pwd-match" id={`${kind}-pwd-match`} role="status" aria-live="polite" hidden={!password || !confirmation} data-match={mismatch ? 'no' : 'yes'}>{t(mismatch ? 'passwordsMismatch' : 'passwordsMatch')}</div>
  </>;
}
