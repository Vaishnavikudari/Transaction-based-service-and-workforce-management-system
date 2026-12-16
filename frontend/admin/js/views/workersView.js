import { store } from '../store.js';
import { openModal, closeModal } from '../modal.js';
import { showToast } from '../toast.js';
import { apiResetWorkerPassword } from '../api.js';
import { showTemporaryCredentialModal } from './operationsViews.js';

export function renderWorkersView(container) {
  let searchTerm = '';
  let ownerFilter = 'all';
  let tradeFilter = 'all';
  let statusFilter = 'all';

  function update() {
    const state = store.getState();
    const allWorkers = state.workers;
    const owners = state.service_owners;
    const verifiedWorkersCount = allWorkers.filter(w => w.is_verified).length;

    const filteredWorkers = allWorkers.filter(w => {
      const owner = owners.find(o => o.owner_id === w.owner_id);
      const ownerShop = owner ? owner.business_name.toLowerCase() : '';

      const matchSearch = !searchTerm || (
        w.name.toLowerCase().includes(searchTerm) ||
        w.trade.toLowerCase().includes(searchTerm) ||
        w.skills.some(s => s.toLowerCase().includes(searchTerm)) ||
        ownerShop.includes(searchTerm)
      );

      const matchOwner = ownerFilter === 'all' || w.owner_id === ownerFilter;
      const matchTrade = tradeFilter === 'all' || w.trade === tradeFilter;

      let matchStatus = true;
      if (statusFilter === 'verified') matchStatus = w.is_verified === true;
      if (statusFilter === 'unverified') matchStatus = w.is_verified === false;
      if (statusFilter === 'available') matchStatus = w.status === 'Available';

      return matchSearch && matchOwner && matchTrade && matchStatus;
    });

    const groupedByOwner = new Map();

    owners.forEach(owner => {
      if (ownerFilter === 'all' || owner.owner_id === ownerFilter) {
        groupedByOwner.set(owner.owner_id, {
          owner,
          workers: []
        });
      }
    });

    filteredWorkers.forEach(w => {
      if (groupedByOwner.has(w.owner_id)) {
        groupedByOwner.get(w.owner_id).workers.push(w);
      }
    });

    const displayedGroups = [];
    groupedByOwner.forEach(group => {
      if (group.workers.length > 0 || (searchTerm === '' && tradeFilter === 'all' && statusFilter === 'all')) {
        group.workers.sort((a, b) => {
          if (b.rating !== a.rating) {
            return b.rating - a.rating;
          }
          return b.jobs_per_day - a.jobs_per_day;
        });
        displayedGroups.push(group);
      }
    });

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Workers Directory</h2>
          <p class="view-subtitle">Grouped workforce allocation, shift availability, and operational metrics</p>
        </div>
        <div class="view-header-stats-pill">
          <svg class="verified-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
          <span>${verifiedWorkersCount} Verified Field Workers</span>
        </div>
      </div>

      <div class="controls-toolbar">
        <div class="controls-left">
          <div class="search-input-wrapper">
            <svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input 
              type="text" 
              id="workers-search-input" 
              class="form-input" 
              placeholder="Search by worker name, skill, trade, or shop..."
              value="${searchTerm}"
            />
          </div>
        </div>

        <div class="controls-right">
          <!-- Service Owner Filter -->
          <select id="workers-owner-filter" class="form-select filter-select">
            <option value="all" ${ownerFilter === 'all' ? 'selected' : ''}>All Service Owners</option>
            ${owners.map(o => `
              <option value="${o.owner_id}" ${ownerFilter === o.owner_id ? 'selected' : ''}>
                ${o.business_name}
              </option>
            `).join('')}
          </select>

          <!-- Trade Domain Filter (Strict 3 Trades) -->
          <select id="workers-trade-filter" class="form-select filter-select">
            <option value="all" ${tradeFilter === 'all' ? 'selected' : ''}>All Trades</option>
            <option value="Electrician" ${tradeFilter === 'Electrician' ? 'selected' : ''}>Electrician</option>
            <option value="Technician" ${tradeFilter === 'Technician' ? 'selected' : ''}>Technician</option>
            <option value="Plumber" ${tradeFilter === 'Plumber' ? 'selected' : ''}>Plumber</option>
          </select>

          <!-- Status Filter -->
          <select id="workers-status-filter" class="form-select filter-select">
            <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
            <option value="verified" ${statusFilter === 'verified' ? 'selected' : ''}>Verified Only</option>
            <option value="unverified" ${statusFilter === 'unverified' ? 'selected' : ''}>Unverified Only</option>
            <option value="available" ${statusFilter === 'available' ? 'selected' : ''}>Available Now</option>
          </select>
        </div>
      </div>

      <div class="worker-group-container">
        ${displayedGroups.length === 0 ? `
          <div class="card" style="text-align: center; padding: 3rem 1.5rem; color: var(--text-muted);">
            No field workers found matching the active filter criteria.
          </div>
        ` : displayedGroups.map(({ owner, workers }) => {
          const capacity = store.getOwnerCapacity(owner.owner_id);
          const isFull = capacity.isFull;

          return `
            <div class="owner-worker-group-card">
              <!-- Top Card Header: Owner Info, Rating & Capacity -->
              <div class="owner-group-header">
                <div>
                  <div class="owner-group-shop-name">${owner.business_name}</div>
                  <div class="owner-group-proprietor">
                    <span>Proprietor: ${owner.proprietor_name}</span>
                    ${owner.is_verified ? `
                      <span class="verified-icon" title="Officially Verified Enterprise">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                          <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                      </span>
                    ` : ''}
                  </div>
                </div>

                <div class="owner-group-meta-row">
                  <div class="owner-group-meta-item">
                    <span>Area:</span>
                    <strong>${owner.operating_area}</strong>
                  </div>
                  <div class="owner-group-meta-item font-mono">
                    <span>Phone:</span>
                    <strong>${owner.phone}</strong>
                  </div>
                  <div class="owner-group-meta-item">
                    <span>Rating:</span>
                    <strong style="color: var(--primary-maroon); font-family: var(--font-mono);">${owner.rating} ★</strong>
                  </div>
                  <div>
                    <span class="badge badge-capacity ${isFull ? 'full' : ''}" title="Maximum capacity: 6 workers per enterprise">
                      ${capacity.current}/6 Workforce Capacity
                    </span>
                  </div>
                </div>
              </div>

              <!-- Ranked Workers Table (NO Rank Column / NO Rank Numbers) -->
              <div class="worker-table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Worker Name & Contact</th>
                      <th>Trade Domain</th>
                      <th>Scheduled Time Slots</th>
                      <th>Performance & Workload</th>
                      <th>Specialized Skills</th>
                      <th>Availability</th>
                      <th style="text-align: right;">Admin Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${workers.length === 0 ? `
                      <tr>
                        <td colspan="7" class="table-empty-state" style="padding: 2rem 1rem;">
                          No workers match the filters for this enterprise.
                        </td>
                      </tr>
                    ` : workers.map(worker => `
                      <tr>
                        <!-- 1. Worker Name & Phone -->
                        <td class="primary-cell">
                          <div style="display: flex; align-items: center; gap: 0.4rem;">
                            ${worker.is_verified ? `
                              <span class="verified-icon" title="Officially Verified Worker">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                                  <polyline points="20 6 9 17 4 12"></polyline>
                                </svg>
                              </span>
                            ` : ''}
                            <span style="font-weight: 700;">${worker.name}</span>
                          </div>
                          <div class="subtext font-mono">${worker.phone}</div>
                        </td>

                        <!-- 2. Trade Domain Badge -->
                        <td>
                          <span class="badge badge-trade">${worker.trade}</span>
                        </td>

                        <!-- 3. Scheduled Time Slots in Front of Each Worker -->
                        <td>
                          <div class="worker-time-slot-list">
                            ${worker.time_slots.map(slot => `
                              <span class="badge badge-slot">${slot}</span>
                            `).join('')}
                          </div>
                        </td>

                        <!-- 4. Performance & Workload -->
                        <td>
                          <div class="performance-metric-box">
                            <span class="performance-metric-rating">Rating: ${worker.rating} ★</span>
                            <span class="performance-metric-engagements">${worker.jobs_per_day} jobs/day • ${worker.completed_jobs} closed</span>
                          </div>
                        </td>

                        <!-- 5. Specialized Skills -->
                        <td>
                          <div class="worker-skills-list">
                            ${worker.skills.map(skill => `
                              <span class="badge badge-skill">${skill}</span>
                            `).join('')}
                          </div>
                        </td>

                        <!-- 6. Availability Status -->
                        <td>
                          <span class="badge badge-availability-${worker.status.toLowerCase().replace(/\s+/g, '')}">
                            ${worker.status}
                          </span>
                        </td>

                        <!-- 7. Admin Action: Remove / Decommission Worker -->
                        <td style="text-align: right; white-space: nowrap;">
                          <div style="display: inline-flex; gap: 0.45rem;">
                            ${worker.is_verified ? `
                              <button
                                class="btn btn-outline btn-sm reset-worker-pwd-btn"
                                data-id="${worker.worker_id}"
                                data-name="${worker.name}"
                              >
                                Reset Password
                              </button>
                            ` : ''}
                            <button
                              class="btn btn-outline btn-sm decommission-worker-btn"
                              data-id="${worker.worker_id}"
                              data-name="${worker.name}"
                              data-owner="${owner.business_name}"
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    const searchInput = container.querySelector('#workers-search-input');
    searchInput.addEventListener('input', (e) => {
      searchTerm = e.target.value.toLowerCase().trim();
      update();
      const re = container.querySelector('#workers-search-input');
      re.focus();
      re.setSelectionRange(re.value.length, re.value.length);
    });

    const ownerSelect = container.querySelector('#workers-owner-filter');
    ownerSelect.addEventListener('change', (e) => {
      ownerFilter = e.target.value;
      update();
    });

    const tradeSelect = container.querySelector('#workers-trade-filter');
    tradeSelect.addEventListener('change', (e) => {
      tradeFilter = e.target.value;
      update();
    });

    const statusSelect = container.querySelector('#workers-status-filter');
    statusSelect.addEventListener('change', (e) => {
      statusFilter = e.target.value;
      update();
    });

    container.querySelectorAll('.decommission-worker-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const workerId = btn.getAttribute('data-id');
        const workerName = btn.getAttribute('data-name');
        const ownerShop = btn.getAttribute('data-owner');
        openDecommissionModal(workerId, workerName, ownerShop, () => update());
      });
    });

    container.querySelectorAll('.reset-worker-pwd-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const workerId = btn.getAttribute('data-id');
        const workerName = btn.getAttribute('data-name');
        if (!window.confirm(`Reset password for worker "${workerName}" (${workerId})?\n\nTheir previous password and active sessions will be invalidated and a new temporary password will be issued.`)) {
          return;
        }
        btn.disabled = true;
        btn.textContent = 'Resetting...';
        const res = await apiResetWorkerPassword(workerId);
        btn.disabled = false;
        btn.textContent = 'Reset Password';
        if (res && res.success && res.data?.temporary_password) {
          showTemporaryCredentialModal('Worker Temporary Password', res.data);
          showToast('Worker temporary password issued.', 'success', 'Password Reset');
        } else {
          showToast(res?.message || 'Unable to reset Worker password.', 'error', 'Reset Failed');
        }
      });
    });
  }

  update();
}

