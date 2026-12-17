import { ownerStore } from '../store.js';
import { ownerApiGetEligibleWorkers, ownerApiGetWorkers } from '../api.js';
import { showToast } from '../toast.js';
import { openModal } from '../modal.js';

export function renderWorkersView(container) {
  let selectedServiceType = '';
  let selectedTimeSlot = '';
  let isFilterActive = false;
  let rankedWorkers = [];
  let isLoading = false;

  async function update() {
    const state = ownerStore.getState();
    const workers = state.workers || [];

    const serviceTypeOptions = [
      'All Service Types',
      'Electrician',
      'Wiring & Earthing',
      'MCB Diagnostics',
      'Inverter Setup',
      'Plumbing',
      'Pipeline Leakage',
      'Mixer Valve Replacement'
    ];

    const timeSlotOptions = [
      'All Time Slots',
      '09:00 AM – 01:00 PM',
      '02:00 PM – 06:00 PM',
      '09:30 AM – 01:30 PM',
      '10:00 AM – 02:00 PM'
    ];

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Worker Management</h2>
          <p class="view-subtitle">Field staff roster, daily working schedules, availability & workload distribution ranking</p>
        </div>
        <div class="view-header-stats-pill">
          <span class="font-mono" style="font-weight: 700; color: var(--primary-maroon);">${workers.length}</span>
          <span>Registered Workers (${state.owner?.business_name || 'Enterprise'})</span>
        </div>
      </div>

      <!-- STRICT 2-FILTER INTERFACE (Per Section 4.3 Specifications) -->
      <div class="card" style="padding: 1.25rem 1.5rem; margin-bottom: 1.5rem; border-color: var(--subtle-maroon-border);">
        <div style="font-size: 0.82rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--primary-maroon); margin-bottom: 0.75rem;">
          Worker Search & Workload Ranking (2 Criteria Filter)
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr auto; gap: 1rem; align-items: flex-end;">
          
          <!-- Filter 1: Service Type -->
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="filter-service-type" style="font-size: 0.85rem; margin-bottom: 0.35rem;">
              1. Service Type
            </label>
            <select id="filter-service-type" class="form-select">
              ${serviceTypeOptions.map(opt => `
                <option value="${opt === 'All Service Types' ? '' : opt}" ${selectedServiceType === opt ? 'selected' : ''}>
                  ${opt}
                </option>
              `).join('')}
            </select>
          </div>

          <!-- Filter 2: Time Slot -->
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="filter-time-slot" style="font-size: 0.85rem; margin-bottom: 0.35rem;">
              2. Time Slot
            </label>
            <select id="filter-time-slot" class="form-select">
              ${timeSlotOptions.map(opt => `
                <option value="${opt === 'All Time Slots' ? '' : opt}" ${selectedTimeSlot === opt ? 'selected' : ''}>
                  ${opt}
                </option>
              `).join('')}
            </select>
          </div>

          <div style="display: flex; gap: 0.5rem;">
            <button id="apply-filter-btn" class="btn btn-primary" style="padding: 0.6rem 1.25rem;">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
              </svg>
              Filter & Rank
            </button>
            ${isFilterActive ? `
              <button id="reset-filter-btn" class="btn btn-outline" style="padding: 0.6rem 0.9rem;">
                Reset
              </button>
            ` : ''}
          </div>

        </div>
      </div>

      <!-- Dynamic Content: Workload-Ranked Results OR Full Worker Directory -->
      ${isFilterActive ? renderRankedSection(rankedWorkers) : renderFullWorkersList(workers, state)}
    `;

    const retryWorkersBtn = container.querySelector('#retry-load-workers-btn');
    if (retryWorkersBtn) {
      retryWorkersBtn.addEventListener('click', async () => {
        retryWorkersBtn.disabled = true;
        retryWorkersBtn.textContent = 'Retrying...';
        await ownerStore.syncWithDatabase();
        update();
      });
    }

    const onboardShortcutBtn = container.querySelector('#go-worker-onboarding-btn');
    if (onboardShortcutBtn) {
      onboardShortcutBtn.addEventListener('click', () => {
        document.querySelector('.nav-card[data-tab="verification"]')?.click();
      });
    }

    const filterBtn = container.querySelector('#apply-filter-btn');
    const resetBtn = container.querySelector('#reset-filter-btn');
    const serviceSelect = container.querySelector('#filter-service-type');
    const timeSelect = container.querySelector('#filter-time-slot');

    if (filterBtn) {
      filterBtn.addEventListener('click', async () => {
        selectedServiceType = serviceSelect.value;
        selectedTimeSlot = timeSelect.value;

        if (!selectedServiceType && !selectedTimeSlot) {
          showToast('Please select at least one criteria (Service Type or Time Slot).', 'info', 'Filter Selection');
          return;
        }

        filterBtn.disabled = true;
        filterBtn.textContent = 'Calculating Workload...';

        const eligible = await ownerApiGetEligibleWorkers(
          ownerStore.getOwnerId(),
          selectedServiceType,
          selectedTimeSlot
        );

        rankedWorkers = eligible;
        isFilterActive = true;
        update();
        showToast(`Retrieved ${eligible.length} eligible workers ranked by workload.`, 'success', 'Ranking Generated');
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        isFilterActive = false;
        selectedServiceType = '';
        selectedTimeSlot = '';
        rankedWorkers = [];
        update();
      });
    }

    container.querySelectorAll('.view-worker-modal-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const workerId = btn.getAttribute('data-id');
        const worker = workers.find(w => w.worker_id === workerId);
        if (worker) openWorkerDetailModal(worker);
      });
    });

    container.querySelectorAll('.select-worker-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const workerId = btn.getAttribute('data-id');
        const workerName = btn.getAttribute('data-name');
        window.__selectedOwnerWorker = { workerId, workerName };
        showToast(`Selected ${workerName} (${workerId}). Opening Customer Requests to complete assignment.`, 'success', 'Worker Selected');
        document.querySelector('.nav-card[data-tab="requests"]')?.click();
      });
    });
  }

  function renderRankedSection(ranked) {
    if (!ranked || ranked.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-state-title">No Eligible Workers Found</div>
          <p class="empty-state-desc">No workers match the selected Service Type and Time Slot combination.</p>
        </div>
      `;
    }

    return `
      <div style="margin-bottom: 1.5rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.85rem;">
          <h3 style="font-size: 1.1rem; font-weight: 800; color: var(--primary-maroon);">
            Eligible Workers Ranked by Daily Workload (${ranked.length})
          </h3>
          <span class="badge badge-neutral" style="font-size: 0.78rem;">
            Rank 1 = Highest Workload (Distribute to Lower Ranks)
          </span>
        </div>

        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width: 80px;">Workload Rank</th>
                <th>Worker Name & Contact</th>
                <th>Assigned Time Slot</th>
                <th>Workload Score & Breakdown</th>
                <th>Today's Bookings</th>
                <th>Active Jobs</th>
                <th>Recommendation</th>
                <th style="text-align: right;">Action</th>
              </tr>
            </thead>
            <tbody>
              ${ranked.map(w => `
                <tr style="${w.rank === 1 ? 'background: rgba(114, 18, 18, 0.03);' : ''}">
                  <td>
                    <span class="font-mono" style="font-size: 1rem; font-weight: 800; color: ${w.rank === 1 ? 'var(--primary-maroon)' : 'var(--text-primary)'};">
                      #${w.rank}
                    </span>
                  </td>
                  <td>
                    <div style="font-weight: 700; color: var(--primary-maroon);">${w.name}</div>
                    <div class="font-mono text-muted" style="font-size: 0.82rem;">${w.phone}</div>
                  </td>
                  <td>
                    <span class="badge badge-neutral font-mono">${w.assigned_time_slot}</span>
                  </td>
                  <td>
                    <div style="font-weight: 700; color: ${w.workload_score >= 6 ? 'var(--primary-maroon)' : 'var(--text-primary)'};">
                      ${w.workload_score} Work Units
                    </div>
                    <div class="text-muted" style="font-size: 0.8rem;">
                      ${w.workload_score >= 6 ? 'Heavy Occupation' : (w.workload_score >= 3 ? 'Moderate Load' : 'Light Load (Available)')}
                    </div>
                  </td>
                  <td>
                    <span class="font-mono" style="font-weight: 750;">${w.bookings_today} Jobs</span>
                  </td>
                  <td>
                    <span class="font-mono">${w.pending_jobs} Ongoing</span>
                  </td>
                  <td>
                    ${w.is_recommended_for_distribution 
                      ? `<span class="badge badge-approved" style="font-weight: 700;">Optimal (Lowest Load)</span>` 
                      : (w.rank === 1 
                          ? `<span class="badge badge-pending" style="color: var(--primary-maroon);">Heavily Occupied</span>` 
                          : `<span class="badge badge-neutral">Standard</span>`)}
                  </td>
                  <td style="text-align: right;">
                    <button class="btn btn-outline select-worker-btn" data-id="${w.worker_id}" data-name="${w.name}" style="padding: 0.4rem 0.85rem; font-size: 0.82rem;">
                      Select Worker
                    </button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderFullWorkersList(workers, state) {
    if (!state?.isLoaded && (!workers || workers.length === 0)) {
      return `
        <div class="empty-state">
          <div class="empty-state-title">Loading Workers...</div>
          <p class="empty-state-desc">Synchronizing enterprise field staff roster from PostgreSQL.</p>
        </div>
      `;
    }

    if (state?.workersError) {
      return `
        <div class="empty-state" style="border-color: #fecaca; background: #fef2f2;">
          <div class="empty-state-title" style="color: #b91c1c;">Unable to Load Workers</div>
          <p class="empty-state-desc" style="color: #7f1d1d;">${state.workersError}</p>
          <button type="button" id="retry-load-workers-btn" class="btn btn-primary" style="margin-top: 0.75rem;">
            Retry Connection
          </button>
        </div>
      `;
    }

    if (!workers || workers.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-state-title">No Workers Registered Yet</div>
          <p class="empty-state-desc">Submit a Worker Onboarding application with KYC documents for Administrator approval to add technicians to your workforce.</p>
          <button type="button" id="go-worker-onboarding-btn" class="btn btn-primary" style="margin-top: 0.75rem;">
            Open Worker Registration
          </button>
        </div>
      `;
    }

    const verifiedCount = workers.filter(w => w.is_verified).length;
    const availableCount = workers.filter(w => String(w.remaining_availability || '').startsWith('Available')).length;
    const assignedTodayCount = workers.reduce((sum, w) => sum + Number(w.bookings_today || 0), 0);

    return `
      <div style="display: grid; grid-template-columns: repeat(4, minmax(140px, 1fr)); gap: 0.85rem; margin-bottom: 1.25rem;">
        <div class="card" style="padding: 0.9rem 1rem;">
          <div style="font-size: 0.75rem; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">All Registered</div>
          <div class="font-mono" style="font-size: 1.35rem; font-weight: 800; color: var(--primary-maroon);">${workers.length}/6</div>
        </div>
        <div class="card" style="padding: 0.9rem 1rem;">
          <div style="font-size: 0.75rem; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Verified Active</div>
          <div class="font-mono" style="font-size: 1.35rem; font-weight: 800; color: #166534;">${verifiedCount}</div>
        </div>
        <div class="card" style="padding: 0.9rem 1rem;">
          <div style="font-size: 0.75rem; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Available Now</div>
          <div class="font-mono" style="font-size: 1.35rem; font-weight: 800; color: #0369a1;">${availableCount}</div>
        </div>
        <div class="card" style="padding: 0.9rem 1rem;">
          <div style="font-size: 0.75rem; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Assigned Today</div>
          <div class="font-mono" style="font-size: 1.35rem; font-weight: 800; color: #854d0e;">${assignedTodayCount}</div>
        </div>
      </div>

      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>Worker Name</th>
              <th>Residential Address</th>
              <th>Contact Phone</th>
              <th>Status</th>
              <th>Qualified Skills</th>
              <th>Daily Working Time</th>
              <th>Total Hours</th>
              <th>Workload & Availability</th>
              <th style="text-align: right;">Action</th>
            </tr>
          </thead>
          <tbody>
            ${workers.map(w => `
              <tr>
                <td>
                  <div style="font-weight: 700; color: var(--primary-maroon);">${w.name}</div>
                  <div class="font-mono text-muted" style="font-size: 0.78rem;">ID: ${w.worker_id}</div>
                </td>
                <td style="max-width: 180px;">
                  <div style="font-size: 0.85rem; line-height: 1.35; color: var(--text-secondary);">${w.address}</div>
                </td>
                <td>
                  <span class="font-mono" style="font-size: 0.85rem;">${w.phone}</span>
                </td>
                <td>
                  <span class="badge ${w.is_verified ? 'badge-approved' : 'badge-pending'}">
                    ${w.verification_status}
                  </span>
                </td>
                <td>
                  <div style="display: flex; flex-wrap: wrap; gap: 0.35rem; max-width: 220px;">
                    ${(w.skills || []).map(s => `<span class="badge badge-neutral" style="font-size: 0.75rem;">${s}</span>`).join('')}
                  </div>
                </td>
                <td>
                  <span class="font-mono" style="font-size: 0.85rem;">${w.daily_working_time}</span>
                </td>
                <td>
                  <span class="font-mono" style="font-weight: 700;">${w.total_working_hours} Hours</span>
                </td>
                <td>
                  <div style="font-weight: 600; font-size: 0.82rem; color: var(--primary-maroon);">${w.remaining_availability}</div>
                  <div class="font-mono text-muted" style="font-size: 0.78rem;">${w.completed_jobs} done • ${w.bookings_today} today</div>
                </td>
                <td style="text-align: right;">
                  <button class="btn btn-outline view-worker-modal-btn" data-id="${w.worker_id}" style="padding: 0.4rem 0.85rem; font-size: 0.82rem;">
                    View Profile
                  </button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function openWorkerDetailModal(worker) {
    const content = `
      <div style="padding: 0.5rem 0;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1.5rem; border-bottom: 1px solid var(--subtle-maroon-border); padding-bottom: 1rem;">
          <div>
            <h3 style="font-size: 1.3rem; font-weight: 800; color: var(--primary-maroon); margin-bottom: 0.25rem;">
              ${worker.name}
            </h3>
            <span class="badge ${worker.is_verified ? 'badge-approved' : 'badge-pending'}">
              ${worker.verification_status} Field Personnel
            </span>
          </div>
          <div class="font-mono" style="font-size: 0.95rem; font-weight: 700; color: var(--primary-maroon);">
            ${worker.worker_id}
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1.25rem; margin-bottom: 1.5rem;">
          <div>
            <div style="font-size: 0.78rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Phone Number</div>
            <div class="font-mono" style="font-size: 0.95rem; font-weight: 600; margin-top: 0.25rem;">${worker.phone}</div>
          </div>
          <div>
            <div style="font-size: 0.78rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Daily Schedule</div>
            <div class="font-mono" style="font-size: 0.95rem; font-weight: 600; margin-top: 0.25rem;">${worker.daily_working_time} (${worker.total_working_hours}h)</div>
          </div>
          <div style="grid-column: span 2;">
            <div style="font-size: 0.78rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Residential Address</div>
            <div style="font-size: 0.95rem; color: var(--text-secondary); margin-top: 0.25rem;">${worker.address}</div>
          </div>
        </div>

        <div style="margin-bottom: 1.5rem;">
          <div style="font-size: 0.78rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 0.5rem;">Qualified Trade Skills</div>
          <div style="display: flex; flex-wrap: wrap; gap: 0.5rem;">
            ${(worker.skills || []).map(s => `<span class="badge badge-neutral">${s}</span>`).join('')}
          </div>
        </div>

        <div class="card" style="padding: 1rem; background: var(--soft-maroon-tint); border-color: var(--subtle-maroon-border);">
          <div style="font-size: 0.8rem; font-weight: 700; color: var(--primary-maroon); margin-bottom: 0.35rem;">Live Workload Metrics</div>
          <div style="font-size: 0.9rem; color: var(--text-secondary);">
            <strong>${worker.bookings_today}</strong> assignments allocated today • <strong>${worker.pending_jobs}</strong> in-progress • <strong>${worker.completed_jobs}</strong> historical jobs completed.
          </div>
        </div>
      </div>
    `;

    openModal({
      title: `Worker Dossier — ${worker.name}`,
      content: content,
      actions: [
        { label: 'Close', variant: 'secondary', onClick: () => true }
      ]
    });
  }

  update();
}
