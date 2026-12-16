import { customerApi } from '../api.js';
import { store } from '../store.js';
import { showToast } from '../toast.js';
import { bindPasswordToggle } from '../../../shared/js/passwordUI.js';

export function renderLoginView(container) {
  container.innerHTML = `
    <div class="auth-split-page">
      <section class="auth-hero-pane">
        <a href="/" class="auth-hero-brand">
          <div class="auth-hero-logo" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
          </div>
          <div>
            <div style="font-weight: 800; font-size: 0.96rem;">Service & Workforce Platform</div>
            <div style="font-size: 0.74rem; color: #94a3b8;">Verified Home Services</div>
          </div>
        </a>

        <div class="auth-hero-copy">
          <span class="auth-hero-kicker">Book Certified Professionals</span>
          <h1 class="auth-hero-title">Trusted Home Repairs, Transparent Pricing & Live Arrival Tracking</h1>
          <p class="auth-hero-text">
            Schedule verified electrical, plumbing, appliance, and maintenance specialists across Hubballi–Dharwad with protected escrow settlement.
          </p>
          <ul class="auth-trust-list">
            <li><span class="auth-trust-dot"></span> Fixed transparent rates validated from verified providers</li>
            <li><span class="auth-trust-dot"></span> Real-time GPS tracking map while your technician travels</li>
            <li><span class="auth-trust-dot"></span> Escrow payment release upon confirmed service completion</li>
          </ul>
        </div>

        <div class="auth-hero-footer">
          <span>Homeowner Self-Service Portal</span>
          <div style="display: flex; gap: 1rem;">
            <a href="/">Platform Hub</a>
            <a href="/service_owner/">Enterprise Partners</a>
          </div>
        </div>
      </section>

      <section class="auth-form-pane">
        <div class="auth-panel-card">
          <div class="auth-panel-head">
            <span class="auth-role-tag">Customer Portal</span>
            <h2 class="auth-panel-title">Welcome Back</h2>
            <p class="auth-panel-subtitle">Sign in or create your customer account to manage bookings.</p>
          </div>

          <div class="auth-tabs-row">
            <button type="button" class="auth-tab-trigger active" id="tab-login-btn">Sign In</button>
            <button type="button" class="auth-tab-trigger" id="tab-register-btn">Create Account</button>
          </div>

          <!-- LOGIN SECTION -->
          <div id="login-section">
            <form id="customer-login-form" autocomplete="off">
              <div class="form-group">
                <label class="form-label" for="login-email">Registered Email ID <span class="required">*</span></label>
                <input type="email" id="login-email" class="form-input" placeholder="you@example.com" required autocomplete="email">
              </div>

              <div class="form-group">
                <label class="form-label" for="login-password">Password <span class="required">*</span></label>
                <div class="password-input-group">
                  <input type="password" id="login-password" class="form-input" placeholder="Enter your password" required autocomplete="current-password">
                  <button type="button" id="toggle-cust-pwd-btn" class="password-toggle-btn" aria-label="Show or hide password">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  </button>
                </div>
              </div>

              <button type="submit" class="btn btn-primary" id="btn-login-submit" style="width: 100%; margin-top: 0.75rem; padding: 0.72rem;">
                Sign In to Customer Dashboard
              </button>
            </form>

            <div style="margin-top: 1.1rem; text-align: center; font-size: 0.84rem; color: var(--text-muted);">
              New customer? <button type="button" id="switch-to-register" class="auth-text-link">Create an account</button>
            </div>
          </div>

          <!-- REGISTRATION SECTION -->
          <div id="register-section" style="display: none;">
            <form id="customer-register-form" autocomplete="off">
              <div class="form-group">
                <label class="form-label" for="reg-name">Full Name <span class="required">*</span></label>
                <input type="text" id="reg-name" class="form-input" placeholder="e.g. Ramesh Patil" required>
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-email">Email ID <span class="required">*</span></label>
                <input type="email" id="reg-email" class="form-input" placeholder="e.g. ramesh.patil@example.com" required>
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-phone">Mobile Number <span class="required">*</span></label>
                <input type="tel" id="reg-phone" class="form-input" placeholder="e.g. 9845012345" required>
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-address">Service Address <span class="required">*</span></label>
                <textarea id="reg-address" rows="2" class="form-textarea" placeholder="Flat, street, neighborhood, city" required></textarea>
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-password">Password (minimum 6 characters) <span class="required">*</span></label>
                <div class="password-input-group">
                  <input type="password" id="reg-password" class="form-input" placeholder="Create a password" minlength="6" required>
                  <button type="button" id="toggle-cust-reg-pwd-btn" class="password-toggle-btn" aria-label="Show or hide password">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  </button>
                </div>
              </div>

              <button type="submit" class="btn btn-primary" id="btn-register-submit" style="width: 100%; padding: 0.72rem;">
                Create Account & Continue
              </button>
            </form>

            <div style="margin-top: 1.1rem; text-align: center; font-size: 0.84rem; color: var(--text-muted);">
              Already registered? <button type="button" id="switch-to-login" class="auth-text-link">Sign in</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  `;

  const tabLoginBtn = container.querySelector('#tab-login-btn');
  const tabRegisterBtn = container.querySelector('#tab-register-btn');
  const loginSection = container.querySelector('#login-section');
  const registerSection = container.querySelector('#register-section');
  const switchToRegister = container.querySelector('#switch-to-register');
  const switchToLogin = container.querySelector('#switch-to-login');

  bindPasswordToggle(container.querySelector('#toggle-cust-pwd-btn'), container.querySelector('#login-password'));
  bindPasswordToggle(container.querySelector('#toggle-cust-reg-pwd-btn'), container.querySelector('#reg-password'));

  const showLogin = () => {
    tabLoginBtn.classList.add('active');
    tabRegisterBtn.classList.remove('active');
    loginSection.style.display = 'block';
    registerSection.style.display = 'none';
  };

  const showRegister = () => {
    tabRegisterBtn.classList.add('active');
    tabLoginBtn.classList.remove('active');
    registerSection.style.display = 'block';
    loginSection.style.display = 'none';
  };

  tabLoginBtn.addEventListener('click', showLogin);
  tabRegisterBtn.addEventListener('click', showRegister);
  switchToRegister.addEventListener('click', showRegister);
  switchToLogin.addEventListener('click', showLogin);

  const loginForm = container.querySelector('#customer-login-form');
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = container.querySelector('#login-email').value.trim();
    const password = container.querySelector('#login-password').value;

    const btn = container.querySelector('#btn-login-submit');
    btn.disabled = true;
    btn.textContent = 'Signing In...';

    const res = await customerApi.login({ email, password });
    btn.disabled = false;
    btn.textContent = 'Sign In to Customer Dashboard';

    if (res.success && res.data) {
      showToast(res.message || 'Signed in successfully.', 'success');
      store.setCustomer(res.data);
    } else {
      showToast(res.message || 'Invalid credentials.', 'error');
    }
  });

  const regForm = container.querySelector('#customer-register-form');
  regForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = container.querySelector('#reg-name').value.trim();
    const email = container.querySelector('#reg-email').value.trim();
    const phone = container.querySelector('#reg-phone').value.trim();
    const address = container.querySelector('#reg-address').value.trim();
    const password = container.querySelector('#reg-password').value;

    const cleanDigits = phone.replace(/^(\+91|0)/, '').replace(/\D/g, '');
    if (cleanDigits.length !== 10 || !/^[6-9]/.test(cleanDigits)) {
      showToast('Please enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.', 'error');
      container.querySelector('#reg-phone').focus();
      return;
    }
    const formattedPhone = `+91 ${cleanDigits.slice(0, 5)} ${cleanDigits.slice(5)}`;

    const btn = container.querySelector('#btn-register-submit');
    btn.disabled = true;
    btn.textContent = 'Creating Account...';

    const res = await customerApi.register({ name, email, phone: formattedPhone, address, password });
    btn.disabled = false;
    btn.textContent = 'Create Account & Continue';

    if (res.success) {
      showToast('Account registered. Sign in with your email and password.', 'success');
      showLogin();
      container.querySelector('#login-email').value = email;
      container.querySelector('#login-password').value = '';
    } else {
      showToast(res.message || 'Registration failed.', 'error');
    }
  });
}
