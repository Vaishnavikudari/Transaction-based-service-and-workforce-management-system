import { ownerStore } from '../store.js';
import {
  ownerApiGetRequests,
  ownerApiGetEligibleWorkers,
  ownerApiGetRequestCandidates,
  ownerApiAssignWorker,
  ownerApiGetBookingLocation,
  ownerApiGetToken
} from '../api.js';
import { showToast } from '../toast.js';
import { openModal, closeModal } from '../modal.js';

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    };
    return entities[char];
  });
}

export function renderRequestsView(container) {
  let requests = [];
  let filterStatus = 'all';
  let isLoading = false;
  let selectedTrackBookingId = '';
  let trackSocket = null;
  let trackMap = null;
  let trackMarker = null;

  function cleanupTracking() {
    if (trackSocket) {
      if (selectedTrackBookingId) {
        trackSocket.emit('tracking:leave', { booking_id: selectedTrackBookingId });
      }
      trackSocket.disconnect();
      trackSocket = null;
    }
    if (trackMap) {
      try { trackMap.remove(); } catch {}
      trackMap = null;
    }
    trackMarker = null;
  }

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
      const st = r.status.toLowerCase();
      if (filterStatus === 'Accepted') return st === 'accepted' || st === 'assigned';
      return st === filterStatus.toLowerCase();
    });

    const pendingCount = requests.filter(r => r.status.toLowerCase() === 'pending').length;
    const acceptedCount = requests.filter(r => r.status.toLowerCase() === 'accepted' || r.status.toLowerCase() === 'assigned').length;
    const completedCount = requests.filter(r => r.status.toLowerCase() === 'completed').length;

    const activeTrackable = requests.filter(
      r => r.assigned_worker && !['completed', 'cancelled', 'rejected'].includes((r.status || '').toLowerCase())
    );
    if (selectedTrackBookingId && !activeTrackable.some(r => r.booking_id === selectedTrackBookingId)) {
      selectedTrackBookingId = '';
    }
    if (!selectedTrackBookingId && activeTrackable.length > 0) {
      selectedTrackBookingId = activeTrackable[0].booking_id;
    }

    cleanupTracking();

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
                    ${r.review ? `
                      <div style="margin-top: 4px; font-size: 0.76rem; color: #854d0e; font-weight: 700;">★ ${r.review.rating.toFixed(1)}/5</div>
                    ` : ''}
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
                      ${r.assigned_worker && !['completed', 'cancelled', 'rejected'].includes((r.status || '').toLowerCase()) ? `
                        <button class="btn btn-outline track-worker-btn" data-id="${r.booking_id}" style="padding: 0.4rem 0.75rem; font-size: 0.8rem; border-color: #0f766e; color: #0f766e;">
                          Track Worker
                        </button>
                      ` : ''}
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

      <!-- Live Worker GPS Tracking Section -->
      <div id="owner-live-tracking-section" class="card" style="margin-top: 1.75rem; padding: 1.35rem; border: 1.5px solid var(--subtle-maroon-border);">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem;">
          <div>
            <h3 style="margin: 0 0 0.25rem 0; font-size: 1.1rem; font-weight: 800; color: var(--primary-maroon);">
              Live Worker GPS Tracking
            </h3>
            <p class="text-muted" style="margin: 0; font-size: 0.85rem;">
              Real-time location of workers assigned to your active bookings
            </p>
          </div>
          <span id="owner-track-badge" class="badge badge-neutral" style="font-weight: 700;">
            ${activeTrackable.length > 0 ? 'Connecting...' : 'No Active Dispatch'}
          </span>
        </div>

        ${activeTrackable.length === 0 ? `
          <div class="empty-state" style="padding: 1.25rem;">
            <div class="empty-state-title" style="font-size: 0.98rem;">No Active Assigned Workers to Track</div>
            <p class="empty-state-desc" style="margin: 0;">Assign a worker to an active booking to monitor live GPS progress here.</p>
          </div>
        ` : `
          <div class="form-group" style="margin-bottom: 0.9rem;">
            <label class="form-label" for="owner-track-booking-select" style="font-size: 0.84rem;">Select Active Assignment</label>
            <select id="owner-track-booking-select" class="form-select">
              ${activeTrackable.map(r => `
                <option value="${r.booking_id}" ${r.booking_id === selectedTrackBookingId ? 'selected' : ''}>
                  ${r.booking_id} — ${r.assigned_worker.name} (${r.service_name} • ${r.customer_name})
                </option>
              `).join('')}
            </select>
          </div>

          <div id="owner-track-status-msg" style="font-size: 0.84rem; padding: 8px 12px; border-radius: 6px; margin-bottom: 10px; background: #f1f5f9; color: #334155;">
            Fetching latest saved worker location...
          </div>

          <div id="owner-live-map" style="width: 100%; height: 290px; border-radius: 10px; border: 1px solid #cbd5e1; background: #f8fafc; margin-bottom: 10px; overflow: hidden;"></div>

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; font-size: 0.82rem; background: #f8fafc; padding: 10px 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
            <div>
              <span style="color: #64748b; display: block;">Assigned Worker</span>
              <strong id="owner-track-worker-name" style="color: #0f172a;">--</strong>
            </div>
            <div>
              <span style="color: #64748b; display: block;">Coordinates</span>
              <strong id="owner-track-coords" class="font-mono" style="color: #0f172a;">--</strong>
            </div>
            <div>
              <span style="color: #64748b; display: block;">Last Updated</span>
              <strong id="owner-track-updated" style="color: #0f172a;">--</strong>
            </div>
          </div>
        `}
      </div>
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

    // Track Worker Button & Selector
    container.querySelectorAll('.track-worker-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        if (!id) return;
        selectedTrackBookingId = id;
        const selectEl = container.querySelector('#owner-track-booking-select');
        if (selectEl) selectEl.value = id;
        initOwnerTracking(id);
        const sectionEl = container.querySelector('#owner-live-tracking-section');
        if (sectionEl) sectionEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });

    const trackSelect = container.querySelector('#owner-track-booking-select');
    if (trackSelect) {
      trackSelect.addEventListener('change', (e) => {
        selectedTrackBookingId = e.target.value;
        initOwnerTracking(selectedTrackBookingId);
      });
    }

    if (selectedTrackBookingId) {
      initOwnerTracking(selectedTrackBookingId);
    }
  }

  async function initOwnerTracking(bookingId) {
    cleanupTracking();
    selectedTrackBookingId = bookingId;
    if (!bookingId) return;

    const req = requests.find(r => r.booking_id === bookingId);
    const badgeEl = container.querySelector('#owner-track-badge');
    const msgEl = container.querySelector('#owner-track-status-msg');
    const workerEl = container.querySelector('#owner-track-worker-name');
    const coordsEl = container.querySelector('#owner-track-coords');
    const updatedEl = container.querySelector('#owner-track-updated');
    const mapEl = container.querySelector('#owner-live-map');

    if (workerEl) workerEl.textContent = req?.assigned_worker?.name || '--';

    function updateOwnerMap(lat, lng, label) {
      if (!mapEl) return;
      if (coordsEl) coordsEl.textContent = `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`;

      if (typeof L === 'undefined') {
        mapEl.innerHTML = `
          <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;padding:16px;text-align:center;">
            <strong style="color:var(--primary-maroon);">Worker Position</strong>
            <span class="font-mono" style="margin-top:6px;">${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}</span>
          </div>
        `;
        return;
      }

      if (!trackMap) {
        mapEl.innerHTML = '';
        trackMap = L.map(mapEl).setView([lat, lng], 15);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors'
        }).addTo(trackMap);
        trackMarker = L.marker([lat, lng]).addTo(trackMap);
        if (label) trackMarker.bindPopup(label).openPopup();
        setTimeout(() => { try { trackMap?.invalidateSize(); } catch {} }, 100);
      } else {
        trackMarker.setLatLng([lat, lng]);
        if (label) trackMarker.setPopupContent(label);
        trackMap.panTo([lat, lng]);
      }
    }

    function applyOwnerLocation(data) {
      if (selectedTrackBookingId !== bookingId) return;
      if (workerEl && data.worker_name) workerEl.textContent = data.worker_name;

      if (data.work_status === 'Completed' || data.work_status === 'Cancelled') {
        if (badgeEl) {
          badgeEl.textContent = data.work_status;
          badgeEl.className = 'badge badge-neutral';
        }
        if (msgEl) {
          msgEl.textContent = data.message || `Service ${data.work_status.toLowerCase()}. Live tracking has ended.`;
          msgEl.style.background = '#fef2f2';
          msgEl.style.color = '#991b1b';
        }
        if (coordsEl) coordsEl.textContent = 'Tracking Stopped';
        cleanupTracking();
        return;
      }

      if (data.updated_at && updatedEl) {
        updatedEl.textContent = new Date(data.updated_at).toLocaleTimeString();
      }

      if (!data.is_tracking_active || data.latitude === null || data.longitude === null || data.latitude === undefined) {
        if (badgeEl) {
          badgeEl.textContent = 'Location Unavailable';
          badgeEl.className = 'badge badge-pending';
        }
        if (msgEl) {
          msgEl.textContent = 'Worker location is currently unavailable. Waiting for worker GPS signal.';
          msgEl.style.background = '#fffbeb';
          msgEl.style.color = '#92400e';
        }
        return;
      }

      const isStale = Boolean(
        data.is_stale || (data.updated_at && (Date.now() - new Date(data.updated_at).getTime() > 120000))
      );

      if (isStale) {
        if (badgeEl) {
          badgeEl.textContent = 'Stale Signal';
          badgeEl.className = 'badge badge-pending';
        }
        if (msgEl) {
          msgEl.textContent = 'Location signal is outdated (last update over 2 minutes ago). Showing last known position.';
          msgEl.style.background = '#fffbeb';
          msgEl.style.color = '#92400e';
        }
      } else {
        if (badgeEl) {
          badgeEl.textContent = 'Live GPS Active';
          badgeEl.className = 'badge badge-approved';
        }
        if (msgEl) {
          msgEl.textContent = `Receiving live GPS updates for ${req?.assigned_worker?.name || 'assigned worker'}.`;
          msgEl.style.background = '#f0fdf4';
          msgEl.style.color = '#166534';
        }
      }

      updateOwnerMap(
        Number(data.latitude),
        Number(data.longitude),
        `<strong>${req?.assigned_worker?.name || data.worker_name || 'Worker'}</strong><br>${data.work_status || 'Active'}`
      );
    }

    // 1. Fetch latest saved DB location on open / refresh
    const res = await ownerApiGetBookingLocation(bookingId);
    if (selectedTrackBookingId !== bookingId) return;
    if (res && res.success && res.data) {
      applyOwnerLocation(res.data);
    } else if (msgEl) {
      msgEl.textContent = res?.message || 'Unable to load worker location.';
      msgEl.style.background = '#fef2f2';
      msgEl.style.color = '#991b1b';
    }

    // 2. Subscribe to authorized Socket.IO room for automatic updates
    const token = ownerApiGetToken();
    if (typeof io !== 'undefined' && token && res?.data?.work_status !== 'Completed' && res?.data?.work_status !== 'Cancelled') {
      trackSocket = io('http://localhost:5000', { auth: { token } });
      trackSocket.on('connect', () => {
        trackSocket?.emit('tracking:join', { booking_id: bookingId });
      });
      trackSocket.on('tracking:location', (loc) => {
        if (loc && loc.booking_id === bookingId) {
          applyOwnerLocation(loc);
        }
      });
      trackSocket.on('tracking:status', (st) => {
        if (st && st.booking_id === bookingId && badgeEl && st.work_status) {
          badgeEl.textContent = st.work_status;
        }
      });
      trackSocket.on('tracking:stopped', (stopData) => {
        if (stopData && stopData.booking_id === bookingId) {
          applyOwnerLocation(stopData);
        }
      });
    }
  }

  function renderRequestStatusBadge(status) {
    switch (status) {
      case 'Accepted':
      case 'Assigned':
        return `<span class="badge badge-approved" style="font-weight: 700;">Accepted</span>`;
      case 'In-Progress':
      case 'In_Progress':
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
      size: 'lg',
      title: `Assign Worker to Request ${request.request_id}`,
      content: `
        <div style="padding: 1.5rem 0; text-align: center;">
          <div style="font-weight: 700; color: var(--primary-maroon); margin-bottom: 0.5rem;">
            Analyzing Service Requirements & Checking Fleet Availability...
          </div>
          <p class="text-muted" style="font-size: 0.88rem;">
            Evaluating qualified personnel for <strong>${escapeHTML(request.service_name)}</strong> during slot <strong>${escapeHTML(request.preferred_time_slot)}</strong>
          </p>
        </div>
      `,
      actions: [
        { label: 'Cancel', variant: 'secondary', onClick: () => true }
      ]
    });

    let usingEngine3 = false;
    let eligibleWorkers = [];
    let exclusionSummary = null;
    let engine3Error = '';

    const e3Response = await ownerApiGetRequestCandidates(
      request.booking_id,
      ownerStore.getOwnerId()
    );

    const currentModalEl = document.getElementById(modalId);
    if (currentModalEl && !currentModalEl.classList.contains('open')) {
      return;
    }

    if (e3Response && e3Response.success && Array.isArray(e3Response.candidates)) {
      usingEngine3 = true;
      exclusionSummary = e3Response.exclusion_summary || null;
      eligibleWorkers = e3Response.candidates.map((w, idx) => ({
        worker_id: w.worker_id,
        name: w.worker_name || w.name || w.worker_id,
        rank: w.rank || idx + 1,
        assigned_time_slot: w.schedule_fit
          ? `${w.schedule_fit.working_days ? `${w.schedule_fit.working_days} • ` : ''}${w.schedule_fit.slot_start} – ${w.schedule_fit.slot_end}`
          : request.preferred_time_slot,
        workload_jobs: Number(w.workload_jobs ?? 0),
        matched_skills: Array.isArray(w.matched_skills) ? w.matched_skills : [],
        is_recommended_for_distribution: idx === 0,
        has_conflict: Boolean(w.has_conflict),
        conflict_details: w.conflict_details || ''
      }));
    } else {
      engine3Error = e3Response?.message || 'Failed to evaluate Engine 3 candidates.';
      eligibleWorkers = await ownerApiGetEligibleWorkers(
        ownerStore.getOwnerId(),
        request.service_name,
        request.preferred_time_slot,
        request.preferred_date || '',
        request.booking_id || ''
      );
    }

    const postFetchModalEl = document.getElementById(modalId);
    if (postFetchModalEl && !postFetchModalEl.classList.contains('open')) {
      return;
    }
    const content = `
      <div style="padding: 0.5rem 0;">
        
        <!-- Step 2: Request Specifications Summary Box -->
        <div class="card" style="padding: 1rem 1.25rem; background: var(--soft-maroon-tint); border: 1.5px solid var(--subtle-maroon-border); margin-bottom: 1.25rem;">
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.75rem;">
            <div>
              <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Customer</div>
              <div style="font-weight: 700; color: var(--text-primary); font-size: 0.9rem;">${escapeHTML(request.customer_name)}</div>
            </div>
            <div>
              <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Service Type</div>
              <div style="font-weight: 700; color: var(--primary-maroon); font-size: 0.9rem;">${escapeHTML(request.service_name)}</div>
            </div>
            <div>
              <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Requested Slot</div>
              <div class="font-mono" style="font-weight: 700; font-size: 0.85rem;">${escapeHTML(request.preferred_time_slot)}</div>
            </div>
            <div>
              <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Guaranteed Tariff</div>
              <div class="font-mono" style="font-weight: 750; color: var(--primary-maroon); font-size: 0.9rem;">₹${escapeHTML(request.price)}</div>
            </div>
          </div>
        </div>

        ${engine3Error && eligibleWorkers.length > 0 ? `
          <div class="card" style="padding: 0.65rem 0.9rem; background: #fff8eb; border: 1px solid #e6c589; margin-bottom: 0.9rem; font-size: 0.8rem; color: #6b4400;">
            Engine 3 notice: ${escapeHTML(engine3Error)} Showing legacy eligible worker ranking.
          </div>
        ` : ''}

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.85rem; gap: 0.5rem; flex-wrap: wrap;">
          <div style="font-size: 0.95rem; font-weight: 800; color: var(--primary-maroon);">
            Eligible Workers Ranked by Workload (${eligibleWorkers.length})
          </div>
          <span class="badge badge-neutral" style="font-size: 0.75rem;">
            ${usingEngine3 ? 'Rank 1 = Lowest Active Workload (Engine 3)' : (engine3Error && eligibleWorkers.length === 0 ? 'Engine 3 Unavailable' : 'Rank 1 = Highest Workload')}
          </span>
        </div>

        ${eligibleWorkers.length === 0 ? `
          <div class="empty-state" style="padding: 1.5rem;">
            <div class="empty-state-title">${engine3Error ? 'Unable to Load Candidate Recommendations' : 'No Eligible Workers Available'}</div>
            <p class="empty-state-desc">${engine3Error ? escapeHTML(engine3Error) : 'All workers with required skills are either fully booked, absent, or off duty for this slot.'}</p>
          </div>
        ` : `
          <div class="table-container" style="max-height: 280px; overflow-y: auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 60px;">Rank</th>
                  <th>Worker & Schedule</th>
                  <th>Active Workload</th>
                  <th>Recommendation</th>
                  <th style="text-align: right;">Select</th>
                </tr>
              </thead>
              <tbody>
                ${eligibleWorkers.map(w => {
                  const isConflicted = Boolean(w.has_conflict);
                  return `
                  <tr
                    class="candidate-select-row"
                    data-worker-id="${escapeHTML(w.worker_id)}"
                    data-worker-name="${escapeHTML(w.name)}"
                    style="cursor: pointer; ${isConflicted ? 'background: rgba(220, 53, 69, 0.04);' : ''}"
                  >
                    <td>
                      <span class="font-mono" style="font-weight: 800; color: ${w.rank === 1 ? 'var(--primary-maroon)' : 'var(--text-primary)'};">
                        #${w.rank}
                      </span>
                    </td>
                    <td>
                      <div style="font-weight: 700; color: var(--primary-maroon);">${escapeHTML(w.name)}</div>
                      <div class="font-mono text-muted" style="font-size: 0.78rem;">ID: ${escapeHTML(w.worker_id)}</div>
                      <div class="font-mono text-muted" style="font-size: 0.76rem;">${escapeHTML(w.assigned_time_slot)}</div>
                    </td>
                    <td>
                      ${usingEngine3 ? `
                        <div class="font-mono" style="font-size: 0.82rem; font-weight: 600;">
                          ${Number(w.workload_jobs ?? 0)} Active Job(s)
                        </div>
                        <div class="text-muted" style="font-size: 0.75rem;">
                          ${w.matched_skills.length ? escapeHTML(w.matched_skills.join(', ')) : 'Category matched'}
                        </div>
                      ` : `
                        <div class="font-mono" style="font-size: 0.82rem; font-weight: 600;">
                          ${Number(w.bookings_today ?? 0)} Jobs Today
                        </div>
                        <div class="text-muted" style="font-size: 0.75rem;">${Number(w.pending_jobs ?? 0)} active</div>
                      `}
                    </td>
                    <td>
                      ${isConflicted ? `
                        <span class="badge" style="background: rgba(220, 53, 69, 0.12); color: #dc3545; font-size: 0.75rem; font-weight: 700; border: 1px solid rgba(220, 53, 69, 0.3);">
                          ⚠️ Slot Conflict
                        </span>
                        <div style="font-size: 0.72rem; color: #dc3545; margin-top: 0.2rem; font-weight: 500;">
                          ${escapeHTML(w.conflict_details || 'Already booked')}
                        </div>
                      ` : (w.is_recommended_for_distribution ? `
                        <span class="badge badge-approved" style="font-size: 0.75rem; font-weight: 700;">Recommended (Lowest Load)</span>
                      ` : (!usingEngine3 && w.rank === 1 ? `
                        <span class="badge badge-pending" style="font-size: 0.75rem; color: var(--primary-maroon);">Heavy Load</span>
                      ` : `
                        <span class="badge badge-neutral" style="font-size: 0.75rem;">Available</span>
                      `))}
                    </td>
                    <td style="text-align: right;">
                      <label style="display: inline-flex; align-items: center; gap: 0.4rem; cursor: pointer; font-weight: 600; font-size: 0.82rem; color: var(--primary-maroon);">
                        <input
                          type="radio"
                          name="selected-candidate-worker"
                          class="select-candidate-radio"
                          value="${escapeHTML(w.worker_id)}"
                          data-worker-name="${escapeHTML(w.name)}"
                          aria-label="Select ${escapeHTML(w.name)} (${escapeHTML(w.worker_id)})"
                        />
                        <span class="select-candidate-status">Select</span>
                      </label>
                    </td>
                  </tr>
                `;
                }).join('')}
              </tbody>
            </table>
          </div>

          <div
            id="selected-candidate-bar"
            data-selected-worker-id=""
            style="margin-top: 0.9rem; padding: 0.85rem 1rem; border-radius: var(--radius-sm); border: 1.5px solid var(--subtle-maroon-border); background: var(--soft-maroon-subtle); display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap;"
          >
            <div id="selected-candidate-summary" style="font-size: 0.85rem; color: var(--text-secondary);">
              No worker selected. Select a candidate above to enable final assignment.
            </div>
            <button
              type="button"
              id="confirm-assign-worker-btn"
              class="btn btn-primary execute-assignment-btn"
              data-worker-id=""
              data-worker-name=""
              disabled
              style="padding: 0.45rem 1rem; font-size: 0.84rem;"
            >
              Assign & Accept
            </button>
          </div>
        `}

        ${usingEngine3 && exclusionSummary && exclusionSummary.excluded_count > 0 ? `
          <div style="margin-top: 0.75rem; font-size: 0.78rem; color: var(--text-muted);">
            Engine 3 evaluated ${Number(exclusionSummary.total_evaluated)} worker(s): ${Number(exclusionSummary.excluded_count)} excluded (${Object.entries(exclusionSummary.reasons || {}).filter(([, c]) => c > 0).map(([r, c]) => `${escapeHTML(r.replace(/_/g, ' '))}: ${Number(c)}`).join(', ')}).
          </div>
        ` : ''}

        <div style="margin-top: 1rem; font-size: 0.8rem; color: var(--text-muted); line-height: 1.4;">
          * Selecting a worker retains your manual choice until you click <strong>Assign &amp; Accept</strong>, which persists the assignment in the database and transitions status from <strong>Pending</strong> to <strong>Accepted</strong>.
        </div>
      </div>
    `;

    openModal({
      id: modalId,
      size: 'lg',
      title: `Assign Worker to Request ${request.request_id}`,
      content: content,
      actions: [
        { label: 'Cancel', variant: 'secondary', onClick: () => true }
      ]
    });

    const modalEl = document.getElementById(modalId);
    if (modalEl) {
      let selectedWorkerId = null;
      let selectedWorkerName = '';

      const selectedBar = modalEl.querySelector('#selected-candidate-bar');
      const selectedSummary = modalEl.querySelector('#selected-candidate-summary');
      const confirmBtn = modalEl.querySelector('#confirm-assign-worker-btn');
      const rows = Array.from(modalEl.querySelectorAll('.candidate-select-row'));

      const selectCandidate = (workerId, workerName) => {
        selectedWorkerId = workerId;
        selectedWorkerName = workerName;

        rows.forEach(row => {
          const rowId = row.getAttribute('data-worker-id');
          const isMatch = rowId === workerId;
          row.style.background = isMatch ? 'var(--soft-maroon-tint)' : '';
          row.style.outline = isMatch ? '2px solid var(--primary-maroon)' : '';
          row.setAttribute('data-selected', isMatch ? 'true' : 'false');

          const radio = row.querySelector('.select-candidate-radio');
          const statusLabel = row.querySelector('.select-candidate-status');
          if (radio) radio.checked = isMatch;
          if (statusLabel) statusLabel.textContent = isMatch ? 'Selected' : 'Select';
        });

        if (selectedBar) {
          selectedBar.setAttribute('data-selected-worker-id', workerId);
          selectedBar.style.borderColor = 'var(--primary-maroon)';
          selectedBar.style.background = 'var(--soft-maroon-tint)';
        }
        if (selectedSummary) {
          selectedSummary.innerHTML = `Selected Worker: <strong style="color: var(--primary-maroon);">${escapeHTML(workerName)}</strong> <span class="font-mono">(ID: ${escapeHTML(workerId)})</span>`;
        }
        if (confirmBtn) {
          confirmBtn.disabled = false;
          confirmBtn.setAttribute('data-worker-id', workerId);
          confirmBtn.setAttribute('data-worker-name', workerName);
        }
      };

      rows.forEach(row => {
        row.addEventListener('click', () => {
          const workerId = row.getAttribute('data-worker-id') || '';
          const workerName = row.getAttribute('data-worker-name') || '';
          if (workerId) {
            selectCandidate(workerId, workerName);
          }
        });
      });

      if (confirmBtn) {
        confirmBtn.addEventListener('click', async () => {
          if (!selectedWorkerId) {
            showToast('Please select a worker before confirming assignment.', 'warning', 'Selection Required');
            return;
          }

          confirmBtn.disabled = true;
          confirmBtn.textContent = 'Assigning...';

          try {
            const assignRes = await ownerApiAssignWorker(
              request.booking_id,
              selectedWorkerId,
              ownerStore.getOwnerId()
            );

            if (assignRes && assignRes.success) {
              closeModal(modalId);
              showToast(
                `Worker ${selectedWorkerName} assigned to Request ${request.request_id}. Status automatically updated to Accepted.`,
                'success',
                'Request Accepted & Assigned'
              );
              await ownerStore.syncWithDatabase();
              loadData();
            } else {
              confirmBtn.disabled = false;
              confirmBtn.textContent = 'Assign & Accept';
              showToast(assignRes?.message || 'Assignment failed.', 'warning', 'Assignment Conflict');
            }
          } catch (e) {
            confirmBtn.disabled = false;
            confirmBtn.textContent = 'Assign & Accept';
            showToast('Assignment error: ' + e.message, 'error', 'Error');
          }
        });
      }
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

        ${req.review ? `
          <div class="card" style="padding: 1rem; background: #fefce8; border: 1px solid #fde047; margin-top: 1rem;">
            <div style="font-size: 0.75rem; text-transform: uppercase; color: #854d0e; font-weight: 700; margin-bottom: 0.25rem;">
              Customer Rating & Feedback
            </div>
            <div style="font-weight: 800; color: #854d0e; font-size: 0.95rem;">★ ${req.review.rating.toFixed(1)} / 5.0</div>
            <div style="font-size: 0.88rem; color: var(--text-secondary); font-style: italic; margin-top: 0.25rem;">
              "${req.review.comment || 'No comment provided.'}"
            </div>
          </div>
        ` : ''}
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
