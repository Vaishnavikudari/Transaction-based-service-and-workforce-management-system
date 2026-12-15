import { customerApi } from '../api.js';
import { store } from '../store.js';
import { showToast } from '../toast.js';

export function renderLoginView(container) {
  container.innerHTML = `
    <div class="auth-wrapper">
      <div class="auth-header">
        <h2>Customer Portal</h2>
        <p>Book verified home & technical services in Hubballi-Dharwad</p>
      </div>

      <div class="auth-tabs">
        <button class="auth-tab-btn active" id="tab-login-btn">Sign In</button>
        <button class="auth-tab-btn" id="tab-register-btn">Register New Account</button>
      </div>

      <div class="auth-body">
        <!-- LOGIN FORM -->
        <div id="login-section">
          <form id="customer-login-form">
            <div class="auth-form-group">
              <label for="login-email">Registered Email ID *</label>
              <input type="email" id="login-email" placeholder="e.g. ashok.badami@gmail.com" required autocomplete="email">
            </div>

            <div class="auth-form-group">
              <label for="login-password">Password *</label>
              <input type="password" id="login-password" placeholder="Enter your password" required autocomplete="current-password">
            </div>

            <button type="submit" class="auth-btn-primary" id="btn-login-submit">
              Sign In to Customer Dashboard
            </button>
          </form>

          <!-- Quick Test Selector -->
          <div class="quick-user-select-bar">
            <strong>Quick Demo Login:</strong> Select a pre-seeded customer:
            <select id="quick-customer-select" style="width: 100%; margin-top: 6px; padding: 6px 10px; border-radius: 6px; border: 1px solid #cbd5e1; font-family: inherit; font-size: 0.85rem;">
              <option value="">-- Choose Registered Customer --</option>
            </select>
          </div>

          <div style="margin-top: 16px; text-align: center; font-size: 0.875rem; color: #64748b;">
            Don't have an account? 
            <a href="javascript:void(0)" id="switch-to-register" style="color: var(--primary-maroon); font-weight: 600; text-decoration: none;">Create one now</a>
          </div>
        </div>

        <!-- REGISTRATION FORM -->
        <div id="register-section" style="display: none;">
          <form id="customer-register-form">
            <div class="auth-form-group">
              <label for="reg-name">Full Name *</label>
              <input type="text" id="reg-name" placeholder="e.g. Ramesh Patil" required>
            </div>

            <div class="auth-form-group">
              <label for="reg-email">Email ID *</label>
              <input type="email" id="reg-email" placeholder="e.g. ramesh.patil@example.com" required>
            </div>

            <div class="auth-form-group">
              <label for="reg-phone">Phone Number *</label>
              <input type="tel" id="reg-phone" placeholder="e.g. +91 98450 12345" required>
            </div>

            <div class="auth-form-group">
              <label for="reg-address">Residential Address *</label>
              <textarea id="reg-address" rows="2" placeholder="e.g. Flat 302, Sai Residency, Shirur Park, Vidyanagar, Hubballi" required></textarea>
            </div>

            <div class="auth-form-group">
              <label for="reg-password">Password (min 6 characters) *</label>
              <input type="password" id="reg-password" placeholder="Create a secure password" minlength="6" required>
            </div>

            <button type="submit" class="auth-btn-primary" id="btn-register-submit">
              Complete Registration & Proceed
            </button>
          </form>

          <div style="margin-top: 16px; text-align: center; font-size: 0.875rem; color: #64748b;">
            Already have an account? 
            <a href="javascript:void(0)" id="switch-to-login" style="color: var(--primary-maroon); font-weight: 600; text-decoration: none;">Login</a>
          </div>
        </div>
      </div>
    </div>
  `;

  const tabLoginBtn = container.querySelector('#tab-login-btn');
  const tabRegisterBtn = container.querySelector('#tab-register-btn');
  const loginSection = container.querySelector('#login-section');
  const registerSection = container.querySelector('#register-section');
  const switchToRegister = container.querySelector('#switch-to-register');
  const switchToLogin = container.querySelector('#switch-to-login');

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

  const quickSelect = container.querySelector('#quick-customer-select');
  customerApi.listCustomers().then(res => {
    if (res.success && Array.isArray(res.data)) {
      res.data.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.email;
        opt.textContent = `${c.name} (${c.email}) - ${c.phone}`;
        opt.dataset.cust = JSON.stringify(c);
        quickSelect.appendChild(opt);
      });
    }
  }).catch(console.error);

  quickSelect.addEventListener('change', (e) => {
    const email = e.target.value;
    if (email) {
      container.querySelector('#login-email').value = email;
      container.querySelector('#login-password').value = '';
      container.querySelector('#login-password').focus();
      showToast('Selected ' + email + '. Enter your password to sign in.', 'info');
    }
  });

  const loginForm = container.querySelector('#customer-login-form');
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = container.querySelector('#login-email').value.trim();
    const password = container.querySelector('#login-password').value;

    const btn = container.querySelector('#btn-login-submit');
    btn.disabled = true;
    btn.textContent = 'Authenticating...';

    const res = await customerApi.login({ email, password });
    btn.disabled = false;
    btn.textContent = 'Sign In to Customer Dashboard';

    if (res.success && res.data) {
      showToast(res.message || 'Login successful!', 'success');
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
    btn.textContent = 'Registering Account...';

    const res = await customerApi.register({ name, email, phone: formattedPhone, address, password });
    btn.disabled = false;
    btn.textContent = 'Complete Registration & Proceed';

    if (res.success) {
      showToast('Registration successful! Please sign in.', 'success');
      showLogin();
      container.querySelector('#login-email').value = email;
      container.querySelector('#login-password').value = password;
    } else {
      showToast(res.message || 'Registration failed.', 'error');
    }
  });
}
