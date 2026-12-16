/**
 * Shared password UI utilities: strong-password live checklist, show/hide toggle,
 * and reusable Change Password / Account Security panel for Service Owners & Workers.
 */

export function evaluatePasswordRules(pwd, confirmPwd, currentPwd = '') {
  const s = String(pwd || '');
  return {
    length: s.length >= 12,
    upper: /[A-Z]/.test(s),
    lower: /[a-z]/.test(s),
    digit: /[0-9]/.test(s),
    special: /[^A-Za-z0-9]/.test(s),
    different: Boolean(s) && s !== String(currentPwd || ''),
    match: Boolean(s) && s === String(confirmPwd || '')
  };
}

export function isPasswordPolicySatisfied(rules) {
  return rules.length && rules.upper && rules.lower && rules.digit && rules.special && rules.different && rules.match;
}

export function bindPasswordToggle(buttonEl, inputEl) {
  if (!buttonEl || !inputEl) return;
  buttonEl.addEventListener('click', () => {
    const isPassword = inputEl.getAttribute('type') === 'password';
    inputEl.setAttribute('type', isPassword ? 'text' : 'password');
    buttonEl.setAttribute('aria-pressed', isPassword ? 'true' : 'false');
    buttonEl.innerHTML = isPassword
      ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`
      : `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
  });
}

