import { ownerStore } from '../store.js';
import { ownerApiGetRequests, ownerApiGetEligibleWorkers, ownerApiAssignWorker } from '../api.js';
import { showToast } from '../toast.js';
import { openModal, closeModal } from '../modal.js';

export function renderRequestsView(container) {
  let requests = [];
  let filterStatus = 'all';
  let isLoading = false;

  async function loadData() {
    isLoading = true;
    render();
    try {
      const data = await ownerApiGetRequests(ownerStore.getOwnerId());
      requests = data || [];
      ownerStore.state.requests = requests;
      const counterEl = document.getElementById('nav-counter-requests');
      if (counterEl) {
        const pendingCount = requests.filter(r => r.status.toLowerCase() === 'pending').length;
        counterEl.textContent = pendingCount;
      }
    } catch (e) {
      console.error("Requests fetch error:", e);
    }
    isLoading = false;
    render();
  }

  function render() {
    const filtered = requests.filter(r => {
      if (filterStatus === 'all') return true;
      return r.status.toLowerCase() === filterStatus.toLowerCase();
    });

    const pendingCount = requests.filter(r => r.status.toLowerCase() === 'pending').length;
    const acceptedCount = requests.filter(r => r.status.toLowerCase() === 'accepted' || r.status.toLowerCase() === 'assigned').length;
    const completedCount = requests.filter(r => r.status.toLowerCase() === 'completed').length;

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Customer Service Requests</h2>
          <p class="view-subtitle">Incoming bookings, customer specifications, and worker assignment fulfillment</p>
        </div>
        <div style="display: flex; align-items: center; gap: 0.75rem;">
          <button id="btn-refresh-requests" class="btn btn-outline" style="padding: 0.45rem 0.85rem; font-size: 0.82rem; display: flex; align-items: center; gap: 6px; cursor: pointer;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="23 4 23 10 17 10"></polyline>
              <polyline points="1 20 1 14 7 14"></polyline>
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
            </svg>
            Refresh Requests
          </button>
          <div class="view-header-stats-pill">
            <span class="font-mono" style="font-weight: 750; color: var(--primary-maroon);">${pendingCount}</span>
            <span>Pending Action Needed</span>
          </div>
        </div>
      </div>

      <!-- Segmented Status Switcher Filter -->
      <div class="segmented-control" style="margin-bottom: 1.5rem; max-width: 480px;">
        <button class="segmented-btn ${filterStatus === 'all' ? 'active' : ''}" data-status="all">
          All Requests (${requests.length})
        </button>
        <button class="segmented-btn ${filterStatus === 'Pending' ? 'active' : ''}" data-status="Pending">
          Pending (${pendingCount})
        </button>
        <button class="segmented-btn ${filterStatus === 'Accepted' ? 'active' : ''}" data-status="Accepted">
          Accepted (${acceptedCount})
        </button>
        <button class="segmented-btn ${filterStatus === 'Completed' ? 'active' : ''}" data-status="Completed">
          Completed (${completedCount})
        </button>
      </div>

      <!-- Requests Table / List -->
      ${isLoading ? `
        <div class="empty-state">
          <div class="empty-state-title">Loading Customer Requests...</div>
        </div>
      ` : (filtered.length === 0 ? `
        <div class="empty-state">
          <div class="empty-state-title">No Requests in "${filterStatus}" State</div>
          <p class="empty-state-desc">Customer requests assigned to your catalog services will appear here.</p>
        </div>
      ` : `
        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th>Request ID</th>
                <th>Customer & Location</th>
                <th>Requested Service</th>
                <th>Preferred Schedule</th>
                <th>Tariff</th>
                <th>Status</th>
                <th>Assigned Worker</th>
                <th style="text-align: right;">Action</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(r => `
                <tr style="${r.status === 'Pending' ? 'background: rgba(114, 18, 18, 0.02);' : ''}">
                  <td>
                    <span class="font-mono" style="font-weight: 750; color: var(--primary-maroon);">${r.request_id}</span>
                    <div class="text-muted font-mono" style="font-size: 0.75rem;">${r.created_at}</div>
                  </td>
                  <td>
                    <div style="font-weight: 700; color: var(--text-primary);">${r.customer_name}</div>
                    <div class="font-mono text-muted" style="font-size: 0.8rem;">${r.customer_phone}</div>
                    <div style="font-size: 0.8rem; color: var(--text-secondary); max-width: 200px; text-overflow: ellipsis; white-space: nowrap; overflow: hidden;" title="${r.customer_address}">
                      ${r.customer_address}
                    </div>
                  </td>
                  <td>
                    <div style="font-weight: 700; color: var(--primary-maroon);">${r.service_name}</div>
                    <div class="text-muted" style="font-size: 0.78rem;">${r.description || 'Standard catalog package'}</div>
                  </td>
                  <td>
                    <div style="font-size: 0.85rem; font-weight: 600;">${r.preferred_date}</div>
                    <span class="badge badge-neutral font-mono" style="font-size: 0.78rem;">${r.preferred_time_slot}</span>
                  </td>
                  <td>
                    <span class="font-mono" style="font-weight: 750; color: var(--primary-maroon);">₹${r.price}</span>
                  </td>
                  <td>
                    ${renderRequestStatusBadge(r.status)}
                  </td>
                  <td>
                    ${r.assigned_worker ? `
                      <div style="font-weight: 700; color: var(--primary-maroon);">${r.assigned_worker.name}</div>
                      <div class="font-mono text-muted" style="font-size: 0.78rem;">${r.assigned_worker.worker_id}</div>
                    ` : `
                      <span class="badge badge-pending" style="color: var(--primary-maroon); border-color: var(--primary-maroon);">Unassigned</span>
                    `}
                  </td>
                  <td style="text-align: right;">
                    <div style="display: flex; gap: 0.4rem; justify-content: flex-end;">
                      <button class="btn btn-outline view-request-btn" data-id="${r.booking_id}" style="padding: 0.4rem 0.75rem; font-size: 0.8rem;">
                        Details
                      </button>
                      ${r.status === 'Pending' ? `
                        <button class="btn btn-primary assign-worker-modal-btn" data-id="${r.booking_id}" style="padding: 0.4rem 0.85rem; font-size: 0.8rem;">
                          Assign Worker
                        </button>
                      ` : ''}
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `)}
    `;

    const refreshBtn = container.querySelector('#btn-refresh-requests');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', async () => {
        refreshBtn.disabled = true;
        refreshBtn.innerHTML = 'Refreshing...';
        await loadData();
        showToast('Customer requests refreshed from database.', 'info', 'Requests Updated');
      });
    }

    container.querySelectorAll('.segmented-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        filterStatus = btn.getAttribute('data-status');
        render();
      });
    });

    container.querySelectorAll('.view-request-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const req = requests.find(r => r.booking_id === id);
        if (req) openRequestDetailModal(req);
      });
    });

    container.querySelectorAll('.assign-worker-modal-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const req = requests.find(r => r.booking_id === id);
        if (req) openAssignmentWorkflowModal(req);
      });
    });
  }

  function renderRequestStatusBadge(status) {
    switch (status) {
      case 'Accepted':
      case 'Assigned':
        return `<span class="badge badge-approved" style="font-weight: 700;">Accepted</span>`;
      case 'In Progress':
        return `<span class="badge badge-pending" style="color: var(--primary-maroon); border-color: var(--primary-maroon);">In Progress</span>`;
      case 'Completed':
        return `<span class="badge badge-neutral" style="font-weight: 700;">Completed</span>`;
      case 'Pending':
        return `<span class="badge badge-pending" style="font-weight: 700;">Pending</span>`;
      case 'Rejected':
      case 'Cancelled':
        return `<span class="badge badge-rejected" style="font-weight: 700;">${status}</span>`;
      default:
        return `<span class="badge badge-neutral">${status}</span>`;
    }
  }

  async function openAssignmentWorkflowModal(request) {
    const modalId = 'assign-worker-modal';

    openModal({
      id: modalId,
      title: `Assign Worker to Request ${request.request_id}`,
      content: `
        <div style="padding: 1.5rem 0; text-align: center;">
          <div style="font-weight: 700; color: var(--primary-maroon); margin-bottom: 0.5rem;">
            Analyzing Service Requirements & Checking Fleet Availability...
          </div>
          <p class="text-muted" style="font-size: 0.88rem;">
            Evaluating qualified personnel for <strong>${request.service_name}</strong> during slot <strong>${request.preferred_time_slot}</strong>
          </p>
        </div>
      `,
      actions: []
    });

    const eligibleWorkers = await ownerApiGetEligibleWorkers(
      ownerStore.getOwnerId(),
      request.service_name,
      request.preferred_time_slot,
      request.booking_id
    );

    const content = `
      <div style="padding: 0.5rem 0;">
        
        <!-- Step 2: Request Specifications Summary Box -->
        <div class="card" style="padding: 1rem 1.25rem; background: var(--soft-maroon-tint); border: 1.5px solid var(--subtle-maroon-border); margin-bottom: 1.25rem;">
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.75rem;">
            <div>
              <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Customer</div>
              <div style="font-weight: 700; color: var(--text-primary); font-size: 0.9rem;">${request.customer_name}</div>
            </div>
            <div>
              <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Service Type</div>
              <div style="font-weight: 700; color: var(--primary-maroon); font-size: 0.9rem;">${request.service_name}</div>
            </div>
            <div>
              <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Requested Slot</div>
              <div class="font-mono" style="font-weight: 700; font-size: 0.85rem;">${request.preferred_time_slot}</div>
            </div>
            <div>
              <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Guaranteed Tariff</div>
              <div class="font-mono" style="font-weight: 750; color: var(--primary-maroon); font-size: 0.9rem;">₹${request.price}</div>
            </div>
          </div>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.85rem;">
          <div style="font-size: 0.95rem; font-weight: 800; color: var(--primary-maroon);">
            Eligible Workers Ranked by Workload (${eligibleWorkers.length})
          </div>
          <span class="badge badge-neutral" style="font-size: 0.75rem;">
            Rank 1 = Highest Workload
          </span>
        </div>

        ${eligibleWorkers.length === 0 ? `
          <div class="empty-state" style="padding: 1.5rem;">
            <div class="empty-state-title">No Eligible Workers Available</div>
            <p class="empty-state-desc">All workers with required skills are either fully booked or off duty for this slot.</p>
          </div>
        ` : `
          <div class="table-container" style="max-height: 280px; overflow-y: auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 60px;">Rank</th>
                  <th>Worker Name</th>
                  <th>Today's Load</th>
                  <th>Recommendation</th>
                  <th style="text-align: right;">Selection</th>
                </tr>
              </thead>
              <tbody>
                ${eligibleWorkers.map(w => {
                  const isConflicted = w.has_conflict;
                  return `
                  <tr style="${isConflicted ? 'background: rgba(220, 53, 69, 0.04);' : ''}">
                    <td>
                      <span class="font-mono" style="font-weight: 800; color: ${w.rank === 1 ? 'var(--primary-maroon)' : 'var(--text-primary)'};">
                        #${w.rank}
                      </span>
                    </td>
                    <td>
                      <div style="font-weight: 700; color: var(--primary-maroon);">${w.name}</div>
                      <div class="font-mono text-muted" style="font-size: 0.78rem;">${w.assigned_time_slot}</div>
                    </td>
                    <td>
                      <div class="font-mono" style="font-size: 0.82rem; font-weight: 600;">
                        ${w.bookings_today} Jobs Today
                      </div>
                      <div class="text-muted" style="font-size: 0.75rem;">${w.pending_jobs} active</div>
                    </td>
                    <td>
                      ${isConflicted ? `
                        <span class="badge" style="background: rgba(220, 53, 69, 0.12); color: #dc3545; font-size: 0.75rem; font-weight: 700; border: 1px solid rgba(220, 53, 69, 0.3);">
                          ⚠️ Slot Conflict
                        </span>
                        <div style="font-size: 0.72rem; color: #dc3545; margin-top: 0.2rem; font-weight: 500;">
                          ${w.conflict_details || 'Already booked'}
                        </div>
                      ` : (w.is_recommended_for_distribution ? `
                        <span class="badge badge-approved" style="font-size: 0.75rem; font-weight: 700;">Recommended (Low Load)</span>
                      ` : (w.rank === 1 ? `
                        <span class="badge badge-pending" style="font-size: 0.75rem; color: var(--primary-maroon);">Heavy Load</span>
                      ` : `
                        <span class="badge badge-neutral" style="font-size: 0.75rem;">Available</span>
                      `))}
                    </td>
                    <td style="text-align: right; min-width: 140px;">
                      <button 
                        class="btn ${isConflicted ? 'btn-secondary' : 'btn-primary'} execute-assignment-btn" 
                        data-worker-id="${w.worker_id}" 
                        data-worker-name="${w.name}"
                        style="padding: 0.35rem 0.8rem; font-size: 0.8rem; white-space: nowrap; ${isConflicted ? 'background: #fff; color: #dc3545; border: 1.5px solid #dc3545; font-weight: 700;' : ''}"
                        title="${isConflicted ? 'Click to view slot conflict details for this worker' : 'Assign worker to this booking'}"
                      >
                        ${isConflicted ? '⚠️ Assign Worker' : 'Assign & Accept'}
                      </button>
                    </td>
                  </tr>
                `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}

        <div style="margin-top: 1rem; font-size: 0.8rem; color: var(--text-muted); line-height: 1.4;">
          * Selecting a worker will persist the assignment in the database, automatically transition request status from <strong>Pending</strong> to <strong>Accepted</strong>, and update fleet workload.
        </div>
      </div>
    `;

    openModal({
      id: modalId,
      title: `Assign Worker to Request ${request.request_id}`,
      content: content,
      actions: [
        { label: 'Cancel', variant: 'secondary', onClick: () => true }
      ]
    });

    const modalEl = document.getElementById(modalId);
    if (modalEl) {
      modalEl.querySelectorAll('.execute-assignment-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const workerId = btn.getAttribute('data-worker-id');
          const worker = eligibleWorkers.find(ew => ew.worker_id === workerId);
          const workerName = worker?.name || btn.getAttribute('data-worker-name') || 'Worker';

          if (worker?.has_conflict) {
            showToast(
              `Slot Conflict: Worker ${workerName} is already assigned to another booking (${worker.conflict_details || request.preferred_time_slot}). A worker cannot be assigned to overlapping bookings at the same time. Please choose another available worker.`,
              'warning',
              '⚠️ Worker Slot Conflict'
            );
            return;
          }

          btn.disabled = true;
          btn.textContent = 'Assigning...';

          try {
            const assignRes = await ownerApiAssignWorker(
              request.booking_id,
              workerId,
              ownerStore.getOwnerId()
            );

            if (assignRes && assignRes.success) {
              closeModal(modalId);
              showToast(
                `Worker ${workerName} assigned to Request ${request.request_id}. Status automatically updated to Accepted.`,
                'success',
                'Request Accepted & Assigned'
              );
              await ownerStore.syncWithDatabase();
              loadData();
            } else {
              btn.disabled = false;
              btn.textContent = 'Assign & Accept';
              showToast(assignRes?.message || 'Assignment failed.', 'warning', '⚠️ Assignment Conflict');
            }
          } catch (e) {
            btn.disabled = false;
            btn.textContent = 'Assign & Accept';
            showToast('Assignment error: ' + e.message, 'error', 'Error');
          }
        });
      });
    }
  }

  function openRequestDetailModal(req) {
    const content = `
      <div style="padding: 0.5rem 0;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1.25rem; border-bottom: 1px solid var(--subtle-maroon-border); padding-bottom: 1rem;">
          <div>
            <h3 style="font-size: 1.25rem; font-weight: 800; color: var(--primary-maroon); margin-bottom: 0.25rem;">
              ${req.service_name}
            </h3>
            <span class="font-mono text-muted" style="font-size: 0.85rem;">Booking Reference: ${req.request_id}</span>
          </div>
          <div>${renderRequestStatusBadge(req.status)}</div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-bottom: 1.25rem;">
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Customer Name</div>
            <div style="font-weight: 700; color: var(--text-primary); margin-top: 0.2rem;">${req.customer_name}</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Customer Contact</div>
            <div class="font-mono" style="font-weight: 600; margin-top: 0.2rem;">${req.customer_phone}</div>
          </div>
          <div style="grid-column: span 2;">
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Service Location / Address</div>
            <div style="color: var(--text-secondary); margin-top: 0.2rem;">${req.customer_address}</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Preferred Date</div>
            <div class="font-mono" style="font-weight: 600; margin-top: 0.2rem;">${req.preferred_date}</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Scheduled Time Slot</div>
            <div class="font-mono" style="font-weight: 600; margin-top: 0.2rem;">${req.preferred_time_slot}</div>
          </div>
        </div>

        <div class="card" style="padding: 1rem; background: var(--soft-maroon-tint); border: 1.5px solid var(--subtle-maroon-border); margin-bottom: 1.25rem;">
          <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--primary-maroon); font-weight: 700; margin-bottom: 0.35rem;">Assigned Field Personnel</div>
          ${req.assigned_worker ? `
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div>
                <div style="font-weight: 750; color: var(--text-primary);">${req.assigned_worker.name}</div>
                <div class="font-mono text-muted" style="font-size: 0.8rem;">ID: ${req.assigned_worker.worker_id} • ${req.assigned_worker.phone || 'Phone verified'}</div>
              </div>
              <span class="badge badge-approved">Assignment Confirmed</span>
            </div>
          ` : `
            <div style="color: var(--text-secondary); font-size: 0.88rem;">
              No worker currently assigned. Click "Assign Worker" to select from ranked eligible staff.
            </div>
          `}
        </div>

        <div>
          <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 0.25rem;">Fixed Price Tariff</div>
          <div class="font-mono" style="font-size: 1.2rem; font-weight: 800; color: var(--primary-maroon);">₹${req.price} Fixed Tariff</div>
        </div>
      </div>
    `;

    const actions = [{ label: 'Close', variant: 'secondary', onClick: () => true }];
    if (req.status === 'Pending') {
      actions.unshift({
        label: 'Assign Worker',
        variant: 'primary',
        onClick: () => {
          openAssignmentWorkflowModal(req);
          return false;
        }
      });
    }

    openModal({
      title: `Customer Request Details — ${req.request_id}`,
      content: content,
      actions: actions
    });
  }

  loadData();
}
