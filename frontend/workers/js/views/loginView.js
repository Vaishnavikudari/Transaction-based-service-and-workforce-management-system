import { showToast } from '../toast.js';
import { workerApiLogin } from '../api.js';
import { setWorkerSession, workerStore } from '../store.js';
import { bindPasswordToggle } from '../../../shared/js/passwordUI.js';

export function renderWorkerLoginView(container, onLoginSuccess) {
  container.innerHTML = `
    <div class="auth-split-page">
      <section class="auth-hero-pane">
        <a href="/" class="auth-hero-brand">
          <div class="auth-hero-logo" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
          </div>
          <div>
            <div style="font-weight: 800; font-size: 0.96rem;">Service & Workforce Platform</div>
            <div style="font-size: 0.74rem; color: #94a3b8;">Field Technician Operations</div>
          </div>
        </a>

        <div class="auth-hero-copy">
          <span class="auth-hero-kicker">Verified Technician Portal</span>
          <h1 class="auth-hero-title">Daily Dispatches, Live Route Sharing & Direct Settlements</h1>
          <p class="auth-hero-text">
            View today's assigned service bookings, share verified GPS progress while en route, and complete jobs cleanly from your phone or desktop.
          </p>
          <ul class="auth-trust-list">
            <li><span class="auth-trust-dot"></span> Individual worker accounts verified by Admin KYC audit</li>
            <li><span class="auth-trust-dot"></span> Location sharing automatically stops when a job finishes</li>
            <li><span class="auth-trust-dot"></span> Mobile-friendly controls designed for on-site use</li>
          </ul>
        </div>

        <div class="auth-hero-footer">
          <span>Verified Field Force • Hubballi–Dharwad</span>
          <div style="display: flex; gap: 1rem;">
            <a href="/">Platform Hub</a>
            <a href="/customer/">Customer Portal</a>
          </div>
        </div>
      </section>

      <section class="auth-form-pane">
        <div class="auth-panel-card">
          <div class="auth-panel-head">
            <span class="auth-role-tag">Worker Portal</span>
            <h2 class="auth-panel-title">Field Worker Sign In</h2>
            <p class="auth-panel-subtitle">Enter your registered name (or phone) and individual password.</p>
          </div>

          <form id="worker-login-form" autocomplete="off" novalidate>
            <div class="form-group">
              <label class="form-label" for="worker-identifier">Registered Name (or Phone / ID) <span class="required">*</span></label>
              <input
                type="text"
                id="worker-identifier"
                name="identifier"
                class="form-input"
                placeholder="Enter your registered full name or phone"
                autocomplete="username"
                required
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="worker-password">Password <span class="required">*</span></label>
              <div class="password-input-group">
                <input
                  type="password"
                  id="worker-password"
                  name="password"
                  class="form-input"
                  placeholder="Enter your password"
                  autocomplete="current-password"
                  required
                />
                <button type="button" id="toggle-worker-pwd-btn" class="password-toggle-btn" aria-label="Show or hide password">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                </button>
              </div>
              <div class="auth-links-row">
                <span style="color: var(--text-muted);">Account provisioned by Admin</span>
                <button type="button" id="worker-forgot-btn" class="auth-text-link">Forgot password?</button>
              </div>
            </div>

            <div id="worker-forgot-info" class="auth-notice-box warning" style="display: none;">
              <strong>Forgotten Password Policy:</strong> Only the System Administrator can reset a worker password. Please contact the Administrator (through your Service Owner or Admin desk) to receive a new one-time temporary password.
            </div>

            <button type="submit" id="worker-login-btn" class="btn btn-primary" style="width: 100%; margin-top: 0.75rem; padding: 0.75rem;">
              Sign In to Worker Portal
            </button>
          </form>
        </div>
      </section>
    </div>
  `;

  const identInput = container.querySelector('#worker-identifier');
  const pwdInput = container.querySelector('#worker-password');
  const toggleBtn = container.querySelector('#toggle-worker-pwd-btn');
  const forgotBtn = container.querySelector('#worker-forgot-btn');
  const forgotBox = container.querySelector('#worker-forgot-info');
  const form = container.querySelector('#worker-login-form');
  const submitBtn = container.querySelector('#worker-login-btn');

  bindPasswordToggle(toggleBtn, pwdInput);
  forgotBtn.addEventListener('click', () => {
    forgotBox.style.display = forgotBox.style.display === 'none' ? 'block' : 'none';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const identifier = identInput.value.trim();
    const password = pwdInput.value;

    if (!identifier || !password) {
      showToast('Please enter your registered name (or phone) and password.', 'warning', 'Required');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifying Worker Credentials...';

    try {
      const authRes = await workerApiLogin(identifier, password);
      if (authRes && authRes.success && authRes.data && authRes.data.token) {
        setWorkerSession(authRes.data);
        if (authRes.data.must_change_password) {
          showToast('Temporary password verified. Please create a new personal password.', 'info', 'Password Change Required');
        } else {
          workerStore.setWorker(authRes.data);
          showToast(`Welcome, ${authRes.data.name}`, 'success', 'Signed In');
        }
        if (onLoginSuccess) await onLoginSuccess(authRes.data);
      } else {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Sign In to Worker Portal';
        showToast(authRes?.message || 'Invalid credentials.', 'error', 'Authentication Denied');
      }
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign In to Worker Portal';
      showToast('Login connection failed: ' + err.message, 'error', 'Connection Error');
    }
  });
}
