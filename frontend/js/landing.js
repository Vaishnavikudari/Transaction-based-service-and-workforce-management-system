const API_BASE =
  window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:5000'
    : '';

const SESSION_KEYS = {
  CUSTOMER: 'swm_customer_session',
  SERVICE_OWNER: 'swm_owner_session',
  WORKER: 'swm_worker_session',
  ADMIN: 'swm_admin_session'
};

const ROLE_CONFIG = {
  CUSTOMER: {
    pillLabel: 'Customer',
    heading: 'Customer Login',
    subtitle: 'Sign in with your registered account credentials.',
    identifierLabel: 'Registered Email ID',
    identifierType: 'email',
    identifierPlaceholder: 'you@example.com',
    identifierAutocomplete: 'email',
    buttonText: 'Sign In as Customer',
    endpoint: '/api/customer/login',
    redirectUrl: '/customer/',
    buildPayload: (identifier, password) => ({ email: identifier, password })
  },
  SERVICE_OWNER: {
    pillLabel: 'Service Owner',
    heading: 'Service Owner Login',
    subtitle: 'Sign in using your registered business name or email.',
    identifierLabel: 'Registered Business Name or Email',
    identifierType: 'text',
    identifierPlaceholder: 'Enter registered enterprise name or email',
    identifierAutocomplete: 'username',
    buttonText: 'Sign In as Service Owner',
    endpoint: '/api/owner/login',
    redirectUrl: '/service_owner/',
    buildPayload: (identifier, password) => ({ identifier, password })
  },
  WORKER: {
    pillLabel: 'Worker',
    heading: 'Worker Login',
    subtitle: 'Sign in using your registered name or phone and password.',
    identifierLabel: 'Registered Name (or Phone / Worker ID)',
    identifierType: 'text',
    identifierPlaceholder: 'Enter registered full name or phone',
    identifierAutocomplete: 'username',
    buttonText: 'Sign In as Worker',
    endpoint: '/api/worker/login',
    redirectUrl: '/workers/',
    buildPayload: (identifier, password) => ({ identifier, password })
  },
  ADMIN: {
    pillLabel: 'Admin',
    heading: 'Admin Login',
    subtitle: 'Sign in with your administrator email and password.',
    identifierLabel: 'Administrator Email',
    identifierType: 'email',
    identifierPlaceholder: 'admin@company.in',
    identifierAutocomplete: 'username',
    buttonText: 'Sign In as Admin',
    endpoint: '/api/admin/auth/login',
    redirectUrl: '/admin/',
    buildPayload: (identifier, password) => ({ email: identifier, password })
  }
};

function clearAllSessions() {
  Object.values(SESSION_KEYS).forEach((key) => {
    try {
      sessionStorage.removeItem(key);
    } catch {}
    try {
      localStorage.removeItem(key);
    } catch {}
  });
}

function persistRoleSession(role, authData, submittedIdentifier) {
  // Clear all prior sessions before storing the newly authenticated role session
  clearAllSessions();

  const key = SESSION_KEYS[role];
  if (!key || !authData) return;

  let sessionPayload = authData;
  if (role === 'ADMIN') {
    sessionPayload = {
      name: authData.name || 'Administrator',
      email: authData.email || submittedIdentifier,
      role: authData.role || 'ADMIN',
      token: authData.token
    };
  }

  const serialized = JSON.stringify(sessionPayload);
  try {
    sessionStorage.setItem(key, serialized);
  } catch {}
  if (role !== 'ADMIN') {
    try {
      localStorage.setItem(key, serialized);
    } catch {}
  }
}

function setupPasswordToggle(btn, input) {
  if (!btn || !input) return;
  btn.addEventListener('click', () => {
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
    btn.style.color = isHidden ? '#0f766e' : '';
  });
}

function showBanner(el, type, message) {
  if (!el) return;
  if (!message) {
    el.style.display = 'none';
    el.textContent = '';
    el.className = 'notice-box';
    return;
  }
  el.className = `notice-box ${type}`;
  el.textContent = message;
  el.style.display = 'block';
}

