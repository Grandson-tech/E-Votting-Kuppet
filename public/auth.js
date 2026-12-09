const configuredApiBase = window.__APP_CONFIG__?.API_BASE;

const API_BASE =
  configuredApiBase &&
  !configuredApiBase.includes('replace-with-your-render-url')
    ? configuredApiBase.replace(/\/$/, '')
    : (window.location.port === '3000' ||
       window.location.hostname.endsWith('.onrender.com')
        ? ''
        : `http://${window.location.hostname}:3000`);


const byId = (id) => document.getElementById(id);
let otpCooldownInterval = null;
let otpAutoRetryTimeout = null;

const showAuthMessage = (msg, isError = false) => {
  const el = byId('auth-message');
  if (!el) return;
  el.textContent = msg || '';
  el.style.color = isError ? '#fda4af' : '#c7d2fe';
};

const api = async (path, options = {}) => {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || res.statusText || 'Request failed');
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
};

const decodeToken = (token) => {
  try {
    const payload = token.split('.')[1];
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json);
  } catch (_err) {
    return null;
  }
};

const clearCooldownTimers = () => {
  if (otpCooldownInterval) {
    clearInterval(otpCooldownInterval);
    otpCooldownInterval = null;
  }
  if (otpAutoRetryTimeout) {
    clearTimeout(otpAutoRetryTimeout);
    otpAutoRetryTimeout = null;
  }
};

const requestOtp = async (autoRetry = false) => {
  const email = byId('auth-email')?.value.trim();
  if (!email) {
    return showAuthMessage('Email is required', true);
  }

  try {
    const data = await api('/auth/request-otp', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    clearCooldownTimers();
    const prefix = autoRetry ? 'OTP sent automatically. ' : '';
    showAuthMessage(`${prefix}OTP (dev): ${data.code}`);
  } catch (err) {
    if (err.status === 429) {
      const retrySeconds = Number(err.payload?.retry_after_seconds || 60);
      clearCooldownTimers();

      let remaining = retrySeconds;
      showAuthMessage(`Please wait ${remaining}s before requesting a new code.`, true);

      otpCooldownInterval = setInterval(() => {
        remaining -= 1;
        if (remaining > 0) {
          showAuthMessage(`Please wait ${remaining}s before requesting a new code.`, true);
        } else {
          clearCooldownTimers();
          showAuthMessage('Cooldown complete. Sending OTP...', false);
        }
      }, 1000);

      otpAutoRetryTimeout = setTimeout(() => {
        requestOtp(true);
      }, retrySeconds * 1000);
      return;
    }
    showAuthMessage(err.message, true);
  }
};

byId('auth-request-otp')?.addEventListener('click', async () => {
  requestOtp(false);
});

byId('auth-verify-otp')?.addEventListener('click', async () => {
  const email = byId('auth-email')?.value.trim();
  const code = byId('auth-otp')?.value.trim();
  if (!email || !code) return showAuthMessage('Email and OTP are required', true);
  try {
    const data = await api('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    });
    localStorage.setItem('token', data.token);
    const user = decodeToken(data.token);
    if (user?.is_admin) {
      window.location.href = 'admin.html';
    } else {
      window.location.href = 'voter.html';
    }
  } catch (err) {
    showAuthMessage(err.message, true);
  }
});
