import { ownerStore, setOwnerSession } from '../store.js';
import { ownerApiChangePassword } from '../api.js';
import { showToast } from '../toast.js';
import { renderPasswordChangeForm } from '../../../shared/js/passwordUI.js';

export function renderOwnerAccountView(container) {
  const state = ownerStore.getState();
  const owner = state.owner || {};

  container.innerHTML = `
    <div class="view-header-row">
      <div class="view-heading-group">
        <h2 class="view-title">Enterprise Profile & Password Settings</h2>
        <p class="view-subtitle">Verified business account details and individual password management</p>
      </div>
      <span class="badge badge-status-verified">Verified Account</span>
    </div>

    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 1.5rem; align-items: start;">
      <div class="card" style="padding: 1.75rem;">
        <h3 style="margin: 0 0 1rem 0; font-size: 1.08rem; font-weight: 800; color: var(--text-primary);">Registered Business Identity</h3>
        <div style="display: grid; gap: 0.9rem; font-size: 0.9rem;">
          <div>
            <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Enterprise Name (Login Name)</div>
            <div style="font-weight: 700; color: var(--text-primary);">${owner.business_name || '-'}</div>
          </div>
          <div>
            <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Official Email</div>
            <div style="color: var(--text-secondary);">${owner.email || '-'}</div>
          </div>
          <div>
            <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Contact Phone</div>
            <div class="font-mono" style="color: var(--text-primary);">${owner.phone || '-'}</div>
          </div>
          <div>
            <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Operating Area</div>
            <div style="color: var(--text-secondary);">${owner.operating_area || '-'}</div>
          </div>
          <div>
            <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Enterprise Record ID</div>
            <div class="font-mono" style="font-size: 0.84rem; color: var(--text-muted);">${owner.owner_id || '-'}</div>
          </div>
        </div>
        <div class="auth-notice-box" style="margin-top: 1.25rem; margin-bottom: 0;">
          If you ever forget your password, only the System Administrator can issue a one-time temporary password reset.
        </div>
      </div>

      <div id="owner-account-pwd-host"></div>
    </div>
  `;

  const pwdHost = container.querySelector('#owner-account-pwd-host');
  renderPasswordChangeForm(pwdHost, {
    isMandatory: false,
    roleLabel: 'Service Owner',
    accountDisplayName: owner.business_name || owner.email,
    onSubmitPasswordChange: (cur, next, conf) => ownerApiChangePassword(cur, next, conf),
    onSuccess: (updatedSession) => {
      setOwnerSession(updatedSession);
      ownerStore.setOwner(updatedSession);
      showToast('Your enterprise password has been updated cleanly.', 'success', 'Password Updated');
      renderOwnerAccountView(container);
    }
  });
}