document.addEventListener('DOMContentLoaded', () => {
  const menuBtn = document.getElementById('mobile-menu-toggle');
  const mobileDrawer = document.getElementById('mobile-nav-drawer');
  if (menuBtn && mobileDrawer) {
    menuBtn.addEventListener('click', () => {
      const open = mobileDrawer.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    mobileDrawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        mobileDrawer.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }

  const loginPanel = document.getElementById('unified-login-panel');
  const registerPanel = document.getElementById('unified-register-panel');
  const openRegisterBtn = document.getElementById('open-register-btn');
  const backToLoginBtn = document.getElementById('back-to-login-btn');

  const roleBox = document.getElementById('role-selector-box');
  const roleSelect = document.getElementById('account-type-select');
  const switchAccountLink = document.getElementById('switch-account-link');
  const rolePill = document.getElementById('role-highlight-badge');

  const authEyebrow = document.getElementById('auth-eyebrow');
  const loginHeading = document.getElementById('login-heading');
  const loginSubtitle = document.getElementById('login-subtitle');
  const loginIdentLabel = document.getElementById('login-identifier-label');
  const loginIdentInput = document.getElementById('login-identifier');
  const loginPwdInput = document.getElementById('login-password');
  const toggleLoginPwdBtn = document.getElementById('toggle-login-pwd');
  const loginBanner = document.getElementById('login-status-banner');
  const loginForm = document.getElementById('unified-login-form');
  const loginSubmitBtn = document.getElementById('login-submit-btn');

  setupPasswordToggle(toggleLoginPwdBtn, loginPwdInput);
  setupPasswordToggle(
    document.getElementById('toggle-reg-cust-pwd'),
    document.getElementById('reg-cust-password')
  );

  function applyLoginRoleUI(roleKey) {
    const cfg = ROLE_CONFIG[roleKey] || ROLE_CONFIG.CUSTOMER;
    if (rolePill) {
      rolePill.textContent = cfg.pillLabel;
      rolePill.setAttribute('data-role', roleKey);
    }
    if (loginHeading) loginHeading.textContent = cfg.heading;
    if (loginSubtitle) loginSubtitle.textContent = cfg.subtitle;
    if (loginIdentLabel) {
      loginIdentLabel.innerHTML = `${cfg.identifierLabel} <span aria-hidden="true" style="color:#b91c1c">*</span>`;
    }
    if (loginIdentInput) {
      loginIdentInput.type = cfg.identifierType;
      loginIdentInput.placeholder = cfg.identifierPlaceholder;
      loginIdentInput.setAttribute('autocomplete', cfg.identifierAutocomplete);
      loginIdentInput.value = '';
    }
    if (loginPwdInput) {
      loginPwdInput.value = '';
    }
    if (loginSubmitBtn) loginSubmitBtn.textContent = cfg.buttonText;
    showBanner(loginBanner, '', '');
  }

  function switchAuthMode(mode) {
    const isReg = mode === 'register';
    if (loginPanel) loginPanel.style.display = isReg ? 'none' : 'block';
    if (registerPanel) registerPanel.style.display = isReg ? 'block' : 'none';
    if (authEyebrow) authEyebrow.textContent = isReg ? 'CREATE ACCOUNT' : 'WELCOME BACK';
  }

  if (roleSelect) {
    roleSelect.addEventListener('change', (e) => {
      applyLoginRoleUI(e.target.value);
    });
  }

  if (switchAccountLink && roleSelect) {
    switchAccountLink.addEventListener('click', () => {
      switchAuthMode('login');
      roleBox.classList.add('highlight-focus');
      roleSelect.focus();
      if (typeof roleSelect.showPicker === 'function') {
        try {
          roleSelect.showPicker();
        } catch {}
      }
      setTimeout(() => roleBox.classList.remove('highlight-focus'), 1200);
    });
  }

  if (openRegisterBtn) {
    openRegisterBtn.addEventListener('click', () => switchAuthMode('register'));
  }
  if (backToLoginBtn) {
    backToLoginBtn.addEventListener('click', () => switchAuthMode('login'));
  }

  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const roleKey = roleSelect.value;
      const cfg = ROLE_CONFIG[roleKey] || ROLE_CONFIG.CUSTOMER;
      const identifier = loginIdentInput.value.trim();
      const password = loginPwdInput.value;

      if (!identifier || !password) {
        showBanner(
          loginBanner,
          'error',
          `Please enter your ${cfg.identifierLabel.toLowerCase()} and password.`
        );
        return;
      }

      loginSubmitBtn.disabled = true;
      loginSubmitBtn.textContent = 'Signing In...';
      showBanner(loginBanner, '', '');

      try {
        const res = await fetch(`${API_BASE}${cfg.endpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cfg.buildPayload(identifier, password))
        });

        let json = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }

        if (res.ok && json?.success && json?.data?.token) {
          persistRoleSession(roleKey, json.data, identifier);
          loginSubmitBtn.textContent = 'Redirecting...';
          window.location.href = cfg.redirectUrl;
          return;
        }

        showBanner(
          loginBanner,
          'error',
          json?.message || 'Sign-in failed. Please verify your credentials and account type.'
        );
      } catch {
        showBanner(
          loginBanner,
          'error',
          'Cannot connect to the backend server (http://localhost:5000). Ensure the backend server is running and try again.'
        );
      } finally {
        loginSubmitBtn.disabled = false;
        loginSubmitBtn.textContent = cfg.buttonText;
      }
    });
  }

  const regRoleSelect = document.getElementById('register-role-select');
  const regCustomerForm = document.getElementById('register-customer-form');
  const regOwnerForm = document.getElementById('register-owner-form');
  const regWorkerInfo = document.getElementById('register-worker-info');
  const regBanner = document.getElementById('register-status-banner');

  function applyRegisterRoleUI(regRole) {
    if (regCustomerForm) regCustomerForm.style.display = regRole === 'CUSTOMER' ? 'block' : 'none';
    if (regOwnerForm) regOwnerForm.style.display = regRole === 'SERVICE_OWNER' ? 'block' : 'none';
    if (regWorkerInfo) regWorkerInfo.style.display = regRole === 'WORKER' ? 'block' : 'none';
    showBanner(regBanner, '', '');
  }

  if (regRoleSelect) {
    regRoleSelect.addEventListener('change', (e) => applyRegisterRoleUI(e.target.value));
    applyRegisterRoleUI(regRoleSelect.value);
  }

  if (regCustomerForm) {
    const custRegBtn = document.getElementById('reg-cust-submit-btn');
    regCustomerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('reg-cust-name').value.trim();
      const email = document.getElementById('reg-cust-email').value.trim();
      const rawPhone = document.getElementById('reg-cust-phone').value.trim();
      const address = document.getElementById('reg-cust-address').value.trim();
      const password = document.getElementById('reg-cust-password').value;

      const cleanDigits = rawPhone.replace(/^(\+91|0)/, '').replace(/\D/g, '');
      if (cleanDigits.length !== 10 || !/^[6-9]/.test(cleanDigits)) {
        showBanner(
          regBanner,
          'error',
          'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.'
        );
        return;
      }
      const formattedPhone = `+91 ${cleanDigits.slice(0, 5)} ${cleanDigits.slice(5)}`;

      custRegBtn.disabled = true;
      custRegBtn.textContent = 'Creating Account...';
      showBanner(regBanner, '', '');

      try {
        const res = await fetch(`${API_BASE}/api/customer/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, phone: formattedPhone, address, password })
        });
        let json = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }

        if (res.ok && json?.success) {
          regCustomerForm.reset();
          switchAuthMode('login');
          roleSelect.value = 'CUSTOMER';
          applyLoginRoleUI('CUSTOMER');
          loginIdentInput.value = email;
          showBanner(
            loginBanner,
            'success',
            'Customer account created. Sign in below with your email and password.'
          );
        } else {
          showBanner(
            regBanner,
            'error',
            json?.message || `Unable to create customer account (HTTP ${res.status}).`
          );
        }
      } catch {
        showBanner(
          regBanner,
          'error',
          'Cannot connect to the backend server (http://localhost:5000). Ensure the backend server is running and try again.'
        );
      } finally {
        custRegBtn.disabled = false;
        custRegBtn.textContent = 'Create Customer Account';
      }
    });
  }

  if (regOwnerForm) {
    const ownerRegBtn = document.getElementById('reg-owner-submit-btn');
    regOwnerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        business_name: document.getElementById('reg-owner-business').value.trim(),
        email: document.getElementById('reg-owner-email').value.trim(),
        phone: document.getElementById('reg-owner-phone').value.trim(),
        operating_area: document.getElementById('reg-owner-area').value.trim()
      };

      if (!payload.business_name || !payload.email || !payload.phone || !payload.operating_area) {
        showBanner(regBanner, 'error', 'All enterprise application fields are required.');
        return;
      }

      ownerRegBtn.disabled = true;
      ownerRegBtn.textContent = 'Submitting Application...';
      showBanner(regBanner, '', '');

      try {
        const res = await fetch(`${API_BASE}/api/owner/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        let json = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }

        if (res.ok && json?.success) {
          regOwnerForm.reset();
          showBanner(
            regBanner,
            'success',
            `Application submitted (${json.data?.owner_id || 'Pending Review'}). Your account remains pending until Administrator verification, after which initial login credentials will be issued.`
          );
        } else {
          showBanner(
            regBanner,
            'error',
            json?.message || `Unable to submit enterprise application (HTTP ${res.status}).`
          );
        }
      } catch {
        showBanner(
          regBanner,
          'error',
          'Cannot connect to the backend server (http://localhost:5000). Ensure the backend server is running and try again.'
        );
      } finally {
        ownerRegBtn.disabled = false;
        ownerRegBtn.textContent = 'Submit Enterprise Application';
      }
    });
  }

  const params = new URLSearchParams(window.location.search);
  const roleParam = (params.get('role') || '').toUpperCase();
  const initialRole = ROLE_CONFIG[roleParam] ? roleParam : 'CUSTOMER';
  if (roleSelect) {
    roleSelect.value = initialRole;
    applyLoginRoleUI(initialRole);
  }

  if (params.get('action') === 'register') {
    switchAuthMode('register');
  } else {
    switchAuthMode('login');
  }
});