export function renderPasswordChangeForm(container, options) {
  const {
    isMandatory = false,
    roleLabel = 'Account',
    accountDisplayName = '',
    onSubmitPasswordChange,
    onSuccess,
    onCancelSession
  } = options;

  container.innerHTML = `
    <div class="${isMandatory ? 'auth-form-pane' : ''}" style="${isMandatory ? 'min-height: 100vh;' : ''}">
      <div class="${isMandatory ? 'auth-panel-card' : 'card'}" style="max-width: 540px; padding: ${isMandatory ? '2.1rem' : '1.75rem'}; ${isMandatory ? '' : 'margin: 0;'}">
        ${isMandatory ? `
          <div class="auth-notice-box warning">
            <strong>Action Required:</strong> You signed in with an administrator-issued temporary password. Create a new strong personal password before opening your ${roleLabel} workspace.
          </div>
        ` : ''}

        <div class="auth-panel-head" style="margin-bottom: 1.25rem;">
          <span class="auth-role-tag">${isMandatory ? 'Security Setup Required' : 'Account Security'}</span>
          <h2 class="auth-panel-title">${isMandatory ? 'Create Your New Password' : 'Change Account Password'}</h2>
          <p class="auth-panel-subtitle">
            ${accountDisplayName ? `Account: <strong>${accountDisplayName}</strong> • ` : ''}All active sessions are refreshed on update.
          </p>
        </div>

        <form id="pwd-change-form" novalidate autocomplete="off">
          <div class="form-group">
            <label class="form-label" for="chg-current-pwd">
              ${isMandatory ? 'Temporary / Current Password' : 'Current Password'} <span class="required">*</span>
            </label>
            <div class="password-input-group">
              <input type="password" id="chg-current-pwd" class="form-input" placeholder="Enter current or temporary password" autocomplete="current-password" required />
              <button type="button" id="toggle-chg-current" class="password-toggle-btn" aria-label="Show current password">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
              </button>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="chg-new-pwd">New Strong Password <span class="required">*</span></label>
            <div class="password-input-group">
              <input type="password" id="chg-new-pwd" class="form-input" placeholder="Minimum 12 characters" autocomplete="new-password" required />
              <button type="button" id="toggle-chg-new" class="password-toggle-btn" aria-label="Show new password">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
              </button>
            </div>
            <ul class="pwd-checklist" id="pwd-rules-list">
              <li class="pwd-rule" data-rule="length"><span>○</span> 12+ characters</li>
              <li class="pwd-rule" data-rule="upper"><span>○</span> Uppercase letter (A–Z)</li>
              <li class="pwd-rule" data-rule="lower"><span>○</span> Lowercase letter (a–z)</li>
              <li class="pwd-rule" data-rule="digit"><span>○</span> Number (0–9)</li>
              <li class="pwd-rule" data-rule="special"><span>○</span> Special character (!@#…)</li>
              <li class="pwd-rule" data-rule="different"><span>○</span> Differs from temporary pwd</li>
            </ul>
          </div>

          <div class="form-group">
            <label class="form-label" for="chg-confirm-pwd">Confirm New Password <span class="required">*</span></label>
            <div class="password-input-group">
              <input type="password" id="chg-confirm-pwd" class="form-input" placeholder="Re-enter new password" autocomplete="new-password" required />
              <button type="button" id="toggle-chg-confirm" class="password-toggle-btn" aria-label="Show confirm password">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
              </button>
            </div>
            <div id="pwd-match-msg" class="form-input-help"></div>
          </div>

          <div id="pwd-change-error" style="display: none; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; padding: 0.65rem 0.85rem; font-size: 0.83rem; margin-bottom: 1rem;"></div>

          <div style="display: flex; gap: 0.75rem; margin-top: 1.25rem;">
            <button type="submit" id="pwd-change-submit" class="btn btn-primary" style="flex: 1; padding: 0.7rem;">
              ${isMandatory ? 'Save Password & Enter Dashboard' : 'Update Password'}
            </button>
            ${isMandatory && onCancelSession ? `
              <button type="button" id="pwd-change-cancel" class="btn btn-outline" style="padding: 0.7rem 1rem;">
                Sign Out
              </button>
            ` : ''}
          </div>
        </form>
      </div>
    </div>
  `;

  const curEl = container.querySelector('#chg-current-pwd');
  const newEl = container.querySelector('#chg-new-pwd');
  const confEl = container.querySelector('#chg-confirm-pwd');
  const matchMsg = container.querySelector('#pwd-match-msg');
  const errBox = container.querySelector('#pwd-change-error');
  const form = container.querySelector('#pwd-change-form');
  const submitBtn = container.querySelector('#pwd-change-submit');
  const cancelBtn = container.querySelector('#pwd-change-cancel');

  bindPasswordToggle(container.querySelector('#toggle-chg-current'), curEl);
  bindPasswordToggle(container.querySelector('#toggle-chg-new'), newEl);
  bindPasswordToggle(container.querySelector('#toggle-chg-confirm'), confEl);

  const refreshRules = () => {
    const rules = evaluatePasswordRules(newEl.value, confEl.value, curEl.value);
    container.querySelectorAll('.pwd-rule').forEach(li => {
      const key = li.getAttribute('data-rule');
      const ok = Boolean(rules[key]);
      li.classList.toggle('ok', ok);
      const marker = li.querySelector('span');
      if (marker) marker.textContent = ok ? '✓' : '○';
    });
    if (confEl.value) {
      matchMsg.textContent = rules.match ? 'Passwords match.' : 'Passwords do not match yet.';
      matchMsg.style.color = rules.match ? '#15803d' : '#b91c1c';
    } else {
      matchMsg.textContent = '';
    }
    return rules;
  };

  curEl.addEventListener('input', refreshRules);
  newEl.addEventListener('input', refreshRules);
  confEl.addEventListener('input', refreshRules);

  if (cancelBtn && onCancelSession) {
    cancelBtn.addEventListener('click', onCancelSession);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';

    const cur = curEl.value;
    const next = newEl.value;
    const conf = confEl.value;
    const rules = refreshRules();

    if (!cur) {
      errBox.textContent = 'Please enter your current or temporary password.';
      errBox.style.display = 'block';
      return;
    }

    if (!isPasswordPolicySatisfied(rules)) {
      errBox.textContent = 'Please satisfy every password requirement listed above and confirm your new password.';
      errBox.style.display = 'block';
      return;
    }

    submitBtn.disabled = true;
    const origText = submitBtn.textContent;
    submitBtn.textContent = 'Updating Credentials...';

    try {
      const res = await onSubmitPasswordChange(cur, next, conf);
      if (res && res.success) {
        if (onSuccess) await onSuccess(res.data);
      } else {
        errBox.textContent = res?.message || 'Unable to update password.';
        errBox.style.display = 'block';
        submitBtn.disabled = false;
        submitBtn.textContent = origText;
      }
    } catch (err) {
      errBox.textContent = err?.message || 'Network error while updating password.';
      errBox.style.display = 'block';
      submitBtn.disabled = false;
      submitBtn.textContent = origText;
    }
  });
}
