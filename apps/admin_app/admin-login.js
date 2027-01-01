(function () {
  const FIGMA_API_BASE = (window.FIGMA_API_BASE || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  const ADMIN_SESSION_STORAGE_KEY = 'figma.admin_session';
  const LEGACY_ADMIN_TOKEN_STORAGE_KEY = 'figma.admin_token';

  const credentialsForm = document.getElementById('adminLoginForm');
  const telegramForm = document.getElementById('adminTelegramForm');
  const usernameInput = document.getElementById('adminLoginUsername');
  const emailInput = document.getElementById('adminLoginEmail');
  const passwordShortInput = document.getElementById('adminLoginPasswordShort');
  const passwordLongInput = document.getElementById('adminLoginPasswordLong');
  const passwordHashInput = document.getElementById('adminLoginPasswordHash');
  const telegramCodeInput = document.getElementById('adminTelegramCode');
  const credentialsSubmit = document.getElementById('adminCredentialsSubmit');
  const telegramSubmit = document.getElementById('adminTelegramSubmit');
  const resetButton = document.getElementById('adminLoginReset');
  const credentialsStep = document.getElementById('credentialsStep');
  const telegramStep = document.getElementById('telegramStep');
  const countdownEl = document.getElementById('adminTelegramCountdown');
  const statusEl = document.getElementById('loginStatus');
  const passwordToggles = Array.from(document.querySelectorAll('[data-admin-password-toggle]'));
  const state = {
    challengeToken: '',
    expiresAt: 0,
    countdownTimer: null,
  };

  function returnUrl() {
    const params = new URLSearchParams(window.location.search);
    const target = params.get('return') || '/admin/';
    if (!target.startsWith('/admin/')) return '/admin/';
    if (target.startsWith('/admin/login')) return '/admin/';
    return target;
  }

  function showStatus(message, tone) {
    if (!message) {
      statusEl.hidden = true;
      statusEl.className = 'admin-status';
      statusEl.textContent = '';
      return;
    }
    statusEl.hidden = false;
    statusEl.className = `admin-status${tone ? ` is-${tone}` : ''}`;
    statusEl.textContent = message;
  }

  function readSession() {
    try {
      window.localStorage.removeItem(LEGACY_ADMIN_TOKEN_STORAGE_KEY);
      window.localStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
      const raw = window.sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || (typeof parsed.access_token !== 'string' && parsed.cookie !== true)) return null;
      if (parsed.expires_at && parsed.expires_at <= Date.now()) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function saveSession(payload) {
    const expiresIn = Number(payload.expires_in || 0);
    const expiresAt = expiresIn > 0 ? Date.now() + (expiresIn * 1000) : null;
    window.sessionStorage.setItem(ADMIN_SESSION_STORAGE_KEY, JSON.stringify({
      access_token: payload.access_token || null,
      cookie: !payload.access_token,
      token_type: payload.token_type || 'AdminBearer',
      expires_at: expiresAt,
    }));
    window.localStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_ADMIN_TOKEN_STORAGE_KEY);
  }

  function clearPrimarySecrets() {
    passwordShortInput.value = '';
    passwordLongInput.value = '';
    passwordHashInput.value = '';
  }

  function icon(name) {
    return window.AdminIcons && typeof window.AdminIcons.svg === 'function'
      ? window.AdminIcons.svg(name)
      : '';
  }

  function setPasswordVisibility(button, visible) {
    const input = document.getElementById(button.dataset.adminPasswordToggle || '');
    if (!input) return;
    const label = input === passwordShortInput
      ? 'short password'
      : input === passwordLongInput
        ? 'long password'
        : 'hash secret';
    input.type = visible ? 'text' : 'password';
    button.setAttribute('aria-pressed', visible ? 'true' : 'false');
    button.setAttribute('aria-label', `${visible ? 'Hide' : 'Show'} ${label}`);
    button.title = `${visible ? 'Hide' : 'Show'} ${label}`;
    button.innerHTML = icon(visible ? 'eye-off' : 'eye');
  }

  function clearChallenge() {
    state.challengeToken = '';
    state.expiresAt = 0;
    window.clearInterval(state.countdownTimer);
    state.countdownTimer = null;
    telegramCodeInput.value = '';
  }

  function updateCountdown() {
    const remainingSeconds = Math.max(0, Math.ceil((state.expiresAt - Date.now()) / 1000));
    if (!remainingSeconds) {
      countdownEl.textContent = 'This code has expired. Enter the five credentials again for a new code.';
      telegramSubmit.disabled = true;
      window.clearInterval(state.countdownTimer);
      state.countdownTimer = null;
      return;
    }
    const minutes = Math.floor(remainingSeconds / 60);
    const seconds = String(remainingSeconds % 60).padStart(2, '0');
    countdownEl.textContent = `Code expires in ${minutes}:${seconds}`;
  }

  function startCountdown(expiresIn) {
    window.clearInterval(state.countdownTimer);
    state.expiresAt = Date.now() + (Math.max(1, Number(expiresIn) || 300) * 1000);
    telegramSubmit.disabled = false;
    updateCountdown();
    state.countdownTimer = window.setInterval(updateCountdown, 1000);
  }

  function showStep(step) {
    const telegram = step === 'telegram';
    credentialsForm.hidden = telegram;
    telegramForm.hidden = !telegram;
    credentialsStep.classList.toggle('is-active', !telegram);
    credentialsStep.classList.toggle('is-complete', telegram);
    telegramStep.classList.toggle('is-active', telegram);
    if (telegram) {
      window.setTimeout(() => telegramCodeInput.focus(), 0);
    } else {
      window.setTimeout(() => usernameInput.focus(), 0);
    }
  }

  async function readPayload(response) {
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return { raw: text };
    }
  }

  function responseError(response, payload, fallback) {
    const message = payload && (payload.message || payload.error || payload.raw);
    if (response.status === 429 && payload && payload.retry_after_seconds) {
      return new Error(`${message || 'Too many attempts.'} Try again in ${payload.retry_after_seconds} seconds.`);
    }
    return new Error(message || fallback);
  }

  async function validateExistingSession() {
    const session = readSession();
    try {
      const headers = {};
      if (session?.access_token) headers['X-Figma-Admin-Session'] = session.access_token;
      const response = await fetch(`${FIGMA_API_BASE}/v1/app-admin/session`, {
        headers,
        credentials: 'include',
      });
      if (response.ok) {
        window.location.replace(returnUrl());
        return true;
      }
    } catch {
      // show form
    }
    return false;
  }

  async function requestTelegramChallenge(credentials) {
    const response = await fetch(`${FIGMA_API_BASE}/v1/app-admin/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials),
    });
    const payload = await readPayload(response);
    if (!response.ok) {
      throw responseError(response, payload, 'Admin credentials were not accepted.');
    }
    if (!payload || payload.two_factor_required !== true || !payload.challenge_token) {
      throw new Error('Admin API returned an invalid Telegram challenge.');
    }
    return payload;
  }

  async function verifyTelegramCode(challengeToken, code) {
    const response = await fetch(`${FIGMA_API_BASE}/v1/app-admin/login/telegram`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challenge_token: challengeToken,
        code,
      }),
    });
    const payload = await readPayload(response);
    if (!response.ok) {
      throw responseError(response, payload, 'Telegram code was not accepted.');
    }
    if (!payload || (!payload.access_token && payload.token_type !== 'Cookie')) {
      throw new Error('Admin API returned an invalid session.');
    }
    return payload;
  }

  credentialsForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const credentials = {
      username: usernameInput.value.trim(),
      email: emailInput.value.trim(),
      password_short: passwordShortInput.value,
      password_long: passwordLongInput.value,
      password_hash: passwordHashInput.value,
    };
    if (Object.values(credentials).some((value) => !value)) return;
    credentialsSubmit.disabled = true;
    showStatus('Verifying owner credentials and contacting Telegram…');
    try {
      const payload = await requestTelegramChallenge(credentials);
      state.challengeToken = payload.challenge_token;
      clearPrimarySecrets();
      startCountdown(payload.expires_in);
      showStep('telegram');
      showStatus('Primary credentials accepted. Enter the code sent to Telegram.', 'success');
    } catch (error) {
      clearPrimarySecrets();
      showStatus(error.message || 'Admin credentials were not accepted.', 'error');
    } finally {
      credentialsSubmit.disabled = false;
    }
  });

  telegramCodeInput.addEventListener('input', () => {
    telegramCodeInput.value = telegramCodeInput.value.replace(/\D/g, '').slice(0, 6);
  });

  telegramForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = telegramCodeInput.value.trim();
    if (!state.challengeToken || !/^\d{6}$/.test(code)) return;
    telegramSubmit.disabled = true;
    showStatus('Verifying Telegram code…');
    try {
      const payload = await verifyTelegramCode(state.challengeToken, code);
      saveSession(payload);
      clearChallenge();
      showStatus('Two-factor verification accepted.', 'success');
      window.location.replace(returnUrl());
    } catch (error) {
      telegramCodeInput.value = '';
      telegramCodeInput.focus();
      showStatus(error.message || 'Telegram code was not accepted.', 'error');
      if (state.expiresAt > Date.now()) {
        telegramSubmit.disabled = false;
      }
    }
  });

  resetButton.addEventListener('click', () => {
    clearChallenge();
    showStatus('');
    showStep('credentials');
  });

  passwordToggles.forEach((button) => {
    setPasswordVisibility(button, false);
    button.addEventListener('click', () => {
      setPasswordVisibility(button, button.getAttribute('aria-pressed') !== 'true');
    });
  });

  showStep('credentials');
  validateExistingSession();
})();
