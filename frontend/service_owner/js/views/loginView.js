import { showToast } from '../toast.js';
import { ownerApiLogin, ownerApiRegister } from '../api.js';
import { setOwnerSession, ownerStore } from '../store.js';
import { bindPasswordToggle } from '../../../shared/js/passwordUI.js';

export function renderOwnerLoginView(container, onLoginSuccess) {
  let activeMode = 'login';

  container.innerHTML = `
    <div class="auth-split-page">
      <section class="auth-hero-pane">
        <a href="/" class="auth-hero-brand">
          <div class="auth-hero-logo" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
          </div>
          <div>
            <div style="font-weight: 800; font-size: 0.96rem;">Service & Workforce Platform</div>
            <div style="font-size: 0.74rem; color: #94a3b8;">Enterprise Partner Workspace</div>
          </div>
        </a>

        <div class="auth-hero-copy">
          <span class="auth-hero-kicker">Service Owner Operations</span>
          <h1 class="auth-hero-title">Manage Your Field Workforce, Bookings & Settlements in One Place</h1>
          <p class="auth-hero-text">
            Accept customer bookings, select qualified technicians with conflict-free scheduling, monitor live GPS routes, and manage enterprise compliance.
          </p>
          <ul class="auth-trust-list">
            <li><span class="auth-trust-dot"></span> Individual enterprise credentials activated upon Admin verification</li>
            <li><span class="auth-trust-dot"></span> Row-locked assignment transactions prevent double-booked time slots</li>
            <li><span class="auth-trust-dot"></span> Real-time technician ranking and live dispatch visibility</li>
          </ul>
        </div>

        <div class="auth-hero-footer">
          <span>Verified Local Enterprises • Hubballi–Dharwad</span>
          <div style="display: flex; gap: 1rem;">
            <a href="/">Platform Hub</a>
            <a href="/workers/">Worker Portal</a>
          </div>
        </div>
      </section>

      <section class="auth-form-pane">
        <div class="auth-panel-card">
          <div class="auth-panel-head">
            <span class="auth-role-tag">Service Owner Portal</span>
            <h2 class="auth-panel-title" id="owner-auth-heading">Enterprise Sign In</h2>
            <p class="auth-panel-subtitle" id="owner-auth-sub">Sign in using your verified enterprise name or registered email.</p>
          </div>

          <div class="auth-tabs-row">
            <button type="button" id="owner-tab-login" class="auth-tab-trigger active">Sign In</button>
            <button type="button" id="owner-tab-register" class="auth-tab-trigger">Register Enterprise</button>
          </div>

          <!-- LOGIN SECTION -->
          <div id="owner-login-section">
            <form id="owner-login-form" autocomplete="off" novalidate>
              <div class="form-group">
                <label class="form-label" for="owner-identifier">Registered Business Name or Email <span class="required">*</span></label>
                <input
                  type="text"
                  id="owner-identifier"
                  name="identifier"
                  class="form-input"
                  placeholder="Enter your registered enterprise name or email"
                  autocomplete="username"
                  required
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="owner-password">Password <span class="required">*</span></label>
                <div class="password-input-group">
                  <input
                    type="password"
                    id="owner-password"
                    name="password"
                    class="form-input"
                    placeholder="Enter your password"
                    autocomplete="current-password"
                    required
                  />
                  <button type="button" id="toggle-owner-pwd-btn" class="password-toggle-btn" aria-label="Show or hide password">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  </button>
                </div>
                <div class="auth-links-row">
                  <span style="color: var(--text-muted);">First login? Use your Admin temporary password.</span>
                  <button type="button" id="owner-forgot-pwd-btn" class="auth-text-link">Forgot password?</button>
                </div>
              </div>

              <div id="owner-forgot-info" class="auth-notice-box warning" style="display: none;">
                <strong>Admin Password Reset Policy:</strong> Self-service resets are disabled for enterprise security. Please contact your System Administrator to generate a new one-time temporary password for your account.
              </div>

              <button type="submit" id="owner-login-btn" class="btn btn-primary" style="width: 100%; margin-top: 0.75rem; padding: 0.72rem;">
                Sign In to Enterprise Dashboard
              </button>
            </form>
          </div>

          <!-- REGISTER ENTERPRISE SECTION -->
          <div id="owner-register-section" style="display: none;">
            <form id="owner-register-form" autocomplete="off" novalidate>
              <div class="form-group">
                <label class="form-label" for="reg-business-name">Registered Business Name <span class="required">*</span></label>
                <input type="text" id="reg-business-name" class="form-input" placeholder="e.g. Bharat Electrical & Home Care" required />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-email">Official Business Email <span class="required">*</span></label>
                <input type="email" id="reg-email" class="form-input" placeholder="owner@company.in" required />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-phone">Primary Contact Phone <span class="required">*</span></label>
                <input type="tel" id="reg-phone" class="form-input" placeholder="+91 98450 00000" required />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-area">Municipal Operating Area <span class="required">*</span></label>
                <input type="text" id="reg-area" class="form-input" placeholder="e.g. Vidyanagar & Unkal, Hubballi" required />
              </div>

              <div class="auth-notice-box">
                Applications remain pending until verified by the Administrator. Once approved, your individual login credentials will be issued to you.
              </div>

              <button type="submit" id="owner-register-btn" class="btn btn-primary" style="width: 100%; padding: 0.72rem;">
                Submit Enterprise Application
              </button>
            </form>
            <div id="owner-reg-success" style="display: none; margin-top: 1rem;" class="auth-notice-box"></div>
          </div>
        </div>
      </section>
    </div>
  `;

  const tabLogin = container.querySelector('#owner-tab-login');
  const tabRegister = container.querySelector('#owner-tab-register');
  const loginSection = container.querySelector('#owner-login-section');
  const registerSection = container.querySelector('#owner-register-section');
  const heading = container.querySelector('#owner-auth-heading');
  const sub = container.querySelector('#owner-auth-sub');

  const switchMode = (mode) => {
    activeMode = mode;
    tabLogin.classList.toggle('active', mode === 'login');
    tabRegister.classList.toggle('active', mode === 'register');
    loginSection.style.display = mode === 'login' ? 'block' : 'none';
    registerSection.style.display = mode === 'register' ? 'block' : 'none';
    heading.textContent = mode === 'login' ? 'Enterprise Sign In' : 'Register Your Service Enterprise';
    sub.textContent = mode === 'login'
      ? 'Sign in using your verified enterprise name or registered email.'
      : 'Apply for platform verification and enterprise portal credentials.';
  };

  tabLogin.addEventListener('click', () => switchMode('login'));
  tabRegister.addEventListener('click', () => switchMode('register'));

  const pwdInput = container.querySelector('#owner-password');
  const toggleBtn = container.querySelector('#toggle-owner-pwd-btn');
  bindPasswordToggle(toggleBtn, pwdInput);

  const forgotBtn = container.querySelector('#owner-forgot-pwd-btn');
  const forgotInfo = container.querySelector('#owner-forgot-info');
  forgotBtn.addEventListener('click', () => {
    forgotInfo.style.display = forgotInfo.style.display === 'none' ? 'block' : 'none';
  });

  const loginForm = container.querySelector('#owner-login-form');
  const loginBtn = container.querySelector('#owner-login-btn');

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const identifier = container.querySelector('#owner-identifier').value.trim();
    const password = pwdInput.value;

    if (!identifier || !password) {
      showToast('Please enter your registered name (or email) and password.', 'warning', 'Required');
      return;
    }

    loginBtn.disabled = true;
    loginBtn.textContent = 'Verifying Credentials...';

    try {
      const authRes = await ownerApiLogin(identifier, password);
      if (authRes && authRes.success && authRes.data && authRes.data.token) {
        setOwnerSession(authRes.data);
        if (authRes.data.must_change_password) {
          showToast('Temporary password verified. Please create a new personal password.', 'info', 'Password Change Required');
        } else {
          ownerStore.setOwner(authRes.data);
          showToast(`Welcome back, ${authRes.data.business_name}`, 'success', 'Signed In');
        }
        if (onLoginSuccess) await onLoginSuccess(authRes.data);
      } else {
        loginBtn.disabled = false;
        loginBtn.textContent = 'Sign In to Enterprise Dashboard';
        showToast(authRes?.message || 'Invalid credentials provided.', 'error', 'Authentication Failed');
      }
    } catch (err) {
      loginBtn.disabled = false;
      loginBtn.textContent = 'Sign In to Enterprise Dashboard';
      showToast('Connection error: ' + err.message, 'error', 'Network Error');
    }
  });

  const regForm = container.querySelector('#owner-register-form');
  const regBtn = container.querySelector('#owner-register-btn');
  const regSuccessBox = container.querySelector('#owner-reg-success');

  regForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      business_name: container.querySelector('#reg-business-name').value.trim(),
      email: container.querySelector('#reg-email').value.trim(),
      phone: container.querySelector('#reg-phone').value.trim(),
      operating_area: container.querySelector('#reg-area').value.trim()
    };

    if (!payload.business_name || !payload.email || !payload.phone || !payload.operating_area) {
      showToast('All registration fields are required.', 'warning', 'Incomplete Form');
      return;
    }

    regBtn.disabled = true;
    regBtn.textContent = 'Submitting Application...';
    const res = await ownerApiRegister(payload);
    regBtn.disabled = false;
    regBtn.textContent = 'Submit Enterprise Application';

    if (res && res.success) {
      regForm.reset();
      regSuccessBox.innerHTML = `
        <strong>Application Submitted (${res.data.owner_id})</strong><br/>
        Your business <strong>${res.data.business_name}</strong> is queued for Administrator verification. Once verified, you will receive your one-time temporary password to sign in.
      `;
      regSuccessBox.style.display = 'block';
      showToast('Enterprise application submitted for verification.', 'success', 'Application Received');
    } else {
      showToast(res?.message || 'Unable to submit registration.', 'error', 'Submission Rejected');
    }
  });
}
