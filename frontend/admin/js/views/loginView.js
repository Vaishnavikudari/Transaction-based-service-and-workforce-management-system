import { showToast } from '../toast.js';
import { apiLogin } from '../api.js';
import { bindPasswordToggle } from '../../../shared/js/passwordUI.js';

const SESSION_KEY = 'swm_admin_session';

export function getSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export function setSession(adminData) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(adminData));
}

export function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch (e) {}
}

export function renderLoginView(container, onLoginSuccess) {
  container.innerHTML = `
    <div class="auth-split-page">
      <section class="auth-hero-pane">
        <a href="/" class="auth-hero-brand">
          <div class="auth-hero-logo" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          </div>
          <div>
            <div style="font-weight: 800; font-size: 0.96rem;">Service & Workforce Platform</div>
            <div style="font-size: 0.74rem; color: #94a3b8;">Administrative Control Plane</div>
          </div>
        </a>

        <div class="auth-hero-copy">
          <span class="auth-hero-kicker">Platform Governance</span>
          <h1 class="auth-hero-title">Enterprise Verification, Credential Control & Platform Analytics</h1>
          <p class="auth-hero-text">
            Verify incoming service providers, audit worker KYC documentation, provision individual accounts securely, issue temporary resets, and monitor live transactions.
          </p>
          <ul class="auth-trust-list">
            <li><span class="auth-trust-dot"></span> Exclusive authority over Service Owner & Worker password resets</li>
            <li><span class="auth-trust-dot"></span> Complete audit trail for verification & credential actions</li>
            <li><span class="auth-trust-dot"></span> Real-time visibility across bookings, escrow & payouts</li>
          </ul>
        </div>

        <div class="auth-hero-footer">
          <span>Restricted Administrator Session</span>
          <div style="display: flex; gap: 1rem;">
            <a href="/">Platform Hub</a>
            <a href="/service_owner/">Owner Portal</a>
          </div>
        </div>
      </section>

      <section class="auth-form-pane">
        <div class="auth-panel-card">
          <div class="auth-panel-head">
            <span class="auth-role-tag">Admin Portal</span>
            <h2 class="auth-panel-title">Administrator Sign In</h2>
            <p class="auth-panel-subtitle">Authenticate with your authorized administrator email and password.</p>
          </div>

          <form id="login-form" autocomplete="off" novalidate>
            <div class="form-group">
              <label class="form-label" for="login-email">Administrator Email <span class="required">*</span></label>
              <input
                type="email"
                id="login-email"
                name="email"
                class="form-input"
                placeholder="admin@company.in"
                autocomplete="username"
                required
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="login-password">Password <span class="required">*</span></label>
              <div class="password-input-group">
                <input
                  type="password"
                  id="login-password"
                  name="password"
                  class="form-input"
                  placeholder="Enter administrator password"
                  autocomplete="current-password"
                  required
                />
                <button type="button" id="toggle-password-btn" class="password-toggle-btn" aria-label="Show or hide password">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                </button>
              </div>
              <div class="form-input-help">Role-scoped JWT verification required for governance actions.</div>
            </div>

            <button type="submit" id="login-submit-btn" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.75rem;">
              Sign In to Admin Console
            </button>
          </form>
        </div>
      </section>
    </div>
  `;

  const toggleBtn = container.querySelector('#toggle-password-btn');
  const passwordInput = container.querySelector('#login-password');
  bindPasswordToggle(toggleBtn, passwordInput);

  const loginForm = container.querySelector('#login-form');
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = container.querySelector('#login-email').value.trim();
    const password = passwordInput.value;
    const submitBtn = container.querySelector('#login-submit-btn');

    if (!email || !password) {
      showToast('Please provide both administrator email and password.', 'warning', 'Authentication Incomplete');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifying Credentials...';

    const dbAuth = await apiLogin(email, password);

    if (dbAuth && dbAuth.success && dbAuth.data && dbAuth.data.token) {
      const sessionData = {
        name: dbAuth.data.name || 'Administrator',
        email: dbAuth.data.email || email,
        role: dbAuth.data.role || 'ADMIN',
        token: dbAuth.data.token
      };
      setSession(sessionData);
      showToast(`Authenticated as ${sessionData.name}`, 'success', 'Session Established');
      if (onLoginSuccess) onLoginSuccess(sessionData);
    } else {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign In to Admin Console';
      showToast(dbAuth?.message || 'Invalid administrator email or password.', 'error', 'Authentication Failed');
    }
  });
}
