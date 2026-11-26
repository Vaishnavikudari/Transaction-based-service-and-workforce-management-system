/**
 * Tab 2: Attendance Management View
 * Features:
 * - Dynamic Attendance Grouping Based on Assigned Working Time Slots
 * - Comprehensive Metrics Summary: Total, Present, Absent, Not Marked, Currently Working
 * - Date-Based Attendance Navigation (Calendar picker & Quick Jump)
 * - Check-in, Check-out, Actual Hours Worked calculation
 */

import { ownerStore } from '../store.js';
import { ownerApiGetAttendance } from '../api.js';
import { showToast } from '../toast.js';

export function renderAttendanceView(container) {
  let selectedDate = new Date().toISOString().split('T')[0];
  let attendanceData = null;
  let isLoading = false;

  async function loadData() {
    isLoading = true;
    render();
    try {
      const res = await ownerApiGetAttendance(ownerStore.getOwnerId(), selectedDate);
      if (res && res.success) {
        attendanceData = res;
      } else if (res && res.message) {
        showToast(res.message, 'error', 'Attendance Error');
      }
    } catch (e) {
      console.error("Attendance fetch error:", e);
    }
    isLoading = false;
    render();
  }

  function render() {
    const summary = attendanceData?.summary || {
      total_workers: 0,
      present_workers: 0,
      absent_workers: 0,
      not_marked: 0,
      currently_working: 0
    };

    const grouped = attendanceData?.grouped_attendance || {};
    const slotKeys = Object.keys(grouped);

    // Format display date
    const dObj = new Date(selectedDate);
    const dateFormatted = dObj.toLocaleDateString('en-GB', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Worker Attendance</h2>
          <p class="view-subtitle">Daily shift monitoring segregated by assigned working time slots & actual check-in/out stamps</p>
        </div>
        
        <!-- Date-Based Attendance Navigation -->
        <div style="display: flex; align-items: center; gap: 0.75rem;">
          <input 
            type="date" 
            id="attendance-date-picker" 
            class="form-input" 
            value="${selectedDate}" 
            style="width: auto; padding: 0.45rem 0.85rem; font-family: var(--font-mono); font-size: 0.85rem;"
          />
          <button id="attendance-today-btn" class="btn btn-outline" style="padding: 0.45rem 0.85rem; font-size: 0.82rem;">
            Today
          </button>
        </div>
      </div>

      <!-- Section 5.3: Attendance Summary Cards (5 Cards) -->
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 2rem;">
        
        <div class="cost-summary-card">
          <div class="cost-summary-label">Total Workers</div>
          <div class="cost-summary-value" style="color: var(--primary-maroon);">${summary.total_workers}</div>
          <div class="cost-summary-sub">Registered enterprise fleet</div>
        </div>

        <div class="cost-summary-card">
          <div class="cost-summary-label">Present</div>
          <div class="cost-summary-value" style="color: #1b5e20;">${summary.present_workers}</div>
          <div class="cost-summary-sub">Completed or on-duty shifts</div>
        </div>

        <div class="cost-summary-card">
          <div class="cost-summary-label">Currently Working</div>
          <div class="cost-summary-value" style="color: var(--primary-maroon);">${summary.currently_working}</div>
          <div class="cost-summary-sub">In Progress (Checked-In)</div>
        </div>

        <div class="cost-summary-card">
          <div class="cost-summary-label">Absent</div>
          <div class="cost-summary-value" style="color: #b71c1c;">${summary.absent_workers}</div>
          <div class="cost-summary-sub">Marked absent for date</div>
        </div>

        <div class="cost-summary-card">
          <div class="cost-summary-label">Not Marked</div>
          <div class="cost-summary-value" style="color: var(--text-muted);">${summary.not_marked}</div>
          <div class="cost-summary-sub">Pending check-in action</div>
        </div>

      </div>

      <!-- Current Date Indicator -->
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.25rem;">
        <div style="font-size: 0.95rem; font-weight: 700; color: var(--primary-maroon);">
          Schedule For: <span style="color: var(--text-primary); font-weight: 600;">${dateFormatted}</span>
        </div>
        <div class="font-mono text-muted" style="font-size: 0.82rem;">
          ${slotKeys.length} Time Slot Groupings Active
        </div>
      </div>

      <!-- Section 5.1: Attendance Grouping Based on Working Time Slots -->
      ${isLoading ? `
        <div class="empty-state">
          <div class="empty-state-title">Retrieving Attendance Records...</div>
        </div>
      ` : (slotKeys.length === 0 ? `
        <div class="empty-state">
          <div class="empty-state-title">No Attendance Recorded</div>
          <p class="empty-state-desc">No worker schedules or attendance records found for this date.</p>
        </div>
      ` : slotKeys.map(slot => `
        <div class="card" style="margin-bottom: 1.75rem; border: 1.5px solid var(--subtle-maroon-border); overflow: hidden;">
          
          <!-- Slot Section Header -->
          <div style="background: var(--soft-maroon-tint); border-bottom: 1.5px solid var(--subtle-maroon-border); padding: 0.85rem 1.25rem; display: flex; justify-content: space-between; align-items: center;">
            <div style="display: flex; align-items: center; gap: 0.75rem;">
              <span class="badge badge-neutral font-mono" style="font-size: 0.9rem; font-weight: 750; color: var(--primary-maroon); border-color: var(--subtle-maroon-border); background: #ffffff;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px;">
                  <circle cx="12" cy="12" r="10"></circle>
                  <polyline points="12 6 12 12 16 14"></polyline>
                </svg>
                ${slot}
              </span>
              <span style="font-size: 0.85rem; font-weight: 600; color: var(--text-secondary);">
                Time Slot Grouping
              </span>
            </div>
            <div class="font-mono" style="font-size: 0.82rem; font-weight: 700; color: var(--primary-maroon);">
              ${grouped[slot].length} Personnel Assigned
            </div>
          </div>

          <!-- Table of Workers in this Time Slot -->
          <div class="table-container" style="border: none; border-radius: 0;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Worker Name</th>
                  <th>Assigned Working Time Slot</th>
                  <th>Attendance Status</th>
                  <th>Check-In Time</th>
                  <th>Check-Out Time</th>
                  <th>Actual Hours Worked</th>
                  <th>Attendance Date</th>
                </tr>
              </thead>
              <tbody>
                ${grouped[slot].map(w => `
                  <tr>
                    <td>
                      <div style="font-weight: 700; color: var(--primary-maroon);">${w.name}</div>
                      <div class="font-mono text-muted" style="font-size: 0.78rem;">ID: ${w.worker_id}</div>
                    </td>
                    <td>
                      <span class="badge badge-neutral font-mono" style="font-size: 0.82rem;">
                        ${w.assigned_time_slot}
                      </span>
                    </td>
                    <td>
                      ${renderStatusBadge(w.attendance_status)}
                    </td>
                    <td>
                      <span class="font-mono" style="font-size: 0.85rem; font-weight: ${w.check_in_time !== '-' ? '600' : '400'};">
                        ${w.check_in_time}
                      </span>
                    </td>
                    <td>
                      <span class="font-mono" style="font-size: 0.85rem; font-weight: ${w.check_out_time !== '-' ? '600' : '400'};">
                        ${w.check_out_time}
                      </span>
                    </td>
                    <td>
                      <span class="font-mono" style="font-weight: 700; color: ${w.actual_hours_worked.includes('Progress') ? 'var(--primary-maroon)' : 'var(--text-primary)'};">
                        ${w.actual_hours_worked}
                      </span>
                    </td>
                    <td>
                      <span class="font-mono text-muted" style="font-size: 0.82rem;">${w.attendance_date}</span>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

        </div>
      `).join(''))}
    `;

    // Date picker listener
    const datePicker = container.querySelector('#attendance-date-picker');
    if (datePicker) {
      datePicker.addEventListener('change', (e) => {
        selectedDate = e.target.value;
        loadData();
      });
    }

    // Today jump listener
    const todayBtn = container.querySelector('#attendance-today-btn');
    if (todayBtn) {
      todayBtn.addEventListener('click', () => {
        selectedDate = new Date().toISOString().split('T')[0];
        loadData();
      });
    }
  }

  function renderStatusBadge(status) {
    switch (status) {
      case 'Present':
        return `<span class="badge badge-approved" style="font-weight: 700;">Present</span>`;
      case 'In Progress':
        return `<span class="badge badge-pending" style="color: var(--primary-maroon); font-weight: 700; border-color: var(--primary-maroon);">In Progress</span>`;
      case 'Absent':
        return `<span class="badge badge-rejected" style="font-weight: 700;">Absent</span>`;
      case 'On Leave':
        return `<span class="badge badge-pending" style="font-weight: 700;">On Leave</span>`;
      case 'Inactive':
        return `<span class="badge badge-neutral" style="opacity: 0.75;">Inactive</span>`;
      case 'Not Marked':
      default:
        return `<span class="badge badge-neutral">Not Marked</span>`;
    }
  }

  loadData();
}
