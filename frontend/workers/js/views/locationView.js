import { workerStore } from '../store.js';
import { workerApiGetAssignments, workerApiUpdateStatus } from '../api.js';
import { locationTracker } from '../tracker.js';
import { showToast } from '../toast.js';
import { openModal } from '../modal.js';

export function renderLocationView(container) {
  let activeAssignments = [];
  let selectedAssignment = null;
  let mapInstance = null;
  let workerMarker = null;
  let destinationMarker = null;
  let isLoading = false;

  async function loadData() {
    isLoading = true;
    try {
      const data = await workerApiGetAssignments();
      activeAssignments = data?.active_assignments || [];

      const stateSelectedId = workerStore.getState().selectedBookingId;
      if (stateSelectedId) {
        selectedAssignment = activeAssignments.find(a => a.booking_id === stateSelectedId) || activeAssignments[0] || null;
      } else {
        selectedAssignment = activeAssignments[0] || null;
      }

      if (selectedAssignment) {
        workerStore.setSelectedBooking(selectedAssignment.booking_id);
      }
    } catch (e) {
      console.error("Location view load error:", e);
    }
    isLoading = false;
    render();
  }

  function renderStatusBadge(status) {
    switch (status) {
      case 'Travelling':
        return `<span class="badge badge-pending" style="color: var(--primary-maroon); border-color: var(--primary-maroon); font-weight: 750;">Travelling</span>`;
      case 'Work In Progress':
      case 'In-Progress':
        return `<span class="badge badge-pending" style="color: #b71c1c; border-color: #b71c1c; font-weight: 750;">Work In Progress</span>`;
      case 'Completed':
        return `<span class="badge badge-approved" style="font-weight: 700;">Completed</span>`;
      case 'Accepted':
      case 'Assigned':
      default:
        return `<span class="badge badge-neutral" style="font-weight: 700;">${status || 'Assigned'}</span>`;
    }
  }

  function renderStepperHtml(status) {
    const isTravelling = ['Travelling', 'Work In Progress', 'Completed'].includes(status);
    const isInProgress = ['Work In Progress', 'Completed'].includes(status);
    const isCompleted = status === 'Completed';

    return `
      <div style="position: absolute; top: 14px; left: 15px; right: 15px; height: 2px; background: var(--subtle-maroon-border); z-index: 1;"></div>
      
      <div style="display: flex; flex-direction: column; align-items: center; gap: 4px; z-index: 2;">
        <span style="width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: 700; background: var(--primary-maroon); color: #fff;">1</span>
        <span style="font-size: 0.72rem; font-weight: 600; color: var(--text-primary);">Assigned</span>
      </div>

      <div style="display: flex; flex-direction: column; align-items: center; gap: 4px; z-index: 2;">
        <span style="width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: 700; background: ${isTravelling ? 'var(--primary-maroon)' : '#fff'}; color: ${isTravelling ? '#fff' : 'var(--text-muted)'}; border: 1.5px solid var(--subtle-maroon-border);">2</span>
        <span style="font-size: 0.72rem; font-weight: 600; color: var(--text-primary);">Travelling</span>
      </div>

      <div style="display: flex; flex-direction: column; align-items: center; gap: 4px; z-index: 2;">
        <span style="width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: 700; background: ${isInProgress ? 'var(--primary-maroon)' : '#fff'}; color: ${isInProgress ? '#fff' : 'var(--text-muted)'}; border: 1.5px solid var(--subtle-maroon-border);">3</span>
        <span style="font-size: 0.72rem; font-weight: 600; color: var(--text-primary);">In Progress</span>
      </div>

      <div style="display: flex; flex-direction: column; align-items: center; gap: 4px; z-index: 2;">
        <span style="width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: 700; background: ${isCompleted ? '#1b5e20' : '#fff'}; color: ${isCompleted ? '#fff' : 'var(--text-muted)'}; border: 1.5px solid var(--subtle-maroon-border);">4</span>
        <span style="font-size: 0.72rem; font-weight: 600; color: var(--text-primary);">Completed</span>
      </div>
    `;
  }

  function renderActionsHtml(isTracking, status) {
    if (status === 'Completed') {
      return `
        <div style="text-align: center; padding: 1rem; background: #f0fdf4; border: 1.5px solid #86efac; border-radius: var(--radius-sm); color: #166534; font-weight: 700;">
          Service Completed • Live GPS Broadcast Closed
        </div>
      `;
    }

    if (!isTracking) {
      return `
        <button id="start-tracking-btn" class="btn btn-primary" style="padding: 0.85rem; font-size: 0.95rem; width: 100%; display: flex; align-items: center; justify-content: center; gap: 0.5rem;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="3 11 22 2 13 21 11 13 3 11"></polygon>
          </svg>
          START SERVICE / SHARE LOCATION
        </button>
      `;
    }

    return `
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
        <button id="set-travelling-btn" class="btn ${status === 'Travelling' ? 'btn-primary' : 'btn-outline'}" style="padding: 0.65rem;">
          1. Travelling to Client
        </button>
        <button id="set-inprogress-btn" class="btn ${status === 'Work In Progress' ? 'btn-primary' : 'btn-outline'}" style="padding: 0.65rem;">
          2. Work In Progress
        </button>
      </div>

      <!-- Critical Action: MARK WORK AS COMPLETED -->
      <button id="mark-completed-btn" class="btn btn-outline" style="padding: 0.85rem; color: #1b5e20; border-color: #2e7d32; font-weight: 750; margin-top: 0.5rem; background: #f1f8e9; display: flex; align-items: center; justify-content: center; gap: 0.5rem;">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
        MARK WORK AS COMPLETED
      </button>
    `;
  }

  function renderSelectedBookingCardHtml(assignment) {
    if (!assignment) return '';
    return `
      <div style="background: var(--soft-maroon-tint); border: 1px solid var(--subtle-maroon-border); border-radius: var(--radius-sm); padding: 1rem;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.5rem;">
          <div>
            <div style="font-weight: 800; color: var(--text-primary); font-size: 1.05rem;">${assignment.service_type}</div>
            <div class="font-mono text-muted" style="font-size: 0.8rem;">Ref: ${assignment.booking_id}</div>
          </div>
          <span class="font-mono" style="font-weight: 800; color: var(--primary-maroon);">₹${assignment.tariff}</span>
        </div>

        <div style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 0.4rem;">
          <strong>Customer:</strong> ${assignment.customer_name} • <a href="tel:${assignment.customer_phone}" style="color: var(--primary-maroon); font-family: var(--font-mono);">${assignment.customer_phone}</a>
        </div>
        <div style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 0.4rem;">
          <strong>Destination:</strong> ${assignment.service_location}
        </div>
        <div style="font-size: 0.85rem; color: var(--text-secondary);">
          <strong>Schedule:</strong> ${assignment.service_date} (${assignment.time_slot})
        </div>
      </div>
    `;
  }

  function updateUIControls(isTracking, currentCoords) {
    const dotEl = container.querySelector('#location-status-dot');
    const textEl = container.querySelector('#location-status-text');
    if (dotEl) {
      dotEl.style.background = isTracking ? '#2e7d32' : '#785050';
      dotEl.style.boxShadow = isTracking ? '0 0 8px #2e7d32' : 'none';
    }
    if (textEl) {
      textEl.textContent = isTracking ? 'GPS Broadcasting Active' : 'Location Inactive';
      textEl.style.color = isTracking ? '#1b5e20' : 'var(--text-secondary)';
    }

    const cardContainer = container.querySelector('#selected-booking-card-container');
    if (cardContainer) {
      cardContainer.innerHTML = renderSelectedBookingCardHtml(selectedAssignment);
    }

    const badgeContainer = container.querySelector('#status-badge-container');
    if (badgeContainer) {
      badgeContainer.innerHTML = renderStatusBadge(selectedAssignment?.assignment_status || 'Assigned');
    }

    const stepperContainer = container.querySelector('#status-stepper-container');
    if (stepperContainer) {
      stepperContainer.innerHTML = renderStepperHtml(selectedAssignment?.assignment_status);
    }

    const actionsContainer = container.querySelector('#location-actions-container');
    if (actionsContainer) {
      actionsContainer.innerHTML = renderActionsHtml(isTracking, selectedAssignment?.assignment_status);
    }

    const telemStatus = container.querySelector('#telemetry-status');
    if (telemStatus) {
      telemStatus.textContent = isTracking ? 'Streaming Live' : 'Idle / Off Duty';
      telemStatus.style.color = isTracking ? '#1b5e20' : 'var(--text-muted)';
    }

    if (workerMarker) {
      workerMarker.setPopupContent(`<strong>Your Live GPS Location</strong><br>Status: ${isTracking ? 'Broadcasting Live' : 'Idle / Ready'}`);
    }

    attachActionControlsListeners();
  }

  function render() {
    const isTracking = locationTracker.isTracking();
    const currentCoords = workerStore.getState().currentCoords || { lat: 15.364708, lng: 75.123955 };

    const existingMapEl = container.querySelector('#live-worker-map');
    if (existingMapEl && mapInstance) {
      updateUIControls(isTracking, currentCoords);
      return;
    }

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Location & Work Status</h2>
          <p class="view-subtitle">Live GPS coordinate broadcasting to Customer, Service Owner & Admin throughout service execution</p>
        </div>
        
        <div class="view-header-stats-pill">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span id="location-status-dot" style="display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: ${isTracking ? '#2e7d32' : '#785050'}; box-shadow: ${isTracking ? '0 0 8px #2e7d32' : 'none'};"></span>
            <span id="location-status-text" style="font-weight: 700; color: ${isTracking ? '#1b5e20' : 'var(--text-secondary)'};">
              ${isTracking ? 'GPS Broadcasting Active' : 'Location Inactive'}
            </span>
          </div>
        </div>
      </div>

      ${activeAssignments.length === 0 ? `
        <div class="card" style="padding: 3rem; text-align: center; border: 1.5px dashed var(--subtle-maroon-border);">
          <div style="font-size: 1.25rem; font-weight: 800; color: var(--primary-maroon); margin-bottom: 0.5rem;">No Active Service Assignments</div>
          <p class="text-muted" style="max-width: 500px; margin: 0 auto 1.5rem auto;">
            Location sharing and work status controls activate when your Service Owner allocates an active booking to you.
          </p>
        </div>
      ` : `
        <!-- Main 2-Column Grid Layout -->
        <div style="display: grid; grid-template-columns: 1fr 1.35fr; gap: 1.75rem; align-items: flex-start;">
          
          <!-- LEFT COLUMN: Assignment Selection & Work Status Controls -->
          <div>
            
            <!-- Step 1: Select Active Assignment Card -->
            <div class="card" style="padding: 1.5rem; margin-bottom: 1.5rem; border: 1.5px solid var(--subtle-maroon-border);">
              <div style="font-size: 0.8rem; font-weight: 750; text-transform: uppercase; letter-spacing: 0.05em; color: var(--primary-maroon); margin-bottom: 0.75rem;">
                Step 1: Select Assigned Booking
              </div>

              <div class="form-group" style="margin-bottom: 1rem;">
                <label class="form-label" for="booking-selector" style="font-size: 0.85rem;">Active Task Queue</label>
                <select id="booking-selector" class="form-select">
                  ${activeAssignments.map(a => `
                    <option value="${a.booking_id}" ${selectedAssignment?.booking_id === a.booking_id ? 'selected' : ''}>
                      ${a.booking_id} — ${a.service_type} (${a.customer_name})
                    </option>
                  `).join('')}
                </select>
              </div>

              <div id="selected-booking-card-container">
                ${renderSelectedBookingCardHtml(selectedAssignment)}
              </div>
            </div>

            <!-- Step 2: Work Status Lifecycle & Location Action Controls -->
            <div class="card" style="padding: 1.5rem; border: 1.5px solid var(--subtle-maroon-border);">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.25rem;">
                <div style="font-size: 0.8rem; font-weight: 750; text-transform: uppercase; letter-spacing: 0.05em; color: var(--primary-maroon);">
                  Work Status Lifecycle
                </div>
                <div id="status-badge-container">
                  ${renderStatusBadge(selectedAssignment?.assignment_status || 'Assigned')}
                </div>
              </div>

              <!-- Status Sequence Visual Stepper -->
              <div id="status-stepper-container" style="display: flex; justify-content: space-between; margin-bottom: 1.5rem; position: relative;">
                ${renderStepperHtml(selectedAssignment?.assignment_status)}
              </div>

              <!-- Action Controls Depending on Current State -->
              <div id="location-actions-container">
                ${renderActionsHtml(isTracking, selectedAssignment?.assignment_status)}
              </div>
            </div>

          </div>

          <!-- RIGHT COLUMN: Interactive Live GPS Map & Live Telemetry -->
          <div>
            <div class="card" style="padding: 1.5rem; border: 1.5px solid var(--subtle-maroon-border);">
              
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
                <div style="font-size: 0.95rem; font-weight: 800; color: var(--primary-maroon);">
                  Live Dispatch Navigation
                </div>
                <div class="font-mono text-muted" style="font-size: 0.78rem;">
                  Hubballi-Dharwad Smart Region
                </div>
              </div>

              <!-- Map Container -->
              <div id="live-worker-map" style="height: 380px; width: 100%; border-radius: var(--radius-sm); border: 1.5px solid var(--subtle-maroon-border); margin-bottom: 1rem; background: #fcf8f8;">
              </div>

              <!-- GPS Telemetry Bar -->
              <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.75rem; background: var(--soft-maroon-tint); padding: 0.75rem 1rem; border-radius: var(--radius-sm); border: 1px solid var(--subtle-maroon-border);">
                <div>
                  <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Latitude</div>
                  <div id="telemetry-lat" class="font-mono" style="font-size: 0.85rem; font-weight: 700; color: var(--text-primary); margin-top: 2px;">
                    ${currentCoords.lat.toFixed(6)}° N
                  </div>
                </div>
                <div>
                  <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Longitude</div>
                  <div id="telemetry-lng" class="font-mono" style="font-size: 0.85rem; font-weight: 700; color: var(--text-primary); margin-top: 2px;">
                    ${currentCoords.lng.toFixed(6)}° E
                  </div>
                </div>
                <div>
                  <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Broadcast Status</div>
                  <div id="telemetry-status" class="font-mono" style="font-size: 0.85rem; font-weight: 700; color: ${isTracking ? '#1b5e20' : 'var(--text-muted)'}; margin-top: 2px;">
                    ${isTracking ? 'Streaming Live' : 'Idle / Off Duty'}
                  </div>
                </div>
              </div>

              <div style="margin-top: 0.75rem; font-size: 0.78rem; color: var(--text-muted); line-height: 1.4;">
                * When active, your GPS coordinates are synchronized with the <strong>Customer</strong>, <strong>Service Owner</strong>, and <strong>Admin</strong> dashboards. Marking completion permanently shuts down GPS transmission.
              </div>
            </div>
          </div>

        </div>
      `}
    `;

    if (activeAssignments.length > 0) {
      setTimeout(() => initMap(currentCoords), 50);
    }

    attachTopLevelListeners();
  }

  function initMap(coords) {
    const mapEl = document.getElementById('live-worker-map');
    if (!mapEl) return;

    if (typeof L === 'undefined') {
      mapEl.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; padding: 2rem; text-align: center;">
          <div style="font-weight: 800; color: var(--primary-maroon); margin-bottom: 0.35rem;">GPS Telemetry Radar Active</div>
          <div class="font-mono" style="font-size: 0.88rem; color: var(--text-secondary); margin-bottom: 0.5rem;">
            Lat: ${coords.lat.toFixed(6)} | Lng: ${coords.lng.toFixed(6)}
          </div>
          <p class="text-muted" style="font-size: 0.8rem; margin: 0;">Interactive tile map ready. Coordinates streaming to backend.</p>
        </div>
      `;
      return;
    }

    try {
      if (mapInstance) {
        mapInstance.remove();
        mapInstance = null;
      }

      mapInstance = L.map('live-worker-map').setView([coords.lat, coords.lng], 14);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(mapInstance);

      const workerIcon = L.divIcon({
        className: 'worker-leaflet-pin',
        html: `<div style="background: #721212; width: 18px; height: 18px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 8px rgba(114,18,18,0.6);"></div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });

      const destIcon = L.divIcon({
        className: 'dest-leaflet-pin',
        html: `<div style="background: #1b5e20; width: 18px; height: 18px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 8px rgba(27,94,32,0.6);"></div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });

      const isTracking = locationTracker.isTracking();
      workerMarker = L.marker([coords.lat, coords.lng], { icon: workerIcon }).addTo(mapInstance);
      workerMarker.bindPopup(`<strong>Your Live GPS Location</strong><br>Status: ${isTracking ? 'Broadcasting Live' : 'Idle / Ready'}`);

      const destLat = coords.lat + 0.0075;
      const destLng = coords.lng + 0.0055;
      destinationMarker = L.marker([destLat, destLng], { icon: destIcon }).addTo(mapInstance);
      destinationMarker.bindPopup(`<strong>Customer Destination</strong><br>${selectedAssignment?.service_location || 'Service Destination'}`);

    } catch (err) {
      console.warn("Leaflet initialization fallback:", err);
    }
  }

  function updateMapPosition(lat, lng) {
    const latEl = document.getElementById('telemetry-lat');
    const lngEl = document.getElementById('telemetry-lng');
    const statusEl = document.getElementById('telemetry-status');
    if (latEl) latEl.textContent = `${lat.toFixed(6)}° N`;
    if (lngEl) lngEl.textContent = `${lng.toFixed(6)}° E`;
    if (statusEl) {
      statusEl.textContent = locationTracker.isTracking() ? 'Streaming Live' : 'Idle / Off Duty';
      statusEl.style.color = locationTracker.isTracking() ? '#1b5e20' : 'var(--text-muted)';
    }

    if (mapInstance && workerMarker) {
      workerMarker.setLatLng([lat, lng]);
      mapInstance.panTo([lat, lng], { animate: true, duration: 0.5 });
    }
  }

  function attachTopLevelListeners() {
    const selector = container.querySelector('#booking-selector');
    if (selector) {
      selector.addEventListener('change', (e) => {
        const id = e.target.value;
        workerStore.setSelectedBooking(id);
        selectedAssignment = activeAssignments.find(a => a.booking_id === id) || null;

        if (mapInstance && destinationMarker && selectedAssignment) {
          const currentCoords = workerStore.getState().currentCoords || { lat: 15.364708, lng: 75.123955 };
          const destLat = currentCoords.lat + 0.0075;
          const destLng = currentCoords.lng + 0.0055;
          destinationMarker.setLatLng([destLat, destLng]);
          destinationMarker.setPopupContent(`<strong>Customer Destination</strong><br>${selectedAssignment.service_location}`);
        }

        updateUIControls(locationTracker.isTracking(), workerStore.getState().currentCoords);
      });
    }

    attachActionControlsListeners();
  }

  function attachActionControlsListeners() {
    const startBtn = container.querySelector('#start-tracking-btn');
    if (startBtn) {
      startBtn.addEventListener('click', async () => {
        if (!selectedAssignment) return;

        startBtn.disabled = true;
        startBtn.textContent = 'Acquiring GPS Signal...';

        const bookingId = selectedAssignment.booking_id;
        const currentCoords = workerStore.getState().currentCoords || { lat: 15.364708, lng: 75.123955 };
        const destCoords = { lat: currentCoords.lat + 0.0075, lng: currentCoords.lng + 0.0055 };

        const started = locationTracker.startTracking(
          bookingId,
          (coords) => {
            updateMapPosition(coords.lat, coords.lng);
          },
          (_err, userMsg) => {
            const statusEl = document.getElementById('telemetry-status');
            if (statusEl) {
              statusEl.textContent = userMsg || 'Location Unavailable';
              statusEl.style.color = '#b71c1c';
            }
          }
        );

        const res = await workerApiUpdateStatus(bookingId, 'Travelling');
        if (res && res.success) {
          selectedAssignment.assignment_status = 'Travelling';
          showToast(
            started
              ? 'Service started. Live GPS broadcasting active.'
              : 'Status updated to Travelling. Live GPS unavailable.',
            started ? 'success' : 'info',
            started ? 'Location Sharing Active' : 'Status Updated'
          );
          updateUIControls(started, workerStore.getState().currentCoords);
        } else {
          startBtn.disabled = false;
          startBtn.textContent = 'START SERVICE / SHARE LOCATION';
          showToast(res?.message || 'Failed to update work status.', 'error', 'Update Rejected');
        }
      });
    }

    const travBtn = container.querySelector('#set-travelling-btn');
    if (travBtn) {
      travBtn.addEventListener('click', async () => {
        if (!selectedAssignment) return;
        travBtn.disabled = true;
        const res = await workerApiUpdateStatus(selectedAssignment.booking_id, 'Travelling');
        if (res && res.success) {
          selectedAssignment.assignment_status = 'Travelling';
          showToast('Work status updated to Travelling.', 'info', 'Status Updated');
          updateUIControls(locationTracker.isTracking(), workerStore.getState().currentCoords);
        } else {
          travBtn.disabled = false;
          showToast(res?.message || 'Cannot update status to Travelling.', 'error', 'Update Rejected');
        }
      });
    }

    const progBtn = container.querySelector('#set-inprogress-btn');
    if (progBtn) {
      progBtn.addEventListener('click', async () => {
        if (!selectedAssignment) return;
        progBtn.disabled = true;
        const res = await workerApiUpdateStatus(selectedAssignment.booking_id, 'Work In Progress');
        if (res && res.success) {
          selectedAssignment.assignment_status = 'Work In Progress';
          showToast('Arrived at customer premises. Work status is now Work In Progress.', 'success', 'Service Commenced');
          updateUIControls(locationTracker.isTracking(), workerStore.getState().currentCoords);
        } else {
          progBtn.disabled = false;
          showToast(res?.message || 'Cannot update status to Work In Progress.', 'error', 'Update Rejected');
        }
      });
    }

    const completedBtn = container.querySelector('#mark-completed-btn');
    if (completedBtn) {
      completedBtn.addEventListener('click', () => {
        if (!selectedAssignment) return;
        openCompletionConfirmationModal(selectedAssignment);
      });
    }
  }

  function openCompletionConfirmationModal(assignment) {
    const modalId = 'confirm-completion-modal';

    const content = `
      <div style="padding: 0.5rem 0;">
        <div style="font-size: 1.15rem; font-weight: 800; color: var(--primary-maroon); margin-bottom: 0.5rem;">
          Confirm Service Completion
        </div>
        <p style="font-size: 0.95rem; color: var(--text-secondary); line-height: 1.5; margin-bottom: 1.25rem;">
          Are you sure you want to mark <strong>${assignment.service_type}</strong> (Booking ${assignment.booking_id}) for <strong>${assignment.customer_name}</strong> as completed?
        </p>

        <div class="card" style="padding: 1rem; background: var(--soft-maroon-tint); border: 1.5px solid var(--subtle-maroon-border); margin-bottom: 1.25rem;">
          <div style="font-size: 0.8rem; font-weight: 750; color: var(--primary-maroon); margin-bottom: 0.4rem;">
            Automatic Post-Completion Actions:
          </div>
          <ul style="font-size: 0.82rem; color: var(--text-secondary); margin: 0; padding-left: 1.2rem; line-height: 1.6;">
            <li><strong>Location Tracking Stopped Immediately:</strong> GPS streaming will terminate and live coordinates will be revoked from Customer, Service Owner, and Admin.</li>
            <li><strong>Workload Updated:</strong> Your schedule slot will be freed, making you eligible for new bookings.</li>
            <li><strong>Customer Payment Ready:</strong> The Service Owner's UPI QR code will be ready for scanning in the Payments tab.</li>
          </ul>
        </div>
      </div>
    `;

    openModal({
      id: modalId,
      title: 'Finalize Service Task',
      content: content,
      actions: [
        { label: 'Cancel', variant: 'secondary', onClick: () => true },
        {
          label: 'Confirm Completion',
          variant: 'primary',
          onClick: async () => {
            locationTracker.stopTracking();

            const res = await workerApiUpdateStatus(assignment.booking_id, 'Completed');

            if (res && res.success) {
              showToast(
                `Service completed. Live tracking stopped immediately. Worker availability restored.`,
                'success',
                'Task Finalized'
              );

              await workerStore.syncWithDatabase();
              loadData();
              return true;
            } else {
              showToast(res?.message || 'Failed to complete assignment.', 'error', 'Error');
              return false;
            }
          }
        }
      ]
    });
  }

  loadData();
}
