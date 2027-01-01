import { createStore } from 'zustand/vanilla';
import { normalizePhone, normalizeCode, passwordStrength, validEmail } from './validation';
import type { AuthDependencies, AuthState, AuthMode, Feedback } from './types';
import type { Language, MessageKey } from './messages';

export function createAuthStore(deps: AuthDependencies, initial: { mode: 'username' | 'reset'; token: string; lang: Language; expired?: boolean }) {
  let generation = 0;
  let controller: AbortController | null = null;
  let disposed = false;
  const cancel = () => { generation++; controller?.abort(); controller = null; };
  const secrets = { password: '', signupPassword: '', signupConfirmPassword: '', resetPassword: '', resetConfirmPassword: '', otp: '', totpCode: '', challengeToken: '', phoneChallengeToken: '', forgotDevToken: '' };
  const store = createStore<AuthState>()((set, get) => ({
    ...secrets, username: '', phone: '', signupEmail: '', signupDisplayName: '', forgotEmail: '',
    mode: initial.mode, resetToken: initial.token, credentialMode: 'phone', lang: initial.lang,
    submitting: false, error: null, success: null, toast: initial.expired ? { key: 'sessionExpired' } : null,
    resendAt: 0, countdown: 0,
    setField(field, value) {
      if (get().submitting || disposed) return;
      const next = field === 'otp' || field === 'totpCode' ? normalizeCode(value) : value;
      set({ [field]: next, error: null });
      if ((field === 'otp' && get().mode === 'otp' || field === 'totpCode' && get().mode === 'totp_challenge') && next.length === 6) void get().submit();
    },
    setMode(mode) {
      cancel();
      if (get().mode === 'reset' && mode !== 'reset') deps.clearResetLocation();
      set({ ...secrets, mode, resetToken: mode === 'reset' ? get().resetToken : '', submitting: false, error: null, success: null, resendAt: 0, countdown: 0 });
    },
    setCredentialMode(credentialMode) { get().setMode('username'); set({ credentialMode }); },
    setLanguage(lang) { deps.saveLanguage(lang); set({ lang }); },
    async submit() {
      const s = get();
      if (s.submitting || disposed) return;
      const fail = (key: MessageKey) => set({ error: { key } });
      if (s.mode === 'signup') {
        if (!validEmail(s.signupEmail)) { fail('errInvalidInfo'); return; }
        get().setMode('signup_details'); return;
      }
      if (s.mode === 'username' && s.credentialMode === 'phone') { await requestPhone(); return; }
      if (s.mode === 'username') {
        if (!s.username.trim() || !s.password) { fail('errLoginRequired'); return; }
        await run('password', { email: s.username.trim(), password: s.password }, s.mode); return;
      }
      if (s.mode === 'signup_details') {
        if (!s.signupEmail.trim() || !s.signupDisplayName.trim() || !s.signupPassword || !s.signupConfirmPassword) { fail('errSignupRequired'); return; }
        if (!validEmail(s.signupEmail)) { fail('errInvalidInfo'); return; }
        if (s.signupPassword.length < 8) { fail('errPasswordShort'); return; }
        if (s.signupPassword !== s.signupConfirmPassword) { fail('passwordsMismatch'); return; }
        if (passwordStrength(s.signupPassword, s.lang).score < 2) { fail('errInvalidInfo'); return; }
        await run('signup', { email: s.signupEmail.trim(), password: s.signupPassword, display_name: s.signupDisplayName.trim() }, s.mode); return;
      }
      if (s.mode === 'forgot') {
        if (!validEmail(s.forgotEmail)) { fail('errForgotEmail'); return; }
        await run('password-reset/request', { email: s.forgotEmail.trim() }, s.mode); return;
      }
      if (s.mode === 'reset') {
        if (!s.resetToken) { fail('errResetInvalid'); return; }
        if (s.resetPassword.length < 8) { fail('errPasswordShort'); return; }
        if (s.resetPassword !== s.resetConfirmPassword) { fail('passwordsMismatch'); return; }
        if (passwordStrength(s.resetPassword, s.lang).score < 2) { fail('errInvalidInfo'); return; }
        await run('password-reset/confirm', { token: s.resetToken, new_password: s.resetPassword }, s.mode); return;
      }
      if (s.mode === 'otp') {
        if (s.otp.length !== 6) { fail('errOtpRequired'); return; }
        if (!s.phoneChallengeToken) { get().setMode('username'); fail('errOtpExpired'); return; }
        await run('phone/verify', { challenge_token: s.phoneChallengeToken, code: s.otp }, s.mode); return;
      }
      if (s.mode === 'totp_challenge') {
        if (s.totpCode.length !== 6) { fail('errOtpComplete'); return; }
        if (!s.challengeToken) { get().setMode('username'); fail('errChallengeExpired'); return; }
        await run('password/totp', { challenge_token: s.challengeToken, totp_code: s.totpCode }, s.mode);
      }
    },
    async resend() {
      if (get().mode !== 'otp' || deps.now() < get().resendAt) return;
      await requestPhone();
    },
    continueDevelopmentReset() {
      if (!deps.allowDevelopmentCodes || !get().forgotDevToken) return;
      const token = get().forgotDevToken;
      get().setMode('reset'); set({ resetToken: token });
    },
    fillDevelopmentAccount(email, password) {
      if (!deps.allowDevelopmentCodes) return;
      get().setCredentialMode('email'); set({ username: email, password });
    },
    tick() { if (get().mode === 'otp') set({ countdown: Math.max(0, Math.ceil((get().resendAt - deps.now()) / 1000)) }); },
    clearToast() { set({ toast: null }); },
    dispose() { disposed = true; cancel(); set({ ...secrets, resetToken: '', submitting: false }); },
  }));

  async function requestPhone() {
    const s = store.getState();
    if (s.submitting || disposed) return;
    const phone = normalizePhone(s.phone);
    if (!phone) { store.setState({ error: { key: 'errPhoneRequired' } }); return; }
    await run('phone/request-code', { phone }, s.mode);
  }
  async function run(endpoint: string, body: Record<string, string>, mode: AuthMode) {
    cancel();
    const version = generation;
    const pending = new AbortController(); controller = pending;
    const current = () => !disposed && version === generation && !pending.signal.aborted;
    store.setState({ submitting: true, error: null, success: null, forgotDevToken: '' });
    try {
      const result = await deps.request(`/v1/auth/${endpoint}`, body, pending.signal);
      if (!current()) return;
      if (!result.ok) {
        let error: Feedback = { key: 'errServer', params: { status: result.status } };
        if (endpoint === 'password' && result.status === 401) error = { key: 'errLoginInvalid' };
        if (endpoint === 'signup' && result.status === 409) error = { key: 'errEmailExists' };
        if (endpoint === 'signup' && result.status === 400) error = typeof result.body.message === 'string' ? { text: result.body.message } : { key: 'errInvalidInfo' };
        if (endpoint === 'password-reset/confirm' && result.status === 400) error = { key: 'errResetExpired' };
        if (endpoint === 'password/totp' && result.status === 401) { error = { key: 'errOtpIncorrect' }; store.setState({ totpCode: '' }); }
        if (endpoint.startsWith('phone/')) {
          if (result.status === 429) error = { key: 'errOtpRateLimited' };
          else if (endpoint === 'phone/request-code' && result.status === 503) error = { key: 'errOtpSendFailed' };
          else if (result.status === 400 || result.status === 401) error = { key: endpoint === 'phone/request-code' ? 'errPhoneInvalid' : 'errOtpInvalid' };
        }
        store.setState({ error }); return;
      }
      const data = result.body;
      if (endpoint === 'phone/request-code') {
        if (typeof data.challenge_token !== 'string' || !data.challenge_token) throw new Error('Missing phone challenge');
        const rawCooldown = Number(data.resend_after);
        const cooldown = Number.isFinite(rawCooldown) && rawCooldown >= 0 ? Math.min(rawCooldown, 86400) : 60;
        store.setState({ mode: 'otp', credentialMode: 'phone', phone: body.phone || '', phoneChallengeToken: data.challenge_token, otp: '', countdown: Math.ceil(cooldown), resendAt: deps.now() + cooldown * 1000,
          success: deps.allowDevelopmentCodes && typeof data.dev_code === 'string' ? { key: 'devOtp', params: { code: data.dev_code } } : null });
        return;
      }
      if (endpoint === 'password' && data.totp_required === true) {
        if (typeof data.challenge_token !== 'string' || !data.challenge_token) throw new Error('Missing two-factor challenge');
        store.setState({ mode: 'totp_challenge', challengeToken: data.challenge_token, password: '', totpCode: '' }); return;
      }
      if (endpoint === 'password-reset/request') {
        store.setState({ success: { key: 'forgotSuccess' }, forgotDevToken: deps.allowDevelopmentCodes && typeof data.dev_token === 'string' ? data.dev_token : '' }); return;
      }
      if (endpoint === 'password-reset/confirm') {
        store.getState().setMode('username'); store.setState({ toast: { key: 'resetToast' } }); return;
      }
      // Identity loading is read-only; publish credentials only while this exact request still owns the form.
      const session = await deps.prepareSession(data, pending.signal);
      if (!current()) return;
      deps.commitSession(session);
      if (mode === 'signup_details') deps.storeVerificationNotice();
      store.setState({ password: '', signupPassword: '', signupConfirmPassword: '', otp: '', totpCode: '', challengeToken: '', phoneChallengeToken: '' });
      deps.navigate(mode === 'signup_details' ? '/invite/' : deps.returnPath);
    } catch {
      if (current()) store.setState({ error: { key: 'errOffline' } });
    } finally {
      if (current()) { controller = null; store.setState({ submitting: false }); }
    }
  }
  return store;
}
export type AuthStore = ReturnType<typeof createAuthStore>;
