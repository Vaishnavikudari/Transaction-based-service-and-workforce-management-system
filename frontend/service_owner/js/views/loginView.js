/**
 * Service Owner Login & Authentication View
 * Strictly adheres to White & Deep Maroon styling.
 * Allows logging in as a verified Service Owner enterprise.
 */

import { showToast } from '../toast.js';
import { ownerApiLogin, ownerApiGetOwnerList } from '../api.js';
import { setOwnerSession } from '../store.js';

export function renderOwnerLoginView(container, onLoginSuccess) {
  container.innerHTML = `
    <div class="login-screen-wrapper">
      <div class="login-card" style="max-width: 500px;">
        <div class="login-brand-header">
          <div class="login-emblem">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
              <polyline points="9 22 9 12 15 12 15 22"></polyline>
            </svg>
          </div>
          <h1 class="login-title">Service Owner Dashboard</h1>
          <p class="login-subtitle">Enterprise Operations & Field Workforce Access</p>
        </div>

        <form id="owner-login-form" autocomplete="off" novalidate>
          <div class="form-group">
            <label class="form-label" for="owner-select">Select Enterprise Account <span class="required">*</span></label>
            <select id="owner-select" class="form-select" required>
              <option value="" disabled selected>Loading registered enterprises...</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="owner-email">Enterprise Official Email <span class="required">*</span></label>
            <input 
              type="email" 
              id="owner-email" 
              name="email" 
              class="form-input" 
              placeholder="e.g. apex.electricals@hubballi.in" 
              autocomplete="off" 
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="owner-password">Access Password <span class="required">*</span></label>
            <div class="password-input-group">
              <input 
                type="password" 
                id="owner-password" 
                name="password" 
                class="form-input" 
                placeholder="Enter password" 
                autocomplete="new-password" 
                value="owner123"
                required
              />
              <button type="button" id="toggle-owner-pwd-btn" class="password-toggle-btn" aria-label="Toggle password visibility">
                <svg id="owner-eye-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                  <circle cx="12" cy="12" r="3"></circle>
                </svg>
              </button>
            </div>
            <div class="form-input-help">Role: <span class="badge badge-neutral">SERVICE_OWNER</span> • Default Password: <code class="font-mono">owner123</code></div>
          </div>

          <button type="submit" id="owner-login-btn" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.75rem;">
            Authenticate Enterprise Portal
          </button>
        </form>
      </div>
    </div>
  `;

  const selectEl = container.querySelector('#owner-select');
  const emailInput = container.querySelector('#owner-email');
  const pwdInput = container.querySelector('#owner-password');
  const toggleBtn = container.querySelector('#toggle-owner-pwd-btn');
  const eyeIcon = container.querySelector('#owner-eye-icon');
  const form = container.querySelector('#owner-login-form');
  const submitBtn = container.querySelector('#owner-login-btn');

  // Load registered enterprises into select
  ownerApiGetOwnerList().then(owners => {
    if (owners && owners.length > 0) {
      selectEl.innerHTML = owners.map((o, idx) => `
        <option value="${o.owner_id}" data-email="${o.email}" ${idx === 0 ? 'selected' : ''}>
          ${o.business_name} (${o.owner_id} • ${o.operating_area})
        </option>
      `).join('');

      // Auto-fill selected email
      emailInput.value = owners[0].email;

      selectEl.addEventListener('change', () => {
        const opt = selectEl.options[selectEl.selectedIndex];
        emailInput.value = opt.getAttribute('data-email') || '';
      });
    } else {
      selectEl.innerHTML = `<option value="SO-101" data-email="apex.electricals@hubballi.in">Apex Electrical Solutions (SO-101)</option>`;
      emailInput.value = 'apex.electricals@hubballi.in';
    }
  });

  // Password toggle
  if (toggleBtn && pwdInput) {
    toggleBtn.addEventListener('click', () => {
      const isPwd = pwdInput.getAttribute('type') === 'password';
      pwdInput.setAttribute('type', isPwd ? 'text' : 'password');
      eyeIcon.innerHTML = isPwd 
        ? `<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line>`
        : `<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>`;
    });
  }

  // Handle Login Submit
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ownerId = selectEl.value;
    const email = emailInput.value.trim();
    const password = pwdInput.value.trim();

    if (!email || !password) {
      showToast('Please enter both official email and access password.', 'warning', 'Required');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifying Enterprise Credentials...';

    try {
      const authRes = await ownerApiLogin(email, password, ownerId);

      if (authRes && authRes.success && authRes.data) {
        setOwnerSession(authRes.data);
        showToast(`Authenticated as ${authRes.data.business_name}`, 'success', 'Session Established');
        if (onLoginSuccess) {
          await onLoginSuccess(authRes.data);
        }
      } else {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Authenticate Enterprise Portal';
        showToast(authRes?.message || 'Invalid credentials provided.', 'error', 'Authentication Failed');
      }
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Authenticate Enterprise Portal';
      showToast('Login error: ' + err.message, 'error', 'Connection Error');
    }
  });
}
