import { showToast } from '../toast.js';
import { workerApiLogin, workerApiGetWorkerList } from '../api.js';
import { setWorkerSession, workerStore } from '../store.js';

export function renderWorkerLoginView(container, onLoginSuccess) {
  container.innerHTML = `
    <div class="login-screen-wrapper">
      <div class="login-card" style="max-width: 480px;">
        <div class="login-brand-header">
          <div class="login-emblem">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
              <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
            </svg>
          </div>
          <h1 class="login-title">Field Worker Portal</h1>
          <p class="login-subtitle">Task Assignments, Live GPS Dispatch & Service Owner QR</p>
        </div>

        <form id="worker-login-form" autocomplete="off" novalidate>
          <div class="form-group">
            <label class="form-label" for="worker-select">Select Registered Worker <span class="required">*</span></label>
            <select id="worker-select" class="form-select" required>
              <option value="" disabled selected>Loading registered field staff...</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="worker-phone">Registered Contact Phone <span class="required">*</span></label>
            <input 
              type="tel" 
              id="worker-phone" 
              name="phone" 
              class="form-input" 
              placeholder="e.g. +91 94480 67890" 
              autocomplete="off" 
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="worker-pin">Worker Security PIN <span class="required">*</span></label>
            <input 
              type="password" 
              id="worker-pin" 
              name="pin" 
              class="form-input font-mono" 
              placeholder="Enter password / PIN"
              autocomplete="current-password"
              required
            />
            <div class="form-input-help">Role: <span class="badge badge-neutral">WORKER</span> • Verified worker credentials required</div>
          </div>

          <button type="submit" id="worker-login-btn" class="btn btn-primary" style="width: 100%; margin-top: 1rem; padding: 0.75rem;">
            Access Worker Dashboard
          </button>
        </form>
      </div>
    </div>
  `;

  const selectEl = container.querySelector('#worker-select');
  const phoneInput = container.querySelector('#worker-phone');
  const form = container.querySelector('#worker-login-form');
  const submitBtn = container.querySelector('#worker-login-btn');

  workerApiGetWorkerList().then(workers => {
    if (workers && workers.length > 0) {
      selectEl.innerHTML = workers.map((w, idx) => `
        <option value="${w.worker_id}" data-phone="${w.phone}" ${idx === 0 ? 'selected' : ''}>
          ${w.name} (${w.worker_id} • ${w.service_owner_name})
        </option>
      `).join('');

      phoneInput.value = workers[0].phone || '';

      selectEl.addEventListener('change', () => {
        const opt = selectEl.options[selectEl.selectedIndex];
        phoneInput.value = opt.getAttribute('data-phone') || '';
      });
    } else {
      selectEl.innerHTML = `<option value="" disabled selected>No active verified workers found in database</option>`;
      phoneInput.value = '';
      submitBtn.disabled = true;
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const workerId = selectEl.value;
    const phone = phoneInput.value.trim();
    const pinInput = container.querySelector('#worker-pin');
    const password = pinInput ? pinInput.value.trim() : '';
    if (!workerId || !phone || !password) {
      showToast('Please select worker and enter phone and password/PIN.', 'warning', 'Required');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifying Worker Record...';

    try {
      const authRes = await workerApiLogin(workerId, phone, password);

      if (authRes && authRes.success && authRes.data && authRes.data.token) {
        setWorkerSession(authRes.data);
        workerStore.setWorker(authRes.data);
        showToast(`Authenticated as ${authRes.data.name}`, 'success', 'Session Established');
        if (onLoginSuccess) {
          await onLoginSuccess(authRes.data);
        }
      } else {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Access Worker Dashboard';
        showToast(authRes?.message || 'Worker not recognized.', 'error', 'Authentication Denied');
      }
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Access Worker Dashboard';
      showToast('Authentication failed: ' + err.message, 'error', 'Error');
    }
  });
}
