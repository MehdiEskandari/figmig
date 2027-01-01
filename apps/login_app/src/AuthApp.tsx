import { useEffect } from 'react';
import { Button } from '@figmig/ui';
import { useStore } from 'zustand';
import { AuthTemplate } from './components/templates/AuthTemplate';
import { AuthForm } from './components/organisms/AuthForm';
import type { AuthStore } from './features/auth/auth-store';
import { translate, type MessageKey } from './features/auth/messages';
import { developmentAccounts, developmentPassword } from './platform/development-accounts';
declare const __FIGMIG_PRODUCTION__: boolean;
export function AuthApp({ store, onOAuth, development }: { store: AuthStore; onOAuth(provider: 'google' | 'github'): void; development: boolean }) {
  const s = useStore(store);
  const titleKey: MessageKey = s.mode === 'signup' ? 'welcomeTitle' : s.mode === 'signup_details' ? 'signupDetailsTitle' : s.mode === 'forgot' ? 'resetEmailTitle' : s.mode === 'reset' ? 'resetConfirmTitle' : s.mode === 'otp' ? 'otpTitle' : s.mode === 'totp_challenge' ? 'totpTitle' : 'signInTitle';
  useEffect(() => { document.documentElement.lang = s.lang; document.documentElement.dir = s.lang === 'fa' ? 'rtl' : 'ltr'; document.title = translate(s.lang, 'pageTitle'); }, [s.lang]);
  useEffect(() => {
    if (!s.toast) return;
    const timer = window.setTimeout(() => store.getState().clearToast(), 4500);
    return () => window.clearTimeout(timer);
  }, [s.toast, store]);
  return <>
    <AuthTemplate title={translate(s.lang, titleKey)} lang={s.lang} mode={s.mode} onLanguage={s.setLanguage} development={!__FIGMIG_PRODUCTION__ && development && s.mode === 'username' ? <section className="login-qa-panel" aria-label="QA test accounts">
      <p className="login-qa-panel-title">QA accounts</p><p className="login-qa-panel-copy">Local helper only. Pick an account to fill the seeded email and password.</p><div className="login-qa-grid">{developmentAccounts.map(account => <Button key={account.email} className="login-qa-account" data-qa-login-account={account.email} onClick={() => s.fillDevelopmentAccount(account.email, developmentPassword)}><span className="login-qa-account-email">{account.email.replace('@example.local', '')}</span><span className="login-qa-account-meta">{account.role} · unread {account.unread}</span></Button>)}</div>
    </section> : undefined}>
      <AuthForm store={store} onOAuth={onOAuth}/>
    </AuthTemplate>
    {s.toast && <div id="login-toast-host" role="status" aria-live="polite">{'text' in s.toast ? s.toast.text : translate(s.lang, s.toast.key, s.toast.params)}</div>}
  </>;
}
