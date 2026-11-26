/**
 * Tab 1: My Assignments View
 * Features:
 * - Summary metric cards (Active Tasks, Completed History, Total)
 * - Active Assignments Table with clear status badges and actions
 * - Completed Assignment History Archive
 * - Assignment Details Modal with Customer instructions & quick switch to Location tab
 */

import { workerStore } from '../store.js';
import { workerApiGetAssignments } from '../api.js';
import { openModal } from '../modal.js';

export function renderAssignmentsView(container, onNavigateToLocation = null) {
  let assignmentsData = { active_assignments: [], history_assignments: [], all: [] };
  let isLoading = false;

  async function loadData() {
    isLoading = true;
    render();
    try {
      const data = await workerApiGetAssignments();
      if (data) {
        assignmentsData = data;
      }
    } catch (e) {
      console.error("Assignments fetch error:", e);
    }
    isLoading = false;
    render();
  }

  function render() {
    const worker = workerStore.getState().worker;
    const active = assignmentsData.active_assignments || [];
    const history = assignmentsData.history_assignments || [];

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">My Assignments</h2>
          <p class="view-subtitle">Active on-demand service jobs, customer dispatch locations & scheduled time slots</p>
        </div>
        <div class="view-header-stats-pill">
          <span class="font-mono" style="font-weight: 750; color: var(--primary-maroon);">${active.length}</span>
          <span>Active Tasks Assigned</span>
        </div>
      </div>

      <!-- Assignment Metric Summary Cards -->
      <div class="cost-summary-grid" style="margin-bottom: 2rem;">
        
        <div class="cost-summary-card">
          <div class="cost-summary-label">Active Field Jobs</div>
          <div class="cost-summary-value" style="color: var(--primary-maroon);">${active.length}</div>
          <div class="cost-summary-sub">Pending customer service requests</div>
        </div>

        <div class="cost-summary-card">
          <div class="cost-summary-label">Completed Jobs</div>
          <div class="cost-summary-value" style="color: #1b5e20;">${history.length}</div>
          <div class="cost-summary-sub">Successfully fulfilled bookings</div>
        </div>

        <div class="cost-summary-card">
          <div class="cost-summary-label">Assigned Enterprise</div>
          <div class="cost-summary-value" style="font-size: 1.15rem; word-break: break-word;">${worker?.service_owner_name || 'Service Owner'}</div>
          <div class="cost-summary-sub">${worker?.operating_area || 'Hubballi Territory'}</div>
        </div>

      </div>

      <!-- Section: Active Assignments Table -->
      <div style="margin-bottom: 2.5rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
          <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--primary-maroon);">
            Active Service Requests (${active.length})
          </h3>
          <span class="badge badge-neutral font-mono" style="font-size: 0.78rem;">Live Dispatch Queue</span>
        </div>

        ${isLoading ? `
          <div class="empty-state">
            <div class="empty-state-title">Loading Assigned Jobs...</div>
          </div>
        ` : (active.length === 0 ? `
          <div class="card" style="padding: 2.5rem; text-align: center; border: 1.5px dashed var(--subtle-maroon-border);">
            <div style="font-size: 1.1rem; font-weight: 800; color: var(--text-primary); margin-bottom: 0.35rem;">No Active Service Tasks</div>
            <p class="text-muted" style="font-size: 0.9rem;">You currently do not have any pending customer assignments. When your Service Owner allocates work, it will appear here instantly.</p>
          </div>
        ` : `
          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Booking ID</th>
                  <th>Service Type</th>
                  <th>Customer Name & Phone</th>
                  <th>Service Location</th>
                  <th>Scheduled Schedule</th>
                  <th>Tariff</th>
                  <th>Status</th>
                  <th style="text-align: right;">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${active.map(a => `
                  <tr style="${a.assignment_status === 'Travelling' || a.assignment_status === 'Work In Progress' ? 'background: rgba(114, 18, 18, 0.03);' : ''}">
                    <td>
                      <span class="font-mono" style="font-weight: 750; color: var(--primary-maroon);">${a.booking_id}</span>
                      ${a.is_tracking_active ? `
                        <div style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.72rem; color: #1b5e20; font-weight: 700; margin-top: 2px;">
                          <span style="display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #2e7d32;"></span>
                          GPS Live
                        </div>
                      ` : ''}
                    </td>
                    <td>
                      <div style="font-weight: 700; color: var(--text-primary);">${a.service_type}</div>
                      <div class="text-muted" style="font-size: 0.78rem;">${a.service_description}</div>
                    </td>
                    <td>
                      <div style="font-weight: 700; color: var(--text-primary);">${a.customer_name}</div>
                      <a href="tel:${a.customer_phone}" class="font-mono" style="font-size: 0.82rem; color: var(--primary-maroon); font-weight: 600;">${a.customer_phone}</a>
                    </td>
                    <td style="max-width: 220px;">
                      <div style="font-size: 0.85rem; line-height: 1.35; color: var(--text-secondary);" title="${a.service_location}">
                        ${a.service_location}
                      </div>
                    </td>
                    <td>
                      <div style="font-size: 0.85rem; font-weight: 600;">${a.service_date}</div>
                      <span class="badge badge-neutral font-mono" style="font-size: 0.78rem;">${a.time_slot}</span>
                    </td>
                    <td>
                      <span class="font-mono" style="font-weight: 800; color: var(--primary-maroon);">₹${a.tariff}</span>
                    </td>
                    <td>
                      ${renderStatusBadge(a.assignment_status)}
                    </td>
                    <td style="text-align: right;">
                      <div style="display: flex; gap: 0.4rem; justify-content: flex-end;">
                        <button class="btn btn-outline view-details-btn" data-id="${a.booking_id}" style="padding: 0.35rem 0.75rem; font-size: 0.8rem;">
                          Details
                        </button>
                        <button class="btn btn-primary goto-location-btn" data-id="${a.booking_id}" style="padding: 0.35rem 0.85rem; font-size: 0.8rem;">
                          ${a.is_tracking_active ? 'View Tracking' : 'Start Service'}
                        </button>
                      </div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `)}
      </div>

      <!-- Section: Completed Assignment History -->
      <div>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
          <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--primary-maroon);">
            Completed Assignment History (${history.length})
          </h3>
          <span class="badge badge-neutral font-mono" style="font-size: 0.78rem;">Historical Archive</span>
        </div>

        ${history.length === 0 ? `
          <div class="card" style="padding: 1.75rem; text-align: center; border: 1.5px solid var(--subtle-maroon-border);">
            <p class="text-muted" style="font-size: 0.88rem; margin: 0;">No completed job history recorded yet.</p>
          </div>
        ` : `
          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Booking ID</th>
                  <th>Service Type</th>
                  <th>Customer Name</th>
                  <th>Service Location</th>
                  <th>Completion Date</th>
                  <th>Tariff</th>
                  <th>Status</th>
                  <th>Payment Status</th>
                  <th>Customer Review</th>
                </tr>
              </thead>
              <tbody>
                ${history.map(h => `
                  <tr>
                    <td>
                      <span class="font-mono text-muted" style="font-weight: 700;">${h.booking_id}</span>
                    </td>
                    <td>
                      <div style="font-weight: 600;">${h.service_type}</div>
                    </td>
                    <td>
                      <div>${h.customer_name}</div>
                      <div class="font-mono text-muted" style="font-size: 0.78rem;">${h.customer_phone}</div>
                    </td>
                    <td style="max-width: 200px;">
                      <div style="font-size: 0.82rem; color: var(--text-secondary); text-overflow: ellipsis; white-space: nowrap; overflow: hidden;" title="${h.service_location}">
                        ${h.service_location}
                      </div>
                    </td>
                    <td>
                      <span class="font-mono text-muted" style="font-size: 0.85rem;">${h.service_date}</span>
                    </td>
                    <td>
                      <span class="font-mono" style="font-weight: 750; color: var(--primary-maroon);">₹${h.tariff}</span>
                    </td>
                    <td>
                      <span class="badge badge-approved" style="font-weight: 700;">Completed</span>
                    </td>
                    <td>
                      <span class="badge ${h.payment_status === 'Completed' ? 'badge-approved' : 'badge-neutral'} font-mono" style="font-size: 0.78rem;">
                        ${h.payment_status}
                      </span>
                    </td>
                    <td style="max-width: 200px;">
                      ${h.review ? `
                        <div style="font-weight: 700; color: #854d0e; font-size: 0.82rem;">★ ${h.review.rating.toFixed(1)} / 5.0</div>
                        <div class="text-muted" style="font-size: 0.78rem; font-style: italic;" title="${h.review.comment}">${h.review.comment || 'No comment'}</div>
                      ` : `<span class="text-muted" style="font-size: 0.78rem;">Awaiting review</span>`}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    // View Details button listeners
    container.querySelectorAll('.view-details-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const item = active.find(a => a.booking_id === id) || history.find(h => h.booking_id === id);
        if (item) openAssignmentDetailsModal(item);
      });
    });

    // Start Service / View Tracking button listeners
    container.querySelectorAll('.goto-location-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        workerStore.setSelectedBooking(id);
        if (onNavigateToLocation) {
          onNavigateToLocation(id);
        }
      });
    });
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
        return `<span class="badge badge-neutral" style="font-weight: 700;">${status}</span>`;
    }
  }

  function openAssignmentDetailsModal(item) {
    const content = `
      <div style="padding: 0.5rem 0;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1.25rem; border-bottom: 1px solid var(--subtle-maroon-border); padding-bottom: 1rem;">
          <div>
            <h3 style="font-size: 1.25rem; font-weight: 800; color: var(--primary-maroon); margin-bottom: 0.25rem;">
              ${item.service_type}
            </h3>
            <span class="font-mono text-muted" style="font-size: 0.85rem;">Booking Reference: ${item.booking_id}</span>
          </div>
          <div>${renderStatusBadge(item.assignment_status)}</div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-bottom: 1.25rem;">
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Customer Name</div>
            <div style="font-weight: 700; color: var(--text-primary); margin-top: 0.2rem;">${item.customer_name}</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Contact Phone</div>
            <div class="font-mono" style="font-weight: 600; margin-top: 0.2rem;">
              <a href="tel:${item.customer_phone}" style="color: var(--primary-maroon); text-decoration: none;">${item.customer_phone}</a>
            </div>
          </div>
          <div style="grid-column: span 2;">
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Service Destination Address</div>
            <div style="color: var(--text-secondary); margin-top: 0.2rem; font-size: 0.95rem;">${item.service_location}</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Scheduled Date</div>
            <div class="font-mono" style="font-weight: 600; margin-top: 0.2rem;">${item.service_date}</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Time Slot</div>
            <div class="font-mono" style="font-weight: 600; margin-top: 0.2rem;">${item.time_slot}</div>
          </div>
        </div>

        <div class="card" style="padding: 1rem; background: var(--soft-maroon-tint); border: 1.5px solid var(--subtle-maroon-border); margin-bottom: 1.25rem;">
          <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--primary-maroon); font-weight: 700; margin-bottom: 0.35rem;">Enterprise & Tariff</div>
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div>
              <div style="font-weight: 700;">${item.service_owner_name}</div>
              <div class="text-muted font-mono" style="font-size: 0.8rem;">Authorized Service Provider</div>
            </div>
            <div class="font-mono" style="font-size: 1.15rem; font-weight: 800; color: var(--primary-maroon);">
              ₹${item.tariff} Fixed Tariff
            </div>
          </div>
        </div>

        <div style="font-size: 0.85rem; color: var(--text-muted);">
          Scope: ${item.service_description}
        </div>
      </div>
    `;

    const actions = [{ label: 'Close', variant: 'secondary', onClick: () => true }];
    if (item.assignment_status !== 'Completed') {
      actions.unshift({
        label: 'Go to Location & Work Status',
        variant: 'primary',
        onClick: () => {
          workerStore.setSelectedBooking(item.booking_id);
          if (onNavigateToLocation) {
            onNavigateToLocation(item.booking_id);
          }
          return true;
        }
      });
    }

    openModal({
      title: `Assignment Details — ${item.booking_id}`,
      content: content,
      actions: actions
    });
  }

  loadData();
}
