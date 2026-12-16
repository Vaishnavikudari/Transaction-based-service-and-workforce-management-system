import { apiGetCustomers, apiGetBookings, apiGetPayments, apiGetReports } from '../api.js';
import { openModal } from '../modal.js';
import { showToast } from '../toast.js';

export function showTemporaryCredentialModal(title, info) {
  let modalEl = document.getElementById('admin-temp-cred-modal');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'admin-temp-cred-modal';
    modalEl.className = 'modal-backdrop';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    document.body.appendChild(modalEl);
  }

  const loginHint = info.registered_name || info.email || info.phone || info.owner_id || info.worker_id || '';
  modalEl.innerHTML = `
    <div class="modal-dialog">
      <div class="modal-header">
        <div>
          <h3>${title}</h3>
          <p style="font-size: 0.8rem; color: var(--text-muted); margin: 0;">One-Time Security Credential Notice</p>
        </div>
        <button type="button" class="modal-close-btn" data-modal-close aria-label="Close">×</button>
      </div>
      <div class="modal-body">
        <div class="auth-notice-box warning" style="margin-top: 0;">
          <strong>Shown Only Once:</strong> This temporary password is encrypted with bcrypt in the database and cannot be viewed again after closing this window. Share it directly with the account holder. They will be forced to create a new 12+ character password on sign-in.
        </div>

        <div style="display: grid; gap: 0.65rem; font-size: 0.88rem; margin-bottom: 0.75rem;">
          <div><span style="color: var(--text-muted); font-weight: 700;">Account Role:</span> <span class="badge badge-neutral">${info.role || 'ACCOUNT'}</span></div>
          <div><span style="color: var(--text-muted); font-weight: 700;">Registered Login Name:</span> <strong>${loginHint}</strong></div>
          ${info.email ? `<div><span style="color: var(--text-muted); font-weight: 700;">Email:</span> <span class="font-mono">${info.email}</span></div>` : ''}
          ${info.phone ? `<div><span style="color: var(--text-muted); font-weight: 700;">Phone:</span> <span class="font-mono">${info.phone}</span></div>` : ''}
        </div>

        <div style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; color: var(--text-muted);">One-Time Temporary Password</div>
        <div class="temp-pwd-reveal-box">
          <span id="temp-pwd-display" class="temp-pwd-code">${info.temporary_password}</span>
          <button type="button" id="copy-temp-pwd-btn" class="btn btn-outline btn-sm">Copy</button>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-primary" data-modal-close>Done</button>
      </div>
    </div>
  `;

  const copyBtn = modalEl.querySelector('#copy-temp-pwd-btn');
  copyBtn?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(info.temporary_password);
      copyBtn.textContent = 'Copied';
      showToast('Temporary password copied to clipboard.', 'success', 'Copied');
    } catch {
      showToast('Select the temporary password text manually to copy.', 'info');
    }
  });

  openModal('admin-temp-cred-modal');
}