function openDecommissionModal(workerId, workerName, ownerShop, onComplete) {
  let modalEl = document.getElementById('decommission-worker-modal');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'decommission-worker-modal';
    modalEl.className = 'modal-backdrop';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    document.body.appendChild(modalEl);
  }

  modalEl.innerHTML = `
    <div class="modal-dialog">
      <div class="modal-header">
        <div>
          <h3>Worker Decommissioning Protocol</h3>
          <p style="font-size: 0.8rem; color: var(--text-muted); font-family: var(--font-mono);">${workerId} • ${workerName}</p>
        </div>
        <button type="button" class="modal-close-btn" data-modal-close aria-label="Close modal">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>

      <div class="modal-body">
        <p style="font-size: 0.88rem; color: var(--text-secondary); margin-bottom: 1rem;">
          You are about to decommission field worker <strong>${workerName}</strong> from active assignment under <strong>${ownerShop}</strong> upon owner request.
        </p>

        <form id="decommission-form">
          <div class="form-group">
            <label class="form-label" for="decommission-reason-select">Formal Justification Preset <span class="required">*</span></label>
            <select id="decommission-reason-select" class="form-select" required>
              <option value="Enterprise Owner Separation Request">Enterprise Owner Separation Request</option>
              <option value="Voluntary Resignation / Personal Relocation">Voluntary Resignation / Personal Relocation</option>
              <option value="Contract Expiration / Mutual Agreement">Contract Expiration / Mutual Agreement</option>
              <option value="Safety Standard Non-Compliance">Safety Standard Non-Compliance</option>
              <option value="Disciplinary Decommissioning">Disciplinary Decommissioning</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="decommission-remarks">Administrative Remarks & Documentation <span class="required">*</span></label>
            <textarea 
              id="decommission-remarks" 
              class="form-textarea" 
              placeholder="Provide specific notes regarding the decommission request..." 
              required
            ></textarea>
          </div>

          <div style="background-color: var(--soft-maroon-tint); border: 1px solid var(--subtle-maroon-border); border-radius: var(--radius-sm); padding: 0.75rem 1rem; font-size: 0.82rem; color: var(--primary-maroon);">
            This operation will revoke the worker's shift assignments and release 1 workforce slot in ${ownerShop}'s capacity (X/6).
          </div>
        </form>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" id="confirm-decommission-btn" class="btn btn-primary">Confirm Decommission</button>
      </div>
    </div>
  `;

  openModal('decommission-worker-modal');

  const confirmBtn = modalEl.querySelector('#confirm-decommission-btn');
  confirmBtn.onclick = async () => {
    const reasonSelect = modalEl.querySelector('#decommission-reason-select').value;
    const remarks = modalEl.querySelector('#decommission-remarks').value.trim();

    if (!remarks) {
      showToast('Administrative remarks are required for decommissioning.', 'warning', 'Missing Details');
      return;
    }

    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Decommissioning in DB...';

    const fullReason = `${reasonSelect}: ${remarks}`;
    const result = await store.decommissionWorker(workerId, fullReason);
    if (result.success) {
      showToast(result.message, 'success', 'Worker Decommissioned');
      closeModal('decommission-worker-modal');
      if (onComplete) onComplete();
    } else {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Confirm Decommission';
      showToast(result.message, 'error', 'Operation Failed');
    }
  };
}

