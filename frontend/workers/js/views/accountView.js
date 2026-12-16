import { workerStore, setWorkerSession } from '../store.js';
import { workerApiChangePassword } from '../api.js';
import { showToast } from '../toast.js';
import { renderPasswordChangeForm } from '../../../shared/js/passwordUI.js';

export function renderWorkerAccountView(container) {
  const state = workerStore.getState();
  const w = state.worker || {};
  const skills = Array.isArray(w.skills) ? w.skills : [];

  container.innerHTML = `
    <div class="view-header-row">
      <div class="view-heading-group">
        <h2 class="view-title">My Profile & Password Security</h2>
        <p class="view-subtitle">Verified technician details, affiliated service enterprise, and account password settings</p>
      </div>
      <span class="badge badge-status-verified">Verified Technician</span>
    </div>

    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 1.5rem; align-items: start;">
      <div class="card" style="padding: 1.65rem;">
        <h3 style="margin: 0 0 1rem 0; font-size: 1.05rem; font-weight: 800;">Worker Profile</h3>
        <div style="display: grid; gap: 0.85rem; font-size: 0.9rem;">
          <div>
            <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Registered Name</div>
            <div style="font-weight: 700; color: var(--text-primary);">${w.name || '-'}</div>
          </div>
          <div>
            <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Worker ID & Phone</div>
            <div class="font-mono" style="color: var(--text-secondary);">${w.worker_id || '-'} • ${w.phone || '-'}</div>
          </div>
          <div>
            <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Affiliated Service Owner</div>
            <div style="font-weight: 600; color: var(--text-primary);">${w.service_owner_name || '-'} (${w.operating_area || '-'})</div>
          </div>
          <div>
            <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Certified Skills</div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: 0.25rem;">
              ${skills.length ? skills.map(s => `<span class="badge badge-neutral">${s}</span>`).join('') : '<span class="text-muted">General Field Support</span>'}
            </div>
          </div>
        </div>
        <div class="auth-notice-box" style="margin-top: 1.25rem; margin-bottom: 0;">
          Forgotten passwords can only be reset by a System Administrator.
        </div>
      </div>

      <div id="worker-account-pwd-host"></div>
    </div>
  `;

  const host = container.querySelector('#worker-account-pwd-host');
  renderPasswordChangeForm(host, {
    isMandatory: false,
    roleLabel: 'Worker',
    accountDisplayName: w.name || w.worker_id,
    onSubmitPasswordChange: (cur, next, conf) => workerApiChangePassword(cur, next, conf),
    onSuccess: (updatedSession) => {
      setWorkerSession(updatedSession);
      workerStore.setWorker(updatedSession);
      showToast('Your password has been updated securely.', 'success', 'Password Updated');
      renderWorkerAccountView(container);
    }
  });
}