export async function renderCustomersView(container) {
  let search = '';
  container.innerHTML = `<div class="card" style="padding: 2rem; color: var(--text-muted);">Loading customer accounts...</div>`;
  const customers = await apiGetCustomers();

  function update() {
    const filtered = customers.filter(c => !search || (
      c.name.toLowerCase().includes(search) ||
      c.email.toLowerCase().includes(search) ||
      c.phone.toLowerCase().includes(search) ||
      c.customer_id.toLowerCase().includes(search)
    ));

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Customer Directory</h2>
          <p class="view-subtitle">Registered customer accounts, booking counts, and verified spend</p>
        </div>
        <div class="view-header-stats-pill"><span>${customers.length} Customers</span></div>
      </div>

      <div class="controls-toolbar">
        <div class="controls-left">
          <div class="search-input-wrapper">
            <input type="text" id="cust-search-input" class="form-input" placeholder="Search by name, email, phone, or ID..." value="${search}" />
          </div>
        </div>
      </div>

      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Customer ID</th>
              <th>Customer Name</th>
              <th>Contact</th>
              <th>Address</th>
              <th>Bookings</th>
              <th>Completed</th>
              <th>Total Remitted</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.length === 0 ? `
              <tr><td colspan="7" class="table-empty-state">No customers match this search.</td></tr>
            ` : filtered.map(c => `
              <tr>
                <td class="font-mono">${c.customer_id}</td>
                <td style="font-weight: 700;">${c.name}</td>
                <td><div>${c.phone}</div><div style="font-size: 0.78rem; color: var(--text-muted);">${c.email}</div></td>
                <td style="max-width: 240px; font-size: 0.84rem;">${c.address}</td>
                <td class="font-mono">${c.total_bookings}</td>
                <td class="font-mono">${c.completed_bookings}</td>
                <td class="font-mono" style="font-weight: 700;">₹${Number(c.total_spent).toLocaleString()}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    const inp = container.querySelector('#cust-search-input');
    inp?.addEventListener('input', (e) => {
      search = e.target.value.toLowerCase().trim();
      update();
      const re = container.querySelector('#cust-search-input');
      re?.focus();
      re?.setSelectionRange(re.value.length, re.value.length);
    });
  }

  update();
}

export async function renderBookingsView(container) {
  let search = '';
  let statusFilter = 'all';
  container.innerHTML = `<div class="card" style="padding: 2rem; color: var(--text-muted);">Loading bookings ledger...</div>`;
  const bookings = await apiGetBookings();

  function update() {
    const filtered = bookings.filter(b => {
      const mStatus = statusFilter === 'all' || b.status === statusFilter;
      const mSearch = !search || (
        b.booking_id.toLowerCase().includes(search) ||
        b.customer_name.toLowerCase().includes(search) ||
        b.business_name.toLowerCase().includes(search) ||
        b.service_name.toLowerCase().includes(search) ||
        (b.worker_name || '').toLowerCase().includes(search)
      );
      return mStatus && mSearch;
    });

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Platform Bookings</h2>
          <p class="view-subtitle">End-to-end service bookings across pending, assigned, in-progress, completed, and cancelled states</p>
        </div>
        <div class="view-header-stats-pill"><span>${bookings.length} Total Bookings</span></div>
      </div>

      <div class="controls-toolbar">
        <div class="controls-left">
          <div class="search-input-wrapper">
            <input type="text" id="bk-search-input" class="form-input" placeholder="Search booking ID, customer, owner, worker..." value="${search}" />
          </div>
        </div>
        <div class="controls-right">
          <select id="bk-status-filter" class="form-select filter-select">
            <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
            <option value="Pending" ${statusFilter === 'Pending' ? 'selected' : ''}>Pending</option>
            <option value="Assigned" ${statusFilter === 'Assigned' ? 'selected' : ''}>Assigned</option>
            <option value="In-Progress" ${statusFilter === 'In-Progress' ? 'selected' : ''}>In Progress</option>
            <option value="Completed" ${statusFilter === 'Completed' ? 'selected' : ''}>Completed</option>
            <option value="Cancelled" ${statusFilter === 'Cancelled' ? 'selected' : ''}>Cancelled</option>
          </select>
        </div>
      </div>

      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Booking ID</th>
              <th>Customer</th>
              <th>Enterprise & Service</th>
              <th>Assigned Worker</th>
              <th>Booking Status</th>
              <th>Payment</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.length === 0 ? `
              <tr><td colspan="7" class="table-empty-state">No bookings match the selected filters.</td></tr>
            ` : filtered.map(b => `
              <tr>
                <td class="font-mono" style="font-weight: 700;">${b.booking_id}</td>
                <td><div style="font-weight: 600;">${b.customer_name}</div><div style="font-size: 0.76rem; color: var(--text-muted);">${b.customer_phone}</div></td>
                <td><div style="font-weight: 600;">${b.service_name}</div><div style="font-size: 0.76rem; color: var(--text-muted);">${b.business_name}</div></td>
                <td>${b.worker_name ? `<span style="font-weight: 600;">${b.worker_name}</span> <span class="font-mono" style="font-size: 0.75rem; color: var(--text-muted);">(${b.work_status || 'Scheduled'})</span>` : '<span style="color: var(--text-muted);">Unassigned</span>'}</td>
                <td><span class="badge ${b.status === 'Completed' ? 'badge-status-verified' : b.status === 'Cancelled' ? 'badge-status-rejected' : 'badge-status-pending'}">${b.status}</span></td>
                <td><span class="badge badge-neutral">${b.payment_status}</span></td>
                <td class="font-mono" style="font-weight: 700;">₹${b.payment_amount}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    const inp = container.querySelector('#bk-search-input');
    inp?.addEventListener('input', (e) => {
      search = e.target.value.toLowerCase().trim();
      update();
      const re = container.querySelector('#bk-search-input');
      re?.focus();
      re?.setSelectionRange(re.value.length, re.value.length);
    });
    container.querySelector('#bk-status-filter')?.addEventListener('change', (e) => {
      statusFilter = e.target.value;
      update();
    });
  }

  update();
}

export async function renderPaymentsView(container) {
  let statusFilter = 'all';
  container.innerHTML = `<div class="card" style="padding: 2rem; color: var(--text-muted);">Loading payment ledger...</div>`;
  const payments = await apiGetPayments();

  function update() {
    const filtered = payments.filter(p => statusFilter === 'all' || p.payment_status === statusFilter);
    const completedSum = payments.filter(p => p.payment_status === 'Completed').reduce((s, p) => s + p.amount, 0);
    const escrowSum = payments.filter(p => p.payment_status === 'Held_in_Escrow').reduce((s, p) => s + p.amount, 0);

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Payments & Escrow Transactions</h2>
          <p class="view-subtitle">PostgreSQL payment records, escrow holdings, and completed settlements</p>
        </div>
        <div style="display: flex; gap: 0.75rem;">
          <span class="badge badge-status-verified">Settled: ₹${completedSum.toLocaleString()}</span>
          <span class="badge badge-status-pending">Held in Escrow: ₹${escrowSum.toLocaleString()}</span>
        </div>
      </div>

      <div class="controls-toolbar">
        <div class="controls-left"><strong>${filtered.length} Transaction Records</strong></div>
        <div class="controls-right">
          <select id="pay-status-filter" class="form-select filter-select">
            <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>All Payment Statuses</option>
            <option value="Completed" ${statusFilter === 'Completed' ? 'selected' : ''}>Completed</option>
            <option value="Held_in_Escrow" ${statusFilter === 'Held_in_Escrow' ? 'selected' : ''}>Held in Escrow</option>
            <option value="Pending" ${statusFilter === 'Pending' ? 'selected' : ''}>Pending</option>
            <option value="Refunded" ${statusFilter === 'Refunded' ? 'selected' : ''}>Refunded</option>
          </select>
        </div>
      </div>

      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Payment ID</th>
              <th>Booking ID</th>
              <th>Customer</th>
              <th>Service Enterprise</th>
              <th>Method</th>
              <th>Status</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.length === 0 ? `
              <tr><td colspan="7" class="table-empty-state">No payment transactions recorded yet.</td></tr>
            ` : filtered.map(p => `
              <tr>
                <td class="font-mono" style="font-weight: 700;">${p.payment_id}</td>
                <td class="font-mono">${p.booking_id}</td>
                <td>${p.customer_name}</td>
                <td><div>${p.business_name}</div><div style="font-size: 0.76rem; color: var(--text-muted);">${p.service_name}</div></td>
                <td><span class="badge badge-neutral">${p.method}</span></td>
                <td><span class="badge ${p.payment_status === 'Completed' ? 'badge-status-verified' : 'badge-status-pending'}">${p.payment_status}</span></td>
                <td class="font-mono" style="font-weight: 700;">₹${p.amount.toLocaleString()}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    container.querySelector('#pay-status-filter')?.addEventListener('change', (e) => {
      statusFilter = e.target.value;
      update();
    });
  }

  update();
}

export async function renderReportsView(container) {
  container.innerHTML = `<div class="card" style="padding: 2rem; color: var(--text-muted);">Loading reports & security audit ledger...</div>`;
  const report = await apiGetReports();
  if (!report) {
    container.innerHTML = `<div class="card" style="padding: 2rem; color: #b91c1c;">Failed to load analytics report.</div>`;
    return;
  }

  const bookingRows = Object.entries(report.booking_breakdown || {});
  const auditRows = Array.isArray(report.audit_logs) ? report.audit_logs : [];

  container.innerHTML = `
    <div class="view-header-row">
      <div class="view-heading-group">
        <h2 class="view-title">Reports, Analytics & Credential Audit Log</h2>
        <p class="view-subtitle">Live platform metrics computed directly from PostgreSQL & tamper-evident security logs</p>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Completed Revenue</div>
        <div class="kpi-value">₹${Number(report.total_revenue || 0).toLocaleString()}</div>
        <div class="kpi-sub">Settled transactions</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Escrow Held</div>
        <div class="kpi-value">₹${Number(report.escrow_balance || 0).toLocaleString()}</div>
        <div class="kpi-sub">Pending job completion</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Verified vs Pending Owners</div>
        <div class="kpi-value">${report.owner_summary.verified} / ${report.owner_summary.pending}</div>
        <div class="kpi-sub">${report.owner_summary.total} total enterprises</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Active vs Inactive Workers</div>
        <div class="kpi-value">${report.worker_summary.active_verified} / ${report.worker_summary.inactive}</div>
        <div class="kpi-sub">${report.worker_summary.total} total records</div>
      </div>
    </div>

    <div class="card" style="padding: 1.5rem; margin-bottom: 1.5rem;">
      <h3 style="margin: 0 0 1rem 0; font-size: 1rem; font-weight: 800;">Booking Status Distribution</h3>
      <div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
        ${bookingRows.length === 0 ? '<span class="text-muted">No booking records yet.</span>' : bookingRows.map(([st, cnt]) => `
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 0.75rem 1rem; min-width: 150px;">
            <div style="font-size: 0.74rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">${st}</div>
            <div class="font-mono" style="font-size: 1.25rem; font-weight: 800;">${cnt}</div>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="card" style="padding: 1.5rem;">
      <h3 style="margin: 0 0 1rem 0; font-size: 1rem; font-weight: 800;">Credential & Verification Audit Log</h3>
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Action</th>
              <th>Actor</th>
              <th>Target</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            ${auditRows.length === 0 ? `
              <tr><td colspan="5" class="table-empty-state">No credential or verification audit events logged yet.</td></tr>
            ` : auditRows.map(a => `
              <tr>
                <td class="font-mono" style="font-size: 0.78rem;">${new Date(a.created_at).toLocaleString()}</td>
                <td><span class="badge badge-neutral">${a.action}</span></td>
                <td class="font-mono" style="font-size: 0.8rem;">${a.actor_role}: ${a.actor_id}</td>
                <td class="font-mono" style="font-size: 0.8rem;">${a.target_role}: ${a.target_id}</td>
                <td style="font-size: 0.82rem;">${a.details || '-'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}
