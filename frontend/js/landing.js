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
    subtitle: 'Access your bookings, escrow payments, and live technician tracking.',
    identifierLabel: 'Registered Email ID',
    identifierType: 'email',
    identifierPlaceholder: 'you@example.com',
    identifierAutocomplete: 'email',
    helperText: 'Use the email address registered on your homeowner account.',
    buttonText: 'Sign In as Customer',
    showForgot: false,
    forgotPolicy: '',
    endpoint: '/api/customer/login',
    redirectUrl: '/customer/',
    buildPayload: (identifier, password) => ({ email: identifier, password })
  },
  SERVICE_OWNER: {
    pillLabel: 'Service Owner',
    heading: 'Service Owner Login',
    subtitle: 'Manage customer bookings, assign verified workers, and oversee schedules.',
    identifierLabel: 'Registered Business Name or Email',
    identifierType: 'text',
    identifierPlaceholder: 'Enter registered enterprise name or email',
    identifierAutocomplete: 'username',
    helperText: 'Verified enterprises receive an initial one-time password from Admin.',
    buttonText: 'Sign In as Service Owner',
    showForgot: true,
    forgotPolicy:
      'Self-service resets are disabled for enterprise security. Please contact your SWMS Administrator to issue a one-time temporary password.',
    endpoint: '/api/owner/login',
    redirectUrl: '/service_owner/',
    buildPayload: (identifier, password) => ({ identifier, password })
  },
  WORKER: {
    pillLabel: 'Worker',
    heading: 'Worker Login',
    subtitle: 'View your assigned jobs, update service milestones, and share live GPS.',
    identifierLabel: 'Registered Name (or Phone / Worker ID)',
    identifierType: 'text',
    identifierPlaceholder: 'Enter registered full name or phone',
    identifierAutocomplete: 'username',
    helperText: 'Approved workers log in using their personal password.',
    buttonText: 'Sign In as Worker',
    showForgot: true,
    forgotPolicy:
      'Only the System Administrator can reset worker passwords. Contact your Administrator or Service Owner desk for a new one-time password.',
    endpoint: '/api/worker/login',
    redirectUrl: '/workers/',
    buildPayload: (identifier, password) => ({ identifier, password })
  },
  ADMIN: {
    pillLabel: 'Admin',
    heading: 'Admin Login',
    subtitle: 'Review partner applications, audit KYC files, and manage account resets.',
    identifierLabel: 'Administrator Email',
    identifierType: 'email',
    identifierPlaceholder: 'admin@company.in',
    identifierAutocomplete: 'username',
    helperText: 'Authorized administrator accounts only. Public admin registration is disabled.',
    buttonText: 'Sign In as Admin',
    showForgot: false,
    forgotPolicy: '',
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

function readExistingSession() {
  const checks = [
    { role: 'ADMIN', label: 'Administrator', key: SESSION_KEYS.ADMIN, url: '/admin/', nameField: 'name' },
    { role: 'SERVICE_OWNER', label: 'Service Owner', key: SESSION_KEYS.SERVICE_OWNER, url: '/service_owner/', nameField: 'business_name' },
    { role: 'WORKER', label: 'Worker', key: SESSION_KEYS.WORKER, url: '/workers/', nameField: 'name' },
    { role: 'CUSTOMER', label: 'Customer', key: SESSION_KEYS.CUSTOMER, url: '/customer/', nameField: 'name' }
  ];

  for (const item of checks) {
    try {
      const raw = sessionStorage.getItem(item.key) || localStorage.getItem(item.key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.token === 'string' && parsed.token.length > 10 && !parsed.token.startsWith('auth_')) {
        return {
          role: item.role,
          roleLabel: item.label,
          url: item.url,
          displayName: parsed[item.nameField] || parsed.email || parsed.name || item.label
        };
      }
    } catch {}
  }
  return null;
}

function persistRoleSession(role, authData, submittedIdentifier) {
  // Always clear prior sessions so roles cannot overlap or impersonate another session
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
  // Mobile navigation toggle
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

  // DOM elements for Unified Login & Registration Card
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
  const loginHelperText = document.getElementById('login-helper-text');
  const forgotPwdBtn = document.getElementById('login-forgot-btn');
  const forgotInfoBox = document.getElementById('login-forgot-info');
  const loginBanner = document.getElementById('login-status-banner');
  const loginForm = document.getElementById('unified-login-form');
  const loginSubmitBtn = document.getElementById('login-submit-btn');

  const activeSessionBox = document.getElementById('active-session-box');
  const activeSessionTitle = document.getElementById('active-session-title');
  const activeSessionSub = document.getElementById('active-session-sub');
  const continueSessionBtn = document.getElementById('continue-session-btn');
  const logoutSwitchBtn = document.getElementById('logout-switch-btn');

  setupPasswordToggle(toggleLoginPwdBtn, loginPwdInput);
  setupPasswordToggle(
    document.getElementById('toggle-reg-cust-pwd'),
    document.getElementById('reg-cust-password')
  );

  function refreshActiveSessionNotice() {
    const active = readExistingSession();
    if (!active || !activeSessionBox) {
      if (activeSessionBox) activeSessionBox.style.display = 'none';
      return;
    }
    activeSessionTitle.textContent = `Signed in as ${active.displayName} (${active.roleLabel})`;
    activeSessionSub.textContent =
      'Continue to your active workspace or log out to switch into another role cleanly.';
    continueSessionBtn.href = active.url;
    activeSessionBox.style.display = 'block';
  }

  if (logoutSwitchBtn) {
    logoutSwitchBtn.addEventListener('click', () => {
      clearAllSessions();
      refreshActiveSessionNotice();
      showBanner(loginBanner, 'success', 'Previous session cleared. Select an account type below to sign in.');
      if (roleSelect) roleSelect.focus();
    });
  }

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
    if (loginHelperText) loginHelperText.textContent = cfg.helperText;
    if (loginSubmitBtn) loginSubmitBtn.textContent = cfg.buttonText;
    if (forgotPwdBtn) forgotPwdBtn.style.display = cfg.showForgot ? 'inline-block' : 'none';
    if (forgotInfoBox) {
      forgotInfoBox.style.display = 'none';
      forgotInfoBox.textContent = cfg.forgotPolicy;
    }
    showBanner(loginBanner, '', '');
  }

  function switchAuthMode(mode) {
    const isReg = mode === 'register';
    if (loginPanel) loginPanel.style.display = isReg ? 'none' : 'block';
    if (registerPanel) registerPanel.style.display = isReg ? 'block' : 'none';
    if (authEyebrow) authEyebrow.textContent = isReg ? 'CREATE ACCOUNT' : 'WELCOME BACK';
  }

  // Handle role selector dropdown & "Not your account type? Switch account"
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

  if (forgotPwdBtn && forgotInfoBox) {
    forgotPwdBtn.addEventListener('click', () => {
      const currentlyHidden = forgotInfoBox.style.display === 'none';
      forgotInfoBox.style.display = currentlyHidden ? 'block' : 'none';
    });
  }

  if (openRegisterBtn) {
    openRegisterBtn.addEventListener('click', () => switchAuthMode('register'));
  }
  if (backToLoginBtn) {
    backToLoginBtn.addEventListener('click', () => switchAuthMode('login'));
  }

  // Header & hero Sign In buttons focus the unified login card
  document.querySelectorAll('[data-focus-login]').forEach((trigger) => {
    trigger.addEventListener('click', (e) => {
      const panel = document.getElementById('auth-panel');
      switchAuthMode('login');
      if (panel) {
        e.preventDefault();
        panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => loginIdentInput && loginIdentInput.focus(), 250);
      }
    });
  });

  // Unified Sign-In Submission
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
          'Unable to connect to the authentication server. Please verify the backend is running.'
        );
      } finally {
        loginSubmitBtn.disabled = false;
        loginSubmitBtn.textContent = cfg.buttonText;
      }
    });
  }

  // Unified Registration Role Selector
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

  // Customer Self-Registration -> POST /api/customer/register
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
        const json = await res.json();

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
          showBanner(regBanner, 'error', json?.message || 'Customer registration failed.');
        }
      } catch {
        showBanner(regBanner, 'error', 'Network error creating account. Please try again.');
      } finally {
        custRegBtn.disabled = false;
        custRegBtn.textContent = 'Create Customer Account';
      }
    });
  }

  // Service Owner Application -> POST /api/owner/register (pending Admin verification)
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
        const json = await res.json();

        if (res.ok && json?.success) {
          regOwnerForm.reset();
          showBanner(
            regBanner,
            'success',
            `Application submitted (${json.data?.owner_id || 'Pending Review'}). Your account remains pending until Administrator verification, after which you will receive your one-time temporary password.`
          );
        } else {
          showBanner(regBanner, 'error', json?.message || 'Unable to submit enterprise application.');
        }
      } catch {
        showBanner(regBanner, 'error', 'Network error submitting enterprise application.');
      } finally {
        ownerRegBtn.disabled = false;
        ownerRegBtn.textContent = 'Submit Enterprise Application';
      }
    });
  }

  // Initialize from query parameters (e.g., /?role=owner or /?logged_out=1)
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

  refreshActiveSessionNotice();

  if (params.get('logged_out') === '1') {
    showBanner(
      loginBanner,
      'success',
      'You have logged out securely. Choose any account type below to sign in.'
    );
  }
});
