import { store } from '../store.js';
import { openModal } from '../modal.js';
import { apiResetOwnerPassword } from '../api.js';
import { showToast } from '../toast.js';
import { showTemporaryCredentialModal } from './operationsViews.js';

export function renderOwnersView(container) {
  let searchTerm = '';
  let statusFilter = 'all';

  function update() {
    const state = store.getState();
    const owners = state.service_owners;
    const totalOwners = owners.length;
    const verifiedOwners = owners.filter(o => o.is_verified).length;

    const filtered = owners.filter(o => {
      const matchSearch = !searchTerm || (
        o.business_name.toLowerCase().includes(searchTerm) ||
        o.proprietor_name.toLowerCase().includes(searchTerm) ||
        o.operating_area.toLowerCase().includes(searchTerm) ||
        o.trade_domains.some(d => d.toLowerCase().includes(searchTerm)) ||
        o.owner_id.toLowerCase().includes(searchTerm)
      );

      let matchStatus = true;
      if (statusFilter === 'verified') matchStatus = o.is_verified === true;
      if (statusFilter === 'pending') matchStatus = o.is_verified === false;

      return matchSearch && matchStatus;
    });

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Service Owners</h2>
          <p class="view-subtitle">Registered service enterprises and workforce capacity management</p>
        </div>
        <div class="view-header-stats-pill">
          <svg class="verified-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
          <span>${verifiedOwners} of ${totalOwners} Verified Providers</span>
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
              id="owners-search-input" 
              class="form-input" 
              placeholder="Search by business, proprietor, trade, or territory..."
              value="${searchTerm}"
            />
          </div>
        </div>

        <div class="controls-right">
          <select id="owners-status-filter" class="form-select filter-select">
            <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>All Verification Statuses</option>
            <option value="verified" ${statusFilter === 'verified' ? 'selected' : ''}>Verified Owners Only</option>
            <option value="pending" ${statusFilter === 'pending' ? 'selected' : ''}>Pending / Unverified Only</option>
          </select>
        </div>
      </div>

      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Owner ID</th>
              <th>Service Owner Name</th>
              <th>Business Entity / Shop</th>
              <th>Trade Domains</th>
              <th>Contact Details</th>
              <th>Operating Area</th>
              <th>Workforce Capacity</th>
              <th>Status</th>
              <th style="text-align: right;">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.length === 0 ? `
              <tr>
                <td colspan="9" class="table-empty-state">
                  No service owners match the specified search or filter criteria.
                </td>
              </tr>
            ` : filtered.map(owner => {
              const capacity = store.getOwnerCapacity(owner.owner_id);
              const isFull = capacity.isFull;

              return `
                <tr>
                  <td class="font-mono" style="font-weight: 700; color: var(--text-muted);">${owner.owner_id}</td>
                  <td class="primary-cell">
                    <div style="display: flex; align-items: center; gap: 0.4rem;">
                      ${owner.is_verified ? `
                        <span class="verified-icon" title="Officially Verified Enterprise">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="20 6 9 17 4 12"></polyline>
                          </svg>
                        </span>
                      ` : ''}
                      <span>${owner.proprietor_name}</span>
                    </div>
                  </td>
                  <td>
                    <div class="owner-entity-cell">
                      <span class="owner-entity-name">${owner.business_name}</span>
                      <span class="owner-proprietor">Rating: ${owner.rating} ★</span>
                    </div>
                  </td>
                  <td>
                    <div style="display: flex; gap: 0.3rem; flex-wrap: wrap;">
                      ${owner.trade_domains.map(t => `<span class="badge badge-trade">${t}</span>`).join('')}
                    </div>
                  </td>
                  <td>
                    <div class="owner-contact-cell">
                      <span class="owner-phone">${owner.phone}</span>
                      <span class="owner-email">${owner.email}</span>
                    </div>
                  </td>
                  <td style="font-size: 0.84rem; color: var(--text-secondary); max-width: 200px;">
                    ${owner.operating_area}
                  </td>
                  <td>
                    <span class="badge badge-capacity ${isFull ? 'full' : ''}" title="Maximum capacity limit: 6 workers">
                      ${capacity.current}/6 Workers
                    </span>
                  </td>
                  <td>
                    ${owner.is_verified ? `
                      <span class="badge badge-status-verified">Verified</span>
                    ` : `
                      <span class="badge badge-status-pending">Unverified</span>
                    `}
                  </td>
                  <td style="text-align: right; white-space: nowrap;">
                    <div style="display: inline-flex; gap: 0.45rem; justify-content: flex-end;">
                      ${owner.is_verified ? `
                        <button class="btn btn-outline btn-sm reset-owner-pwd-btn" data-id="${owner.owner_id}" data-name="${owner.business_name}">
                          Reset Password
                        </button>
                      ` : ''}
                      <button class="btn btn-outline btn-sm view-owner-btn" data-id="${owner.owner_id}">
                        View Details
                      </button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    const searchInput = container.querySelector('#owners-search-input');
    searchInput.addEventListener('input', (e) => {
      searchTerm = e.target.value.toLowerCase().trim();
      update();
      const reSearch = container.querySelector('#owners-search-input');
      reSearch.focus();
      reSearch.setSelectionRange(reSearch.value.length, reSearch.value.length);
    });

    const statusSelect = container.querySelector('#owners-status-filter');
    statusSelect.addEventListener('change', (e) => {
      statusFilter = e.target.value;
      update();
    });

    container.querySelectorAll('.view-owner-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const ownerId = btn.getAttribute('data-id');
        showOwnerDetailsModal(ownerId);
      });
    });

    container.querySelectorAll('.reset-owner-pwd-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const ownerId = btn.getAttribute('data-id');
        const ownerName = btn.getAttribute('data-name');
        if (!window.confirm(`Reset password for verified Service Owner "${ownerName}" (${ownerId})?\n\nThis will invalidate their existing password and active sessions and generate a one-time temporary password.`)) {
          return;
        }
        btn.disabled = true;
        btn.textContent = 'Resetting...';
        const res = await apiResetOwnerPassword(ownerId);
        btn.disabled = false;
        btn.textContent = 'Reset Password';
        if (res && res.success && res.data?.temporary_password) {
          showTemporaryCredentialModal('Service Owner Temporary Password', res.data);
          showToast('Temporary password issued.', 'success', 'Password Reset');
        } else {
          showToast(res?.message || 'Unable to reset Service Owner password.', 'error', 'Reset Failed');
        }
      });
    });
  }

  update();
}

function showOwnerDetailsModal(ownerId) {
  const state = store.getState();
  const owner = state.service_owners.find(o => o.owner_id === ownerId);
  if (!owner) return;

  const workers = store.getWorkersByOwner(ownerId);
  const services = store.getServicesByOwner(ownerId);
  const capacity = store.getOwnerCapacity(ownerId);

  let modalEl = document.getElementById('owner-detail-modal');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'owner-detail-modal';
    modalEl.className = 'modal-backdrop';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    document.body.appendChild(modalEl);
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-lg">
      <div class="modal-header">
        <div>
          <h3>Enterprise Inspection Dossier</h3>
          <p style="font-size: 0.8rem; color: var(--text-muted); font-family: var(--font-mono);">${owner.owner_id} • ${owner.business_name}</p>
        </div>
        <button type="button" class="modal-close-btn" data-modal-close aria-label="Close modal">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>

      <div class="modal-body">
        <div class="inspection-stats-row">
          <div class="inspection-stat-card">
            <div class="inspection-stat-val">${capacity.current}/6</div>
            <div class="inspection-stat-lbl">Workforce Allocation</div>
          </div>
          <div class="inspection-stat-card">
            <div class="inspection-stat-val">${services.length}</div>
            <div class="inspection-stat-lbl">Authorized Fixed Services</div>
          </div>
          <div class="inspection-stat-card">
            <div class="inspection-stat-val">${owner.rating} ★</div>
            <div class="inspection-stat-lbl">Enterprise Rating</div>
          </div>
        </div>

        <div style="background-color: var(--soft-maroon-subtle); border: 1.5px solid var(--subtle-maroon-border); border-radius: var(--radius-md); padding: 1.15rem; margin-bottom: 1.25rem;">
          <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 0.85rem; font-size: 0.88rem;">
            <div>
              <span class="dossier-label">Proprietor Name:</span>
              <div style="font-weight: 700; color: var(--text-primary);">${owner.proprietor_name}</div>
            </div>
            <div>
              <span class="dossier-label">Operating Boundary:</span>
              <div style="color: var(--text-secondary);">${owner.operating_area}</div>
            </div>
            <div>
              <span class="dossier-label">Official Phone:</span>
              <div class="font-mono" style="color: var(--text-primary); font-weight: 600;">${owner.phone}</div>
            </div>
            <div>
              <span class="dossier-label">Official Email:</span>
              <div style="color: var(--text-secondary);">${owner.email}</div>
            </div>
            <div>
              <span class="dossier-label">Authorized Trade Domains:</span>
              <div style="display: flex; gap: 0.35rem; margin-top: 0.2rem;">
                ${owner.trade_domains.map(t => `<span class="badge badge-trade">${t}</span>`).join('')}
              </div>
            </div>
            <div>
              <span class="dossier-label">Enrollment Date & Status:</span>
              <div style="display: flex; align-items: center; gap: 0.5rem; margin-top: 0.2rem;">
                <span class="font-mono" style="font-size: 0.82rem;">${owner.joined_date || 'Enrolled'}</span>
                ${owner.is_verified 
                  ? `<span class="badge badge-status-verified">Verified Enterprise</span>` 
                  : `<span class="badge badge-status-pending">Pending Verification</span>`}
              </div>
            </div>
          </div>
        </div>

        <!-- Onboarded Field Workers List -->
        <div class="inspection-section-title">
          <span>Onboarded Field Workforce (${workers.length} of 6 Permitted)</span>
          <span class="badge badge-capacity">${capacity.current}/6</span>
        </div>

        <div class="table-responsive" style="margin-bottom: 1.25rem;">
          <table class="data-table" style="font-size: 0.82rem;">
            <thead>
              <tr>
                <th>Worker ID</th>
                <th>Worker Name</th>
                <th>Trade</th>
                <th>Scheduled Time Slots</th>
                <th>Performance</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${workers.length === 0 ? `
                <tr><td colspan="6" class="table-empty-state">No field workers currently onboarded under this enterprise.</td></tr>
              ` : workers.map(w => `
                <tr>
                  <td class="font-mono">${w.worker_id}</td>
                  <td style="font-weight: 600;">${w.name}</td>
                  <td><span class="badge badge-trade">${w.trade}</span></td>
                  <td>
                    ${w.time_slots.map(s => `<span class="badge badge-slot" style="margin-bottom: 2px;">${s}</span>`).join(' ')}
                  </td>
                  <td>${w.rating} ★ (${w.jobs_per_day} jobs/day)</td>
                  <td>
                    <span class="badge badge-availability-${w.status.toLowerCase().replace(/\s+/g, '')}">${w.status}</span>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <!-- Authorized Fixed Services List -->
        <div class="inspection-section-title">
          <span>Authorized Fixed-Price Services (${services.length})</span>
        </div>

        <div class="table-responsive">
          <table class="data-table" style="font-size: 0.82rem;">
            <thead>
              <tr>
                <th>Service ID</th>
                <th>Service Scope</th>
                <th>Domain</th>
                <th>Fixed Tariff</th>
                <th>Duration</th>
              </tr>
            </thead>
            <tbody>
              ${services.length === 0 ? `
                <tr><td colspan="5" class="table-empty-state">No services registered for this enterprise yet.</td></tr>
              ` : services.map(s => `
                <tr>
                  <td class="font-mono">${s.service_id}</td>
                  <td style="font-weight: 600;">${s.service_name}</td>
                  <td><span class="badge badge-trade">${s.category}</span></td>
                  <td class="font-mono" style="font-weight: 700; color: var(--primary-maroon);">₹${s.price}</td>
                  <td class="font-mono">${s.duration_min} mins</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-modal-close>Close Dossier</button>
      </div>
    </div>
  `;

  openModal('owner-detail-modal');
}

